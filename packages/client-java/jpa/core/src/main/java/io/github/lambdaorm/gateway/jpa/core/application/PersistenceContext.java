package io.github.lambdaorm.gateway.jpa.core.application;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.NullNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import io.github.lambdaorm.gateway.jpa.core.domain.Attribute;
import io.github.lambdaorm.gateway.jpa.core.domain.Cascade;
import io.github.lambdaorm.gateway.jpa.core.domain.EntityType;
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
		ObjectNode row;
		/** the state written last: what the commit compares with */
		ObjectNode snapshot;
		/** the relations read (or set by the application): the others were not, a null is not "none" */
		final Set<String> loaded = new HashSet<>();
		/** the entities of each collection read or written last: the orphans are those missing */
		final Map<String, List<Object>> children = new HashMap<>();
		/** the links of each many-to-many read or written last: the row of its entity of links, by the entity of the other side */
		final Map<String, Map<Object, ObjectNode>> links = new HashMap<>();
		/** the values of each collection of values read or written last, as JSON */
		final Map<String, List<JsonNode>> elements = new HashMap<>();
		/** a lock of the transaction on it: 0 none, 1 its version checked at the commit (OPTIMISTIC), 2 also increased (OPTIMISTIC_FORCE_INCREMENT) */
		int lock;

		Managed(EntityType type, Object entity, State state) {
			this.type = type;
			this.entity = entity;
			this.state = state;
		}

		/** @return its key, or null when its id is not there yet */
		ArrayNode key() {
			return type.keyOf(entity);
		}

		Object id() {
			return type.idOf(entity);
		}
	}

	/** An entity is known by its type and its key (the values of its primary key, as JSON) */
	record Key(EntityType type, JsonNode key) {
	}

	/** A property that takes the id the insert of another entity generates: {@code property = r<i>.<id>} */
	record Reference(Managed entity, String property) {
	}

	/** What to write of an entity: its data, and the properties that take the id an insert before generates */
	record Written(ObjectNode data, Map<String, Reference> references) {
	}

	private final Map<Object, Managed> byEntity = new IdentityHashMap<>();
	private final Map<Key, Managed> byKey = new HashMap<>();
	/** in the order they entered: the inserts keep the order of persist */
	private final List<Managed> order = new ArrayList<>();

	Managed of(Object entity) {
		return entity == null ? null : byEntity.get(entity);
	}

	/** The entity of a key in the hierarchy of a type (known by its root); null when it is not there or not of the type */
	Managed find(EntityType type, JsonNode key) {
		Managed m = key == null ? null : byKey.get(new Key(type.root(), key));
		return m == null || type.type().isInstance(m.entity) ? m : null;
	}

	Managed add(EntityType type, Object entity, State state) {
		Managed m = new Managed(type, entity, state);
		byEntity.put(entity, m);
		order.add(m);
		key(m);
		return m;
	}

	private void key(Managed m) {
		ArrayNode key = m.key();
		if (key != null) byKey.put(new Key(m.type.root(), key), m);
	}

	void evict(Managed m) {
		byEntity.remove(m.entity);
		order.remove(m);
		ArrayNode key = m.key();
		if (key != null) byKey.remove(new Key(m.type.root(), key), m);
	}

	void clear() {
		byEntity.clear();
		byKey.clear();
		order.clear();
	}

	List<Managed> all() {
		return new ArrayList<>(order);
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
			if (value == null && type.generated(a) && m.state == State.NEW) return new Reference(m, property);
			return a.json(entity);
		}
		JsonNode fromRow = m.row == null ? null : m.row.get(property);
		return fromRow == null ? NullNode.getInstance() : fromRow;
	}

	/**
	 * The state of an entity: the properties of its row, its fields, the keys of the entities of its relations to one, and
	 * the keys of the parents whose collections it is in.
	 */
	Written written(Managed m, Map<Managed, Map<String, Object>> parents) {
		ObjectNode data = m.row == null ? Values.object() : m.row.deepCopy();
		Map<String, Reference> references = new LinkedHashMap<>();
		for (Attribute a : m.type.attributes()) data.set(a.name(), a.json(m.entity));
		for (Relation r : m.type.relations()) {
			if (r.many()) continue;
			Object target = r.get(m.entity);
			for (int i = 0; i < r.from().size(); i++) {
				String from = r.from().get(i);
				if (target != null) {
					put(data, references, from, valueOf(target, r.to().get(i), r.target()));
				} else if (m.loaded.contains(r.name()) && m.type.attribute(from) == null) {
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
			if (p.state == State.REMOVED) continue;
			for (Relation r : p.type.relations()) {
				if (!r.many() || r.link() != null || !r.ofEntities()) continue;
				int position = 0;
				for (Object child : r.targets(p.entity)) {
					Managed c = of(child);
					if (c == null) continue;
					Map<String, Object> keys = parents.computeIfAbsent(c, k -> new LinkedHashMap<>());
					for (int i = 0; i < r.from().size(); i++) keys.put(r.to().get(i), valueOf(p.entity, r.from().get(i), p.type));
					// its position in the list (@OrderColumn)
					if (r.orderColumn() != null) keys.put(r.orderColumn(), com.fasterxml.jackson.databind.node.IntNode.valueOf(position));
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

	/** After a write or a read: the snapshot is the state now, the keys taken from relations are in their fields */
	void settle(Managed m, Map<Managed, Map<String, Object>> parents) {
		Written w = written(m, parents);
		for (Attribute a : m.type.attributes()) {
			JsonNode value = w.data().get(a.name());
			if (a.get(m.entity) == null && value != null && !value.isNull()) a.set(m.entity, value);
		}
		m.row = Values.object();
		w.data().fields().forEachRemaining(e -> {
			if (m.type.properties().contains(e.getKey())) m.row.set(e.getKey(), e.getValue());
		});
		m.snapshot = w.data();
		for (Relation r : m.type.relations()) {
			if (m.state == State.NEW) m.loaded.add(r.name());
			if (r.many() && r.link() == null && r.ofEntities() && m.loaded.contains(r.name())) m.children.put(r.name(), r.targets(m.entity));
		}
		m.state = State.MANAGED;
		key(m);
	}

	boolean changed(Managed m, Map<Managed, Map<String, Object>> parents) {
		Written w = written(m, parents);
		return !w.references().isEmpty() || !Objects.equals(w.data(), m.snapshot);
	}

	// ---- the unit of work

	/** The new entities the relations of the context reach by a cascade of PERSIST; another one is an error */
	void cascadePersist(Consumer<Object> persist) {
		for (int i = 0; i < order.size(); i++) {
			Managed m = order.get(i);
			if (m.state == State.REMOVED) continue;
			for (Relation r : m.type.relations()) {
				if (!r.ofEntities()) continue;
				for (Object target : r.targets(m.entity)) {
					if (of(target) != null) continue;
					// a detached entity (it has its id) without a cascade: the relation keeps its key, as JPA says for the
					// side that owns it (Hibernate does the same)
					if (!r.cascades(Cascade.PERSIST) && r.target().keyOf(target) != null) continue;
					if (!r.cascades(Cascade.PERSIST)) {
						throw new PersistenceError(PersistenceError.Kind.STATE,
							r + " has an entity that is not managed (persist it, or cascade PERSIST): " + target);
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
			if (m.state != State.MANAGED) continue;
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
	 * The entities in the order they can be written: one that keeps the key of another (a relation to one, or a
	 * collection of the other) after it. Reversed, the order to delete them.
	 */
	List<Managed> sorted(Collection<Managed> entities) {
		Set<Managed> set = Collections.newSetFromMap(new IdentityHashMap<>());
		set.addAll(entities);
		Map<Managed, Set<Managed>> before = new IdentityHashMap<>();
		for (Managed m : entities) {
			Set<Managed> deps = Collections.newSetFromMap(new IdentityHashMap<>());
			for (Relation r : m.type.relations()) {
				if (r.many()) continue;
				Managed t = of(r.get(m.entity));
				if (t != null && t != m && set.contains(t)) deps.add(t);
			}
			before.put(m, deps);
		}
		for (Managed p : entities) {
			for (Relation r : p.type.relations()) {
				if (!r.many() || r.link() != null || !r.ofEntities()) continue;
				for (Object child : r.targets(p.entity)) {
					Managed c = of(child);
					if (c != null && c != p && set.contains(c)) before.get(c).add(p);
				}
			}
		}
		List<Managed> sorted = new ArrayList<>();
		Set<Managed> done = Collections.newSetFromMap(new IdentityHashMap<>());
		Set<Managed> visiting = Collections.newSetFromMap(new IdentityHashMap<>());
		for (Managed m : entities) visit(m, before, done, visiting, sorted);
		return sorted;
	}

	private static void visit(Managed m, Map<Managed, Set<Managed>> before, Set<Managed> done, Set<Managed> visiting, List<Managed> sorted) {
		if (done.contains(m)) return;
		if (!visiting.add(m)) {
			throw new PersistenceError(PersistenceError.Kind.STATE, "the entities " + m.type + " reference each other in a cycle: they can't be written in one order");
		}
		for (Managed d : before.get(m)) visit(d, before, done, visiting, sorted);
		visiting.remove(m);
		done.add(m);
		sorted.add(m);
	}
}
