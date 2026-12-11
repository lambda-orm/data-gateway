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
		ID_CLASS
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

	EntityType(Class<?> type, String name, List<Attribute> ids, IdShape shape, Embeddable idClass, Map<String, Accessor> idClassFields,
		Generation generation, Constructor<?> constructor, List<String> properties) {
		this.type = type;
		this.name = name;
		this.ids = List.copyOf(ids);
		this.shape = shape;
		this.idClass = idClass;
		this.idClassFields = idClassFields == null ? Map.of() : Map.copyOf(idClassFields);
		this.generation = generation;
		this.creator = Accessor.creator(constructor);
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
		try {
			return (Object) creator.invokeExact();
		} catch (RuntimeException | Error e) {
			throw e;
		} catch (Throwable e) {
			throw new PersistenceError(PersistenceError.Kind.STATE, "the entity " + type.getName() + " can't be created: " + e.getMessage());
		}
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
			case ID_CLASS -> {
				Object id = null;
				for (Attribute a : ids) {
					Object v = a.get(entity);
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
			if (v == null) return null;
			key.add(a.value().toJson(v));
		}
		return key;
	}

	/**
	 * @param id an id the application gives (to find): a value of the id field (or one Jackson converts to it), an
	 *     instance of the embedded id, or of the class of the id
	 * @return its key
	 * @throws PersistenceError (ARGUMENT) when it is not an id of the entity
	 */
	public ArrayNode keyOfId(Object id) {
		if (id == null) throw new PersistenceError(PersistenceError.Kind.ARGUMENT, "the id is null");
		ArrayNode key = JsonNodeFactory.instance.arrayNode();
		if (shape == IdShape.SIMPLE) {
			key.add(ids.get(0).value().normalize(id));
			return key;
		}
		if (!idType().isInstance(id)) {
			throw new PersistenceError(PersistenceError.Kind.ARGUMENT, "the id of " + name + " is a " + idType().getName() + ", not a " + id.getClass().getName());
		}
		for (Attribute a : ids) {
			Object v = shape == IdShape.EMBEDDED ? a.getFrom(id, 1) : idClassFields.get(a.root().field().getName()).get(id);
			if (v == null) throw new PersistenceError(PersistenceError.Kind.ARGUMENT, "the id of " + name + " has no " + a.name());
			key.add(a.value().toJson(v));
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
			key.add(a.value().toJson(a.value().fromJson(v)));
		}
		return key;
	}

	/**
	 * Gives a new entity the id the provider generates (a UUID), when it has none.
	 *
	 * @param entity the entity
	 */
	public void generate(Object entity) {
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

	@Override
	public String toString() {
		return type.getSimpleName() + " (" + name + ")";
	}
}
