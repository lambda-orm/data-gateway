package io.github.lambdaorm.gateway.jpa.core.domain;

import java.util.ArrayList;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * A relation field of an entity class and the relation of the domain of λORM it is: {@code A[from] == B[to]}, one
 * property each or several (a composite key). One to
 * one entity ({@code @ManyToOne}, {@code @OneToOne}) keeps the key of B in {@code from}; a list ({@code @OneToMany},
 * the {@code manyToOne} of λORM) is the entities of B whose {@code to} is the {@code from} of A.
 */
public final class Relation {
	private final Accessor access;
	private final String name;
	private final boolean many;
	private final Class<?> targetType;
	private EntityType target;
	private Relation inverse;
	private Link link;
	private Elements elements;
	private String orderBy;
	private String orderColumn;
	private List<Sort> sort = List.of();
	private String mapKey;
	/** for a Map by a column of keys of its own ({@code @MapKeyColumn}): the property of the child with its key */
	private String mapKeyColumn;
	/** when that key is written: insert, update; null: both */
	private Set<String> mapKeyWrites;
	private boolean mappedOne;
	/** {@code join: left} in the schema: λORM joins it with LEFT JOIN where a query navigates it */
	private boolean left;
	private Attribute keyAttribute;

	/**
	 * A key of the order of a collection: an attribute of its items (null: the item itself, a basic value), ascending or
	 * descending.
	 *
	 * @param attribute the attribute, or null
	 * @param descending descending
	 */
	public record Sort(Attribute attribute, boolean descending) {
	}
	private final String mappedBy;
	private final String linkEntity;

	/**
	 * How a many-to-many is in the domain: an entity of links E with a relation to each side; A has the list of its
	 * links ({@code A.list}), each link its entity of B ({@code E.to}).
	 *
	 * @param entity the entity of links (E)
	 * @param list the relation of A to its links
	 * @param to the relation of a link to its entity of B
	 * @param ownerKeys the properties of E with the key of A
	 * @param ownerProperties the properties of A they take, in order
	 * @param targetKeys the properties of E with the key of B
	 * @param targetProperties the properties of B they take, in order
	 * @param owner this side writes the links (the other one has mappedBy)
	 */
	public record Link(String entity, String list, String to, List<String> ownerKeys, List<String> ownerProperties, List<String> targetKeys,
		List<String> targetProperties, boolean owner) {
	}
	private final List<String> from;
	private final List<String> to;
	private final boolean eager;
	private boolean lazyOne;
	private final Set<Cascade> cascade;
	private final boolean orphanRemoval;

	Relation(Accessor access, String name, boolean many, Class<?> targetType, List<String> from, List<String> to, boolean eager, Set<Cascade> cascade,
		boolean orphanRemoval) {
		this(access, name, many, targetType, from, to, eager, cascade, orphanRemoval, null, null);
	}

	/** A collection of values */
	Relation(Accessor access, String name, Elements elements, boolean eager) {
		this(access, name, true, elements.embeddable() == null ? null : elements.embeddable().type(), elements.ownerProperties(), elements.ownerKeys(),
			eager, Set.of(), false, null, null);
		this.elements = elements;
	}

	/** A many-to-many: its link is found when the model has every class */
	Relation(Accessor access, String name, Class<?> targetType, boolean eager, Set<Cascade> cascade, String mappedBy, String linkEntity) {
		this(access, name, true, targetType, List.of(), List.of(), eager, cascade, false, mappedBy, linkEntity == null ? "" : linkEntity);
	}

	private Relation(Accessor access, String name, boolean many, Class<?> targetType, List<String> from, List<String> to, boolean eager,
		Set<Cascade> cascade, boolean orphanRemoval, String mappedBy, String linkEntity) {
		this.mappedBy = mappedBy;
		this.linkEntity = linkEntity;
		this.access = access;
		this.name = name.intern();
		this.many = many;
		this.targetType = targetType;
		this.from = List.copyOf(from);
		this.to = List.copyOf(to);
		this.eager = eager;
		this.cascade = Set.copyOf(cascade);
		this.orphanRemoval = orphanRemoval;
	}

	/** @return the name of its field (the one of JPQL) */
	public String fieldName() {
		return access.field().getName();
	}

	/** @return its name in the domain */
	public String name() {
		return name;
	}

	/** @return a list of entities, or one */
	public boolean many() {
		return many;
	}

	Class<?> targetType() {
		return targetType;
	}

	void target(EntityType target) {
		this.target = target;
	}

	void inverse(Relation inverse) {
		this.inverse = inverse;
	}

	/**
	 * @return for a list (or a relation to one of mappedBy): the relation to one of its entities back to this one (the
	 *     same keys, the other way), or null; it points to the owner of the list when the list is read
	 */
	public Relation inverse() {
		return inverse;
	}

	/**
	 * A collection of values ({@code @ElementCollection}) in a child entity of λORM: a row of it per value, with the key
	 * of the owner.
	 *
	 * @param entity the child entity
	 * @param ownerKeys its properties with the key of the owner
	 * @param ownerProperties the properties of the owner they take, in order
	 * @param property for basic values: the property of the value
	 * @param value for basic values: how a value is its property
	 * @param embeddable for embeddable values: their class
	 * @param fields for embeddable values: their fields (a path from the value) and their properties
	 */
	public record Elements(String entity, List<String> ownerKeys, List<String> ownerProperties, String property, ValueType value,
		Embeddable embeddable, List<Attribute> fields) {
	}

	/** @return for a collection of values: how it is in the domain; null for the others */
	public Elements elements() {
		return elements;
	}

	void order(String orderBy, String orderColumn) {
		this.orderBy = orderBy;
		this.orderColumn = orderColumn;
	}

	/**
	 * @param mapKey for a Map: the field of the target that is the key of its entities ({@code @MapKey(name)}), empty
	 *     for its id; null: not a Map
	 */
	void mapKey(String mapKey) {
		this.mapKey = mapKey;
	}

	/**
	 * @param mapKeyColumn for a Map by a column of keys of its own ({@code @MapKeyColumn}): the property of the child
	 *     with its key
	 */
	void mapKeyColumn(String mapKeyColumn, Set<String> writes) {
		this.mapKeyColumn = mapKeyColumn;
		this.mapKeyWrites = writes;
	}

	/**
	 * @param inserted the child is inserted (else updated)
	 * @return whether the key of a Map by a column of its own is written then ({@code @MapKeyColumn(insertable,
	 *     updatable)})
	 */
	public boolean writesMapKey(boolean inserted) {
		return mapKeyColumn != null && (mapKeyWrites == null || mapKeyWrites.contains(inserted ? "insert" : "update"));
	}

	/**
	 * @return for a Map by a column of keys of its own ({@code @MapKeyColumn}): the property of the child with its key
	 *     (the class of the child has no field of it), else null
	 */
	public String mapKeyColumn() {
		return mapKeyColumn;
	}

	/** @return the class of the keys of a Map ({@code Map<K, V>}), Object when it is not known */
	public Class<?> mapKeyType() {
		java.lang.reflect.Type type = access.field().getGenericType();
		if (type instanceof java.lang.reflect.ParameterizedType p && p.getActualTypeArguments().length == 2
			&& p.getActualTypeArguments()[0] instanceof Class<?> c) {
			return c;
		}
		return Object.class;
	}

	/**
	 * A Map by a column of keys of its own: its entities by the key each one has in its row.
	 *
	 * @param items the entities
	 * @param keys the key of each one (the value of {@link #mapKeyColumn()} in its row)
	 * @return the Map
	 */
	public Map<Object, Object> collectionByKeys(List<Object> items, List<Object> keys) {
		Map<Object, Object> map = new LinkedHashMap<>();
		for (int i = 0; i < items.size(); i++) map.put(keys.get(i), items.get(i));
		return map;
	}

	/** @return for a Map: the field of the target that is its key, empty for its id; null for the others */
	String mapKey() {
		return mapKey;
	}

	void keyAttribute(Attribute keyAttribute) {
		this.keyAttribute = keyAttribute;
	}

	void mappedOne(boolean mappedOne) {
		this.mappedOne = mappedOne;
	}

	/** @return whether λORM joins it with LEFT JOIN ({@code join: left} in the schema) */
	public boolean left() {
		return left;
	}

	void left(boolean left) {
		this.left = left;
	}

	/**
	 * @return a relation to one whose key is in the other entity ({@code @OneToOne(mappedBy)}): this side reads it and
	 *     doesn't write it; the other one takes its key from this one, as an item of a collection does
	 */
	public boolean mappedOne() {
		return mappedOne;
	}

	/**
	 * @return the entities of the relation keep the key of this one: a collection (not of links, not of values), or a
	 *     relation to one of {@code mappedBy}
	 */
	public boolean holdsChildren() {
		return mappedOne || many && link == null && elements == null;
	}

	/** @return its field is a Map of entities by their key ({@code @MapKey}) */
	public boolean keyed() {
		return mapKey != null;
	}

	/**
	 * @param item an entity of the Map
	 * @return its key in the Map: the value of the field of {@code @MapKey}, or its id
	 */
	public Object keyOf(Object item) {
		return keyAttribute != null ? keyAttribute.get(item) : target.idOf(item);
	}

	/**
	 * @param value the value of the field: a collection, or a Map
	 * @return its items: those of the collection, the values of the Map
	 */
	@SuppressWarnings("unchecked")
	public static Collection<Object> items(Object value) {
		return value instanceof Map<?, ?> m ? (Collection<Object>) m.values() : (Collection<Object>) value;
	}

	/** @return the order of {@code @OrderBy} as JPA writes it, or null */
	String orderBy() {
		return orderBy;
	}

	void sort(List<Sort> sort) {
		this.sort = List.copyOf(sort);
	}

	/** @return the property of the child with the position of each item ({@code @OrderColumn}), or null */
	public String orderColumn() {
		return orderColumn;
	}

	/**
	 * @param items the items of the collection, as they were read
	 * @return them in the order of its {@code @OrderBy} (nulls first), or as they were
	 */
	@SuppressWarnings({ "unchecked", "rawtypes" })
	public List<Object> ordered(List<Object> items) {
		if (sort.isEmpty()) return items;
		List<Object> sorted = new ArrayList<>(items);
		sorted.sort((x, y) -> {
			for (Sort k : sort) {
				Object a = k.attribute() == null ? x : k.attribute().get(x);
				Object b = k.attribute() == null ? y : k.attribute().get(y);
				int c = a == null ? (b == null ? 0 : -1) : b == null ? 1 : ((Comparable) a).compareTo(b);
				if (c != 0) return k.descending() ? -c : c;
			}
			return 0;
		});
		return sorted;
	}

	/** @return its items are entities (not a collection of values) */
	public boolean ofEntities() {
		return elements == null;
	}

	/** @return for a many-to-many: how it is in the domain; null for the others */
	public Link link() {
		return link;
	}

	void link(Link link) {
		this.link = link;
	}

	/** @return it is a many-to-many (its link is known once the model is made) */
	boolean manyToMany() {
		return linkEntity != null;
	}

	String mappedBy() {
		return mappedBy;
	}

	/** @return the entity of links it names, or empty */
	String linkEntity() {
		return linkEntity;
	}

	/** @return the entity of the other side */
	public EntityType target() {
		return target;
	}

	/** @return the properties of this entity (several: a composite key) */
	public List<String> from() {
		return from;
	}

	/** @return the properties of the other entity, in the order of {@code from} */
	public List<String> to() {
		return to;
	}

	/** @return read with the entity */
	public boolean eager() {
		return eager;
	}

	/** @return an entity taken out of it is deleted */
	public boolean orphanRemoval() {
		return orphanRemoval;
	}

	/**
	 * @param operation an operation
	 * @return it cascades the operation
	 */
	public boolean cascades(Cascade operation) {
		return cascade.contains(operation);
	}

	/**
	 * @param entity an entity
	 * @return the value of the field
	 */
	public Object get(Object entity) {
		return access.get(entity);
	}

	/**
	 * @param entity an entity
	 * @param value the value of the field
	 */
	public void set(Object entity, Object value) {
		access.set(entity, value);
	}

	/**
	 * @param entity an entity
	 * @return the entities of the relation: none, one, or those of its collection
	 */
	public List<Object> targets(Object entity) {
		Object value = get(entity);
		List<Object> targets = new ArrayList<>();
		// a collection not read: none (reading it here would read every collection of the context)
		if (value == null || value instanceof Lazy l && !l.initialized()) return targets;
		if (many) {
			// a null in a collection (a Map with a null value) is no entity: nothing to write nor to cascade
			for (Object item : items(value)) {
				if (item != null) targets.add(item);
			}
		} else {
			targets.add(value);
		}
		return targets;
	}

	/**
	 * @param reader what reads it
	 * @return a collection of the type of the field (a Set, a List, a Map) to read the first time it is used
	 */
	public Object lazy(Runnable reader) {
		if (keyed()) return new Lazy.LazyMap<>(reader, this::keyOf);
		if (Set.class.isAssignableFrom(access.field().getType())) return new Lazy.LazySet<>(reader);
		return new Lazy.LazyList<>(reader);
	}

	/**
	 * @param entity an entity
	 * @return its collection of this relation is there and not read
	 */
	public boolean unread(Object entity) {
		return get(entity) instanceof Lazy l && !l.initialized();
	}

	/**
	 * @return its entities are read with the entity, by default: EAGER, or a relation to one (without proxies, a
	 *     relation to one is read with its entity), unless it waits ({@link #lazyOne()})
	 */
	public boolean readWith() {
		return eager || !lazyOne && one();
	}

	private boolean one() {
		return !many && elements == null && link == null;
	}

	/**
	 * @return a relation to one LAZY that isn't read with its entity (lambdaorm.gateway.lazyToOne): its field is null
	 *     until a query or {@code load} reads it
	 */
	public boolean lazyOne() {
		return lazyOne;
	}

	/** @param lazy a relation to one LAZY waits */
	void lazyOne(boolean lazy) {
		this.lazyOne = lazy && !eager && one();
	}

	/**
	 * @param items entities
	 * @return a collection of the type of the field (a Set, a List, or a Map by their keys)
	 */
	public Object collection(List<Object> items) {
		if (keyed()) {
			Map<Object, Object> map = new LinkedHashMap<>();
			for (Object item : items) map.put(keyOf(item), item);
			return map;
		}
		if (Set.class.isAssignableFrom(access.field().getType())) return new LinkedHashSet<>(items);
		return new ArrayList<>(items);
	}

	@Override
	public String toString() {
		return access.field().getDeclaringClass().getSimpleName() + "." + access.field().getName();
	}
}
