package io.github.lambdaorm.gateway.jpa;

import com.fasterxml.jackson.annotation.JsonProperty;
import com.fasterxml.jackson.databind.JsonNode;
import jakarta.persistence.Embedded;
import jakarta.persistence.EmbeddedId;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.IdClass;
import jakarta.persistence.ManyToMany;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.OneToMany;
import jakarta.persistence.OneToOne;
import jakarta.persistence.PersistenceException;
import jakarta.persistence.Transient;
import java.lang.reflect.Constructor;
import java.lang.reflect.Field;
import java.lang.reflect.Modifier;
import java.lang.reflect.ParameterizedType;
import java.lang.reflect.Type;
import java.util.ArrayList;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * The entity classes of a persistence unit, read from their annotations of JPA and checked against the domain of the
 * gateway: an entity, a property or a relation the domain doesn't have is an error when the factory is created, not in
 * the first query. The names are those of the domain: {@code @Entity(name)} is the entity of λORM (the simple name of
 * the class by default) and the name of a field is its property or relation (or the one of its {@code @JsonProperty},
 * as {@code dgw build -l java --jpa} writes them); {@code @Table}, {@code @Column} and
 * {@code @JoinColumn} are not needed (λORM maps the domain to the sources) and are ignored.
 */
final class Model {
	private final Map<Class<?>, EntityInfo> byType = new LinkedHashMap<>();

	private Model() {
	}

	/**
	 * @param classes the entity classes
	 * @param domain the entities of the domain of the gateway
	 * @return the model, checked
	 * @throws PersistenceException with every problem found
	 */
	static Model of(Collection<Class<?>> classes, List<? extends JsonNode> domain) {
		Map<String, JsonNode> entities = new LinkedHashMap<>();
		for (JsonNode e : domain) entities.put(e.path("name").asText(), e);
		Model model = new Model();
		List<String> errors = new ArrayList<>();
		for (Class<?> type : classes) {
			EntityInfo info = model.read(type, entities, errors);
			if (info != null) model.byType.put(type, info);
		}
		for (EntityInfo info : model.byType.values()) {
			for (RelationInfo r : info.relations) {
				r.target = model.byType.get(r.targetType);
				if (r.target == null) {
					errors.add(r + ": " + r.targetType.getName() + " is not an entity of the persistence unit");
				} else {
					String entity = relationOf(entities.get(info.name), r.name).path("entity").asText();
					if (!r.target.name.equals(entity)) {
						errors.add(r + ": the relation " + r.name + " of " + info.name + " is of the entity " + entity + ", not of " + r.target.name);
					}
				}
			}
		}
		if (!errors.isEmpty()) {
			throw new PersistenceException("the entity classes are not the domain of the gateway:\n  " + String.join("\n  ", errors));
		}
		return model;
	}

	EntityInfo get(Class<?> type) {
		for (Class<?> c = type; c != null && c != Object.class; c = c.getSuperclass()) {
			EntityInfo info = byType.get(c);
			if (info != null) return info;
		}
		return null;
	}

	EntityInfo require(Class<?> type) {
		EntityInfo info = type == null ? null : get(type);
		if (info == null) throw new IllegalArgumentException((type == null ? "null" : type.getName()) + " is not an entity of the persistence unit");
		return info;
	}

	Collection<EntityInfo> entities() {
		return byType.values();
	}

	private static JsonNode relationOf(JsonNode entity, String name) {
		for (JsonNode r : entity.path("relations")) {
			if (r.path("name").asText().equals(name)) return r;
		}
		return null;
	}

	private static JsonNode propertyOf(JsonNode entity, String name) {
		for (JsonNode p : entity.path("properties")) {
			if (p.path("name").asText().equals(name)) return p;
		}
		return null;
	}

	/** A key of λORM: a text, or a list of one text; a composite key is null */
	private static String single(JsonNode key) {
		if (key == null) return null;
		if (key.isTextual()) return key.asText();
		if (key.isArray() && key.size() == 1) return key.get(0).asText();
		return null;
	}

	private EntityInfo read(Class<?> type, Map<String, JsonNode> entities, List<String> errors) {
		Entity entity = type.getAnnotation(Entity.class);
		if (entity == null) {
			errors.add(type.getName() + " has no @Entity");
			return null;
		}
		String name = entity.name().isEmpty() ? type.getSimpleName() : entity.name();
		JsonNode domain = entities.get(name);
		if (domain == null) {
			errors.add(type.getName() + ": the domain has no entity " + name + " (@Entity(name = \"…\") is the name of the entity of λORM); it has "
				+ String.join(", ", entities.keySet()));
			return null;
		}
		if (type.isAnnotationPresent(IdClass.class)) {
			errors.add(type.getName() + ": @IdClass is not supported yet (a single @Id)");
			return null;
		}
		Constructor<?> constructor;
		try {
			constructor = type.getDeclaredConstructor();
			constructor.setAccessible(true);
		} catch (NoSuchMethodException e) {
			errors.add(type.getName() + " has no constructor without arguments");
			return null;
		}
		List<Field> fields = fields(type);
		Field idField = null;
		for (Field f : fields) {
			if (f.isAnnotationPresent(EmbeddedId.class)) errors.add(type.getName() + "." + f.getName() + ": @EmbeddedId is not supported yet (a single @Id)");
			if (f.isAnnotationPresent(Id.class)) {
				if (idField != null) errors.add(type.getName() + ": more than one @Id is not supported yet");
				idField = f;
			}
		}
		if (idField == null) {
			errors.add(type.getName() + " has no @Id");
			return null;
		}
		String primaryKey = single(domain.get("primaryKey"));
		if (primaryKey == null) {
			for (JsonNode p : domain.path("properties")) {
				if (p.path("primaryKey").asBoolean(false)) primaryKey = p.path("name").asText();
			}
		}
		if (primaryKey != null && !primaryKey.equals(nameOf(idField))) {
			errors.add(type.getName() + "." + idField.getName() + ": the @Id is not the primary key of " + name + " (" + primaryKey + ")");
		}
		JsonNode idProperty = propertyOf(domain, nameOf(idField));
		boolean identity = false;
		GeneratedValue generated = idField.getAnnotation(GeneratedValue.class);
		if (generated != null) {
			if (generated.strategy() != GenerationType.IDENTITY && generated.strategy() != GenerationType.AUTO) {
				errors.add(type.getName() + "." + idField.getName() + ": @GeneratedValue(strategy = " + generated.strategy()
					+ ") is not supported: IDENTITY, the autoIncrement of λORM");
			} else if (idProperty != null && !idProperty.path("autoIncrement").asBoolean(false)) {
				errors.add(type.getName() + "." + idField.getName() + ": @GeneratedValue, but " + name + "." + nameOf(idField)
					+ " is not autoIncrement in the domain");
			}
			identity = true;
		}
		EntityInfo info = new EntityInfo(type, name, new EntityInfo.Attribute(idField, nameOf(idField)), identity, constructor);
		for (JsonNode p : domain.path("properties")) info.properties.add(p.path("name").asText());
		for (Field f : fields) {
			String where = type.getName() + "." + f.getName();
			if (f.isAnnotationPresent(Embedded.class)) {
				errors.add(where + ": @Embedded is not supported yet");
				continue;
			}
			if (f.isAnnotationPresent(ManyToMany.class)) {
				errors.add(where + ": @ManyToMany is not supported: map the entity of the link, with two @ManyToOne");
				continue;
			}
			OneToMany oneToMany = f.getAnnotation(OneToMany.class);
			ManyToOne manyToOne = f.getAnnotation(ManyToOne.class);
			OneToOne oneToOne = f.getAnnotation(OneToOne.class);
			if (oneToMany == null && manyToOne == null && oneToOne == null) {
				if (propertyOf(domain, nameOf(f)) == null) {
					errors.add(where + ": " + name + " has no property " + nameOf(f) + " (@Transient if it is not one)");
				} else {
					info.attributes.add(new EntityInfo.Attribute(f, nameOf(f)));
				}
				continue;
			}
			JsonNode relation = relationOf(domain, nameOf(f));
			if (relation == null) {
				errors.add(where + ": " + name + " has no relation " + nameOf(f));
				continue;
			}
			boolean many = "manyToOne".equals(relation.path("type").asText());
			String from = single(relation.get("from"));
			String to = single(relation.get("to"));
			if (from == null || to == null) {
				errors.add(where + ": the relation " + nameOf(f) + " has a composite key, not supported yet");
				continue;
			}
			if (oneToMany != null) {
				if (!many) errors.add(where + ": @OneToMany, but the relation " + nameOf(f) + " of " + name + " is to one entity (@ManyToOne or @OneToOne)");
				if (!Collection.class.isAssignableFrom(f.getType())) errors.add(where + ": @OneToMany needs a List, a Set or a Collection");
				Class<?> target = oneToMany.targetEntity() != void.class ? oneToMany.targetEntity() : elementOf(f);
				if (target == null) {
					errors.add(where + ": the class of the entities of the collection is not known (List<…> or targetEntity)");
					continue;
				}
				info.relations.add(new RelationInfo(f, true, target, from, to, oneToMany.fetch() == FetchType.EAGER, oneToMany.cascade(),
					oneToMany.orphanRemoval()));
			} else {
				if (many) errors.add(where + ": the relation " + nameOf(f) + " of " + name + " is a list (@OneToMany)");
				boolean eager = manyToOne != null ? manyToOne.fetch() == FetchType.EAGER : oneToOne.fetch() == FetchType.EAGER;
				Class<?> declared = manyToOne != null ? manyToOne.targetEntity() : oneToOne.targetEntity();
				info.relations.add(new RelationInfo(f, false, declared != void.class ? declared : f.getType(), from, to, eager,
					manyToOne != null ? manyToOne.cascade() : oneToOne.cascade(), oneToOne != null && oneToOne.orphanRemoval()));
			}
		}
		return info;
	}

	/** The name of a field in the domain: the one of its {@code @JsonProperty}, or its own */
	static String nameOf(Field field) {
		JsonProperty json = field.getAnnotation(JsonProperty.class);
		return json != null && !json.value().isEmpty() ? json.value() : field.getName();
	}

	/** The persistent fields of a class and its superclasses: not static, not transient, not @Transient */
	private static List<Field> fields(Class<?> type) {
		List<Class<?>> chain = new ArrayList<>();
		for (Class<?> c = type; c != null && c != Object.class; c = c.getSuperclass()) chain.add(0, c);
		List<Field> fields = new ArrayList<>();
		for (Class<?> c : chain) {
			for (Field f : c.getDeclaredFields()) {
				int m = f.getModifiers();
				if (Modifier.isStatic(m) || Modifier.isTransient(m) || f.isSynthetic() || f.isAnnotationPresent(Transient.class)) continue;
				f.setAccessible(true);
				fields.add(f);
			}
		}
		return fields;
	}

	private static Class<?> elementOf(Field field) {
		Type generic = field.getGenericType();
		if (generic instanceof ParameterizedType p && p.getActualTypeArguments().length == 1
			&& p.getActualTypeArguments()[0] instanceof Class<?> c) {
			return c;
		}
		return null;
	}
}
