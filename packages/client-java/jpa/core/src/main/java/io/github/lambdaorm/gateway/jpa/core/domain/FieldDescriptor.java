package io.github.lambdaorm.gateway.jpa.core.domain;

import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * A persistent field of an entity class (or of an embeddable) as an adapter of metadata reads it (from the annotations
 * of Jakarta Persistence, for instance): what the core needs, without the annotations.
 *
 * @param field the field, or the property (property access of JPA: its getter and setter)
 * @param name its name in the domain of λORM: a property or a relation (for an embedded value: the prefix of its
 *     properties)
 * @param kind what it is
 * @param generation for a relation to one: {@link #DERIVED} when it is (a part of) the id of its entity ({@code @Id}
 *     on it: a derived identity), else null; for an id: null (the application gives it), or the strategy that generates
 *     it: {@code IDENTITY},
 *     {@code SEQUENCE}, {@code TABLE}, {@code AUTO} (the source; {@code AUTO} of a UUID, the provider), {@code UUID}
 *     (the provider)
 * @param value for a basic field: its value type (an enum by its ordinal, a converter)
 * @param target for a relation: the entity class of the other side
 * @param eager for a relation: read with the entity
 * @param cascade for a relation: the operations it cascades
 * @param orphanRemoval for a relation: an entity taken out of it is deleted
 * @param fields for an embedded value: the persistent fields of its class
 * @param overrides for an embedded value: the property of a field inside it, by its path ({@code street},
 *     {@code geo.lat}) ({@code @AttributeOverride})
 * @param mappedBy for a many-to-many: the field of the other side that owns it, or null (this side owns it)
 * @param link for a many-to-many: the entity of λORM of its links ({@code @JoinTable(name)}), or null (the one the
 *     domain has between the two)
 * @param orderBy for a collection: the order of its items when it is read ({@code @OrderBy}: {@code "name desc, id"};
 *     empty: by their id, or by the value), or null
 * @param orderColumn for a list: the property of the child with its position ({@code @OrderColumn}), or null
 * @param mapping how it is mapped to the source (its columns, its join or collection table)
 * @param mapKey for a relation that is a Map: the field of the target that is its key ({@code @MapKey(name)}), empty
 *     for its id; null for the others
 * @param mapKeyColumn for a relation that is a Map by a column of keys of its own ({@code @MapKeyColumn}): the
 *     property of the child with its key (a column the class of the child has no field of), or null
 * @param mapKeyWrites when that key is written: {@code insert}, {@code update} ({@code @MapKeyColumn(insertable,
 *     updatable)}); null: both
 */
public record FieldDescriptor(JavaMember field, String name, FieldKind kind, String generation, ValueType value, Class<?> target, boolean eager,
	Set<Cascade> cascade, boolean orphanRemoval, List<FieldDescriptor> fields, Map<String, String> overrides, String mappedBy, String link,
	String orderBy, String orderColumn, FieldMapping mapping, String mapKey, String mapKeyColumn, Set<String> mapKeyWrites) {
	/** the generation of a relation to one that is (a part of) the id: a derived identity */
	public static final String DERIVED = "DERIVED";

	/** @return this relation to one, (a part of) the id of its entity ({@code @Id} on it: a derived identity) */
	public FieldDescriptor derivedId() {
		return new FieldDescriptor(field, name, kind, DERIVED, value, target, eager, cascade, orphanRemoval, fields, overrides, mappedBy, link, orderBy,
			orderColumn, mapping, mapKey, mapKeyColumn, mapKeyWrites);
	}

	/** the generation of a relation to one that gives (a part of) the id ({@code @MapsId}): this, and the attribute */
	public static final String MAPS_ID = "MAPS_ID:";

	/**
	 * @param attribute the attribute of the embedded id it gives ({@code @MapsId(value)}), or empty: the whole id
	 * @return this relation to one, the one that gives (a part of) the id
	 */
	public FieldDescriptor mapsId(String attribute) {
		return new FieldDescriptor(field, name, kind, MAPS_ID + attribute, value, target, eager, cascade, orphanRemoval, fields, overrides, mappedBy, link,
			orderBy, orderColumn, mapping, mapKey, mapKeyColumn, mapKeyWrites);
	}

	/** @return for a relation that gives (a part of) the id ({@code @MapsId}): the attribute of the embedded id, or empty (the whole id); else null */
	public String mapsId() {
		return kind == FieldKind.ONE && generation != null && generation.startsWith(MAPS_ID) ? generation.substring(MAPS_ID.length()) : null;
	}

	/** @return it is a relation to one that is (a part of) the id of its entity */
	public boolean derived() {
		return kind == FieldKind.ONE && DERIVED.equals(generation);
	}

	/** What a field is */
	public enum FieldKind {
		/** a part of the id: the id, or one of the fields of an {@code @IdClass} */
		ID,
		BASIC,
		/** the version of the entity: a basic field, checked and increased on each write ({@code @Version}) */
		VERSION,
		/** an embedded value: its fields are properties of the entity ({@code @Embedded}) */
		EMBEDDED,
		/** the id as an embedded value ({@code @EmbeddedId}) */
		EMBEDDED_ID,
		/** a relation to one entity: @ManyToOne, @OneToOne */
		ONE,
		/** a relation to a list of entities: @OneToMany */
		MANY,
		/** a list of entities through an entity of links: @ManyToMany */
		MANY_TO_MANY,
		/** a collection of values (basic, or embeddable) in a child entity: @ElementCollection */
		ELEMENTS
	}

	/**
	 * @param field the field
	 * @param name its name in the domain
	 * @param value its value type
	 * @return a basic field
	 */
	public static FieldDescriptor basic(JavaMember field, String name, ValueType value) {
		return new FieldDescriptor(field, name, FieldKind.BASIC, null, value, null, false, Set.of(), false, List.of(), Map.of(), null, null, null, null, FieldMapping.DEFAULT, null, null, null);
	}

	/**
	 * @param field the field
	 * @param name its name in the domain
	 * @param generation its strategy of generation, or null
	 * @param value its value type
	 * @return an id (or a part of one)
	 */
	public static FieldDescriptor id(JavaMember field, String name, String generation, ValueType value) {
		return new FieldDescriptor(field, name, FieldKind.ID, generation, value, null, false, Set.of(), false, List.of(), Map.of(), null, null, null, null, FieldMapping.DEFAULT, null, null, null);
	}

	/**
	 * @param field the field
	 * @param name its name in the domain (the prefix of its properties)
	 * @param id it is the id ({@code @EmbeddedId})
	 * @param fields the persistent fields of its class
	 * @param overrides the properties of the fields inside it, by their path
	 * @return an embedded value
	 */
	public static FieldDescriptor embedded(JavaMember field, String name, boolean id, List<FieldDescriptor> fields, Map<String, String> overrides) {
		return new FieldDescriptor(field, name, id ? FieldKind.EMBEDDED_ID : FieldKind.EMBEDDED, null, null, field.getType(), false, Set.of(), false,
			List.copyOf(fields), Map.copyOf(overrides), null, null, null, null, FieldMapping.DEFAULT, null, null, null);
	}

	/**
	 * @param field the field
	 * @param name its relation in the domain
	 * @param many a list of entities, or one
	 * @param target the entity class of the other side
	 * @param eager read with the entity
	 * @param cascade the operations it cascades
	 * @param orphanRemoval an entity taken out of it is deleted
	 * @return a relation
	 */
	public static FieldDescriptor relation(JavaMember field, String name, boolean many, Class<?> target, boolean eager, Set<Cascade> cascade,
		boolean orphanRemoval) {
		return new FieldDescriptor(field, name, many ? FieldKind.MANY : FieldKind.ONE, null, null, target, eager, Set.copyOf(cascade), orphanRemoval,
			List.of(), Map.of(), null, null, null, null, FieldMapping.DEFAULT, null, null, null);
	}

	/**
	 * @param field the field
	 * @param name its name (for {@code isLoaded})
	 * @param target the entity class of the other side
	 * @param eager read with the entity
	 * @param cascade the operations it cascades
	 * @param mappedBy the field of the other side that owns it, or null
	 * @param link the entity of its links, or null
	 * @return a many-to-many
	 */
	public static FieldDescriptor manyToMany(JavaMember field, String name, Class<?> target, boolean eager, Set<Cascade> cascade, String mappedBy,
		String link) {
		return new FieldDescriptor(field, name, FieldKind.MANY_TO_MANY, null, null, target, eager, Set.copyOf(cascade), false, List.of(), Map.of(),
			mappedBy, link, null, null, FieldMapping.DEFAULT, null, null, null);
	}

	/**
	 * @param field the field (a collection)
	 * @param name its relation in the domain, to the entity of its values
	 * @param element the class of its values
	 * @param eager read with the entity
	 * @param value for basic values: their value type; null for embeddable ones
	 * @param fields for embeddable values: the persistent fields of their class
	 * @param overrides the property of a basic value (key {@code ""}, its {@code @Column}) or of the fields of an
	 *     embeddable one
	 * @return a collection of values
	 */
	public static FieldDescriptor elements(JavaMember field, String name, Class<?> element, boolean eager, ValueType value, List<FieldDescriptor> fields,
		Map<String, String> overrides) {
		return new FieldDescriptor(field, name, FieldKind.ELEMENTS, null, value, element, eager, Set.of(), false, List.copyOf(fields),
			Map.copyOf(overrides), null, null, null, null, FieldMapping.DEFAULT, null, null, null);
	}

	/**
	 * @param orderBy the order of the items when it is read, or null
	 * @param orderColumn the property of the child with its position, or null
	 * @return this collection, ordered
	 */
	public FieldDescriptor ordered(String orderBy, String orderColumn) {
		return new FieldDescriptor(field, name, kind, generation, value, target, eager, cascade, orphanRemoval, fields, overrides, mappedBy, link, orderBy,
			orderColumn, mapping, mapKey, mapKeyColumn, mapKeyWrites);
	}

	/**
	 * @param field the field
	 * @param name its name in the domain
	 * @param value its value type
	 * @return the version of the entity
	 */
	public static FieldDescriptor version(JavaMember field, String name, ValueType value) {
		return new FieldDescriptor(field, name, FieldKind.VERSION, null, value, null, false, Set.of(), false, List.of(), Map.of(), null, null, null, null, FieldMapping.DEFAULT, null, null, null);
	}

	/**
	 * @param mapping how it is mapped to the source
	 * @return this field, with its mapping
	 */
	public FieldDescriptor mapped(FieldMapping mapping) {
		return new FieldDescriptor(field, name, kind, generation, value, target, eager, cascade, orphanRemoval, fields, overrides, mappedBy, link, orderBy,
			orderColumn, mapping, mapKey, mapKeyColumn, mapKeyWrites);
	}

	/**
	 * @param name the name of its property or relation in the domain of λORM
	 * @return this field, by that name
	 */
	public FieldDescriptor named(String name) {
		return new FieldDescriptor(field, name, kind, generation, value, target, eager, cascade, orphanRemoval, fields, overrides, mappedBy, link, orderBy,
			orderColumn, mapping, mapKey, mapKeyColumn, mapKeyWrites);
	}

	/**
	 * @param overrides the properties of the fields of its embedded value (or of its values), by their path
	 * @return this field, with them
	 */
	public FieldDescriptor overridden(Map<String, String> overrides) {
		return new FieldDescriptor(field, name, kind, generation, value, target, eager, cascade, orphanRemoval, fields, Map.copyOf(overrides), mappedBy, link,
			orderBy, orderColumn, mapping, mapKey, mapKeyColumn, mapKeyWrites);
	}

	/**
	 * @param link the entity of the links of a many-to-many
	 * @return this field, with it
	 */
	/**
	 * A {@code @OneToMany} without {@code mappedBy} nor {@code @JoinColumn} whose entity has no list of that name: by a
	 * table of links, as JPA maps it by default (the owner of a {@code @ManyToMany})
	 *
	 * @return the field as a relation by links
	 */
	public FieldDescriptor viaLinks() {
		return new FieldDescriptor(field, name, FieldKind.MANY_TO_MANY, generation, value, target, eager, cascade, orphanRemoval, fields, overrides, null,
			link, orderBy, orderColumn, mapping, mapKey, mapKeyColumn, mapKeyWrites);
	}

	/**
	 * @return a {@code @OneToMany} that may be by a table of links: without {@code mappedBy} nor {@code @JoinColumn}
	 */
	public boolean mayBeViaLinks() {
		// its @JoinColumn are those of its @JoinTable when it has one
		return kind == FieldKind.MANY && mapping.mappedBy() == null && (mapping.joinColumns().isEmpty() || mapping.table() != null);
	}

	public FieldDescriptor linked(String link) {
		return new FieldDescriptor(field, name, kind, generation, value, target, eager, cascade, orphanRemoval, fields, overrides, mappedBy, link, orderBy,
			orderColumn, mapping, mapKey, mapKeyColumn, mapKeyWrites);
	}


	/** @return how it is read and written: by its getter and setter (a property), else by its field */
	public Accessor accessor() {
		return Accessor.of(field);
	}

	/**
	 * @param mapKey the field of the target that is the key of the Map, empty for its id
	 * @return this relation, a Map of its entities by their key
	 */
	public FieldDescriptor keyed(String mapKey) {
		return new FieldDescriptor(field, name, kind, generation, value, target, eager, cascade, orphanRemoval, fields, overrides, mappedBy, link, orderBy,
			orderColumn, mapping, mapKey, mapKeyColumn, mapKeyWrites);
	}

	/**
	 * @param column the column of the keys of the Map ({@code @MapKeyColumn}), a property of its child
	 * @return this relation, a Map of its entities by that column
	 */
	public FieldDescriptor keyedByColumn(String column) {
		return new FieldDescriptor(field, name, kind, generation, value, target, eager, cascade, orphanRemoval, fields, overrides, mappedBy, link, orderBy,
			orderColumn, mapping, "", column, mapKeyWrites);
	}

	/**
	 * @param column the column of the keys of the Map
	 * @param insertable written when the child is inserted
	 * @param updatable written when the child is updated
	 * @return this relation, a Map of its entities by that column
	 */
	public FieldDescriptor keyedByColumn(String column, boolean insertable, boolean updatable) {
		Set<String> writes = new java.util.LinkedHashSet<>();
		if (insertable) writes.add("insert");
		if (updatable) writes.add("update");
		return new FieldDescriptor(field, name, kind, generation, value, target, eager, cascade, orphanRemoval, fields, overrides, mappedBy, link, orderBy,
			orderColumn, mapping, "", column, Set.copyOf(writes));
	}
}
