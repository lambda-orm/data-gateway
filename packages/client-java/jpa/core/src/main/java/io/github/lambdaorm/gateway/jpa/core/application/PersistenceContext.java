package io.github.lambdaorm.gateway.jpa.core.application;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.NullNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import io.github.lambdaorm.gateway.jpa.core.domain.Attribute;
import io.github.lambdaorm.gateway.jpa.core.domain.Cascade;
import io.github.lambdaorm.gateway.jpa.core.domain.EntityType;
import io.github.lambdaorm.gateway.jpa.core.domain.Lazy;
import io.github.lambdaorm.gateway.jpa.core.domain.PersistenceError;
import io.github.lambdaorm.gateway.jpa.core.domain.Relation;
import io.github.lambdaorm.gateway.jpa.core.domain.Values;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.IdentityHashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.function.Consumer;

/**
 * The persistence context of a session: a map of identity (a row is one object) and the unit of work. The entities read
 * keep the row they came in and the state written last (the snapshot); the commit compares each one with its snapshot,
 * without bytecode.
 */
final class PersistenceContext {
	enum State {
		/** persisted, not written yet */
		NEW,
		/** read, or written */
		MANAGED,
		/** removed, not deleted yet */
		REMOVED
	}

	/** An entity of the context */
	static final class Managed {
		final EntityType type;
		final Object entity;
		State state;
		/** the row it was read in (its properties), or the one written last; null for a new one */
		private ObjectNode row;
		/** the row has only its properties; else those of its relations too, as it was read */
		private boolean own = true;
		/** the state written last: what the commit compares with; of an entity read, made when it is needed */
		private ObjectNode snapshot;
		/** of an entity read: the values its fields had (as JSON those that can change inside), and the entities of its relations to one */
		private Object[] values;
		private Object[] targets;
		/** the relations read (or set by the application): the others were not, a null is not "none" */
		final Names<Void> loaded = new Names<>();
		/** the entities of each collection read or written last: the orphans are those missing */
		final Names<List<Object>> children = new Names<>();
		/** the links of each many-to-many read or written last: the row of its entity of links, by the entity of the other side; null: none */
		private Names<Map<Object, ObjectNode>> links;
		/** the values of each collection of values read or written last, as JSON; null: none */
		private Names<List<JsonNode>> elements;
		/** a lock of the transaction on it: 0 none, 1 its version checked at the commit (OPTIMISTIC), 2 also increased (OPTIMISTIC_FORCE_INCREMENT) */
		int lock;
		/** read by a query of only reading: neither its row nor its snapshot are kept, and nothing of it is written */
		boolean readOnly;
		/** known only by its id (getReference), not read: of only reading too until it is */
		boolean reference;

		Managed(EntityType type, Object entity, State state) {
			this.type = type;
			this.entity = entity;
			this.state = state;
		}

		/** @return its links */
		Names<Map<Object, ObjectNode>> links() {
			if (links == null) links = new Names<>();
			return links;
		}

		/** @return its collections of values */
		Names<List<JsonNode>> elements() {
			if (elements == null) elements = new Names<>();
			return elements;
		}

		/** @return it has a row */
		boolean stored() {
			return row != null;
		}

		/** @return the row it was read in, or the one written last: only its properties; null for a new one */
		ObjectNode row() {
			if (!own) {
				row = ownProperties(type, row);
				own = true;
			}
			return row;
		}

		/** @return a property of its row, or null */
		JsonNode inRow(String property) {
			return row == null ? null : row.get(property);
		}

		void read(ObjectNode row) {
			this.row = row;
			this.own = row == null;
		}

		/** @return its key, or null when its id is not there yet */
		ArrayNode key() {
			return type.keyOf(entity);
		}

		Object id() {
			return type.idOf(entity);
		}
	}

	/** A property that takes the id the insert of another entity generates: {@code property = r<i>.<id>} */
	record Reference(Managed entity, String property) {
	}

	/** What to write of an entity: its data, and the properties that take the id an insert before generates */
	record Written(ObjectNode data, Map<String, Reference> references) {
	}

	private final Map<Object, Managed> byEntity = new IdentityHashMap<>();
	/** how many of {@link #order} are in {@link #byEntity}: those read enter it when an entity is asked for, and many times none is */
	private int indexed;
	/** by the root of its hierarchy, and what it is known by: its key (the values of its primary key, as JSON), or its value when it is one */
	private final Map<EntityType, Map<JsonNode, Managed>> byKey = new IdentityHashMap<>();
	/** in the order they entered: the inserts keep the order of persist */
	private final List<Managed> order = new ArrayList<>();

	Managed of(Object entity) {
		if (entity == null) return null;
		index();
		return byEntity.get(entity);
	}

	private void index() {
		for (; indexed < order.size(); indexed++) {
			Managed m = order.get(indexed);
			byEntity.put(m.entity, m);
		}
	}

	private Map<JsonNode, Managed> known(EntityType type) {
		return byKey.computeIfAbsent(type.root(), k -> new HashMap<>());
	}

	/** A key of one value is known by it */
	private static JsonNode known(JsonNode key) {
		return key instanceof ArrayNode list && list.size() == 1 ? list.get(0) : key;
	}

	/** The entity of a key in the hierarchy of a type (known by its root); null when it is not there or not of the type */
	Managed find(EntityType type, JsonNode key) {
		Managed m = key == null ? null : known(type).get(known(key));
		return m == null || type.type().isInstance(m.entity) ? m : null;
	}

	Managed add(EntityType type, Object entity, State state) {
		Managed m = new Managed(type, entity, state);
		order.add(m);
		key(m);
		return m;
	}

	/** One read, by the key of its row */
	Managed add(EntityType type, Object entity, JsonNode key) {
		Managed m = new Managed(type, entity, State.MANAGED);
		order.add(m);
		known(type).put(known(key), m);
		return m;
	}

	private void key(Managed m) {
		ArrayNode key = m.key();
		if (key != null) known(m.type).put(known(key), m);
	}

	/**
	 * the entities that were managed (read or written) and are not any more: detached; by identity (an entity's
	 * equals and hashCode are its own, they may fail on its fields) and weakly, as JPA forgets them
	 */
	private final Set<Identity> detached = new HashSet<>();
	private final java.lang.ref.ReferenceQueue<Object> gone = new java.lang.ref.ReferenceQueue<>();

	/** a weak reference compared by the identity of what it refers to */
	private static final class Identity extends java.lang.ref.WeakReference<Object> {
		private final int hash;

		Identity(Object entity, java.lang.ref.ReferenceQueue<Object> queue) {
			super(entity, queue);
			this.hash = System.identityHashCode(entity);
		}

		@Override
		public int hashCode() {
			return hash;
		}

		@Override
		public boolean equals(Object other) {
			if (this == other) return true;
			return other instanceof Identity i && hash == i.hash && get() != null && get() == i.get();
		}
	}

	private synchronized void detach(Object entity) {
		for (java.lang.ref.Reference<?> r; (r = gone.poll()) != null;) detached.remove(r);
		detached.add(new Identity(entity, gone));
	}

	/** @return whether an entity not managed was managed once (detached), not a new one */
	synchronized boolean detached(Object entity) {
		return detached.contains(new Identity(entity, null));
	}

	void evict(Managed m) {
		if (m.state != State.NEW) detach(m.entity);
		index();
		byEntity.remove(m.entity);
		if (order.remove(m)) indexed--;
		ArrayNode key = m.key();
		if (key != null) known(m.type).remove(known(key), m);
	}

	void clear() {
		for (Managed m : order) if (m.state != State.NEW) detach(m.entity);
		close();
	}

	/** Nothing is in it any more, and nobody will ask which entities were: they are not kept as detached */
	void close() {
		byEntity.clear();
		indexed = 0;
		byKey.clear();
		order.clear();
	}

	List<Managed> all() {
		return new ArrayList<>(order);
	}

	// ---- the relations not read

	/**
	 * @param m an entity
	 * @param r a relation of it
	 * @return it was not read: a collection to read the first time it is used, or a relation to one that waits (its null is
	 *     not "none")
	 */
	boolean unread(Managed m, Relation r) {
		// (one known by its id: it is read whole, not a relation of it)
		if (m.reference) return false;
		return r.unread(m.entity) || r.lazyOne() && m.state != State.NEW && !m.loaded.contains(r.name()) && r.get(m.entity) == null;
	}

	/** The entity of a relation to one, by the key in the row of its owner, when it is in the context; else null */
	Managed byRow(Managed m, Relation r) {
		if (!m.stored() || r.mappedOne()) return null;
		if (r.from().size() == 1 && r.target().ids().size() == 1 && r.to().get(0).equals(r.target().ids().get(0).name())) {
			JsonNode v = m.inRow(r.from().get(0));
			return v == null || v.isNull() ? null : find(r.target(), r.target().keyPart(v, 0));
		}
		ArrayNode key = com.fasterxml.jackson.databind.node.JsonNodeFactory.instance.arrayNode();
		for (Attribute id : r.target().ids()) {
			int i = r.to().indexOf(id.name());
			JsonNode v = i < 0 ? null : m.inRow(r.from().get(i));
			if (v == null || v.isNull()) return null;
			key.add(id.value().toJson(id.value().fromJson(v)));
		}
		return find(r.target(), key);
	}

	/** The key of a relation to one in the row of its owner is null: there is nothing to read */
	static boolean none(Managed m, Relation r) {
		if (!m.stored() || r.mappedOne()) return false;
		for (String from : r.from()) {
			JsonNode v = m.inRow(from);
			if (v != null && v.isNull()) return true;
		}
		return false;
	}

	// ---- the state of an entity: what is written

	/**
	 * The value of a property of an entity: its field, or the row it was read in; a reference when it is the id the
	 * source generates for it, not there yet
	 */
	private Object valueOf(Object entity, String property, EntityType of) {
		Managed m = of(entity);
		if (m == null) {
			// a detached entity (one with its id, not in this context): its fields
			Attribute a = of.attribute(property);
			return a == null ? NullNode.getInstance() : a.json(entity);
		}
		EntityType type = m.type;
		Attribute a = type.attribute(property);
		if (a != null) {
			Object value = a.get(entity);
			if (type.generated(a) && type.unset(a, value) && m.state == State.NEW) return new Reference(m, property);
			return a.json(entity);
		}
		if (m.readOnly && !m.stored()) {
			throw new PersistenceError(PersistenceError.Kind.STATE, type.name() + "." + property + " is needed for a write, and " + type.name()
				+ " was read with readOnly, without it: refresh the entity first");
		}
		JsonNode fromRow = m.inRow(property);
		return fromRow == null ? NullNode.getInstance() : fromRow;
	}

	/**
	 * The state of an entity: the properties of its row, its fields, the keys of the entities of its relations to one, and
	 * the keys of the parents whose collections it is in.
	 */
	Written written(Managed m, Map<Managed, Map<String, Object>> parents) {
		// the parts of the id its relations give (@MapsId), now that their entities have theirs
		if (m.state == State.NEW) m.type.mapIds(m.entity);
		return written(m, parents, false);
	}

	/** @param asRead with the values its fields had when it was read, not those they have now */
	private Written written(Managed m, Map<Managed, Map<String, Object>> parents, boolean asRead) {
		ObjectNode data = m.stored() ? m.row().deepCopy() : Values.object();
		Map<String, Reference> references = new LinkedHashMap<>();
		// a column mapped twice: the value is the one of the field that isn't read only
		boolean insert = m.state == State.NEW;
		int at = 0;
		for (Attribute a : m.type.attributes()) {
			Object had = asRead ? m.values[at++] : null;
			if (m.type.yields(a.name(), a.name(), insert)) continue;
			// the same value: the one of the row, not another copy of it
			JsonNode value = !asRead ? a.json(m.entity) : had instanceof JsonNode json ? json : a.value().toJson(had);
			if (value == null || !value.equals(data.get(a.name()))) data.set(a.name(), value);
		}
		at = 0;
		for (Relation r : m.type.relations()) {
			Object had = asRead ? m.targets[at++] : null;
			if (r.many() || r.mappedOne()) continue;
			Object target = asRead ? (had == NONE ? null : had) : r.get(m.entity);
			boolean loaded = asRead ? had != null : m.loaded.contains(r.name());
			for (int i = 0; i < r.from().size(); i++) {
				String from = r.from().get(i);
				if (m.type.yields(r.name(), from, insert)) continue;
				if (target != null) {
					put(data, references, from, valueOf(target, r.to().get(i), r.target()));
				} else if (loaded && (m.type.attribute(from) == null || m.type.yields(from, from, insert))) {
					data.set(from, NullNode.getInstance());
				}
			}
		}
		Map<String, Object> keys = parents.get(m);
		if (keys != null) keys.forEach((property, value) -> put(data, references, property, value));
		// the class, in the discriminator of its hierarchy
		if (m.type.discriminator() != null && m.type.discriminatorValue() != null) data.put(m.type.discriminator(), m.type.discriminatorValue());
		return new Written(data, references);
	}

	private static void put(ObjectNode data, Map<String, Reference> references, String property, Object value) {
		if (value instanceof Reference target) {
			data.remove(property);
			references.put(property, target);
		} else {
			data.set(property, (JsonNode) value);
			references.remove(property);
		}
	}

	/** For each entity in a collection of another one, the keys it takes from its parent */
	Map<Managed, Map<String, Object>> parents() {
		Map<Managed, Map<String, Object>> parents = new IdentityHashMap<>();
		for (Managed p : order) {
			if (p.state == State.REMOVED || p.readOnly) continue;
			for (Relation r : p.type.relations()) {
				if (!r.holdsChildren()) continue;
				int position = 0;
				// a Map by a column of keys of its own (@MapKeyColumn): the key of each child goes to its row
				Map<Object, Object> keysOf = new IdentityHashMap<>();
				// (a Map not read has none: reading it here would read it again, to write before)
				if (r.mapKeyColumn() != null && r.get(p.entity) instanceof Map<?, ?> map && !(map instanceof Lazy l && !l.initialized())) {
					for (Map.Entry<?, ?> entry : map.entrySet()) {
						if (entry.getValue() != null) keysOf.put(entry.getValue(), entry.getKey());
					}
				}
				for (Object child : r.targets(p.entity)) {
					Managed c = of(child);
					if (c == null) continue;
					Map<String, Object> keys = parents.computeIfAbsent(c, k -> new LinkedHashMap<>());
					for (int i = 0; i < r.from().size(); i++) keys.put(r.to().get(i), valueOf(p.entity, r.from().get(i), p.type));
					// its position in the list (@OrderColumn)
					if (r.orderColumn() != null) keys.put(r.orderColumn(), com.fasterxml.jackson.databind.node.IntNode.valueOf(position));
					if (r.writesMapKey(c.state == State.NEW)) keys.put(r.mapKeyColumn(), Values.toJson(keysOf.get(child), false));
					position++;
				}
			}
		}
		return parents;
	}

	/**
	 * The value of a property of an entity for the row of a link: its field, or a reference to the id its insert
	 * generates.
	 */
	Object linkValue(Object entity, String property, EntityType type) {
		return valueOf(entity, property, type);
	}

	/**
	 * Puts a value in the data of a write: the value, or a reference to an id generated before.
	 *
	 * @param data the data
	 * @param references its references
	 * @param property the property
	 * @param value a JSON value or a reference
	 */
	static void set(ObjectNode data, Map<String, Reference> references, String property, Object value) {
		put(data, references, property, value);
	}

	/** a relation to one that was read, and has none */
	private static final Object NONE = new Object();

	/**
	 * After a read: what its fields and its relations to one have is kept as it is, and the snapshot made of it when it
	 * is needed (most of the entities read are never written). Its key is already known.
	 */
	void settleRead(Managed m) {
		if (incomplete(m)) {
			settle(m, Map.of());
			return;
		}
		m.state = State.MANAGED;
		record(m);
	}

	/** The key of a relation is in a field too, and the row didn't have it: the entity of the relation gives it */
	private static boolean incomplete(Managed m) {
		for (Relation r : m.type.relations()) {
			if (r.many() || r.mappedOne()) continue;
			for (String from : r.from()) {
				JsonNode v = m.inRow(from);
				if ((v == null || v.isNull()) && r.get(m.entity) != null) return true;
			}
		}
		return false;
	}

	/** The state of an entity now is the one the commit compares with */
	private void record(Managed m) {
		List<Attribute> attributes = m.type.attributes();
		Object[] values = new Object[attributes.size()];
		for (int i = 0; i < values.length; i++) {
			Attribute a = attributes.get(i);
			values[i] = a.value().immutable() ? a.get(m.entity) : a.json(m.entity);
		}
		List<Relation> relations = m.type.relations();
		Object[] targets = new Object[relations.size()];
		for (int i = 0; i < targets.length; i++) {
			Relation r = relations.get(i);
			if (r.many() || r.mappedOne()) continue;
			Object target = r.get(m.entity);
			targets[i] = target == null && m.loaded.contains(r.name()) ? NONE : target;
		}
		m.values = values;
		m.targets = targets;
		m.snapshot = null;
	}

	/** Its state now, with a relation the read gave after it */
	void recordAgain(Managed m) {
		if (m.values != null || m.snapshot != null) record(m);
	}

	/** @return the state written last, or the one it was read with: what the commit compares with; null when it has none */
	ObjectNode snapshot(Managed m) {
		if (m.snapshot == null && m.values != null) {
			m.snapshot = written(m, Map.of(), true).data();
			m.values = null;
			m.targets = null;
		}
		return m.snapshot;
	}

	private static void snapshot(Managed m, ObjectNode data) {
		m.snapshot = data;
		m.values = null;
		m.targets = null;
	}

	/** After a write or a read: the snapshot is the state now, the keys taken from relations are in their fields */
	void settle(Managed m, Map<Managed, Map<String, Object>> parents) {
		Written w = written(m, parents);
		for (Attribute a : m.type.attributes()) {
			JsonNode value = w.data().get(a.name());
			if (a.get(m.entity) == null && value != null && !value.isNull()) a.set(m.entity, value);
		}
		// neither of them is changed once here: one object when they have the same
		m.row = ownProperties(m.type, w.data());
		m.own = true;
		snapshot(m, w.data());
		for (Relation r : m.type.relations()) {
			if (m.state == State.NEW || r.lazyOne() && r.get(m.entity) != null) m.loaded.add(r.name());
			if (r.many() && r.link() == null && r.ofEntities() && m.loaded.contains(r.name())) m.children.put(r.name(), r.targets(m.entity));
		}
		m.state = State.MANAGED;
		key(m);
	}

	/** After a read of only reading: known by its key, without a snapshot (its row goes when the result has used it) */
	void settleReadOnly(Managed m) {
		for (Relation r : m.type.relations()) {
			if (r.lazyOne() && r.get(m.entity) != null) m.loaded.add(r.name());
		}
		m.readOnly = true;
		key(m);
	}

	/** An entity of only reading that is written now (removed): its state is the one of its fields */
	void writable(Managed m) {
		if (!m.readOnly) return;
		m.readOnly = false;
		snapshot(m, written(m, Map.of()).data());
	}

	/** The properties of an entity in a row: the same row when it has nothing else */
	static ObjectNode ownProperties(EntityType type, ObjectNode row) {
		boolean all = true;
		for (java.util.Iterator<String> names = row.fieldNames(); all && names.hasNext();) all = type.properties().contains(names.next());
		if (all) return row;
		ObjectNode own = Values.object();
		row.fields().forEachRemaining(e -> {
			if (type.properties().contains(e.getKey())) own.set(e.getKey(), e.getValue());
		});
		return own;
	}

	boolean changed(Managed m, Map<Managed, Map<String, Object>> parents) {
		if (m.readOnly) return false;
		Written w = written(m, parents);
		return !w.references().isEmpty() || !Objects.equals(w.data(), snapshot(m));
	}

	// ---- the unit of work

	/**
	 * The new entities the relations of the context reach by a cascade of PERSIST; another one is an error.
	 *
	 * @param persist persists an entity
	 * @param stored whether the row of an entity with its id, never managed by this context, is in the database (a
	 *     detached one, not a new one with an id assigned by the application)
	 */
	void cascadePersist(Consumer<Object> persist, java.util.function.BiPredicate<EntityType, JsonNode> stored) {
		for (int i = 0; i < order.size(); i++) {
			Managed m = order.get(i);
			if (m.state == State.REMOVED || m.readOnly) continue;
			for (Relation r : m.type.relations()) {
				if (!r.ofEntities()) continue;
				for (Object target : r.targets(m.entity)) {
					if (of(target) != null) continue;
					// a detached entity (it has its id) without a cascade: the relation keeps its key, as JPA says for the
					// side that owns it (Hibernate does the same)
					if (!r.cascades(Cascade.PERSIST)) {
						EntityType t = r.target();
						JsonNode key = t.keyOf(target);
						if (key != null && (detached(target) || stored.test(t, key))) continue;
					}
					if (!r.cascades(Cascade.PERSIST)) {
						throw new PersistenceError(PersistenceError.Kind.STATE,
							r + " has an entity that is not managed (persist it, or cascade PERSIST): " + io.github.lambdaorm.gateway.jpa.core.domain.Reference.text(target));
					}
					persist.accept(target);
				}
			}
		}
	}

	/** The entities taken out of the collections with orphanRemoval */
	List<Managed> orphans() {
		List<Managed> orphans = new ArrayList<>();
		for (Managed m : order) {
			if (m.state != State.MANAGED || m.readOnly) continue;
			for (Relation r : m.type.relations()) {
				if (!r.many() || !r.orphanRemoval() || r.link() != null || !r.ofEntities()) continue;
				List<Object> before = m.children.get(r.name());
				if (before == null) continue;
				Set<Object> now = Collections.newSetFromMap(new IdentityHashMap<>());
				now.addAll(r.targets(m.entity));
				for (Object child : before) {
					Managed c = of(child);
					if (!now.contains(child) && c != null && c.state != State.REMOVED) orphans.add(c);
				}
			}
		}
		return orphans;
	}

	/**
	 * A relation to one an entity is inserted without, to break a cycle of keys between new entities (A keeps the key
	 * of B, B the one of A): its key is written by an update after the inserts, as JPA providers do.
	 *
	 * @param entity the entity
	 * @param relation its relation to one
	 * @param target the entity of the relation
	 */
	record Deferred(Managed entity, Relation relation, Managed target) {
	}

	/**
	 * The entities in the order they can be written: one that keeps the key of another (a relation to one, or a
	 * collection of the other) after it. Reversed, the order to delete them. A cycle is an error.
	 */
	List<Managed> sorted(Collection<Managed> entities) {
		return sorted(entities, null);
	}

	/**
	 * The entities in the order they can be written; a cycle is broken at a relation to one whose key is not the id of
	 * its entity, which is then deferred.
	 *
	 * @param entities the entities
	 * @param deferred where the relations deferred go; null: a cycle is an error
	 * @return them in order
	 */
	List<Managed> sorted(Collection<Managed> entities, List<Deferred> deferred) {
		Set<Managed> set = Collections.newSetFromMap(new IdentityHashMap<>());
		set.addAll(entities);
		// for each entity, those it is written after, and the relations to one that say so (null: a collection)
		Map<Managed, Map<Managed, List<Relation>>> before = new IdentityHashMap<>();
		for (Managed m : entities) {
			Map<Managed, List<Relation>> deps = new IdentityHashMap<>();
			for (Relation r : m.type.relations()) {
				if (r.many() || r.mappedOne()) continue;
				// one not read: its key is in the row, and the entity may be here too
				Managed t = unread(m, r) ? byRow(m, r) : of(r.get(m.entity));
				if (t != null && t != m && set.contains(t)) deps.computeIfAbsent(t, k -> new ArrayList<>()).add(r);
			}
			before.put(m, deps);
		}
		for (Managed p : entities) {
			for (Relation r : p.type.relations()) {
				if (!r.holdsChildren()) continue;
				for (Object child : r.targets(p.entity)) {
					Managed c = of(child);
					if (c != null && c != p && set.contains(c)) before.get(c).computeIfAbsent(p, k -> new ArrayList<>()).add(null);
				}
			}
		}
		while (true) {
			List<Managed> sorted = new ArrayList<>();
			Set<Managed> done = Collections.newSetFromMap(new IdentityHashMap<>());
			List<Managed> path = new ArrayList<>();
			try {
				for (Managed m : entities) visit(m, before, done, path, sorted);
				return grouped(sorted, before);
			} catch (Cycle cycle) {
				if (deferred == null || !breakCycle(cycle.path, before, deferred)) {
					throw new PersistenceError(PersistenceError.Kind.STATE, "the entities " + cycle.path.get(0).type
						+ " reference each other in a cycle: they can't be written in one order");
				}
			}
		}
	}

	/**
	 * The same order, with the entities of a class together as far as their dependencies let (as Hibernate's
	 * {@code order_inserts}): the writes in a row of a class go in one statement of the script (a bulkInsert, a delete by
	 * their keys), not one per entity. Each entity still goes after those it depends on: among the ready ones, the next
	 * is of the class of the last one while there is one, else the first ready one in the given order.
	 *
	 * @param sorted the entities in an order they can be written
	 * @param before for each entity, those it is written after
	 * @return them grouped by class
	 */
	static List<Managed> grouped(List<Managed> sorted, Map<Managed, Map<Managed, List<Relation>>> before) {
		if (sorted.size() < 3) return sorted;
		Map<Managed, Integer> rank = new IdentityHashMap<>();
		Map<Managed, Integer> pending = new IdentityHashMap<>();
		Map<Managed, List<Managed>> after = new IdentityHashMap<>();
		for (int i = 0; i < sorted.size(); i++) {
			Managed m = sorted.get(i);
			rank.put(m, i);
			Map<Managed, List<Relation>> deps = before.get(m);
			pending.put(m, deps == null ? 0 : deps.size());
			if (deps != null) for (Managed d : deps.keySet()) after.computeIfAbsent(d, k -> new ArrayList<>()).add(m);
		}
		Map<Object, java.util.ArrayDeque<Managed>> ready = new java.util.LinkedHashMap<>();
		for (Managed m : sorted) if (pending.get(m) == 0) ready.computeIfAbsent(m.type, k -> new java.util.ArrayDeque<>()).add(m);
		List<Managed> out = new ArrayList<>(sorted.size());
		Object type = null;
		while (out.size() < sorted.size()) {
			java.util.ArrayDeque<Managed> queue = type == null ? null : ready.get(type);
			if (queue == null || queue.isEmpty()) {
				queue = null;
				for (Map.Entry<Object, java.util.ArrayDeque<Managed>> e : ready.entrySet()) {
					if (e.getValue().isEmpty()) continue;
					if (queue == null || rank.get(e.getValue().peek()) < rank.get(queue.peek())) {
						queue = e.getValue();
						type = e.getKey();
					}
				}
				// a dependency outside the given entities: the given order as it was
				if (queue == null) return sorted;
			}
			Managed m = queue.poll();
			out.add(m);
			for (Managed a : after.getOrDefault(m, List.of())) {
				if (pending.merge(a, -1, Integer::sum) == 0) ready.computeIfAbsent(a.type, k -> new java.util.ArrayDeque<>()).add(a);
			}
		}
		return out;
	}

	/** Breaks a cycle at a relation to one (A after B because A keeps the key of B) whose key is not the id of A */
	private static boolean breakCycle(List<Managed> cycle, Map<Managed, Map<Managed, List<Relation>>> before, List<Deferred> deferred) {
		for (int i = 0; i < cycle.size(); i++) {
			Managed a = cycle.get(i);
			Managed b = cycle.get((i + 1) % cycle.size());
			List<Relation> relations = before.get(a).get(b);
			if (relations == null || relations.contains(null)) continue;
			boolean ofId = false;
			for (Relation r : relations) {
				for (Attribute id : a.type.ids()) ofId |= r.from().contains(id.name());
			}
			if (ofId) continue;
			before.get(a).remove(b);
			for (Relation r : relations) deferred.add(new Deferred(a, r, b));
			return true;
		}
		return false;
	}

	/** A cycle found: the entities on the way, each one written after the next (and the last after the first) */
	private static final class Cycle extends RuntimeException {
		private static final long serialVersionUID = 1L;
		final transient List<Managed> path;

		Cycle(List<Managed> path) {
			super(null, null, false, false);
			this.path = path;
		}
	}

	private static void visit(Managed m, Map<Managed, Map<Managed, List<Relation>>> before, Set<Managed> done, List<Managed> path,
		List<Managed> sorted) {
		if (done.contains(m)) return;
		int at = path.indexOf(m);
		if (at >= 0) throw new Cycle(new ArrayList<>(path.subList(at, path.size())));
		path.add(m);
		for (Managed d : before.get(m).keySet()) visit(d, before, done, path, sorted);
		path.remove(path.size() - 1);
		done.add(m);
		sorted.add(m);
	}
}
