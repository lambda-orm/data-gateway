package io.github.lambdaorm.gateway.jpa.core.domain;

import io.github.lambdaorm.gateway.jpa.core.domain.DomainEntity.DomainRelation;
import io.github.lambdaorm.gateway.jpa.core.domain.FieldDescriptor.FieldKind;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * The entity classes of a persistence unit, checked against the domain of the gateway: an entity, a property or a
 * relation the domain doesn't have is an error when the model is made, not in the first query. All the problems go
 * together in one error.
 */
public final class EntityModel {
	private final Map<Class<?>, EntityType> byType = new LinkedHashMap<>();

	private EntityModel() {
	}

	/**
	 * @param classes the entity classes, as an adapter of metadata read them
	 * @param domain the entities of the domain of the gateway
	 * @return the model
	 * @throws PersistenceError of kind MODEL, with every problem found
	 */
	public static EntityModel of(Collection<EntityDescriptor> classes, Collection<DomainEntity> domain) {
		Map<String, DomainEntity> entities = new LinkedHashMap<>();
		for (DomainEntity e : domain) entities.put(e.name(), e);
		EntityModel model = new EntityModel();
		List<String> errors = new ArrayList<>();
		for (EntityDescriptor descriptor : classes) {
			EntityType type = read(descriptor, entities, errors);
			if (type != null) model.byType.put(descriptor.type(), type);
		}
		for (EntityType type : model.byType.values()) {
			for (Relation r : type.relations()) {
				EntityType target = model.byType.get(r.targetType());
				r.target(target);
				if (target == null) {
					errors.add(r + ": " + r.targetType().getName() + " is not an entity of the persistence unit");
					continue;
				}
				String entity = entities.get(type.name()).relations().get(r.name()).entity();
				if (!target.name().equals(entity)) {
					errors.add(r + ": the relation " + r.name() + " of " + type.name() + " is of the entity " + entity + ", not of " + target.name());
				}
			}
		}
		if (!errors.isEmpty()) {
			throw new PersistenceError(PersistenceError.Kind.MODEL, "the entity classes are not the domain of the gateway:\n  " + String.join("\n  ", errors));
		}
		return model;
	}

	/**
	 * @param type a class
	 * @return its entity (or the one of a superclass), or null
	 */
	public EntityType get(Class<?> type) {
		for (Class<?> c = type; c != null && c != Object.class; c = c.getSuperclass()) {
			EntityType entity = byType.get(c);
			if (entity != null) return entity;
		}
		return null;
	}

	/**
	 * @param type a class
	 * @return its entity
	 * @throws PersistenceError of kind ARGUMENT when it is not one
	 */
	public EntityType require(Class<?> type) {
		EntityType entity = type == null ? null : get(type);
		if (entity == null) {
			throw new PersistenceError(PersistenceError.Kind.ARGUMENT, (type == null ? "null" : type.getName()) + " is not an entity of the persistence unit");
		}
		return entity;
	}

	/** @return the entities */
	public Collection<EntityType> entities() {
		return Collections.unmodifiableCollection(byType.values());
	}

	private static EntityType read(EntityDescriptor d, Map<String, DomainEntity> entities, List<String> errors) {
		String where = d.type().getName();
		d.problems().forEach(p -> errors.add(where + ": " + p));
		if (d.name() == null) {
			errors.add(where + " is not an entity (@Entity)");
			return null;
		}
		DomainEntity domain = entities.get(d.name());
		if (domain == null) {
			errors.add(where + ": the domain has no entity " + d.name() + " (@Entity(name = \"…\") is the name of the entity of λORM); it has "
				+ String.join(", ", entities.keySet()));
			return null;
		}
		if (d.constructor() == null) {
			errors.add(where + " has no constructor without arguments");
			return null;
		}
		List<FieldDescriptor> ids = d.fields().stream().filter(f -> f.kind() == FieldKind.ID).toList();
		if (ids.size() != 1) {
			errors.add(where + (ids.isEmpty() ? " has no @Id" : ": more than one @Id is not supported yet"));
			return null;
		}
		FieldDescriptor id = ids.get(0);
		String field = where + "." + id.field().getName();
		if (domain.primaryKey() != null && !domain.primaryKey().equals(id.name())) {
			errors.add(field + ": the @Id is not the primary key of " + d.name() + " (" + domain.primaryKey() + ")");
		}
		boolean identity = id.generation() != null;
		if (identity) {
			if (!"IDENTITY".equals(id.generation()) && !"AUTO".equals(id.generation())) {
				errors.add(field + ": the generation " + id.generation() + " is not supported: IDENTITY, the autoIncrement of λORM");
			} else if (!Boolean.TRUE.equals(domain.properties().get(id.name()))) {
				errors.add(field + ": the id is generated, but " + d.name() + "." + id.name() + " is not autoIncrement in the domain");
			}
		}
		Attribute idAttribute;
		EntityType type;
		try {
			idAttribute = new Attribute(Accessor.of(id.field()), id.name(), id.ordinal());
			type = new EntityType(d.type(), d.name(), idAttribute, identity, d.constructor(), new ArrayList<>(domain.properties().keySet()));
		} catch (PersistenceError e) {
			errors.add(where + ": " + e.getMessage());
			return null;
		}
		for (FieldDescriptor f : d.fields()) {
			String at = where + "." + f.field().getName();
			try {
				add(type, domain, f, at, idAttribute, errors);
			} catch (PersistenceError e) {
				errors.add(at + ": " + e.getMessage());
			}
		}
		return type;
	}

	private static void add(EntityType type, DomainEntity domain, FieldDescriptor f, String at, Attribute idAttribute, List<String> errors) {
		switch (f.kind()) {
			case ID, BASIC -> {
				if (!domain.properties().containsKey(f.name())) {
					errors.add(at + ": " + type.name() + " has no property " + f.name() + " (@Transient if it is not one)");
				} else {
					type.attributes().add(f.kind() == FieldKind.ID ? idAttribute : new Attribute(Accessor.of(f.field()), f.name(), f.ordinal()));
				}
			}
			case ONE, MANY -> {
				DomainRelation relation = domain.relations().get(f.name());
				if (relation == null) {
					errors.add(at + ": " + type.name() + " has no relation " + f.name());
				} else if (relation.from() == null || relation.to() == null) {
					errors.add(at + ": the relation " + f.name() + " has a composite key, not supported yet");
				} else if (relation.many() != (f.kind() == FieldKind.MANY)) {
					errors.add(at + ": the relation " + f.name() + " of " + type.name()
						+ (relation.many() ? " is a list (@OneToMany)" : " is to one entity (@ManyToOne or @OneToOne)"));
				} else if (f.target() == null) {
					errors.add(at + ": the class of the entities of the relation is not known (List<…> or targetEntity)");
				} else {
					type.relations().add(new Relation(Accessor.of(f.field()), f.name(), relation.many(), f.target(), relation.from(), relation.to(), f.eager(),
						f.cascade(), f.orphanRemoval()));
				}
			}
		}
	}
}
