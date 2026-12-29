package io.github.lambdaorm.gateway.jpa.core.application;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import io.github.lambdaorm.gateway.jpa.core.application.PersistenceContext.Managed;
import io.github.lambdaorm.gateway.jpa.core.application.PersistenceContext.State;
import io.github.lambdaorm.gateway.jpa.core.application.port.Gateway;
import io.github.lambdaorm.gateway.jpa.core.domain.Attribute;
import io.github.lambdaorm.gateway.jpa.core.domain.Callback.Event;
import io.github.lambdaorm.gateway.jpa.core.domain.Cascade;
import io.github.lambdaorm.gateway.jpa.core.domain.EntityModel;
import io.github.lambdaorm.gateway.jpa.core.domain.EntityType;
import io.github.lambdaorm.gateway.jpa.core.domain.Lazy;
import io.github.lambdaorm.gateway.jpa.core.domain.PersistenceError;
import io.github.lambdaorm.gateway.jpa.core.domain.PersistenceError.Kind;
import io.github.lambdaorm.gateway.jpa.core.domain.Reference;
import io.github.lambdaorm.gateway.jpa.core.domain.Relation;
import io.github.lambdaorm.gateway.jpa.core.domain.Scope;
import io.github.lambdaorm.gateway.jpa.core.domain.Values;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.IdentityHashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Consumer;

/**
 * A session on the gateway: what an EntityManager does, without the API of Jakarta Persistence. Each read is a query of
 * λORM; the writes of a transaction go at its commit in <b>one script of λORM</b>, which the gateway runs in one
 * transaction of the source: all of them are written, or none. Not for several threads at once, as an EntityManager.
 */
public final class Session {
	private final SessionFactory factory;
	/** the relations not read that were read when they were used */
	private final Set<Relation> initialized = new HashSet<>();
	private final EntityModel model;
	private final Gateway gateway;
	private final PersistenceContext context = new PersistenceContext();
	private Scope scope;
	private boolean open = true;
	/** closed while its transaction was active: the transaction goes on until it ends */
	private boolean closing;
	/** the commit of a session closed while its transaction was active is running */
	private boolean completing;
	private boolean active;
	/** the interactive transaction of the gateway the transaction runs in (G1), or null: the commit is a script */
	private Gateway.Transaction tx;
	/** the unit of work is being written (a flush): its reads don't flush again */
	private boolean writing;
	/** a new entity whose id the source generates in the persist under way (its own or one of its cascades) */
	private boolean identityPersisted;
	/** how deep a persist is (its cascades): only the first one inserts an IDENTITY in INTERACTIVE */
	private int persisting;
	/** the lock of the next select, {@code .lock(…)} of λORM (a query with a pessimistic lock mode), or null */
	private String nextLock;
	private boolean rollbackOnly;
	private Integer timeout;

	Session(SessionFactory factory, Scope scope) {
		this.factory = factory;
		this.model = factory.model();
		this.gateway = factory.gateway();
		this.scope = scope;
	}

	/** @return the factory */
	public SessionFactory factory() {
		return factory;
	}

	/** @return the stage and view its queries run with */
	public Scope scope() {
		return scope;
	}

	/** @param scope the stage and view its queries run with, from now on */
	public void scope(Scope scope) {
		this.scope = scope;
	}

	private void check() {
		if (!open && !completing) throw new PersistenceError(Kind.STATE, "the session is closed");
	}

	// ---- reading

	/**
	 * The entities of a query of λORM, managed. The relations in its {@code include} are read; an entity that is already
	 * in the context is that one, as it is.
	 *
	 * @param <T> the class of the entity
	 * @param type the entity class of the entity the query reads
	 * @param query the query of λORM
	 * @param data its variables, or null
	 * @return the entities
	 */
	public <T> List<T> query(Class<T> type, String query, Map<String, ?> data) {
		check();
		EntityType entity = model.require(type);
		List<T> list = new ArrayList<>();
		read(query, data == null ? Map.of() : data, scope, row -> list.add(type.cast(load(entity, row, false, null))));
		return list;
	}

	/**
	 * @param type an entity
	 * @return the query of λORM that reads it by its id (the variable {@code key}), with its relations EAGER
	 */
	public static String findQuery(EntityType type) {
		return findQuery(type, entity -> true);
	}

	/**
	 * @param type an entity
	 * @param has the entities of the domain of the view the session works in (its include leaves the others out)
	 * @return the query of λORM that reads it by its id
	 */
	static String findQuery(EntityType type, java.util.function.Predicate<String> has) {
		String include = include(type, new LinkedHashSet<>(List.of(type)), 0, has, Relation::readWith, new Included());
		return type.name() + ".filter(p => " + keyFilter(type) + ")" + (include.isEmpty() ? "" : ".include(p => " + include + ")");
	}

	/** The filter by the key: {@code p.id == key}, or {@code p.a == key0 && p.b == key1} for a composite one */
	private static String keyFilter(EntityType type) {
		List<Attribute> ids = type.ids();
		if (ids.size() == 1) return "p." + ids.get(0).name() + " == key";
		List<String> parts = new ArrayList<>();
		for (int i = 0; i < ids.size(); i++) parts.add("p." + ids.get(i).name() + " == key" + i);
		return String.join(" && ", parts);
	}

	/** The variables of the filter by the key */
	private static Map<String, Object> keyData(JsonNode key) {
		if (key.size() == 1) return Map.of("key", key.get(0));
		Map<String, Object> data = new LinkedHashMap<>();
		for (int i = 0; i < key.size(); i++) data.put("key" + i, key.get(i));
		return data;
	}

	/**
	 * @param type an entity
	 * @param has the entities of the view
	 * @param wanted the relations to read (the EAGER ones, and those of a JOIN FETCH)
	 * @return the include of λORM that reads them, without {@code .include(p => …)}; empty when none
	 */
	static String include(EntityType type, java.util.function.Predicate<String> has, java.util.function.Predicate<Relation> wanted) {
		return include(type, has, wanted, new Included());
	}

	private static String include(EntityType type, java.util.function.Predicate<String> has, java.util.function.Predicate<Relation> wanted, Included with) {
		return include(type, new LinkedHashSet<>(List.of(type)), 0, has, wanted, with);
	}

	/** The relations a query reads with an entity, each with those it reads with its entities */
	private static final class Included {
		final Map<Relation, Included> relations = new IdentityHashMap<>();
	}

	private static String include(EntityType type, Set<EntityType> path, int depth, java.util.function.Predicate<String> has,
		java.util.function.Predicate<Relation> wanted, Included with) {
		// the relations of the class, of those above it and of its subclasses (a row may be of any of them), each in the
		// entity it is in: the root, or a child entity of JOINED
		Node top = new Node(depth);
		List<EntityType> classes = new ArrayList<>();
		for (EntityType t = type.superType(); t != null; t = t.superType()) classes.add(t);
		classes.addAll(type.subtree());
		for (EntityType t : classes) {
			Node node = top;
			boolean in = true;
			for (EntityType.Part part : t.parts()) {
				// a child entity of JOINED the view doesn't have: its class can't be read there
				if (!has.test(part.entity())) in = false;
				if (in) node = node.children.computeIfAbsent(part.list(), k -> new Node(0));
			}
			if (!in) continue;
			// its secondary tables, by their relations (the class that declares them)
			for (EntityType.Secondary secondary : t.secondaries()) {
				if ((t.superType() == null || !t.superType().secondaries().contains(secondary)) && has.test(secondary.entity())) {
					top.children.computeIfAbsent(secondary.list(), k -> new Node(0));
				}
			}
			for (Relation r : t.declared()) {
				if (!inView(r, has)) continue;
				if (wanted.test(r) && (!r.ofEntities() || r.target() != null && !path.contains(r.target()))) node.relations.add(r);
			}
		}
		return top.render(path, has, wanted, with);
	}

	/** The entities of λORM a relation reads are in the view */
	private static boolean inView(Relation r, java.util.function.Predicate<String> has) {
		if (r.elements() != null) return has.test(r.elements().entity());
		if (r.target() == null) return true;
		if (r.link() != null && !has.test(r.link().entity())) return false;
		return has.test(r.target().name());
	}

	/** A level of an include: the relations of an entity, and its child entities of JOINED */
	private static final class Node {
		int depth;
		final List<Relation> relations = new ArrayList<>();
		final Map<String, Node> children = new LinkedHashMap<>();

		Node(int depth) {
			this.depth = depth;
		}

		String render(Set<EntityType> path, java.util.function.Predicate<String> has, java.util.function.Predicate<Relation> wanted, Included with) {
			String v = depth == 0 ? "p" : "p" + depth;
			List<String> items = new ArrayList<>();
			for (Relation r : relations) {
				String item = relationInclude(r, path, this, has, wanted, with);
				if (item != null) items.add(item);
			}
			for (Map.Entry<String, Node> child : children.entrySet()) {
				Node c = child.getValue();
				c.depth = depth + 1;
				String inner = c.render(path, has, wanted, with);
				items.add(v + "." + child.getKey() + (inner.isEmpty() ? "" : ".include(p" + c.depth + " => " + inner + ")"));
			}
			if (items.isEmpty()) return "";
			return items.size() == 1 ? items.get(0) : "[" + String.join(", ", items) + "]";
		}
	}

	/** The include of a relation read with its entity (EAGER), at the level of a node; null when it is not read */
	private static String relationInclude(Relation r, Set<EntityType> path, Node node, java.util.function.Predicate<String> has,
		java.util.function.Predicate<Relation> wanted, Included in) {
		int depth = node.depth;
		String v = depth == 0 ? "p" : "p" + depth;
		if (!wanted.test(r)) return null;
		Included with = new Included();
		if (!r.ofEntities()) {
			in.relations.put(r, with);
			return v + "." + r.name();
		}
		if (r.target() == null || path.contains(r.target())) return null;
		in.relations.put(r, with);
		Set<EntityType> next = new LinkedHashSet<>(path);
		next.add(r.target());
		if (r.link() != null) {
			// a many-to-many: its links, and the entity of each
			String w = "p" + (depth + 1);
			String inner = include(r.target(), next, depth + 2, has, wanted, with);
			return v + "." + r.link().list() + ".include(" + w + " => " + w + "." + r.link().to()
				+ (inner.isEmpty() ? "" : ".include(p" + (depth + 2) + " => " + inner + ")") + ")";
		}
		String inner = include(r.target(), next, depth + 1, has, wanted, with);
		return v + "." + r.name() + (inner.isEmpty() ? "" : ".include(p" + (depth + 1) + " => " + inner + ")");
	}

	/** An entity of a row: the one of the context when it is there, else a new one, managed, with the relations of the row */
	private Object load(EntityType declared, JsonNode read, boolean overwrite, Included with) {
		return load(declared, read, overwrite, null, with).entity;
	}

	/** The entity of a row of a query, and those of its relations; of only reading, their rows are let go once it is made */
	private Object loadRow(EntityType type, JsonNode row, boolean readOnly, Included with) {
		if (!readOnly) return load(type, row, false, null, with).entity;
		List<Managed> read = new ArrayList<>();
		try {
			return load(type, row, false, read, with).entity;
		} finally {
			for (Managed m : read) m.read(null);
		}
	}

	/**
	 * @param readOnly where the entities read go, when they are of only reading; else null
	 * @param with the relations the query read with it, or null: not known
	 */
	private Managed load(EntityType declared, JsonNode read, boolean overwrite, List<Managed> readOnly, Included with) {
		EntityType type = concrete(declared, read);
		JsonNode row = flatten(type, read);
		JsonNode key = type.knownBy(row);
		if (key == null) throw new PersistenceError(Kind.GATEWAY, "a row of " + type.name() + " without its key: " + row);
		Managed m = context.find(type.root(), key);
		boolean waited = m != null && m.reference;
		if (m != null && !waited && (m.state == State.REMOVED || !overwrite)) {
			fetched(m, row, readOnly, with);
			return m;
		}
		// one known by its id is read into the same object, and it is the application's: to write, also in a read of only reading
		boolean fresh = m == null || waited;
		if (waited) {
			m.reference = false;
			m.readOnly = false;
			Reference.done(m.entity);
		}
		Object entity = m != null ? m.entity : type.newInstance();
		if (m == null) m = context.add(type, entity, key);
		for (Attribute a : type.attributes()) {
			JsonNode value = row.get(a.name());
			if (value != null) a.set(entity, value);
		}
		for (Relation r : type.relations()) {
			// a refresh reads its collections again (in their order) the first time they are used; those it cascades
			// to keep their entities, each refreshed
			boolean reread = overwrite && !fresh && r.many() && !r.cascades(Cascade.REFRESH);
			if (reread) m.loaded.remove(r.name());
			if (overwrite && !fresh && r.lazyOne() && !row.has(r.name())) {
				// its key may be another one now: it waits again (the entity of the same key, below)
				r.set(entity, null);
				m.loaded.remove(r.name());
			}
			if (!apply(m, r, row, readOnly, with) && (fresh || reread) && r.many() && !m.loaded.contains(r.name())) {
				// a collection the query didn't read: read the first time it is used
				Managed owner = m;
				r.set(entity, r.lazy(() -> initialize(owner, r)));
			}
		}
		m.read((ObjectNode) row);
		for (Relation r : type.relations()) {
			if (!r.lazyOne() || !context.unread(m, r)) continue;
			// one that waits: nothing to read when its key is null, nor when its entity is already here
			Managed target = context.byRow(m, r);
			if (target != null && target.state != State.REMOVED) r.set(entity, target.entity);
			if (target != null && target.state != State.REMOVED || PersistenceContext.none(m, r)) m.loaded.add(r.name());
		}
		if (fresh && !waited && readOnly != null) {
			context.settleReadOnly(m);
			readOnly.add(m);
		} else if (fresh) {
			context.settleRead(m);
		} else {
			// (one of only reading, refreshed: from now on its changes are written)
			m.readOnly = false;
			context.settle(m, Map.of());
		}
		fire(type, Event.POST_LOAD, entity);
		return m;
	}

	/**
	 * An entity already in the context stays as it is; only a relation to one it has not read is taken from a row that
	 * brings it (a JOIN FETCH), when its key is still the same.
	 */
	private void fetched(Managed m, JsonNode row, List<Managed> readOnly, Included with) {
		if (m.state != State.MANAGED) return;
		for (Relation r : m.type.relations()) {
			if (!r.lazyOne() || !row.has(r.name()) || !context.unread(m, r)) continue;
			boolean same = r.mappedOne() || m.readOnly || m.stored() && r.from().stream().allMatch(k -> java.util.Objects.equals(m.inRow(k), row.get(k)));
			if (same) apply(m, r, row, readOnly, with);
		}
	}

	/**
	 * The class of a row of a type: the one of its discriminator; for {@code JOINED} without one, the deepest subclass
	 * whose child entities the row has; else the type.
	 */
	private static EntityType concrete(EntityType type, JsonNode row) {
		String discriminator = type.discriminator();
		if (discriminator != null && row.hasNonNull(discriminator)) {
			EntityType t = type.byDiscriminator(row.get(discriminator).asText());
			if (t != null && type.type().isAssignableFrom(t.type())) return t;
		}
		if (type.inheritance() == EntityType.Inheritance.JOINED) {
			for (EntityType sub : type.subTypes()) {
				if (part(sub, row) != null) return concrete(sub, row);
			}
		}
		return type;
	}

	/** The row of the last child entity of a {@code JOINED} class in a row of its root, or null when it is not there */
	private static JsonNode part(EntityType type, JsonNode row) {
		JsonNode node = row;
		for (EntityType.Part part : type.parts()) {
			JsonNode next = node.get(part.list());
			if (next != null && next.isArray()) next = next.isEmpty() ? null : next.get(0);
			if (next == null || !next.isObject()) return null;
			node = next;
		}
		return node;
	}

	/**
	 * A row of a {@code JOINED} class: the one of its root with the properties of each child entity on the way; and
	 * those of its secondary tables
	 */
	private static JsonNode flatten(EntityType type, JsonNode row) {
		if (type.parts().isEmpty() && type.secondaries().isEmpty() || !row.isObject()) return row;
		ObjectNode flat = ((ObjectNode) row).deepCopy();
		for (EntityType.Secondary secondary : type.secondaries()) {
			JsonNode next = flat.remove(secondary.list());
			if (next != null && next.isArray()) next = next.isEmpty() ? null : next.get(0);
			if (next == null || !next.isObject()) continue;
			for (String property : secondary.properties()) {
				if (next.has(property)) flat.set(property, next.get(property));
			}
		}
		if (type.parts().isEmpty()) return flat;
		JsonNode node = row;
		for (EntityType.Part part : type.parts()) {
			flat.remove(part.list());
			JsonNode next = node.get(part.list());
			if (next != null && next.isArray()) next = next.isEmpty() ? null : next.get(0);
			if (next == null || !next.isObject()) break;
			next.fields().forEachRemaining(e -> {
				if (!flat.has(e.getKey()) || part.properties().contains(e.getKey())) flat.set(e.getKey(), e.getValue());
			});
			node = next;
		}
		return flat;
	}

	/** A column of an entity of a collection that its class doesn't have: of its row, or of the one read now when it keeps none */
	private JsonNode column(Object item, Map<Object, JsonNode> read, String column) {
		Managed m = context.of(item);
		JsonNode row = m == null || !m.stored() ? read.get(item) : m.row();
		return row == null ? null : row.get(column);
	}

	/** The position an entity of a list keeps in its row ({@code @OrderColumn}); the last when it has none */
	private static long position(JsonNode v) {
		return v == null || !v.canConvertToLong() ? Long.MAX_VALUE : v.asLong();
	}

	/**
	 * What a procedure or a function of the database answered (P14): its out parameters (by their names in the domain),
	 * its rows (entities of the result class, or the rows as JSON), the value of a function.
	 *
	 * @param out the out and inout parameters
	 * @param outList the same by position, one by parameter declared (null the in ones)
	 * @param results the entities of its rows, or the rows
	 * @param value the value of a function, or null
	 */
	public record Called(Map<String, JsonNode> out, List<JsonNode> outList, List<Object> results, JsonNode value) {
	}

	/**
	 * Calls a procedure or a function of a database the schema declares (P14, G3): on its own connection of the gateway,
	 * not in the transaction of the EntityManager (the changes not written yet are written first, in an interactive
	 * transaction; with scripts they are not seen).
	 *
	 * @param name its name in the domain of λORM
	 * @param parameters its parameters by their names (a Map), or a List in the order the schema declares them
	 * @param resultClass the class of the entities of its rows, or null: the rows as JSON
	 * @return what it answered
	 */
	public Called call(String name, Object parameters, Class<?> resultClass) {
		check();
		if (active && tx != null && !writing && pending()) flush();
		JsonNode data;
		if (parameters instanceof List<?> list) {
			com.fasterxml.jackson.databind.node.ArrayNode array = Values.object().arrayNode();
			for (Object v : list) array.add(Values.toJson(v, false));
			data = array;
		} else {
			ObjectNode object = Values.object();
			if (parameters instanceof Map<?, ?> map) map.forEach((k, v) -> object.set(String.valueOf(k), Values.toJson(v, false)));
			data = object;
		}
		JsonNode answer;
		try {
			answer = gateway.call(name, data, scope);
		} catch (PersistenceError e) {
			if (active && !"timeout".equals(e.code())) rollbackOnly = true;
			throw e;
		}
		Map<String, JsonNode> out = new LinkedHashMap<>();
		answer.path("out").fields().forEachRemaining(e -> out.put(e.getKey(), e.getValue()));
		List<Object> results = new ArrayList<>();
		EntityType type = resultClass == null ? null : model.require(resultClass);
		for (JsonNode row : answer.path("rows")) results.add(type == null ? row : load(type, row, false, null));
		List<JsonNode> outList = new ArrayList<>();
		answer.path("outList").forEach(outList::add);
		JsonNode value = answer.get("value");
		return new Called(out, outList, results, value == null || value.isNull() ? null : value);
	}

	/**
	 * A read of the gateway: when it fails in a transaction, the transaction is marked for rollback (as the
	 * specification says of a PersistenceException), unless it is a timeout
	 */
	private JsonNode read(String query, Map<String, ?> data, Scope scope) {
		return read(query, data, scope, null);
	}

	/** @param each what to do with each row of the result (then the read gives null), or null: the result whole */
	private JsonNode read(String query, Map<String, ?> data, Scope scope, Consumer<JsonNode> each) {
		// AUTO: a query with changes pending sees them, in an interactive transaction (FlushModeType.AUTO)
		if (active && tx == null && !writing && factory.transactions() == SessionFactory.TransactionMode.AUTO && pending()) flush();
		log(query, data);
		// an error of what is done with a row is not one of the read
		PersistenceError[] own = new PersistenceError[1];
		Consumer<JsonNode> rows = each == null ? null : row -> {
			try {
				each.accept(row);
			} catch (PersistenceError e) {
				own[0] = e;
				throw e;
			}
		};
		try {
			if (tx != null && (scope == null || scope.equals(this.scope))) return each == null ? tx.query(query, data) : tx.rows(query, data, rows);
			return each == null ? gateway.query(query, data, scope) : gateway.rows(query, data, scope, rows);
		} catch (PersistenceError e) {
			if (e != own[0] && active && !"timeout".equals(e.code())) rollbackOnly = true;
			throw e;
		}
	}

	// ---- the queries of JPQL

	/**
	 * Runs a SELECT of JPQL (its plan, from the factory).
	 *
	 * @param plan the plan
	 * @param parameters the values of its parameters, by name (or position, as a text)
	 * @param first the first result (0: from the start)
	 * @param max the most results, or -1 for all
	 * @return the entities (managed), or the values of each row (a value, an Object[], an instance of NEW)
	 */
	public List<Object> select(QueryPlan plan, Map<String, Object> parameters, int first, int max) {
		return select(plan, parameters, first, max, null);
	}

	/**
	 * Runs a SELECT of JPQL in a stage and a view of its own (the hints of a query).
	 *
	 * @param plan the plan
	 * @param parameters the values of its parameters
	 * @param first the first result
	 * @param max the most results, or -1
	 * @param in its stage and view (a null in them: those of the session), or null
	 * @return what it gives
	 */
	public List<Object> select(QueryPlan plan, Map<String, Object> parameters, int first, int max, Scope in) {
		return select(plan, parameters, first, max, in, Set.of());
	}

	/**
	 * Locks the rows the next select reads, in the interactive transaction of the gateway (opened here in AUTO; P6).
	 *
	 * @param write PESSIMISTIC_WRITE, else PESSIMISTIC_READ
	 * @param nowait it doesn't wait for a row another transaction holds
	 */
	public void lockNextSelect(boolean write, boolean nowait) {
		check();
		if (!active) throw new PersistenceError(Kind.TRANSACTION_REQUIRED, "a lock needs a transaction");
		if (factory.transactions() == SessionFactory.TransactionMode.SCRIPT) {
			throw new PersistenceError(Kind.UNSUPPORTED,
				"pessimistic locks need an interactive transaction of the gateway: lambdaorm.gateway.transactions=auto or interactive (G1)");
		}
		if (tx == null) tx = gateway.begin(scope);
		nextLock = ".lock('" + (write ? "write" : "read") + "'" + (nowait ? ", 'nowait'" : "") + ")";
	}

	/**
	 * Runs a SELECT of JPQL with relations read with its entities besides those of the plan (an entity graph).
	 *
	 * @param plan the plan
	 * @param parameters the values of its parameters
	 * @param first the first result
	 * @param max the most results, or -1
	 * @param in its stage and view, or null
	 * @param fetch the relations to read with the entities too
	 * @return what it gives
	 */
	public List<Object> select(QueryPlan plan, Map<String, Object> parameters, int first, int max, Scope in, Set<Relation> fetch) {
		return select(plan, parameters, first, max, in, fetch, false);
	}

	/**
	 * Runs a SELECT of JPQL whose entities may be only to read: they are of the context (one object for each row), but
	 * without the copy of their state the commit compares them with, so their changes are not written. An entity that was
	 * in the context stays as it was. A refresh makes one writable.
	 *
	 * @param plan the plan
	 * @param parameters the values of its parameters
	 * @param first the first result
	 * @param max the most results, or -1
	 * @param in its stage and view, or null
	 * @param fetch the relations to read with the entities too
	 * @param readOnly its entities are only to read
	 * @return what it gives
	 */
	public List<Object> select(QueryPlan plan, Map<String, Object> parameters, int first, int max, Scope in, Set<Relation> fetch, boolean readOnly) {
		List<Object> out = new ArrayList<>();
		if (max == 0) {
			check();
			return out;
		}
		Select select = prepare(plan, first, max, in, fetch, readOnly, out::add);
		read(select.query, data(plan, parameters), select.scope, select.each);
		return select.drop == 0 ? out : new ArrayList<>(out.subList(Math.min(select.drop, out.size()), out.size()));
	}

	/** A SELECT to run: its query of λORM, what to do with each row, and the first results that are not of its page */
	private record Select(String query, Scope scope, Consumer<JsonNode> each, int drop) {
	}

	private Select prepare(QueryPlan plan, int first, int max, Scope in, Set<Relation> fetch, boolean readOnly, Consumer<Object> out) {
		check();
		String lock = nextLock;
		nextLock = null;
		Scope scope = in == null ? this.scope : new Scope(in.stage() != null ? in.stage() : this.scope.stage(), in.view() != null ? in.view() : this.scope.view());
		if (plan.kind() != QueryPlan.Kind.ENTITIES && plan.kind() != QueryPlan.Kind.SCALARS) {
			throw new PersistenceError(Kind.STATE, "an UPDATE or a DELETE runs with executeUpdate");
		}
		EntityType root = plan.root();
		StringBuilder q = new StringBuilder(root.name());
		if (plan.filter() != null) q.append(".filter(p => ").append(plan.filter()).append(')');
		Included with = new Included();
		if (plan.kind() == QueryPlan.Kind.ENTITIES) {
			String include = include(root, factory.view(scope.view()), r -> r.readWith() || plan.fetched().contains(r) || fetch.contains(r), with);
			if (!include.isEmpty()) q.append(".include(p => ").append(include).append(')');
		}
		if (plan.sort() != null) q.append(".sort(p => ").append(plan.sort()).append(')');
		// DISTINCT of values: distinct(p => …) of λORM (in the database, also with a page)
		if (plan.map() != null) q.append(plan.distinct() && plan.kind() == QueryPlan.Kind.SCALARS ? ".distinct(p => " : ".map(p => ").append(plan.map()).append(')');
		if (plan.having() != null) q.append(".having(p => ").append(plan.having()).append(')');
		// the page: by its number when the first result is at the start of one; else from the start, the first ones dropped
		int drop = Math.max(first, 0);
		if (max > 0) {
			if (drop % max == 0) {
				q.append(".page(").append(drop / max + 1).append(", ").append(max).append(')');
				drop = 0;
			} else {
				q.append(".page(1, ").append(drop + max).append(')');
			}
		}
		if (lock != null) q.append(lock);
		Consumer<JsonNode> each;
		if (plan.kind() == QueryPlan.Kind.ENTITIES) {
			Set<Object> seen = Collections.newSetFromMap(new IdentityHashMap<>());
			each = row -> {
				Object entity = loadRow(root, row, readOnly, with);
				// a row of another class of the hierarchy (JOINED), or the same entity again (DISTINCT, a join of a list)
				if (root.type().isInstance(entity) && (!plan.distinct() || seen.add(entity))) out.accept(entity);
			};
		} else {
			Set<List<Object>> seen = new java.util.HashSet<>();
			each = row -> {
				Object value = scalars(plan, row);
				if (plan.distinct() && !seen.add(value instanceof Object[] a ? java.util.Arrays.asList(a) : java.util.Collections.singletonList(value))) return;
				out.accept(value);
			};
		}
		return new Select(q.toString(), scope, each, drop);
	}

	/** The results of a SELECT as they are read: a batch at a time */
	public interface Results extends AutoCloseable {
		/** @return the results of the next batch, or null at the end */
		List<Object> next();

		@Override
		void close();
	}

	/**
	 * Runs a SELECT of JPQL whose results are given as the gateway reads them, without all of them in memory: the ones
	 * of each batch, and the entities of the context until it is cleared.
	 *
	 * @param plan the plan
	 * @param parameters the values of its parameters
	 * @param first the first result
	 * @param max the most results, or -1
	 * @param in its stage and view, or null
	 * @param fetch the relations to read with the entities too
	 * @param readOnly its entities are only to read
	 * @return its results, or null when they can't be read so (in an interactive transaction, over MCP): {@code select} gives them
	 */
	public Results stream(QueryPlan plan, Map<String, Object> parameters, int first, int max, Scope in, Set<Relation> fetch, boolean readOnly) {
		check();
		if (max == 0 || nextLock != null) return null;
		if (active && tx == null && !writing && factory.transactions() == SessionFactory.TransactionMode.AUTO && pending()) flush();
		if (tx != null) return null;
		List<Object> batch = new ArrayList<>();
		Select select = prepare(plan, first, max, in, fetch, readOnly, batch::add);
		Map<String, Object> data = data(plan, parameters);
		Gateway.Rows rows = gateway.stream(select.query, data, select.scope);
		if (rows == null) return null;
		log(select.query, data);
		return new Results() {
			private int drop = select.drop;

			@Override
			public List<Object> next() {
				check();
				batch.clear();
				JsonNode read = rows.next();
				if (read == null) return null;
				for (JsonNode row : read) select.each.accept(row);
				int dropped = Math.min(drop, batch.size());
				drop -= dropped;
				return new ArrayList<>(batch.subList(dropped, batch.size()));
			}

			@Override
			public void close() {
				rows.close();
			}
		};
	}

	/**
	 * Runs an UPDATE or a DELETE of JPQL: on the source, now (not in the script of the commit); the persistence context
	 * doesn't follow it (as the specification says: the entities it changed are refreshed by the application).
	 *
	 * @param plan the plan
	 * @param parameters the values of its parameters
	 * @return the rows it wrote
	 */
	public int update(QueryPlan plan, Map<String, Object> parameters) {
		check();
		if (plan.kind() != QueryPlan.Kind.UPDATE && plan.kind() != QueryPlan.Kind.DELETE) throw new PersistenceError(Kind.STATE, "a SELECT runs with getResultList");
		if (!active) throw new PersistenceError(Kind.TRANSACTION_REQUIRED, "executeUpdate needs a transaction");
		JsonNode result = read(plan.statement(), data(plan, parameters), scope);
		// as the specification says: the persistence context doesn't follow it (refresh what it changed)
		return result == null ? 0 : result.asInt();
	}

	/** The variables of a plan: its literals, and the values of its parameters */
	private static Map<String, Object> data(QueryPlan plan, Map<String, Object> parameters) {
		Map<String, Object> data = new LinkedHashMap<>();
		for (QueryPlan.Binding b : plan.bindings()) {
			if (b.parameter() == null) {
				data.put(b.variable(), b.value());
				continue;
			}
			if (!parameters.containsKey(b.parameter())) throw new PersistenceError(Kind.STATE, "the parameter " + b.parameter() + " has no value");
			Object value = parameters.get(b.parameter());
			data.put(b.variable(), bind(b, value));
		}
		return data;
	}

	private static JsonNode bind(QueryPlan.Binding b, Object value) {
		if (value == null) return com.fasterxml.jackson.databind.node.NullNode.getInstance();
		if (b.entity() != null) {
			// a part of the key of an entity: of the entity, or of the id given
			EntityType t = b.entity();
			if (t.type().isInstance(value)) {
				Attribute a = t.attribute(b.property());
				return a == null ? com.fasterxml.jackson.databind.node.NullNode.getInstance() : a.json(value);
			}
			JsonNode key = t.keyOfId(value);
			for (int k = 0; k < t.ids().size(); k++) {
				if (t.ids().get(k).name().equals(b.property())) return key.get(k);
			}
			return com.fasterxml.jackson.databind.node.NullNode.getInstance();
		}
		if (b.many()) {
			com.fasterxml.jackson.databind.node.ArrayNode list = Values.MAPPER.createArrayNode();
			Iterable<?> items = value instanceof Iterable<?> it ? it : value.getClass().isArray() ? arrayList(value) : List.of(value);
			for (Object item : items) list.add(b.type() != null ? b.type().normalize(item) : Values.toJson(item, false));
			return list;
		}
		return b.type() != null ? b.type().normalize(value) : Values.toJson(value, false);
	}

	private static List<Object> arrayList(Object array) {
		List<Object> list = new ArrayList<>();
		for (int k = 0; k < java.lang.reflect.Array.getLength(array); k++) list.add(java.lang.reflect.Array.get(array, k));
		return list;
	}

	/** The values of a row of SCALARS: one, an Object[], or an instance of the class of NEW */
	private static Object scalars(QueryPlan plan, JsonNode row) {
		List<QueryPlan.Column> columns = plan.columns();
		if (plan.constructor() != null) return construct(plan.constructor(), columns, row);
		Object[] values = new Object[columns.size()];
		for (int k = 0; k < values.length; k++) values[k] = value(columns.get(k), row.get(columns.get(k).key()), null);
		return values.length == 1 ? values[0] : values;
	}

	private static Object value(QueryPlan.Column c, JsonNode node, Class<?> wanted) {
		if (node == null || node.isNull()) return null;
		if (wanted != null && (c.type() == null || !wanted.isAssignableFrom(c.type().type()))) return Values.fromJson(node, wanted);
		if (c.type() != null) return c.type().fromJson(node);
		if (c.java() != null) return Values.fromJson(node, c.java());
		try {
			return Values.MAPPER.treeToValue(node, Object.class);
		} catch (com.fasterxml.jackson.core.JsonProcessingException e) {
			return node.toString();
		}
	}

	private static Object construct(String className, List<QueryPlan.Column> columns, JsonNode row) {
		Class<?> type;
		try {
			type = Class.forName(className, true, Thread.currentThread().getContextClassLoader());
		} catch (ClassNotFoundException e) {
			throw new PersistenceError(Kind.ARGUMENT, "NEW " + className + ": the class is not there");
		}
		PersistenceError last = null;
		for (java.lang.reflect.Constructor<?> c : type.getConstructors()) {
			if (c.getParameterCount() != columns.size()) continue;
			try {
				Object[] args = new Object[columns.size()];
				for (int k = 0; k < args.length; k++) {
					Class<?> p = c.getParameterTypes()[k];
					Object v = value(columns.get(k), row.get(columns.get(k).key()), p.isPrimitive() ? null : p);
					args[k] = v == null && p.isPrimitive() ? Values.zero(p) : v;
				}
				return c.newInstance(args);
			} catch (ReflectiveOperationException | RuntimeException e) {
				last = new PersistenceError(Kind.ARGUMENT, "NEW " + className + ": " + e);
			}
		}
		throw last != null ? last : new PersistenceError(Kind.ARGUMENT, "NEW " + className + ": no public constructor of " + columns.size() + " parameters");
	}

	/** the queries and scripts of λORM the sessions run (DEBUG): the show_sql of other providers */
	private static final System.Logger LOG = System.getLogger("io.github.lambdaorm.gateway.jpa.query");

	/** A query or a script, in the log: its variables masked unless lambdaorm.gateway.logValues */
	private void log(String query, Object data) {
		if (!LOG.isLoggable(System.Logger.Level.DEBUG)) return;
		Object values = data;
		if (!factory.logValues()) {
			JsonNode tree = Values.MAPPER.valueToTree(data);
			List<String> names = new ArrayList<>();
			tree.fieldNames().forEachRemaining(names::add);
			values = names;
		}
		LOG.log(System.Logger.Level.DEBUG, "λORM: " + query.replace("\n", " ") + " " + values);
	}

	/**
	 * Runs a query of λORM as a native query (createNativeQuery, §5.4 of the analysis: the native language of this
	 * gateway is λORM; SQL from the client is not run).
	 *
	 * @param query the query of λORM
	 * @param entity the entity class of its rows (resultClass), or null: its rows as maps
	 * @param parameters the values of its variables
	 * @param first the first result
	 * @param max the most results, or -1
	 * @param in its stage and view, or null
	 * @return the entities (managed), or the rows (a map each, in the order of its properties)
	 */
	public List<Object> nativeQuery(String query, Class<?> entity, Map<String, Object> parameters, int first, int max, Scope in) {
		return nativeQuery(query, entity, parameters, first, max, in, false);
	}

	/**
	 * A query of λORM whose entities may be only to read, as those of a select.
	 *
	 * @param query the query of λORM
	 * @param entity the entity class of its rows, or null
	 * @param parameters the values of its variables
	 * @param first the first result
	 * @param max the most results, or -1
	 * @param in its stage and view, or null
	 * @param readOnly its entities are only to read
	 * @return the entities, or the rows
	 */
	public List<Object> nativeQuery(String query, Class<?> entity, Map<String, Object> parameters, int first, int max, Scope in, boolean readOnly) {
		check();
		if (max == 0) return new ArrayList<>();
		Scope scope = in == null ? this.scope : new Scope(in.stage() != null ? in.stage() : this.scope.stage(), in.view() != null ? in.view() : this.scope.view());
		StringBuilder q = new StringBuilder(query.strip());
		int drop = Math.max(first, 0);
		if (max > 0) {
			if (drop % max == 0) {
				q.append(".page(").append(drop / max + 1).append(", ").append(max).append(')');
				drop = 0;
			} else {
				q.append(".page(1, ").append(drop + max).append(')');
			}
		}
		Map<String, Object> data = new LinkedHashMap<>();
		parameters.forEach((k, v) -> data.put(k, Values.toJson(v, false)));
		List<Object> out = new ArrayList<>();
		EntityType type = entity == null ? null : model.get(entity);
		JsonNode result = read(q.toString(), data, scope,
			row -> out.add(type != null ? loadRow(type, row, readOnly, null) : Values.MAPPER.convertValue(row, Object.class)));
		if (result != null) {
			// a write: what it gives (the rows it wrote, a count)
			out.add(Values.MAPPER.convertValue(result, Object.class));
			return out;
		}
		return drop == 0 ? out : new ArrayList<>(out.subList(Math.min(drop, out.size()), out.size()));
	}

	/** Runs the callbacks of an event on an entity; when one fails, the transaction is marked for rollback */
	private void fire(EntityType type, Event event, Object entity) {
		try {
			type.fire(event, entity);
		} catch (RuntimeException e) {
			if (active) rollbackOnly = true;
			throw e;
		}
	}

	/** A collection of values read: the value of each row of its child entity */
	private void loadElements(Managed m, Relation r, JsonNode rows) {
		Relation.Elements e = r.elements();
		List<Object> items = new ArrayList<>();
		if (rows != null && rows.isArray()) {
			List<JsonNode> list = new ArrayList<>();
			rows.forEach(list::add);
			if (r.orderColumn() != null) list.sort(java.util.Comparator.comparingLong(x -> x.path(r.orderColumn()).asLong(Long.MAX_VALUE)));
			for (JsonNode row : list) {
				if (e.property() != null) {
					items.add(e.value().fromJson(row.get(e.property())));
				} else {
					Object value = e.embeddable().empty();
					for (Attribute a : e.fields()) value = a.with(e.embeddable(), value, a.value().fromJson(row.get(a.name())));
					items.add(value);
				}
			}
		}
		setCollection(r, m.entity, r.ordered(items));
		m.elements().put(r.name(), elementsJson(r, m.entity));
		m.loaded.add(r.name());
	}

	/** The values of a collection of values of an entity, as JSON */
	private static List<JsonNode> elementsJson(Relation r, Object entity) {
		Relation.Elements e = r.elements();
		List<JsonNode> values = new ArrayList<>();
		for (Object item : r.targets(entity)) {
			if (e.property() != null) {
				values.add(e.value().toJson(item));
			} else {
				ObjectNode row = Values.object();
				for (Attribute a : e.fields()) row.set(a.name(), item == null ? com.fasterxml.jackson.databind.node.NullNode.getInstance() : a.json(item));
				values.add(row);
			}
		}
		return values;
	}

	/**
	 * The relation of an entity from its row: the entities (or links, or values) the row has of it.
	 *
	 * @return the row had it
	 */
	private boolean apply(Managed m, Relation r, JsonNode row, List<Managed> readOnly, Included read) {
		Object entity = m.entity;
		Included with = read == null ? null : read.relations.get(r);
		// λORM leaves out of a row the list it read and has nothing
		boolean empty = with != null;
		if (r.link() != null) {
			if (!empty && !row.has(r.link().list())) return false;
			loadLinks(m, r, row.get(r.link().list()), readOnly, with);
			return true;
		}
		if (!r.ofEntities()) {
			if (!empty && !row.has(r.name())) return false;
			loadElements(m, r, row.get(r.name()));
			return true;
		}
		JsonNode value = row.get(r.name());
		if (value == null && !(empty && r.many())) return false;
		if (r.many()) {
			List<Object> items = new ArrayList<>();
			Map<Object, JsonNode> rows = r.orderColumn() != null || r.mapKeyColumn() != null ? new IdentityHashMap<>() : null;
			if (value != null && value.isArray()) {
				for (JsonNode item : value) {
					Managed c = load(r.target(), item, false, readOnly, with);
					Object child = c.entity;
					items.add(child);
					if (rows != null) rows.put(child, item);
					// the relation of the child back to this one: this one (as JPA providers do with the inverse side)
					Relation back = r.inverse();
					if (back != null && !c.loaded.contains(back.name())) {
						back.set(child, entity);
						c.loaded.add(back.name());
					}
				}
			}
			if (r.orderColumn() != null) items.sort(java.util.Comparator.comparingLong(x -> position(column(x, rows, r.orderColumn()))));
			if (r.mapKeyColumn() != null) {
				setKeyedCollection(r, entity, items, rows);
			} else {
				setCollection(r, entity, r.ordered(items));
			}
			m.children.put(r.name(), r.targets(entity));
		} else {
			Managed t = value == null || value.isNull() ? null : load(r.target(), value, false, readOnly, with);
			Object target = t == null ? null : t.entity;
			r.set(entity, target);
			// a one-to-one read from the side of mappedBy: the owner back to this one
			Relation back = r.inverse();
			if (back != null && t != null && !t.loaded.contains(back.name())) {
				back.set(target, entity);
				t.loaded.add(back.name());
				// its key as the relation gives it (the row read had it already)
				context.recordAgain(t);
			}
		}
		m.loaded.add(r.name());
		return true;
	}

	/**
	 * A Map by a column of keys of its own ({@code @MapKeyColumn}): its entities by the key each one has in its row (the
	 * class of the child has no field of it)
	 */
	private void setKeyedCollection(Relation r, Object entity, List<Object> items, Map<Object, JsonNode> read) {
		List<Object> keys = new ArrayList<>();
		for (Object item : items) {
			JsonNode value = column(item, read, r.mapKeyColumn());
			keys.add(value == null || value.isNull() ? null : Values.fromJson(value, r.mapKeyType()));
		}
		java.util.Map<Object, Object> map = r.collectionByKeys(items, keys);
		if (r.get(entity) instanceof io.github.lambdaorm.gateway.jpa.core.domain.Lazy.LazyMap<?, ?> lazy && !lazy.initialized()) {
			lazy.fillMap(map);
		} else {
			r.set(entity, map);
		}
	}

	/** The items of a collection: in the one not read (the application may have it), or in a new one */
	private static void setCollection(Relation r, Object entity, List<Object> items) {
		if (r.get(entity) instanceof Lazy l && !l.initialized()) {
			l.fill(items);
		} else {
			r.set(entity, r.collection(items));
		}
	}

	/**
	 * Reads a collection not read yet of an entity, and the same of the other entities of the context that have it to
	 * read (up to the batch size of the factory): one query.
	 */
	private void initialize(Managed m, Relation r) {
		try {
			if (!open) throw new PersistenceError(Kind.LAZY, r + " was not read and the EntityManager is closed");
			if (context.of(m.entity) != m) throw new PersistenceError(Kind.LAZY, r + " was not read and its entity is not managed any more (detached)");
			if (!context.unread(m, r)) return;
			EntityType type = m.type;
			// an application that goes on reading them reads those of a list: from the second time, more at once
			int batch = factory.batchSize(!initialized.add(r));
			List<Managed> owners = new ArrayList<>();
			owners.add(m);
			for (Managed o : context.all()) {
				if (owners.size() >= batch) break;
				if (o != m && o.state == State.MANAGED && o.type.relations().contains(r) && context.unread(o, r)) owners.add(o);
			}
			Map<String, Object> data = new LinkedHashMap<>();
			String filter;
			if (type.ids().size() == 1) {
				com.fasterxml.jackson.databind.node.ArrayNode keys = Values.MAPPER.createArrayNode();
				for (Managed o : owners) keys.add(o.key().get(0));
				data.put("keys", keys);
				filter = "in(p." + type.ids().get(0).name() + ", keys)";
			} else {
				List<String> parts = new ArrayList<>();
				for (int k = 0; k < owners.size(); k++) {
					List<String> and = new ArrayList<>();
					for (int i = 0; i < type.ids().size(); i++) {
						data.put("k" + k + "_" + i, owners.get(k).key().get(i));
						and.add("p." + type.ids().get(i).name() + " == k" + k + "_" + i);
					}
					parts.add("(" + String.join(" && ", and) + ")");
				}
				filter = String.join(" || ", parts);
			}
			// only this relation of the owners, and what its entities read with them
			Included with = new Included();
			String include = include(type, factory.view(scope.view()), x -> x == r || !type.relations().contains(x) && x.readWith(), with);
			JsonNode result = read(type.name() + ".filter(p => " + filter + ").include(p => " + include + ")", data, scope);
			if (result != null && result.isArray()) {
				for (JsonNode read : result) {
					EntityType t = concrete(type, read);
					JsonNode row = flatten(t, read);
					Managed o = context.find(t.root(), t.keyOfRow(row));
					if (o != null && owners.contains(o) && context.unread(o, r)) apply(o, r, row, null, with);
				}
			}
			// an owner without its row (deleted by another one): its collection, empty
			for (Managed o : owners) {
				if (r.lazyOne()) {
					// one without its entity: none
					o.loaded.add(r.name());
				} else if (r.unread(o.entity)) {
					((Lazy) r.get(o.entity)).fill(List.of());
					o.loaded.add(r.name());
					if (r.link() != null) o.links().put(r.name(), new IdentityHashMap<>());
					if (r.elements() != null) o.elements().put(r.name(), List.of());
					if (r.ofEntities() && r.link() == null) o.children.put(r.name(), List.of());
				}
			}
		} catch (PersistenceError e) {
			throw factory.translate(e);
		}
	}

	/**
	 * Reads a relation of a managed entity not read yet (3.2 PersistenceUnitUtil.load); a collection read, nothing.
	 *
	 * @param entity the entity
	 * @param relation the name of its field
	 */
	public void load(Object entity, String relation) {
		Managed m = managed(entity);
		Reference.read(entity);
		for (Relation r : m.type.relations()) {
			if (r.fieldName().equals(relation) || r.name().equals(relation)) {
				if (context.unread(m, r)) initialize(m, r);
				return;
			}
		}
	}

	/** A many-to-many read: the entities of its links, and the row of each link */
	private void loadLinks(Managed m, Relation r, JsonNode links, List<Managed> readOnly, Included with) {
		List<Object> items = new ArrayList<>();
		Map<Object, ObjectNode> rows = new IdentityHashMap<>();
		if (links != null && links.isArray()) {
			for (JsonNode link : links) {
				JsonNode other = link.get(r.link().to());
				if (other == null || other.isNull()) continue;
				Object target = load(r.target(), other, false, readOnly, with).entity;
				items.add(target);
				ObjectNode row = link.deepCopy();
				row.remove(r.link().to());
				rows.put(target, row);
			}
		}
		setCollection(r, m.entity, r.ordered(items));
		m.links().put(r.name(), rows);
		m.loaded.add(r.name());
	}

	/**
	 * @param <T> the class of the entity
	 * @param type the entity class
	 * @param key its id
	 * @return the entity, from the context or read with its relations EAGER; null when it is not there
	 */
	public <T> T find(Class<T> type, Object key) {
		return find(type, key, Set.of());
	}

	/**
	 * @param <T> the class of the entity
	 * @param type the entity class
	 * @param key its id
	 * @param fetch the relations to read with it too (an entity graph)
	 * @return the entity, from the context or read; null when it is not there
	 */
	public <T> T find(Class<T> type, Object key, Set<Relation> fetch) {
		check();
		EntityType entity = model.require(type);
		JsonNode id = entity.keyOfId(key, true);
		Managed m = context.find(entity, id);
		if (m != null && !m.reference) return m.state == State.REMOVED ? null : type.cast(m.entity);
		Included with = new Included();
		String include = include(entity, factory.view(scope.view()), r -> r.readWith() || fetch.contains(r), with);
		String query = entity.name() + ".filter(p => " + keyFilter(entity) + ")" + (include.isEmpty() ? "" : ".include(p => " + include + ")");
		JsonNode result = read(query, keyData(id), scope);
		if (result == null || !result.isArray() || result.isEmpty()) return null;
		Object found = load(entity, result.get(0), false, with);
		// its id is the one given (as Hibernate does): the same instance, not an equal one read
		if (entity.ids().size() == 1 && entity.ids().get(0).getClass() == Attribute.class && entity.ids().get(0).value().converter() == null) {
			Attribute a = entity.ids().get(0);
			Object v = a.get(found);
			if (v != key && key.equals(v)) a.setValue(found, key);
		}
		// a row of the hierarchy that is not of the class (another subclass)
		return type.isInstance(found) ? type.cast(found) : null;
	}

	/**
	 * An entity by its id, without reading it: it is read the first time one of its methods is called (but the getters
	 * of its id). The class may not let it wait (see {@link Reference}): then it is read now.
	 *
	 * @param <T> the class of the entity
	 * @param type the entity class
	 * @param key its id
	 * @return the entity, managed; null when it had to be read and is not there, or it was removed
	 */
	public <T> T reference(Class<T> type, Object key) {
		check();
		EntityType entity = model.require(type);
		JsonNode id = entity.keyOfId(key, true);
		Managed m = context.find(entity, id);
		if (m != null) return m.state == State.REMOVED ? null : type.cast(m.entity);
		Managed[] made = new Managed[1];
		Object waits = entity.type() == type && model.referencedById(entity) ? entity.reference(key, () -> read(made[0], key)) : null;
		if (waits == null) return find(type, key);
		made[0] = context.add(entity, waits, id);
		made[0].reference = true;
		made[0].readOnly = true;
		return type.cast(waits);
	}

	/** Reads an entity known by its id, when it is used */
	private void read(Managed m, Object key) {
		try {
			if (!open && !closing) throw new PersistenceError(Kind.LAZY, m.type.name() + " " + key + " was not read and the EntityManager is closed");
			if (context.of(m.entity) != m) {
				throw new PersistenceError(Kind.LAZY, m.type.name() + " " + key + " was not read and is not managed any more (detached)");
			}
			find(m.type.type(), key);
			if (m.reference) throw new PersistenceError(Kind.NOT_FOUND, m.type.name() + " " + key + " is not there");
		} catch (PersistenceError e) {
			throw factory.translate(e);
		}
	}

	/**
	 * Reads a managed entity again: its fields and its relations EAGER, and those of the relations that cascade REFRESH.
	 *
	 * @param entity the entity
	 */
	public void refresh(Object entity) {
		refresh(entity, Collections.newSetFromMap(new IdentityHashMap<>()));
	}

	/** A refresh, and those of its cascade: each entity once (two relations with REFRESH both ways are a cycle) */
	private void refresh(Object entity, Set<Object> refreshed) {
		if (!refreshed.add(entity)) return;
		Managed known = context.of(entity);
		// in a cascade: only the entities read (a new one has nothing to read it from)
		if (refreshed.size() > 1 && (known == null || known.state != State.MANAGED)) return;
		Managed m = managed(entity);
		if (m.state == State.NEW) throw new PersistenceError(Kind.ARGUMENT, "the entity is new: there is nothing to read it from");
		JsonNode result = read(findQuery(m.type, factory.view(scope.view())), keyData(m.key()), scope);
		if (result == null || !result.isArray() || result.isEmpty()) {
			context.evict(m);
			throw new PersistenceError(Kind.NOT_FOUND, m.type.name() + " " + m.id() + " is not there any more");
		}
		load(m.type, result.get(0), true, null);
		cascade(m, Cascade.REFRESH, target -> refresh(target, refreshed));
	}

	// ---- writing

	private Managed managed(Object entity) {
		check();
		if (entity == null) throw new PersistenceError(Kind.ARGUMENT, "the entity is null");
		model.require(entity.getClass());
		Managed m = context.of(entity);
		if (m == null) throw new PersistenceError(Kind.ARGUMENT, "the entity is not managed by this session: " + Reference.text(entity));
		return m;
	}

	/** An entity of only reading is not written: what would be lost without a word is an error */
	private static void writable(Managed m, String what) {
		if (m.readOnly) {
			throw new PersistenceError(Kind.STATE, m.type.name() + " " + m.id() + " was read with readOnly, so it can't be " + what
				+ ": refresh it first, then change it");
		}
	}

	private void cascade(Managed m, Cascade operation, Consumer<Object> action) {
		// not read: nothing of its relations is known, nor changed
		if (m.reference) return;
		for (Relation r : m.type.relations()) {
			if (!r.cascades(operation)) continue;
			// a remove reaches every entity of the relation: a collection not read is read first
			if (operation == Cascade.REMOVE && context.unread(m, r)) initialize(m, r);
			for (Object target : r.targets(m.entity)) action.accept(target);
		}
	}

	/**
	 * Makes a new entity managed (and those of its relations with cascade PERSIST): it is inserted at the commit.
	 *
	 * @param entity the entity
	 */
	public void persist(Object entity) {
		check();
		if (entity == null) throw new PersistenceError(Kind.ARGUMENT, "the entity is null");
		EntityType type = model.require(entity.getClass());
		// a class that extends an entity without being one (no @Entity) is not an entity (JPA: IllegalArgumentException)
		if (!model.isEntity(entity.getClass()) && !entity.getClass().isAnonymousClass() && !entity.getClass().isSynthetic()) {
			throw new PersistenceError(Kind.ARGUMENT, entity.getClass().getName() + " is not an entity: it extends " + type.type().getName());
		}
		Managed m = context.of(entity);
		if (m != null) {
			if (m.state == State.REMOVED) m.state = !m.stored() ? State.NEW : State.MANAGED;
		} else {
			// only an id: it is of an entity that is there, not of a new one
			if (Reference.unread(entity)) throw new PersistenceError(Kind.EXISTS, type.name() + " " + type.idOf(entity) + " is a detached reference: it can't be persisted");
			fire(type, Event.PRE_PERSIST, entity);
			type.generate(entity);
			JsonNode key = type.keyOf(entity);
			Managed other = context.find(type, key);
			if (other != null && other.state != State.REMOVED) {
				throw new PersistenceError(Kind.EXISTS, type.name() + " " + key + " is already in the context, as another object");
			}
			m = context.add(type, entity, State.NEW);
		}
		if (m.state == State.NEW && type.identity()) identityPersisted = true;
		persisting++;
		try {
			cascade(m, Cascade.PERSIST, target -> {
				Managed t = context.of(target);
				if (t == null || t.state == State.REMOVED) persist(target);
			});
		} finally {
			persisting--;
		}
		// INTERACTIVE and AUTO: an id the source generates is there after persist, as with Hibernate (an insert now, P13),
		// that of the entity or of one of its cascades (a country with its new states)
		if (persisting > 0) return;
		boolean identity = identityPersisted;
		identityPersisted = false;
		if (identity && active && !writing && factory.transactions() != SessionFactory.TransactionMode.SCRIPT) flush();
	}

	/**
	 * The state of an entity on the managed one with its id (read when it is not in the context, new when it is not
	 * there), and on those of its relations with cascade MERGE.
	 *
	 * @param <T> the class of the entity
	 * @param entity the entity
	 * @return the managed entity
	 */
	public <T> T merge(T entity) {
		check();
		if (entity == null) throw new PersistenceError(Kind.ARGUMENT, "the entity is null");
		return merge(entity, new IdentityHashMap<>());
	}

	@SuppressWarnings("unchecked")
	private <T> T merge(T entity, Map<Object, Object> merged) {
		Object done = merged.get(entity);
		if (done != null) return (T) done;
		EntityType type = model.require(entity.getClass());
		Managed m = context.of(entity);
		if (m != null) {
			if (m.state == State.REMOVED) throw new PersistenceError(Kind.ARGUMENT, "the entity was removed");
			// not read, so not changed: nothing to merge
			if (m.reference) return entity;
			if (merged.isEmpty()) writable(m, "merged");
			merged.put(entity, entity);
			for (Relation r : m.type.relations()) {
				if (!r.cascades(Cascade.MERGE)) continue;
				for (Object target : r.targets(entity)) merge(target, merged);
			}
			return entity;
		}
		// a detached one that was never read has nothing to merge: the managed one of its id
		if (Reference.unread(entity)) {
			Object known = known(entity);
			merged.put(entity, known);
			return (T) known;
		}
		JsonNode key = type.keyOf(entity);
		Object target = null;
		if (key != null) {
			Managed known = context.find(type, key);
			// what is merged is written: the one of the context too
			if (known != null && known.readOnly) refresh(known.entity);
			target = known != null ? known.entity : find(type.type(), type.idOf(entity));
		}
		boolean isNew = target == null;
		if (isNew) target = type.newInstance();
		// a detached copy of another version: another transaction changed the entity after it was read (JPA 3.2.8)
		Attribute version = type.version();
		if (!isNew && version != null) {
			JsonNode mine = version.json(entity);
			JsonNode now = version.json(target);
			if (mine != null && !mine.isNull() && !sameVersion(mine, now)) {
				throw new PersistenceError(Kind.OPTIMISTIC_LOCK, type.name() + " " + key + " was changed by another transaction (version " + mine.asText()
					+ ", now " + (now == null ? "null" : now.asText()) + ")").entity(entity);
			}
		}
		merged.put(entity, target);
		for (Attribute a : type.attributes()) a.set(target, a.json(entity));
		if (isNew) {
			fire(type, Event.PRE_PERSIST, target);
			type.generate(target);
			context.add(type, target, State.NEW);
		}
		Managed t = context.of(target);
		for (Relation r : type.relations()) {
			Object value = r.get(entity);
			if (value == null) {
				// one that waits: the null of the detached entity doesn't say it has none, so the one of the managed entity stays
				if (!r.many() && (isNew || !r.lazyOne())) r.set(target, null);
				continue;
			}
			// a collection LAZY the detached entity never read: it says nothing of the collection, so the one of the
			// managed entity stays (as Hibernate merges it)
			if (r.many() && r.unread(entity)) continue;
			if (!r.ofEntities()) {
				r.set(target, r.collection(new ArrayList<>((Collection<?>) value)));
				t.loaded.add(r.name());
				continue;
			}
			if (r.many()) {
				List<Object> items = new ArrayList<>();
				for (Object item : Relation.items(value)) items.add(r.cascades(Cascade.MERGE) ? merge(item, merged) : known(item));
				r.set(target, r.collection(items));
			} else {
				r.set(target, r.cascades(Cascade.MERGE) ? merge(value, merged) : known(value));
			}
			t.loaded.add(r.name());
		}
		return (T) target;
	}

	private static boolean sameVersion(JsonNode a, JsonNode b) {
		if (b == null || b.isNull()) return false;
		return a.isNumber() && b.isNumber() ? a.decimalValue().compareTo(b.decimalValue()) == 0 : a.asText().equals(b.asText());
	}

	/** An entity of a relation that is not merged: the managed one with its id */
	private Object known(Object entity) {
		if (context.of(entity) != null) return entity;
		EntityType type = model.require(entity.getClass());
		Object id = type.idOf(entity);
		Object found = id == null ? null : find(type.type(), id);
		if (found == null) throw new PersistenceError(Kind.STATE, type.name() + " " + type.keyOf(entity) + " is not managed and is not there (cascade MERGE?)");
		return found;
	}

	/**
	 * Removes a managed entity (and those of its relations with cascade REMOVE): it is deleted at the commit.
	 *
	 * @param entity the entity
	 */
	public void remove(Object entity) {
		check();
		if (entity != null && context.of(entity) == null) {
			EntityType type = model.require(entity.getClass());
			// a new entity is ignored (JPA 3.2.3), but the remove reaches the entities of its relations with cascade
			// REMOVE; a detached one is an error
			if (!context.detached(entity)) {
				for (Relation r : type.relations()) {
					if (!r.cascades(Cascade.REMOVE)) continue;
					for (Object target : r.targets(entity)) {
						Managed t = context.of(target);
						if (t != null && t.state != State.REMOVED) remove(target);
					}
				}
				return;
			}
		}
		Managed m = managed(entity);
		if (m.state == State.REMOVED) return;
		// its version and its cascades are needed
		Reference.read(entity);
		context.writable(m);
		// the collections of the cascade read before anything is marked removed: a read flushes (AUTO), and an entity
		// marked would be deleted before those of its cascade
		readCascade(m, Collections.newSetFromMap(new IdentityHashMap<>()));
		fire(m.type, Event.PRE_REMOVE, entity);
		if (m.state == State.NEW) {
			context.evict(m);
		} else {
			m.state = State.REMOVED;
		}
		cascade(m, Cascade.REMOVE, target -> {
			Managed t = context.of(target);
			if (t != null && t.state != State.REMOVED) remove(target);
		});
	}

	/** Reads the collections not read of the relations with cascade REMOVE, of an entity and of those they reach */
	private void readCascade(Managed m, Set<Managed> seen) {
		if (!seen.add(m)) return;
		for (Relation r : m.type.relations()) {
			if (!r.cascades(Cascade.REMOVE)) continue;
			if (m.state == State.MANAGED && context.unread(m, r)) initialize(m, r);
			for (Object target : r.targets(m.entity)) {
				Managed t = context.of(target);
				if (t != null && t.state != State.REMOVED) readCascade(t, seen);
			}
		}
	}

	/**
	 * @param entity an entity
	 * @return it is managed (and not removed)
	 */
	public boolean contains(Object entity) {
		check();
		if (entity == null) throw new PersistenceError(Kind.ARGUMENT, "the entity is null");
		model.require(entity.getClass());
		Managed m = context.of(entity);
		return m != null && m.state != State.REMOVED;
	}

	/**
	 * Takes an entity out of the context (and those of its relations with cascade DETACH): its changes are not written.
	 *
	 * @param entity the entity
	 */
	public void detach(Object entity) {
		check();
		// what is not an entity is an error (JPA: IllegalArgumentException)
		if (entity == null) throw new PersistenceError(Kind.ARGUMENT, "the entity is null");
		model.require(entity.getClass());
		Managed m = context.of(entity);
		if (m == null) return;
		context.evict(m);
		cascade(m, Cascade.DETACH, this::detach);
	}

	/** Nothing is managed any more: the changes not committed are lost */
	public void clear() {
		check();
		context.clear();
	}

	/**
	 * Checks the unit of work (the cascades of PERSIST, the orphans, the entities not managed) without writing: the
	 * writes go at the commit, in one script.
	 */
	public void flush() {
		check();
		if (!active) throw new PersistenceError(Kind.TRANSACTION_REQUIRED, "flush needs a transaction");
		prepare();
		if (factory.transactions() == SessionFactory.TransactionMode.SCRIPT) return;
		// INTERACTIVE, AUTO: written now, in the interactive transaction (opened here in AUTO); a failure marks it
		if (tx == null) {
			try {
				tx = gateway.begin(scope);
			} catch (PersistenceError e) {
				// AUTO on a gateway without them: the transactions are scripts from now on
				boolean none = e.kind() == Kind.UNSUPPORTED || e.kind() == Kind.GATEWAY && (e.status() == 403 || e.status() == 404);
				if (factory.transactions() != SessionFactory.TransactionMode.AUTO || !none) throw e;
				factory.interactiveUnavailable(e.getMessage());
				return;
			}
		}
		writing = true;
		try {
			write();
		} catch (RuntimeException e) {
			rollbackOnly = true;
			throw e;
		} finally {
			writing = false;
		}
	}

	/** @return whether the unit of work has something to write */
	private boolean pending() {
		Map<Managed, Map<String, Object>> parents = context.parents();
		for (Managed m : context.all()) {
			if (m.state == State.NEW || m.state == State.REMOVED) return true;
			if (m.state == State.MANAGED && (context.changed(m, parents) || m.lock == 2)) return true;
		}
		return false;
	}

	/** @return whether the transaction runs in an interactive transaction of the gateway */
	public boolean interactive() {
		return tx != null;
	}

	private void prepare() {
		context.cascadePersist(this::persist, (t, key) -> {
			// read once in the transaction: each flush (one a persist in INTERACTIVE) would read it again
			Set<JsonNode> known = stored.computeIfAbsent(t, x -> new HashSet<>());
			if (known.contains(key)) return true;
			// a read within the flush: it doesn't flush (AUTO) again
			boolean was = writing;
			writing = true;
			try {
				JsonNode result = read(findQuery(t, factory.view(scope.view())), keyData(key), scope);
				boolean there = result != null && result.isArray() && !result.isEmpty();
				if (there) known.add(key);
				return there;
			} finally {
				writing = was;
			}
		});
		for (Managed orphan : context.orphans()) remove(orphan.entity);
	}

	// ---- the transaction

	/** The keys of the entities a relation references without a cascade that the transaction found stored */
	private final Map<EntityType, Set<JsonNode>> stored = new HashMap<>();

	/** Begins a transaction */
	public void begin() {
		check();
		if (active) throw new PersistenceError(Kind.STATE, "the transaction is already active");
		active = true;
		rollbackOnly = false;
		stored.clear();
		if (factory.transactions() == SessionFactory.TransactionMode.INTERACTIVE) tx = gateway.begin(scope);
	}

	/**
	 * Writes the unit of work in one script of λORM, run by the gateway in one transaction.
	 *
	 * @throws PersistenceError of kind ROLLBACK when it fails: nothing was written, and nothing is managed any more
	 */
	public void commit() {
		checkTransaction();
		if (!active) throw new PersistenceError(Kind.STATE, "the transaction is not active");
		if (rollbackOnly) {
			rollback();
			throw new PersistenceError(Kind.ROLLBACK, "the transaction was marked for rollback");
		}
		completing = closing;
		try {
			writing = true;
			write();
			if (tx != null) tx.commit();
		} catch (PersistenceError e) {
			rollbackGateway();
			context.clear();
			throw new PersistenceError(Kind.ROLLBACK, "the commit failed, nothing was written: " + e.getMessage(), e.status(), e);
		} catch (RuntimeException e) {
			// a callback (a validation) failed before the script
			rollbackGateway();
			context.clear();
			throw new PersistenceError(Kind.ROLLBACK, "the commit failed, nothing was written: " + e, 0, e);
		} finally {
			tx = null;
			writing = false;
			active = false;
			completing = false;
			if (closing) closed();
		}
	}

	/** The interactive transaction undone (what a flush wrote), if there is one; its failure doesn't hide the cause */
	private void rollbackGateway() {
		Gateway.Transaction open = tx;
		tx = null;
		if (open == null) return;
		try {
			open.rollback();
		} catch (RuntimeException e) {
			// the gateway rolls it back when it expires
		}
	}

	/** Ends the transaction without writing: nothing is managed any more */
	public void rollback() {
		checkTransaction();
		if (!active) throw new PersistenceError(Kind.STATE, "the transaction is not active");
		active = false;
		rollbackOnly = false;
		rollbackGateway();
		context.clear();
		if (closing) closed();
	}

	/** The transaction of a session closed while it was active goes on until it ends (§7.9.1) */
	private void checkTransaction() {
		if (!open && !closing) throw new PersistenceError(Kind.STATE, "the session is closed");
	}

	/** Marks the transaction: its commit is a rollback */
	public void setRollbackOnly() {
		if (!active) throw new PersistenceError(Kind.STATE, "the transaction is not active");
		rollbackOnly = true;
	}

	/** @return the transaction is marked for rollback */
	public boolean rollbackOnly() {
		if (!active) throw new PersistenceError(Kind.STATE, "the transaction is not active");
		return rollbackOnly;
	}

	/**
	 * @param timeout ms the commit has, or null: the default of the gateway
	 */
	public void timeout(Integer timeout) {
		this.timeout = timeout;
	}

	/** @return ms the commit has, or null */
	public Integer timeout() {
		return timeout;
	}

	/** @return a transaction is active */
	public boolean active() {
		return active;
	}

	/**
	 * A write of the script: a query of λORM on its data, the properties that take an id generated before, and what to
	 * do with its result once the commit is done.
	 */
	private record Op(String query, JsonNode data, Map<String, PersistenceContext.Reference> references, Managed entity,
		java.util.function.Consumer<JsonNode> done, Managed of, boolean checked, List<Managed> batch, int expected, List<Managed> each,
		List<Map<String, PersistenceContext.Reference>> rowReferences) {
		Op(String query, JsonNode data, Map<String, PersistenceContext.Reference> references, Managed entity,
			java.util.function.Consumer<JsonNode> done, Managed of, boolean checked, List<Managed> batch, int expected, List<Managed> each) {
			this(query, data, references, entity, done, of, checked, batch, expected, each, null);
		}

		Op(String query, JsonNode data, Map<String, PersistenceContext.Reference> references, Managed entity,
			java.util.function.Consumer<JsonNode> done, Managed of, boolean checked, List<Managed> batch, int expected) {
			this(query, data, references, entity, done, of, checked, batch, expected, null, null);
		}

		Op(String query, JsonNode data, Map<String, PersistenceContext.Reference> references, Managed entity,
			java.util.function.Consumer<JsonNode> done) {
			this(query, data, references, entity, done, null, false, null, 1);
		}

		Op(String query, JsonNode data, Map<String, PersistenceContext.Reference> references, Managed entity,
			java.util.function.Consumer<JsonNode> done, Managed of, boolean checked) {
			this(query, data, references, entity, done, of, checked, null, 1);
		}

		/** @return this write, checked: when it writes no row, another transaction changed or deleted the entity */
		Op checked(Managed of, String query, java.util.function.Consumer<JsonNode> done) {
			return new Op(query, data, references, entity, done, of, true, null, 1);
		}
	}

	/**
	 * The writes in batches (P15 of the analysis): the inserts in a row of the same entity without references to ids
	 * of the same commit, one bulkInsert (each entity takes its id from its row of the result); the deletes in a row of
	 * the same entity without a version and of a simple key, one delete by their keys (it has to delete them all).
	 */
	private static List<Op> batched(List<Op> ops) {
		List<Op> out = new ArrayList<>();
		int i = 0;
		while (i < ops.size()) {
			Op op = ops.get(i);
			int j = i + 1;
			if (referencingInsert(op)) {
				// inserts of the same entity that take ids of the same commit (the rows of a collection of values, the
				// children of new parents): one bulkInsert, its ids taken in a loop of the script (its text doesn't grow
				// with the rows)
				while (j < ops.size() && referencingInsert(ops.get(j)) && ops.get(j).query().equals(op.query()) && sameReferences(op, ops.get(j))) j++;
				if (j - i > 2) {
					ArrayNode rows = Values.MAPPER.createArrayNode();
					List<Managed> batch = op.entity() == null ? null : new ArrayList<>();
					List<Map<String, PersistenceContext.Reference>> references = new ArrayList<>();
					for (Op x : ops.subList(i, j)) {
						rows.add(x.data());
						if (batch != null) batch.add(x.entity());
						references.add(x.references());
					}
					out.add(new Op(op.query().replace(".insert()", ".bulkInsert()"), rows, Map.of(), null, null, null, false, batch, 1, null, references));
					i = j;
					continue;
				}
				j = i + 1;
			}
			if (bulkInsert(op)) {
				while (j < ops.size() && bulkInsert(ops.get(j)) && ops.get(j).query().equals(op.query())) j++;
				if (j - i > 1) {
					ArrayNode rows = Values.MAPPER.createArrayNode();
					List<Managed> batch = new ArrayList<>();
					for (Op x : ops.subList(i, j)) {
						rows.add(x.data());
						batch.add(x.entity());
					}
					out.add(new Op(op.query().replace(".insert()", ".bulkInsert()"), rows, Map.of(), null, null, null, false, batch, 1));
					i = j;
					continue;
				}
			} else if (bulkDelete(op)) {
				while (j < ops.size() && bulkDelete(ops.get(j)) && ops.get(j).query().equals(op.query())) j++;
				if (j - i > 1) {
					String id = op.of().type.ids().get(0).name();
					ArrayNode keys = Values.MAPPER.createArrayNode();
					for (Op x : ops.subList(i, j)) keys.add(x.data().get(id));
					ObjectNode data = Values.object();
					data.set("keys", keys);
					String entity = op.query().substring(0, op.query().length() - ".delete()".length());
					out.add(new Op(entity + ".delete().filter(p => in(p." + id + ", keys))", data, Map.of(), null, null, op.of(), true, null, j - i));
					i = j;
					continue;
				}
			}
			if (repeatable(op)) {
				while (j < ops.size() && repeatable(ops.get(j)) && ops.get(j).query().equals(op.query()) && ops.get(j).checked() == op.checked()) j++;
				if (j - i > 2) {
					ArrayNode rows = Values.MAPPER.createArrayNode();
					List<Managed> each = new ArrayList<>();
					for (Op x : ops.subList(i, j)) {
						rows.add(x.data() == null ? Values.object() : x.data());
						each.add(x.of());
					}
					out.add(new Op(op.query(), rows, Map.of(), null, null, null, op.checked(), null, 1, each));
					i = j;
					continue;
				}
			}
			out.add(op);
			i++;
		}
		return out;
	}

	/**
	 * A write that can go in a loop of the script with others of the same query (one statement in the text for all of
	 * them, so its length doesn't grow with the rows): one that takes no id of the commit, gives nothing back to an entity
	 * (not the write of a new one) and, when it is checked, expects one row
	 */
	private static boolean repeatable(Op op) {
		return (op.entity() == null || op.entity().state != State.NEW) && op.references().isEmpty() && op.done() == null && op.batch() == null && op.each() == null && op.expected() == 1
			&& (op.data() == null || op.data().isObject());
	}

	private static boolean referencingInsert(Op op) {
		return op.query().endsWith(".insert()") && !op.references().isEmpty() && op.done() == null && op.batch() == null && op.each() == null
			&& op.data() != null && op.data().isObject();
	}

	/** Two inserts take the same properties from the same properties of other entities, both of entities or of neither */
	private static boolean sameReferences(Op a, Op b) {
		if ((a.entity() == null) != (b.entity() == null) || !a.references().keySet().equals(b.references().keySet())) return false;
		for (Map.Entry<String, PersistenceContext.Reference> e : a.references().entrySet()) {
			if (!e.getValue().property().equals(b.references().get(e.getKey()).property())) return false;
		}
		return true;
	}

	private static boolean bulkInsert(Op op) {
		return op.entity() != null && op.query().endsWith(".insert()") && op.references().isEmpty() && op.done() == null && op.batch() == null;
	}

	private static boolean bulkDelete(Op op) {
		return op.checked() && op.of() != null && op.query().endsWith(".delete()") && op.of().type.ids().size() == 1 && op.of().type.version() == null
			&& op.data() != null && op.data().has(op.of().type.ids().get(0).name());
	}

	/** An entity inserted: its id the source generated, and what λORM gave a property it left null (the default of the schema) */
	private static void inserted(Managed m, JsonNode r) {
		if (m.state == State.NEW && m.type.identity() && m.key() == null) {
			JsonNode id = r != null && r.isObject() ? r.get(m.type.id().name()) : r;
			if (id == null || id.isNull()) throw new PersistenceError(Kind.GATEWAY, "the insert of " + m.type.name() + " gave no id");
			m.type.id().set(m.entity, id);
		}
		if (m.state == State.NEW && r != null && r.isObject()) {
			for (Attribute a : m.type.attributes()) {
				JsonNode written = r.get(a.name());
				if (written != null && !written.isNull() && a.get(m.entity) == null) a.set(m.entity, written);
			}
		}
	}

	/** the variable of the data of a write with the version that was read */
	private static final String READ_VERSION = "readVersion";

	/** The unit of work in one script of λORM; the entities, written */
	private void write() {
		prepare();
		Map<Managed, Map<String, Object>> parents = context.parents();
		List<Managed> inserts = new ArrayList<>();
		List<Managed> updates = new ArrayList<>();
		List<Managed> deletes = new ArrayList<>();
		for (Managed m : context.all()) {
			switch (m.state) {
				case NEW -> inserts.add(m);
				case REMOVED -> deletes.add(m);
				case MANAGED -> {
					// a versioned entity whose collections changed, or with OPTIMISTIC_FORCE_INCREMENT: its version goes up
					if (m.readOnly) continue;
					if (context.changed(m, parents) || m.type.version() != null && (m.lock == 2 || collectionsChanged(m))) updates.add(m);
				}
			}
		}
		// @PreUpdate: on the entities to update; what it changes is written too (and an entity it changes is updated)
		Set<Managed> preUpdated = Collections.newSetFromMap(new IdentityHashMap<>());
		for (int round = 0; round < 3 && !preUpdated.containsAll(updates); round++) {
			for (Managed m : List.copyOf(updates)) {
				if (preUpdated.add(m)) fire(m.type, Event.PRE_UPDATE, m.entity);
			}
			parents = context.parents();
			for (Managed m : context.all()) {
				if (m.state == State.MANAGED && !updates.contains(m) && context.changed(m, parents)) updates.add(m);
			}
		}
		for (Managed m : inserts) {
			Attribute version = m.type.version();
			if (version != null && version.get(m.entity) == null) version.setValue(m.entity, m.type.nextVersion(null));
		}
		List<Managed> deleteOrder = context.sorted(deletes);
		Collections.reverse(deleteOrder);
		List<Op> ops = new ArrayList<>();
		// a cycle of keys between new entities: one inserted without the key of the other, then updated with it
		List<PersistenceContext.Deferred> deferred = new ArrayList<>();
		List<Managed> insertOrder = context.sorted(inserts, deferred);
		deferredKeys.clear();
		for (PersistenceContext.Deferred d : deferred) deferredKeys.computeIfAbsent(d.entity(), k -> new HashSet<>()).addAll(d.relation().from());
		try {
			for (Managed m : insertOrder) {
				ops.addAll(entityOps(m, "insert", parents));
				ops.addAll(secondaryOps(m, "insert", parents));
			}
		} finally {
			deferredKeys.clear();
		}
		for (PersistenceContext.Deferred d : deferred) ops.add(deferredOp(d));
		for (Managed m : updates) {
			ops.addAll(checked(m, "update", entityOps(m, "update", parents)));
			ops.addAll(secondaryOps(m, "update", parents));
		}
		// OPTIMISTIC: the version of an entity read and not changed, checked
		for (Managed m : context.all()) {
			if (m.state == State.MANAGED && m.lock == 1 && !updates.contains(m)) ops.addAll(checked(m, "check", List.of()));
		}
		// the links of the many-to-many: those taken out, then the new ones (after the inserts of both sides)
		Map<Managed, Map<String, Map<Object, ObjectNode>>> links = new IdentityHashMap<>();
		List<Op> added = new ArrayList<>();
		for (Managed m : context.all()) if (!m.readOnly) linkOps(m, ops, added, links);
		Map<Managed, Map<String, List<JsonNode>>> values = new IdentityHashMap<>();
		for (Managed m : context.all()) if (!m.readOnly) elementOps(m, ops, added, values);
		ops.addAll(added);
		for (Managed m : deleteOrder) {
			ops.addAll(secondaryOps(m, "delete", parents));
			ops.addAll(checked(m, "delete", entityOps(m, "delete", parents)));
		}
		if (ops.isEmpty()) return;

		ops = batched(ops);
		Map<Managed, String> index = new IdentityHashMap<>();
		ObjectNode data = Values.object();
		StringBuilder script = new StringBuilder();
		List<String> results = new ArrayList<>();
		for (int i = 0; i < ops.size(); i++) {
			Op op = ops.get(i);
			data.set("w" + i, op.data());
			for (Map.Entry<String, PersistenceContext.Reference> reference : op.references().entrySet()) {
				String k = index.get(reference.getValue().entity());
				if (k == null) throw new PersistenceError(Kind.STATE, op.query() + ": " + reference.getKey() + " takes the id of an entity that is not written before");
				// the insert gives the row written, with the id the source generated
				script.append('w').append(i).append('.').append(reference.getKey()).append(" = ").append(k).append('.')
					.append(reference.getValue().property()).append(";\n");
			}
			if (op.rowReferences() != null) {
				// a bulkInsert whose rows take ids of the writes before: each row of w<i> is {row, b<k>, j<k>}, the result
				// of the write (b<i>[b<k>]) and its row in it (j<k>, or -1 when it wrote one entity) of each reference k
				List<String> keys = new ArrayList<>(op.rowReferences().get(0).keySet());
				List<String> bases = new ArrayList<>();
				ArrayNode rows = Values.MAPPER.createArrayNode();
				for (int r = 0; r < op.rowReferences().size(); r++) {
					ObjectNode row = Values.object();
					row.set("row", op.data().get(r));
					for (int k = 0; k < keys.size(); k++) {
						PersistenceContext.Reference ref = op.rowReferences().get(r).get(keys.get(k));
						String at = index.get(ref.entity());
						if (at == null) throw new PersistenceError(Kind.STATE, op.query() + ": " + keys.get(k) + " takes the id of an entity that is not written before");
						int bracket = at.indexOf('[');
						String base = bracket < 0 ? at : at.substring(0, bracket);
						if (!bases.contains(base)) bases.add(base);
						row.put("b" + k, bases.indexOf(base));
						row.put("j" + k, bracket < 0 ? -1 : Integer.parseInt(at.substring(bracket + 1, at.length() - 1)));
					}
					rows.add(row);
				}
				data.set("w" + i, rows);
				script.append('b').append(i).append(" = [").append(String.join(", ", bases)).append("];\nx").append(i).append(" = [];\nfor (x in w")
					.append(i).append(") { y = x.row;");
				for (int k = 0; k < keys.size(); k++) {
					String property = op.rowReferences().get(0).get(keys.get(k)).property();
					script.append(" if (x.j").append(k).append(" < 0) { y.").append(keys.get(k)).append(" = b").append(i).append("[x.b").append(k).append("].")
						.append(property).append("; } if (x.j").append(k).append(" >= 0) { y.").append(keys.get(k)).append(" = b").append(i).append("[x.b")
						.append(k).append("][x.j").append(k).append("].").append(property).append("; }");
				}
				script.append(" x").append(i).append(".push(y); }\nr").append(i).append(" = orm.execute(\"").append(op.query()).append("\", x").append(i).append(");\n");
				results.add("r" + i);
				if (op.batch() != null) {
					for (int j = 0; j < op.batch().size(); j++) index.put(op.batch().get(j), "r" + i + "[" + j + "]");
				}
				continue;
			}
			if (op.each() != null) {
				// a loop: each row of w<i>, counted in r<i> (the row of a check that fails, in the error)
				script.append('r').append(i).append(" = 0;\nfor (x in w").append(i).append(") { n = orm.execute(\"").append(op.query()).append("\", x);");
				if (op.checked()) {
					script.append(" if (n == 0) { throw {status: 409, name: \"OptimisticLockError\", index: ").append(i).append(", row: r").append(i).append("}; }");
				}
				script.append(" r").append(i).append(" = r").append(i).append(" + 1; }\n");
				results.add("r" + i);
				continue;
			}
			script.append('r').append(i).append(" = orm.execute(\"").append(op.query()).append("\", w").append(i).append(");\n");
			if (op.checked()) {
				script.append("if (r").append(i).append(op.expected() == 1 ? " == 0" : " != " + op.expected())
					.append(") { throw {status: 409, name: \"OptimisticLockError\", index: ").append(i).append("}; }\n");
			}
			results.add("r" + i);
			if (op.entity() != null) index.put(op.entity(), "r" + i);
			if (op.batch() != null) {
				for (int j = 0; j < op.batch().size(); j++) index.put(op.batch().get(j), "r" + i + "[" + j + "]");
			}
		}
		// the result in a variable: a line that starts with [ after the } of an if would be read as an index of it
		script.append("result = [").append(String.join(", ", results)).append("];\nresult");
		JsonNode result;
		try {
			log(script.toString(), data);
			result = tx != null ? tx.script(script.toString(), data) : gateway.script(script.toString(), data, scope, timeout);
		} catch (PersistenceError e) {
			if (!"OptimisticLockError".equals(e.name())) throw e;
			java.util.regex.Matcher at = java.util.regex.Pattern.compile("\"index\"\\s*:\\s*(\\d+)").matcher(String.valueOf(e.getMessage()));
			Op failed = at.find() && Integer.parseInt(at.group(1)) < ops.size() ? ops.get(Integer.parseInt(at.group(1))) : null;
			Managed of = failed == null ? null : failed.of();
			if (failed != null && failed.each() != null) {
				java.util.regex.Matcher row = java.util.regex.Pattern.compile("\"row\"\\s*:\\s*(\\d+)").matcher(String.valueOf(e.getMessage()));
				of = row.find() && Integer.parseInt(row.group(1)) < failed.each().size() ? failed.each().get(Integer.parseInt(row.group(1))) : null;
			}
			throw new PersistenceError(Kind.OPTIMISTIC_LOCK, (of == null ? "an entity" : of.type.name() + " " + of.key())
				+ " was changed or deleted by another transaction", 409, e).entity(of == null ? null : of.entity);
		}
		for (int i = 0; i < ops.size(); i++) {
			Op op = ops.get(i);
			JsonNode r = result instanceof ArrayNode list && i < list.size() ? list.get(i) : null;
			if (op.entity() != null) inserted(op.entity(), r);
			if (op.batch() != null) {
				for (int j = 0; j < op.batch().size(); j++) inserted(op.batch().get(j), r != null && r.isArray() ? r.get(j) : null);
			}
		}
		for (int i = 0; i < ops.size(); i++) {
			Op op = ops.get(i);
			if (op.done() != null) op.done().accept(result instanceof ArrayNode list && i < list.size() ? list.get(i) : null);
		}
		Map<Managed, Map<String, Object>> written = context.parents();
		List<Managed> touched = new ArrayList<>(inserts);
		touched.addAll(updates);
		touched.addAll(deletes);
		for (Managed m : touched) {
			if (m.state == State.REMOVED) {
				context.evict(m);
			} else {
				context.settle(m, written);
			}
		}
		for (Managed m : context.all()) m.lock = 0;
		for (Managed m : inserts) m.type.fire(Event.POST_PERSIST, m.entity);
		for (Managed m : updates) m.type.fire(Event.POST_UPDATE, m.entity);
		for (Managed m : deletes) m.type.fire(Event.POST_REMOVE, m.entity);
		links.forEach((m, byRelation) -> byRelation.forEach(m.links()::put));
		values.forEach((m, byRelation) -> byRelation.forEach(m.elements()::put));
	}

	/**
	 * The writes of the collections of values of an entity that changed: the delete of its rows (by the key of the
	 * entity) goes to {@code ops}, the inserts of the values now to {@code added}; all of them deleted when it is removed.
	 */
	private void elementOps(Managed m, List<Op> ops, List<Op> added, Map<Managed, Map<String, List<JsonNode>>> after) {
		for (Relation r : m.type.relations()) {
			Relation.Elements e = r.elements();
			if (e == null) continue;
			if (m.state == State.MANAGED && !m.loaded.contains(r.name())) continue;
			List<JsonNode> now = m.state == State.REMOVED ? List.of() : elementsJson(r, m.entity);
			List<JsonNode> before = m.elements().get(r.name(), List.of());
			boolean same = r.orderColumn() != null ? before.equals(now) : sameValues(before, now);
			if (m.state != State.NEW && same && m.state != State.REMOVED) continue;
			if (m.state != State.NEW) {
				ObjectNode data = Values.object();
				List<String> parts = new ArrayList<>();
				for (int k = 0; k < e.ownerKeys().size(); k++) {
					Object v = context.linkValue(m.entity, e.ownerProperties().get(k), m.type);
					data.set("k" + k, v instanceof JsonNode n ? n : com.fasterxml.jackson.databind.node.NullNode.getInstance());
					parts.add("p." + e.ownerKeys().get(k) + " == k" + k);
				}
				ops.add(new Op(e.entity() + ".delete().filter(p => " + String.join(" && ", parts) + ")", data, Map.of(), null, null));
			}
			for (int position = 0; position < now.size(); position++) {
				JsonNode value = now.get(position);
				ObjectNode data = Values.object();
				if (r.orderColumn() != null) data.put(r.orderColumn(), position);
				Map<String, PersistenceContext.Reference> references = new LinkedHashMap<>();
				for (int k = 0; k < e.ownerKeys().size(); k++) {
					PersistenceContext.set(data, references, e.ownerKeys().get(k), context.linkValue(m.entity, e.ownerProperties().get(k), m.type));
				}
				if (e.property() != null) {
					data.set(e.property(), value);
				} else {
					value.fields().forEachRemaining(f -> {
						if (!f.getValue().isNull()) data.set(f.getKey(), f.getValue());
					});
				}
				added.add(new Op(e.entity() + ".insert()", data, references, null, null));
			}
			if (m.state != State.REMOVED) after.computeIfAbsent(m, x -> new HashMap<>()).put(r.name(), now);
		}
	}

	/** The same values, in any order */
	private static boolean sameValues(List<JsonNode> a, List<JsonNode> b) {
		if (a.size() != b.size()) return false;
		List<String> x = new ArrayList<>(a.stream().map(JsonNode::toString).toList());
		List<String> y = new ArrayList<>(b.stream().map(JsonNode::toString).toList());
		Collections.sort(x);
		Collections.sort(y);
		return x.equals(y);
	}

	/**
	 * The writes of an entity: one; for a {@code JOINED} class, one per entity of its hierarchy (the root first, the
	 * child entities with its key; deleted the other way; updated only those that changed).
	 */
	private List<Op> entityOps(Managed m, String action, Map<Managed, Map<String, Object>> parents) {
		Op whole = entityOp(m, action, parents);
		List<EntityType.Part> parts = m.type.parts();
		if (parts.isEmpty()) return List.of(whole);
		ObjectNode data = (ObjectNode) whole.data();
		List<Op> ops = new ArrayList<>();
		EntityType root = m.type.root();
		boolean update = "update".equals(action);
		ObjectNode rootData = slice(data, root.properties());
		Map<String, PersistenceContext.Reference> rootRefs = new LinkedHashMap<>();
		whole.references().forEach((k, v) -> {
			if (root.properties().contains(k)) rootRefs.put(k, v);
		});
		if (!update || !rootRefs.isEmpty() || !rootData.equals(slice(context.snapshot(m), root.properties()))) {
			ops.add(new Op(root.name() + "." + action + insertArgs(root, action, rootData, rootRefs), rootData, rootRefs, "insert".equals(action) ? m : null,
				null));
		}
		Map<String, Object> keys = new LinkedHashMap<>();
		for (EntityType.Part part : parts) {
			ObjectNode partData = slice(data, part.properties());
			Map<String, PersistenceContext.Reference> refs = new LinkedHashMap<>();
			whole.references().forEach((k, v) -> {
				if (part.properties().contains(k)) refs.put(k, v);
			});
			Map<String, Object> next = new LinkedHashMap<>();
			for (int i = 0; i < part.keys().size(); i++) {
				String parentKey = part.parentKeys().get(i);
				Object value = keys.isEmpty() ? context.linkValue(m.entity, parentKey, m.type) : keys.get(parentKey);
				next.put(part.keys().get(i), value);
				PersistenceContext.set(partData, refs, part.keys().get(i), value);
			}
			keys = next;
			if (update && refs.isEmpty() && partData.equals(slice(context.snapshot(m), part.properties()))) continue;
			ops.add(new Op(part.entity() + "." + action + "()", partData, refs, null, null));
		}
		if ("delete".equals(action)) java.util.Collections.reverse(ops);
		return ops;
	}

	/**
	 * The writes of an entity, checked: each one has to write a row (else another transaction changed or deleted it);
	 * for a versioned entity, the one of the entity with its version (the root of its hierarchy) is filtered by its key
	 * and the version read, and writes the next one ({@code check}: only that, for OPTIMISTIC).
	 */
	private List<Op> checked(Managed m, String action, List<Op> ops) {
		List<Op> out = new ArrayList<>();
		Attribute version = m.type.version();
		EntityType root = m.type.root();
		String rootWrite = root.name() + "." + ("check".equals(action) ? "update" : action) + "()";
		boolean versioned = version != null && context.snapshot(m) != null && context.snapshot(m).hasNonNull(version.name());
		boolean found = false;
		for (Op op : ops) {
			if (versioned && !found && op.query().equals(rootWrite)) {
				found = true;
				out.add(versionedOp(m, action, (ObjectNode) op.data()));
			} else {
				out.add(op.checked(m, op.query(), op.done()));
			}
		}
		if (versioned && !found && !"delete".equals(action)) {
			// a change only in a child entity of JOINED or in a collection, or a check: the version of the root, alone
			ObjectNode keys = Values.object();
			for (Attribute a : m.type.ids()) keys.set(a.name(), a.json(m.entity));
			out.add(0, versionedOp(m, "check".equals(action) ? "check" : "version", keys));
		}
		return out;
	}

	/** The write of a versioned entity: by its key and the version read, with the next one */
	private Op versionedOp(Managed m, String action, ObjectNode data) {
		Attribute version = m.type.version();
		JsonNode read = context.snapshot(m).get(version.name());
		List<String> filter = new ArrayList<>();
		for (Attribute a : m.type.ids()) filter.add("p." + a.name() + " == " + a.name());
		filter.add("p." + version.name() + " == " + READ_VERSION);
		data.set(READ_VERSION, read);
		// update() writes every property of the entity (null when the data doesn't have it): the version alone, by name
		String write = "delete".equals(action) ? "delete()" : "version".equals(action) || "check".equals(action)
			? "update(p => {" + version.name() + ": " + version.name() + "})" : "update()";
		String query = m.type.root().name() + "." + write + ".filter(p => " + String.join(" && ", filter) + ")";
		if ("delete".equals(action)) return new Op(query, data, Map.of(), null, null, m, true);
		// OPTIMISTIC: the version read, written again (the write checks it); else the next one
		Object next = "check".equals(action) ? version.value().fromJson(read) : m.type.nextVersion(version.value().fromJson(read));
		data.set(version.name(), version.value().toJson(next));
		return new Op(query, data, Map.of(), null, r -> version.setValue(m.entity, next), m, true);
	}

	/** A versioned entity whose many-to-many it owns, or whose collections of values, changed */
	private boolean collectionsChanged(Managed m) {
		for (Relation r : m.type.relations()) {
			if (!m.loaded.contains(r.name())) continue;
			if (r.link() != null && r.link().owner()) {
				Map<Object, ObjectNode> before = m.links().get(r.name(), Map.of());
				List<Object> now = r.targets(m.entity);
				if (now.size() != before.size() || !now.stream().allMatch(before::containsKey)) return true;
			} else if (r.elements() != null) {
				List<JsonNode> before = m.elements().get(r.name(), List.of());
				List<JsonNode> now = elementsJson(r, m.entity);
				if (r.orderColumn() != null ? !before.equals(now) : !sameValues(before, now)) return true;
			}
		}
		return false;
	}

	/**
	 * Locks the row of an entity in the interactive transaction of the gateway (P6, with L6 of λORM): opened here in
	 * AUTO; its version checked (another transaction changed it: an optimistic lock error).
	 *
	 * @param entity a managed entity
	 * @param write PESSIMISTIC_WRITE, else PESSIMISTIC_READ
	 * @param increment PESSIMISTIC_FORCE_INCREMENT: its version goes up at the commit
	 * @param timeout ms of jakarta.persistence.lock.timeout: 0 doesn't wait (NOWAIT); null or another, the database's
	 */
	public void lockPessimistic(Object entity, boolean write, boolean increment, Integer timeout) {
		Managed m = managed(entity);
		if (!active) throw new PersistenceError(Kind.TRANSACTION_REQUIRED, "a lock needs a transaction");
		Reference.read(entity);
		String reason = lockless(entity.getClass());
		if (reason != null) throw new PersistenceError(Kind.UNSUPPORTED, reason);
		if (factory.transactions() == SessionFactory.TransactionMode.SCRIPT) {
			throw new PersistenceError(Kind.UNSUPPORTED,
				"pessimistic locks need an interactive transaction of the gateway: lambdaorm.gateway.transactions=auto or interactive (G1)");
		}
		if (m.state == State.NEW) return;
		writable(m, "locked");
		if (tx == null) tx = gateway.begin(scope);
		String wait = timeout != null && timeout == 0 ? ", 'nowait'" : "";
		String query = m.type.name() + ".filter(p => " + keyFilter(m.type) + ").lock('" + (write ? "write" : "read") + "'" + wait + ")";
		log(query, keyData(m.key()));
		JsonNode result = tx.query(query, keyData(m.key()));
		if (result == null || !result.isArray() || result.isEmpty()) {
			throw new PersistenceError(Kind.OPTIMISTIC_LOCK, m.type.name() + " " + m.id() + " was deleted by another transaction").entity(m.entity);
		}
		// its version: the one read, else another transaction changed it
		Attribute version = m.type.version();
		if (version != null && context.snapshot(m) != null && context.snapshot(m).hasNonNull(version.name())
			&& !context.snapshot(m).get(version.name()).equals(result.get(0).get(version.name()))) {
			throw new PersistenceError(Kind.OPTIMISTIC_LOCK, m.type.name() + " " + m.id() + " was changed by another transaction").entity(m.entity);
		}
		if (increment) {
			if (version == null) throw new PersistenceError(Kind.MODEL, m.type.name() + " has no @Version: PESSIMISTIC_FORCE_INCREMENT needs one");
			m.lock = 2;
		}
	}

	/**
	 * Locks an entity in the transaction (only the optimistic modes: the pessimistic ones need the interactive
	 * transactions of the gateway, {@link #lockPessimistic}).
	 *
	 * @param entity a managed entity
	 * @param increment its version goes up at the commit, though it doesn't change (OPTIMISTIC_FORCE_INCREMENT); else
	 *     it is only checked (OPTIMISTIC)
	 */
	public void lock(Object entity, boolean increment) {
		Managed m = managed(entity);
		if (!active) throw new PersistenceError(Kind.TRANSACTION_REQUIRED, "a lock needs a transaction");
		if (m.type.version() == null) throw new PersistenceError(Kind.MODEL, m.type.name() + " has no @Version: it can't be locked optimistically");
		Reference.read(entity);
		if (m.state == State.NEW) return;
		writable(m, "locked");
		m.lock = Math.max(m.lock, increment ? 2 : 1);
	}

	/**
	 * Why the entities of a class can't be locked pessimistically, when the gateway says their source has no locks of
	 * rows (G5).
	 *
	 * @param type an entity class
	 * @return the reason, or null when its source has them or the gateway doesn't say it
	 */
	public String lockless(Class<?> type) {
		io.github.lambdaorm.gateway.jpa.core.domain.EntityType t = type == null ? null : model.get(type);
		io.github.lambdaorm.gateway.jpa.core.domain.SourceCapabilities c = t == null ? null : factory.capabilities(t.name());
		if (c == null || c.locks()) return null;
		return t.name() + " is on " + c.where() + ": it has no pessimistic locks";
	}

	/**
	 * @param entity a managed entity
	 * @return its lock in the transaction: 0 none, 1 OPTIMISTIC, 2 OPTIMISTIC_FORCE_INCREMENT
	 */
	public int lockOf(Object entity) {
		return managed(entity).lock;
	}

	/** The properties of a row that are of an entity */
	private static ObjectNode slice(ObjectNode row, List<String> properties) {
		ObjectNode slice = Values.object();
		if (row == null) return slice;
		row.fields().forEachRemaining(e -> {
			if (properties.contains(e.getKey())) slice.set(e.getKey(), e.getValue());
		});
		return slice;
	}

	/** While the inserts of a commit are written: the keys each entity is inserted without (a cycle) */
	private final Map<Managed, Set<String>> deferredKeys = new IdentityHashMap<>();

	/**
	 * The update of the key of a relation to one deferred (a cycle of keys): by the id of the entity, only that key
	 */
	private Op deferredOp(PersistenceContext.Deferred d) {
		Managed m = d.entity();
		Relation r = d.relation();
		ObjectNode data = Values.object();
		Map<String, PersistenceContext.Reference> references = new LinkedHashMap<>();
		List<String> sets = new ArrayList<>();
		List<String> filter = new ArrayList<>();
		String entity = m.type.name();
		for (int i = 0; i < r.from().size(); i++) {
			String from = r.from().get(i);
			PersistenceContext.set(data, references, from, context.linkValue(d.target().entity, r.to().get(i), d.target().type));
			sets.add(from + ": " + from);
			for (EntityType.Part part : m.type.parts()) {
				if (part.properties().contains(from)) entity = part.entity();
			}
		}
		List<Attribute> ids = m.type.ids();
		for (int k = 0; k < ids.size(); k++) {
			PersistenceContext.set(data, references, "k" + k, context.linkValue(m.entity, ids.get(k).name(), m.type));
			filter.add("p." + ids.get(k).name() + " == k" + k);
		}
		return new Op(entity + ".update(p => {" + String.join(", ", sets) + "}).filter(p => " + String.join(" && ", filter) + ")", data, references,
			null, null);
	}

	private Op entityOp(Managed m, String action, Map<Managed, Map<String, Object>> parents) {
		PersistenceContext.Written w = context.written(m, parents);
		ObjectNode row = w.data();
		// the keys of relations deferred (a cycle): written by an update after the inserts
		Set<String> later = "insert".equals(action) ? deferredKeys.get(m) : null;
		if (later != null) {
			later.forEach(row::remove);
			later.forEach(w.references()::remove);
		}
		// the properties of its secondary tables are written in their entities
		for (EntityType.Secondary secondary : m.type.secondaries()) secondary.properties().forEach(row::remove);
		// those not insertable, left to the source; those not updatable, with the value read
		if ("insert".equals(action)) {
			m.type.notInserted().forEach(row::remove);
			m.type.notInserted().forEach(w.references()::remove);
		} else if ("update".equals(action)) {
			// (from its state, not from its row: λORM leaves the nulls out of a row)
			ObjectNode read = m.type.notUpdated().isEmpty() ? null : context.snapshot(m);
			for (String p : m.type.notUpdated()) {
				w.references().remove(p);
				JsonNode value = read == null ? m.inRow(p) : read.get(p);
				if (value != null) row.set(p, value);
				else row.remove(p);
			}
		}
		if (m.state == State.NEW) {
			List<String> nulls = new ArrayList<>();
			row.fields().forEachRemaining(e -> {
				if (e.getValue().isNull()) nulls.add(e.getKey());
			});
			nulls.forEach(row::remove);
		}
		return new Op(m.type.name() + "." + action + insertArgs(m.type, action, row, w.references()), row, w.references(), m, null);
	}

	/**
	 * The arguments of a write: none, or for the insert of a class that assigns a property autoIncrement in the domain,
	 * the properties it writes ({@code ({id: id, name: name})}): an insert of λORM without them leaves that one out
	 */
	private static String insertArgs(EntityType type, String action, ObjectNode row, Map<String, PersistenceContext.Reference> references) {
		if (!"insert".equals(action) || type.assigned().isEmpty()) return "()";
		Set<String> names = new LinkedHashSet<>();
		row.fieldNames().forEachRemaining(names::add);
		names.addAll(references.keySet());
		return "({" + String.join(", ", names.stream().map(n -> n + ": " + n).toList()) + "})";
	}

	/**
	 * The writes of the secondary tables of an entity ({@code @SecondaryTable}): a row in each one with a value, after
	 * the insert of the entity (with its key); when one changes, its row deleted and inserted again (it may have none);
	 * deleted before the entity. Not checked: a row of none of its values may not be there.
	 */
	private List<Op> secondaryOps(Managed m, String action, Map<Managed, Map<String, Object>> parents) {
		List<Op> ops = new ArrayList<>();
		if (m.type.secondaries().isEmpty()) return ops;
		ObjectNode data = "delete".equals(action) ? Values.object() : context.written(m, parents).data();
		for (EntityType.Secondary secondary : m.type.secondaries()) {
			ObjectNode values = slice(data, secondary.properties());
			if ("update".equals(action) && values.equals(slice(context.snapshot(m), secondary.properties()))) continue;
			if (!"insert".equals(action)) {
				ObjectNode key = Values.object();
				List<String> filter = new ArrayList<>();
				for (int k = 0; k < secondary.keys().size(); k++) {
					Object v = context.linkValue(m.entity, secondary.ownerKeys().get(k), m.type);
					key.set("k" + k, v instanceof JsonNode n ? n : com.fasterxml.jackson.databind.node.NullNode.getInstance());
					filter.add("p." + secondary.keys().get(k) + " == k" + k);
				}
				ops.add(new Op(secondary.entity() + ".delete().filter(p => " + String.join(" && ", filter) + ")", key, Map.of(), null, null));
			}
			if ("delete".equals(action)) continue;
			List<String> nulls = new ArrayList<>();
			values.fields().forEachRemaining(e -> {
				if (e.getValue().isNull()) nulls.add(e.getKey());
			});
			nulls.forEach(values::remove);
			if (values.isEmpty()) continue;
			Map<String, PersistenceContext.Reference> references = new LinkedHashMap<>();
			for (int k = 0; k < secondary.keys().size(); k++) {
				PersistenceContext.set(values, references, secondary.keys().get(k), context.linkValue(m.entity, secondary.ownerKeys().get(k), m.type));
			}
			ops.add(new Op(secondary.entity() + ".insert()", values, references, null, null));
		}
		return ops;
	}

	/**
	 * The writes of the links of the many-to-many an entity owns: the deletes of those taken out (all of them when the
	 * entity is removed) go to {@code ops}, the inserts of the new ones to {@code added}; the links after the commit go
	 * to {@code after}.
	 */
	private void linkOps(Managed m, List<Op> ops, List<Op> added, Map<Managed, Map<String, Map<Object, ObjectNode>>> after) {
		for (Relation r : m.type.relations()) {
			Relation.Link link = r.link();
			if (link == null || !link.owner()) continue;
			if (m.state == State.REMOVED) {
				// every link of the entity, read or not: by the key of the entity
				ObjectNode data = Values.object();
				List<String> parts = new ArrayList<>();
				for (int k = 0; k < link.ownerKeys().size(); k++) {
					data.set("k" + k, m.type.attribute(link.ownerProperties().get(k)) != null
						? m.type.attribute(link.ownerProperties().get(k)).json(m.entity) : m.inRow(link.ownerProperties().get(k)));
					parts.add("p." + link.ownerKeys().get(k) + " == k" + k);
				}
				ops.add(new Op(link.entity() + ".delete().filter(p => " + String.join(" && ", parts) + ")", data, Map.of(), null, null));
				continue;
			}
			if (m.state == State.MANAGED && !m.loaded.contains(r.name())) continue;
			Map<Object, ObjectNode> before = m.links().get(r.name(), Map.of());
			Set<Object> now = Collections.newSetFromMap(new IdentityHashMap<>());
			now.addAll(r.targets(m.entity));
			Map<Object, ObjectNode> kept = new IdentityHashMap<>();
			for (Map.Entry<Object, ObjectNode> e : before.entrySet()) {
				if (now.contains(e.getKey())) {
					kept.put(e.getKey(), e.getValue());
				} else {
					ops.add(new Op(link.entity() + ".delete()", e.getValue().deepCopy(), Map.of(), null, null));
				}
			}
			for (Object target : now) {
				if (before.containsKey(target)) continue;
				if (context.of(target) == null && r.target().keyOf(target) == null) throw new PersistenceError(Kind.STATE, r + " has an entity that is not managed: " + Reference.text(target));
				ObjectNode data = Values.object();
				Map<String, PersistenceContext.Reference> references = new LinkedHashMap<>();
				for (int k = 0; k < link.ownerKeys().size(); k++) {
					PersistenceContext.set(data, references, link.ownerKeys().get(k), context.linkValue(m.entity, link.ownerProperties().get(k), m.type));
				}
				for (int k = 0; k < link.targetKeys().size(); k++) {
					PersistenceContext.set(data, references, link.targetKeys().get(k), context.linkValue(target, link.targetProperties().get(k), r.target()));
				}
				added.add(new Op(link.entity() + ".insert()", data, references, null, row -> {
					if (row != null && row.isObject()) kept.put(target, (ObjectNode) row);
				}));
			}
			after.computeIfAbsent(m, x -> new HashMap<>()).put(r.name(), kept);
		}
	}

	// ---- the rest

	/**
	 * @param entity an entity
	 * @param relation a relation, or null for the entity
	 * @return the entity is managed by this session and the relation was read (or set)
	 */
	public boolean isLoaded(Object entity, String relation) {
		Managed m = context.of(entity);
		if (m == null) return false;
		if (m.reference) return m.type.ids().stream().anyMatch(id -> id.root().field().getName().equals(relation));
		if (relation == null) return true;
		for (Relation r : m.type.relations()) {
			if (r.fieldName().equals(relation) || r.name().equals(relation)) return (m.loaded.contains(r.name()) || r.lazyOne() && r.get(entity) != null) && !r.unread(entity);
		}
		return true;
	}

	/**
	 * @param entity an entity
	 * @return this session manages it
	 */
	public boolean manages(Object entity) {
		return context.of(entity) != null;
	}

	/** @return it is open */
	public boolean isOpen() {
		return open;
	}

	/** Closes it: nothing is managed any more */
	public void close() {
		check();
		open = false;
		// with a transaction active, the context stays managed until it ends (§7.9.1)
		if (active) {
			closing = true;
			return;
		}
		closed();
	}

	private void closed() {
		closing = false;
		context.close();
		factory.closed(this);
	}

	/**
	 * @param entity an entity
	 * @return its id
	 */
	public Object idOf(Object entity) {
		return model.require(entity.getClass()).idOf(entity);
	}
}
