package io.github.lambdaorm.gateway.jpa.core.domain;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.JsonNodeFactory;
import java.lang.invoke.MethodHandle;
import java.lang.reflect.Constructor;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * An entity class and the entity of the domain of λORM it is: its id, its basic fields (those inside embedded values
 * too) and its relations.
 *
 * <p>The id is one field, an embedded value ({@code @EmbeddedId}) or several fields with the class of the id
 * ({@code @IdClass}); its <b>key</b> is the JSON array of the values of the properties of the primary key, in their
 * order: what the persistence context knows an entity by.
 */
public final class EntityType {
	/** How the id is in the class */
	public enum IdShape {
		/** one field */
		SIMPLE,
		/** an embedded value: the class of the id is its class */
		EMBEDDED,
		/** several fields, and a class of the id with the same fields */
		ID_CLASS,
		/**
		 * the id of the other entity of a relation to one ({@code @Id} on it, alone: a derived identity): the class of the
		 * id is the one of the id of that entity
		 */
		DERIVED
	}

	/** Who generates the id */
	public enum Generation {
		/** the application */
		NONE,
		/** the source (autoIncrement): it comes back from the insert */
		SOURCE,
		/** the provider, when the entity is persisted: a random UUID */
		UUID
	}

	private final Class<?> type;
	private final String name;
	private final List<Attribute> ids;
	private final IdShape shape;
	private final Embeddable idClass;
	private final Map<String, Accessor> idClassFields;
	private final Generation generation;
	private final List<Attribute> attributes = new ArrayList<>();
	private final List<Relation> relations = new ArrayList<>();
	private final List<String> properties;
	private final MethodHandle creator;
	private EntityType superType;
	private final List<EntityType> subTypes = new ArrayList<>();
	private Inheritance inheritance = Inheritance.NONE;
	private String discriminator;
	private String discriminatorValue;
	private final Map<String, EntityType> byDiscriminator = new java.util.LinkedHashMap<>();
	private List<Part> parts = List.of();
	private List<Secondary> secondaries = List.of();
	private List<String> assigned = List.of();
	private final java.util.Set<String> notInserted = new java.util.LinkedHashSet<>();
	private final java.util.Set<String> notUpdated = new java.util.LinkedHashSet<>();
	/** the fields (a property or a relation) an insert, or an update, doesn't take the value of */
	private final java.util.Set<String> notInsertable = new java.util.HashSet<>();
	private final java.util.Set<String> notUpdatable = new java.util.HashSet<>();
	private final List<Relation> declared = new ArrayList<>();
	private Attribute version;
	private String entityName;
	private java.util.Map<Callback.Event, List<Callback>> callbacks = java.util.Map.of();

	/** The strategy of a hierarchy of entity classes */
	public enum Inheritance {
		/** no hierarchy */
		NONE,
		/** every class on the entity of the root (or on its own, with the filter of its mapping); a discriminator says the class */
		SINGLE_TABLE,
		/** the root on its entity, each subclass on a child entity (one to one) with its own properties */
		JOINED
	}

	/**
	 * A child entity of {@code JOINED}: the properties of a subclass, its key the one of its parent's entity.
	 *
	 * @param entity the child entity
	 * @param list the relation of the parent's entity to it (λORM completes it: a list of none or one)
	 * @param keys its properties with the key
	 * @param parentKeys the properties of the parent's entity they take, in order
	 * @param properties its properties
	 */
	public record Part(String entity, String list, List<String> keys, List<String> parentKeys, List<String> properties) {
	}

	/**
	 * A secondary table of the class ({@code @SecondaryTable}): an entity of λORM with some of its properties, a row
	 * per entity by its key, read by a relation to it.
	 *
	 * @param table the table
	 * @param entity its entity of λORM
	 * @param list the relation of the entity to it (λORM completes it from the one back: to one, or a list of none or
	 *     one)
	 * @param keys its properties with the key of the entity
	 * @param ownerKeys the properties of the entity they take, in order
	 * @param properties the properties of the fields in it
	 */
	public record Secondary(String table, String entity, String list, List<String> keys, List<String> ownerKeys, List<String> properties) {
	}

	EntityType(Class<?> type, String name, List<Attribute> ids, IdShape shape, Embeddable idClass, Map<String, Accessor> idClassFields,
		Generation generation, Constructor<?> constructor, List<String> properties) {
		this.type = type;
		this.name = name;
		this.ids = List.copyOf(ids);
		this.shape = shape;
		this.idClass = idClass;
		this.idClassFields = idClassFields == null ? Map.of() : Map.copyOf(idClassFields);
		this.generation = generation;
		this.creator = java.lang.reflect.Modifier.isAbstract(type.getModifiers()) ? null : Accessor.creator(constructor);
		this.properties = List.copyOf(properties);
	}

	/** @return the class */
	public Class<?> type() {
		return type;
	}

	/** @return the name of the entity in the domain */
	public String name() {
		return name;
	}

	/** @return the attributes of the id, in the order of the primary key */
	public List<Attribute> ids() {
		return ids;
	}

	/** @return the attribute of the id when it is one field, else null */
	public Attribute id() {
		return shape == IdShape.SIMPLE ? ids.get(0) : null;
	}

	/** @return how the id is in the class */
	public IdShape shape() {
		return shape;
	}

	/** @return who generates the id */
	public Generation generation() {
		return generation;
	}

	/** @return the source generates the id (autoIncrement): it comes back from the insert */
	public boolean identity() {
		return generation == Generation.SOURCE;
	}

	/** @return the class of the id */
	public Class<?> idType() {
		return switch (shape) {
			case SIMPLE -> ids.get(0).field().getType();
			case EMBEDDED -> ids.get(0).root().field().getType();
			case ID_CLASS -> idClass.type();
			case DERIVED -> ((DerivedAttribute) ids.get(0)).target().idType();
		};
	}

	/** @return the basic fields, those of the id included */
	public List<Attribute> attributes() {
		return attributes;
	}

	/** @return the relations */
	public List<Relation> relations() {
		return relations;
	}

	/** @return the properties of the entity in the domain: what a row of it has */
	public List<String> properties() {
		return properties;
	}

	/** @return a new instance, by the constructor without arguments */
	public Object newInstance() {
		if (creator == null) throw new PersistenceError(PersistenceError.Kind.STATE, type.getName() + " is abstract: a row of it needs the class of a subclass");
		try {
			return (Object) creator.invokeExact();
		} catch (RuntimeException | Error e) {
			throw e;
		} catch (Throwable e) {
			throw new PersistenceError(PersistenceError.Kind.STATE, "the entity " + type.getName() + " can't be created: " + e.getMessage());
		}
	}

	private volatile java.util.Optional<MethodHandle> referenceCreator;

	/**
	 * An entity known only by its id, read the first time one of its methods is called.
	 *
	 * @param id its id, as the application gave it
	 * @param reader what reads it
	 * @return it, or null when the entities of the class can't wait (see {@link Reference}): it has to be read
	 */
	public Object reference(Object id, Runnable reader) {
		java.util.Optional<MethodHandle> made = referenceCreator;
		if (made == null) referenceCreator = made = java.util.Optional.ofNullable(Reference.creator(this));
		if (made.isEmpty()) return null;
		Object entity;
		try {
			entity = (Object) made.get().invokeExact();
		} catch (RuntimeException | Error e) {
			throw e;
		} catch (Throwable e) {
			throw new PersistenceError(PersistenceError.Kind.STATE, "the entity " + type.getName() + " can't be created: " + e.getMessage());
		}
		if (shape == IdShape.EMBEDDED) {
			ids.get(0).root().set(entity, id);
		} else if (shape == IdShape.SIMPLE && ids.get(0).value().converter() == null) {
			ids.get(0).setValue(entity, id);
		} else {
			ArrayNode key = keyOfId(id);
			for (int i = 0; i < ids.size(); i++) ids.get(i).set(entity, key.get(i));
		}
		Reference.reader(entity, reader);
		return entity;
	}

	/**
	 * @param entity an entity
	 * @return its id: the value of its field, its embedded id, or a new instance of the class of the id; null when it has
	 *     none yet
	 */
	public Object idOf(Object entity) {
		return switch (shape) {
			case SIMPLE -> ids.get(0).get(entity);
			case EMBEDDED -> ids.get(0).root().get(entity);
			case DERIVED -> ((DerivedAttribute) ids.get(0)).idPart(entity);
			case ID_CLASS -> {
				Object id = null;
				for (Attribute a : ids) {
					// a relation of the id: the id of its entity
					Object v = a instanceof DerivedAttribute d ? d.idPart(entity) : a.get(entity);
					if (v == null) continue;
					if (id == null) id = idClass.empty();
					id = idClass.with(id, idClassFields.get(a.root().field().getName()), v);
				}
				yield id;
			}
		};
	}

	/**
	 * @param entity an entity
	 * @return its key, or null when a part of its id is null
	 */
	public ArrayNode keyOf(Object entity) {
		ArrayNode key = JsonNodeFactory.instance.arrayNode();
		for (Attribute a : ids) {
			Object v = a.get(entity);
			if (unset(a, v)) return null;
			key.add(a.value().toJson(v));
		}
		return key;
	}

	/**
	 * @param a an attribute
	 * @param v its value
	 * @return the value is not there: null, or the zero of a primitive id the source generates (an entity not inserted,
	 *     as Hibernate takes it)
	 */
	public boolean unset(Attribute a, Object v) {
		if (v == null) return true;
		Class<?> t = a.value().type();
		return generation != Generation.NONE && ids.size() == 1 && ids.get(0) == a && t.isPrimitive() && v.equals(Values.zero(t));
	}

	/**
	 * @param id an id the application gives (to find): a value of the id field (or one Jackson converts to it), an
	 *     instance of the embedded id, or of the class of the id
	 * @return its key
	 * @throws PersistenceError (ARGUMENT) when it is not an id of the entity
	 */
	public ArrayNode keyOfId(Object id) {
		return keyOfId(id, false);
	}

	/**
	 * @param id an id of the entity
	 * @param strict the id is of the class of the id (find, getReference): a Long is not an Integer
	 * @return its key
	 */
	public ArrayNode keyOfId(Object id, boolean strict) {
		if (strict && id != null && shape == IdShape.SIMPLE && ids.get(0).value().converter() == null
			&& !Values.boxed(ids.get(0).value().type()).isInstance(id)) {
			throw new PersistenceError(PersistenceError.Kind.ARGUMENT,
				"the id of " + name + " is a " + Values.boxed(ids.get(0).value().type()).getName() + ", not a " + id.getClass().getName());
		}
		if (id == null) throw new PersistenceError(PersistenceError.Kind.ARGUMENT, "the id is null");
		ArrayNode key = JsonNodeFactory.instance.arrayNode();
		if (shape == IdShape.SIMPLE) {
			key.add(ids.get(0).value().normalize(id));
			return key;
		}
		if (shape != IdShape.DERIVED && !idType().isInstance(id)) {
			throw new PersistenceError(PersistenceError.Kind.ARGUMENT, "the id of " + name + " is a " + idType().getName() + ", not a " + id.getClass().getName());
		}
		for (Attribute a : ids) {
			Object v = shape == IdShape.DERIVED ? id : shape == IdShape.EMBEDDED ? a.getFrom(id, 1) : idClassFields.get(a.root().field().getName()).get(id);
			if (v == null) throw new PersistenceError(PersistenceError.Kind.ARGUMENT, "the id of " + name + " has no " + a.name());
			// a relation of the id: its part of the id of the other entity
			key.add(a instanceof DerivedAttribute d ? d.keyPart(v) : a.value().toJson(v));
		}
		return key;
	}

	/**
	 * @param row a row of the entity
	 * @return its key, or null when the row doesn't have it
	 */
	public ArrayNode keyOfRow(JsonNode row) {
		ArrayNode key = JsonNodeFactory.instance.arrayNode();
		for (Attribute a : ids) {
			JsonNode v = row.get(a.name());
			if (v == null || v.isNull()) return null;
			key.add(a.value().canonical(v));
		}
		return key;
	}

	/**
	 * @param key a value of the key as another row has it, not null
	 * @param i its place in the key
	 * @return the value of the key it is
	 */
	public JsonNode keyPart(JsonNode key, int i) {
		return ids.get(i).value().canonical(key);
	}

	/**
	 * @param row a row of the entity
	 * @return what the context knows it by: the value of its id when it is one, or its key; null when the row doesn't have it
	 */
	public JsonNode knownBy(JsonNode row) {
		if (ids.size() != 1) return keyOfRow(row);
		Attribute a = ids.get(0);
		JsonNode v = row.get(a.name());
		return v == null || v.isNull() ? null : a.value().canonical(v);
	}

	/** The parts of the id a relation gives ({@code @MapsId}): the attribute, and the key of the relation it takes */
	private final List<Attribute[]> mapsIds = new ArrayList<>();

	/** @return the parts of the id a relation gives ({@code @MapsId}): {id attribute, its derived attribute} */
	List<Attribute[]> mapsIds() {
		return mapsIds;
	}

	/**
	 * The parts of the id a relation gives ({@code @MapsId}): the id of the other entity, copied (when it has one).
	 *
	 * @param entity the entity
	 */
	public void mapIds(Object entity) {
		for (Attribute[] pair : mapsIds) {
			Object v = pair[1].get(entity);
			if (v != null) pair[0].setValue(entity, v);
		}
	}

	/**
	 * Gives a new entity the id the provider generates (a UUID), when it has none.
	 *
	 * @param entity the entity
	 */
	public void generate(Object entity) {
		mapIds(entity);
		if (generation != Generation.UUID) return;
		Attribute a = ids.get(0);
		if (a.get(entity) != null) return;
		UUID uuid = UUID.randomUUID();
		a.setValue(entity, a.field().getType() == String.class ? uuid.toString() : uuid);
	}

	/**
	 * @param name a property
	 * @return its basic field, or null
	 */
	public Attribute attribute(String name) {
		for (Attribute a : attributes) {
			if (a.name().equals(name)) return a;
		}
		return null;
	}

	/**
	 * @param a an attribute
	 * @return it is the id the source generates
	 */
	public boolean generated(Attribute a) {
		return generation == Generation.SOURCE && ids.get(0) == a;
	}

	/**
	 * @param name a relation
	 * @return its relation field, or null
	 */
	public Relation relation(String name) {
		for (Relation r : relations) {
			if (r.name().equals(name)) return r;
		}
		return null;
	}

	/**
	 * A subclass of an entity class: its id, generation and attributes are those of its parent, and then its own.
	 *
	 * @param parent the parent
	 * @param type the class
	 * @param name its entity in the domain (the one its queries go to)
	 * @param constructor its constructor without arguments
	 * @param properties the properties of a row of it
	 * @return it
	 */
	static EntityType sub(EntityType parent, Class<?> type, String name, Constructor<?> constructor, List<String> properties) {
		EntityType t = new EntityType(type, name, parent.ids, parent.shape, parent.idClass, parent.idClassFields, parent.generation, constructor, properties);
		t.version = parent.version;
		t.superType = parent;
		t.inheritance = parent.root().inheritance;
		t.attributes.addAll(parent.attributes);
		t.relations.addAll(parent.relations);
		t.notInserted.addAll(parent.notInserted);
		t.notUpdated.addAll(parent.notUpdated);
		t.notInsertable.addAll(parent.notInsertable);
		t.notUpdatable.addAll(parent.notUpdatable);
		parent.subTypes.add(t);
		return t;
	}

	/**
	 * @param callbacks what runs on its entities at each event, in order
	 */
	public void callbacks(java.util.Map<Callback.Event, List<Callback>> callbacks) {
		this.callbacks = callbacks == null ? java.util.Map.of() : java.util.Map.copyOf(callbacks);
	}

	/**
	 * Runs the callbacks of an event on an entity.
	 *
	 * @param event the event
	 * @param entity the entity
	 */
	public void fire(Callback.Event event, Object entity) {
		for (Callback c : callbacks.getOrDefault(event, List.of())) c.invoke(entity);
	}

	/** @return its name in JPA ({@code @Entity(name)}, the one of JPQL): the entity of λORM but for a subclass of JOINED */
	public String entityName() {
		return entityName == null ? name : entityName;
	}

	private String jpaName;

	/** @return the entity name of JPA ({@code @Entity(name)}), when the association named it as another of the domain; or null */
	public String jpaName() {
		return jpaName;
	}

	/** @param jpaName the entity name of JPA */
	public void jpaName(String jpaName) {
		this.jpaName = jpaName;
	}

	void entityName(String entityName) {
		this.entityName = entityName;
	}

	/** @return the attribute of its version ({@code @Version}), or null */
	public Attribute version() {
		return version;
	}

	void version(Attribute version) {
		this.version = version;
	}

	/**
	 * @param type the type of a field
	 * @return it can be a version: a number (int, long, short) or a time (Timestamp, Instant, LocalDateTime)
	 */
	static boolean versionType(Class<?> type) {
		return type == int.class || type == Integer.class || type == long.class || type == Long.class || type == short.class || type == Short.class
			|| type == java.sql.Timestamp.class || type == java.time.Instant.class || type == java.time.LocalDateTime.class;
	}

	/**
	 * @param current the version now, or null (a new entity)
	 * @return the next one: a number plus one (0 the first), or the time now
	 */
	public Object nextVersion(Object current) {
		Class<?> t = version.field().getType();
		if (t == java.sql.Timestamp.class) return new java.sql.Timestamp(System.currentTimeMillis());
		if (t == java.time.Instant.class) return java.time.Instant.now();
		if (t == java.time.LocalDateTime.class) return java.time.LocalDateTime.now();
		long next = current == null ? 0 : ((Number) current).longValue() + 1;
		if (t == int.class || t == Integer.class) return (int) next;
		if (t == short.class || t == Short.class) return (short) next;
		return next;
	}

	/** @return the entity class it extends, or null */
	public EntityType superType() {
		return superType;
	}

	/** @return the entity classes that extend it directly */
	public List<EntityType> subTypes() {
		return subTypes;
	}

	/** @return the root of its hierarchy (itself when it has none) */
	public EntityType root() {
		EntityType t = this;
		while (t.superType != null) t = t.superType;
		return t;
	}

	/** @return the strategy of its hierarchy */
	public Inheritance inheritance() {
		return inheritance;
	}

	void inheritance(Inheritance inheritance) {
		this.inheritance = inheritance;
	}

	/** @return the property of the discriminator of its hierarchy, or null */
	public String discriminator() {
		return root().discriminator;
	}

	void discriminator(String property) {
		this.discriminator = property;
	}

	/** @return its value of the discriminator, or null */
	public String discriminatorValue() {
		return discriminatorValue;
	}

	void discriminatorValue(String value) {
		this.discriminatorValue = value;
	}

	/**
	 * @param value a value of the discriminator (of the root)
	 * @return the class of the hierarchy it says, or null
	 */
	public EntityType byDiscriminator(String value) {
		return root().byDiscriminator.get(value);
	}

	void register(String value, EntityType type) {
		byDiscriminator.put(value, type);
	}

	/** @return its secondary tables, those of the classes above it too; empty for most */
	public List<Secondary> secondaries() {
		return secondaries;
	}

	/**
	 * @return the properties of the domain that are autoIncrement but the class assigns (its id is not generated): the
	 *         insert names them, since an insert of λORM without its properties leaves an autoIncrement one out
	 */
	public List<String> assigned() {
		return assigned;
	}

	/** @param assigned the properties autoIncrement in the domain that the class assigns */
	public void assigned(List<String> assigned) {
		this.assigned = List.copyOf(assigned);
	}

	/**
	 * @return the properties an insert doesn't write ({@code @Column(insertable = false)}, the key of a relation with
	 *         {@code @JoinColumn(insertable = false)}): the source gives them
	 */
	public java.util.Set<String> notInserted() {
		return notInserted;
	}

	/**
	 * @return the properties an update doesn't change ({@code @Column(updatable = false)}, the key of a relation with
	 *         {@code @JoinColumn(updatable = false)}): the update writes the value read
	 */
	public java.util.Set<String> notUpdated() {
		return notUpdated;
	}

	/**
	 * A field that an insert or an update doesn't write, with its properties.
	 *
	 * @param field the property of the field, or the name of its relation
	 * @param properties its properties
	 * @param insert of an insert; else of an update
	 */
	void readOnly(String field, List<String> properties, boolean insert) {
		(insert ? notInsertable : notUpdatable).add(field);
		(insert ? notInserted : notUpdated).addAll(properties);
	}

	/** A column mapped twice (a field, and the key of a relation) is left out only when none of the two writes it */
	void settleReadOnly() {
		notInserted.removeIf(p -> hasWriter(p, notInsertable));
		notUpdated.removeIf(p -> hasWriter(p, notUpdatable));
	}

	private boolean hasWriter(String property, java.util.Set<String> readOnly) {
		if (attribute(property) != null && !readOnly.contains(property)) return true;
		for (Relation r : relations) {
			if (!r.many() && !r.mappedOne() && r.from().contains(property) && !readOnly.contains(r.name())) return true;
		}
		return false;
	}

	/**
	 * @param field the property of a field, or the name of a relation to one
	 * @param property the property it maps
	 * @param insert for an insert; else for an update
	 * @return whether the value of the property is the one of another field that maps it, because this one is read only
	 */
	public boolean yields(String field, String property, boolean insert) {
		return (insert ? notInsertable : notUpdatable).contains(field) && !(insert ? notInserted : notUpdated).contains(property);
	}

	void secondaries(List<Secondary> secondaries) {
		this.secondaries = List.copyOf(secondaries);
	}

	/** @return for {@code JOINED}: the child entities from the root to it, in order; empty for the others */
	public List<Part> parts() {
		return parts;
	}

	void parts(List<Part> parts) {
		this.parts = List.copyOf(parts);
	}

	/** @return the relations of its own class (not those of its parent) */
	public List<Relation> declared() {
		return declared;
	}

	/** @return it and the entity classes that extend it, at any depth */
	public List<EntityType> subtree() {
		List<EntityType> all = new ArrayList<>();
		all.add(this);
		for (EntityType s : subTypes) all.addAll(s.subtree());
		return all;
	}

	@Override
	public String toString() {
		return type.getSimpleName() + " (" + name + ")";
	}
}
