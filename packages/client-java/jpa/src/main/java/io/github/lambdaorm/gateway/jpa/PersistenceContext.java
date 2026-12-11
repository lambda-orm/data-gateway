package io.github.lambdaorm.gateway.jpa;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.NullNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import jakarta.persistence.CascadeType;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.HashSet;
import java.util.IdentityHashMap;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;

/**
 * The persistence context of an EntityManager: a map of identity (a row is one object) and the unit of work. The
 * entities read keep the row they came in and the state written last (the snapshot); a flush compares each one with its
 * snapshot, without bytecode.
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
		final EntityInfo info;
		final Object entity;
		State state;
		/** the row it was read in (its properties), or the one written last; null for a new one */
		ObjectNode row;
		/** the state written last: what a flush compares with */
		ObjectNode snapshot;
		/** the relations read (or set by the application): the others were not, a null is not "none" */
		final Set<String> loaded = new HashSet<>();
		/** the entities of each collection read or written last: the orphans are those missing */
		final Map<String, List<Object>> children = new HashMap<>();

		Managed(EntityInfo info, Object entity, State state) {
			this.info = info;
			this.entity = entity;
			this.state = state;
		}

		Object id() {
			return info.idOf(entity);
		}
	}

	record Key(EntityInfo info, Object id) {
	}

	/** What to write in a property: a value, or the id the source generates for an entity inserted before (a reference) */
	record Written(ObjectNode data, Map<String, Managed> references) {
	}

	private final Map<Object, Managed> byEntity = new IdentityHashMap<>();
	private final Map<Key, Managed> byKey = new HashMap<>();
	/** in the order they entered: the inserts keep the order of persist */
	private final List<Managed> order = new ArrayList<>();

	Managed of(Object entity) {
		return entity == null ? null : byEntity.get(entity);
	}

	Managed find(EntityInfo info, Object id) {
		return id == null ? null : byKey.get(new Key(info, id));
	}

	Managed add(EntityInfo info, Object entity, State state) {
		Managed m = new Managed(info, entity, state);
		byEntity.put(entity, m);
		order.add(m);
		key(m);
		return m;
	}

	void key(Managed m) {
		Object id = m.id();
		if (id != null) byKey.put(new Key(m.info, id), m);
	}

	void evict(Managed m) {
		byEntity.remove(m.entity);
		order.remove(m);
		Object id = m.id();
		if (id != null) byKey.remove(new Key(m.info, id), m);
	}

	void clear() {
		byEntity.clear();
		byKey.clear();
		order.clear();
	}

	List<Managed> all() {
		return new ArrayList<>(order);
	}

	boolean isEmpty() {
		return order.isEmpty();
	}

	// ---- the state of an entity: what is written

	/** The value of a property of an entity: its field, or the row it was read in; a reference when it is an id to generate */
	Object valueOf(Object entity, String property) {
		Managed m = of(entity);
		EntityInfo info = m.info;
		EntityInfo.Attribute a = info.attribute(property);
		if (a != null) {
			Object value = a.get(entity);
			if (value == null && info.identity && a.field() == info.id.field() && m.state == State.NEW) return m;
			return Values.toJson(value, a.field());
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
		Map<String, Managed> references = new LinkedHashMap<>();
		for (EntityInfo.Attribute a : m.info.attributes) {
			data.set(a.name(), Values.toJson(a.get(m.entity), a.field()));
		}
		for (RelationInfo r : m.info.relations) {
			if (r.many) continue;
			Object target = r.get(m.entity);
			if (target != null) {
				put(data, references, r.from, valueOf(target, r.to));
			} else if (m.loaded.contains(r.name) && m.info.attribute(r.from) == null) {
				data.set(r.from, NullNode.getInstance());
			}
		}
		Map<String, Object> keys = parents.get(m);
		if (keys != null) keys.forEach((property, value) -> put(data, references, property, value));
		return new Written(data, references);
	}

	private static void put(ObjectNode data, Map<String, Managed> references, String property, Object value) {
		if (value instanceof Managed target) {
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
			for (RelationInfo r : p.info.relations) {
				if (!r.many) continue;
				for (Object child : r.targets(p.entity)) {
					Managed c = of(child);
					if (c != null) parents.computeIfAbsent(c, k -> new LinkedHashMap<>()).put(r.to, valueOf(p.entity, r.from));
				}
			}
		}
		return parents;
	}

	/** After a write or a read: the snapshot is the state now, its relations are loaded */
	void settle(Managed m, Map<Managed, Map<String, Object>> parents) {
		Written w = written(m, parents);
		// a field of a key that was taken from a relation (the orderId of a detail): the value written
		for (EntityInfo.Attribute a : m.info.attributes) {
			JsonNode value = w.data().get(a.name());
			if (a.get(m.entity) == null && value != null && !value.isNull()) {
				Values.set(a.field(), m.entity, Values.fromJson(value, a.field().getType()));
			}
		}
		m.row = w.data().deepCopy();
		for (String property : new ArrayList<>(iterable(m.row.fieldNames()))) {
			if (!m.info.properties.contains(property)) m.row.remove(property);
		}
		m.snapshot = w.data();
		for (RelationInfo r : m.info.relations) {
			if (m.state == State.NEW) m.loaded.add(r.name);
			if (r.many && m.loaded.contains(r.name)) m.children.put(r.name, r.targets(m.entity));
		}
		m.state = State.MANAGED;
		key(m);
	}

	private static <T> List<T> iterable(Iterator<T> it) {
		List<T> list = new ArrayList<>();
		it.forEachRemaining(list::add);
		return list;
	}

	// ---- the unit of work

	/** The new entities the relations of the context reach by a cascade of PERSIST; another one is an error */
	void cascadePersist(java.util.function.Consumer<Object> persist) {
		for (int i = 0; i < order.size(); i++) {
			Managed m = order.get(i);
			if (m.state == State.REMOVED) continue;
			for (RelationInfo r : m.info.relations) {
				for (Object target : r.targets(m.entity)) {
					Managed t = of(target);
					if (t != null) continue;
					if (!r.cascades(CascadeType.PERSIST)) {
						throw new IllegalStateException(r + " has an entity that is not managed (persist it, or cascade = PERSIST): " + target);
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
			for (RelationInfo r : m.info.relations) {
				if (!r.many || !r.orphanRemoval) continue;
				List<Object> before = m.children.get(r.name);
				if (before == null) continue;
				Set<Object> now = java.util.Collections.newSetFromMap(new IdentityHashMap<>());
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
		Set<Managed> set = java.util.Collections.newSetFromMap(new IdentityHashMap<>());
		set.addAll(entities);
		Map<Managed, Set<Managed>> before = new IdentityHashMap<>();
		for (Managed m : entities) {
			Set<Managed> deps = java.util.Collections.newSetFromMap(new IdentityHashMap<>());
			for (RelationInfo r : m.info.relations) {
				if (r.many) continue;
				Managed t = of(r.get(m.entity));
				if (t != null && t != m && set.contains(t)) deps.add(t);
			}
			before.put(m, deps);
		}
		for (Managed p : entities) {
			for (RelationInfo r : p.info.relations) {
				if (!r.many) continue;
				for (Object child : r.targets(p.entity)) {
					Managed c = of(child);
					if (c != null && c != p && set.contains(c)) before.get(c).add(p);
				}
			}
		}
		List<Managed> sorted = new ArrayList<>();
		Set<Managed> done = java.util.Collections.newSetFromMap(new IdentityHashMap<>());
		Set<Managed> visiting = java.util.Collections.newSetFromMap(new IdentityHashMap<>());
		for (Managed m : entities) visit(m, before, done, visiting, sorted);
		return sorted;
	}

	private static void visit(Managed m, Map<Managed, Set<Managed>> before, Set<Managed> done, Set<Managed> visiting, List<Managed> sorted) {
		if (done.contains(m)) return;
		if (!visiting.add(m)) {
			throw new IllegalStateException("the entities " + m.info + " reference each other in a cycle: they can't be written in one order");
		}
		for (Managed d : before.get(m)) visit(d, before, done, visiting, sorted);
		visiting.remove(m);
		done.add(m);
		sorted.add(m);
	}

	static boolean same(ObjectNode a, ObjectNode b) {
		return Objects.equals(a, b);
	}
}
