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
			// null: a class of the unit that is not an entity (an embeddable, a converter…)
			if (descriptor == null) continue;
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
		for (EntityType type : model.byType.values()) {
			for (Relation r : type.relations()) {
				if (!r.many() || r.target() == null) continue;
				for (Relation back : r.target().relations()) {
					if (!back.many() && back.targetType().isAssignableFrom(type.type()) && back.from().equals(r.to()) && back.to().equals(r.from())) {
						r.inverse(back);
					}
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
		int before = errors.size();
		List<Attribute> attributes = new ArrayList<>();
		List<Attribute> ids = new ArrayList<>();
		FieldDescriptor generated = null;
		int idFields = 0;
		boolean embeddedId = false;
		for (FieldDescriptor f : d.fields()) {
			String at = where + "." + f.field().getName();
			try {
				switch (f.kind()) {
					case ID, BASIC -> {
						Attribute a = basic(f, domain, at, errors);
						if (a == null) continue;
						attributes.add(a);
						if (f.kind() == FieldKind.ID) {
							ids.add(a);
							idFields++;
							if (f.generation() != null) generated = f;
						}
					}
					case EMBEDDED, EMBEDDED_ID -> {
						List<Attribute> flat = new ArrayList<>();
						boolean id = f.kind() == FieldKind.EMBEDDED_ID;
						flatten(f, List.of(), List.of(), f.name(), "", f.overrides(), id, domain, at, flat, errors);
						attributes.addAll(flat);
						if (id) {
							ids.addAll(flat);
							embeddedId = true;
						}
					}
					case ONE, MANY -> {
						// after: the relations need the type
					}
				}
			} catch (PersistenceError e) {
				errors.add(at + ": " + e.getMessage());
			}
		}
		EntityType.IdShape shape = shape(d, idFields, embeddedId, where, errors);
		if (shape == null || errors.size() > before) return null;
		ids = ordered(ids, domain, where, errors);
		if (ids == null) return null;
		EntityType.Generation generation = generation(generated, shape, domain, where, errors);
		Embeddable idClass = null;
		Map<String, Accessor> idClassFields = new LinkedHashMap<>();
		if (shape == EntityType.IdShape.ID_CLASS) {
			idClass = Embeddable.of(d.idClass());
			for (Attribute a : ids) {
				String field = a.root().field().getName();
				Accessor in = idClass.field(field);
				if (in == null || in.field().getType() != a.field().getType()) {
					errors.add(where + ": the @IdClass " + d.idClass().getSimpleName() + " has no field " + field + " of type " + a.field().getType().getSimpleName());
				} else {
					idClassFields.put(field, in);
				}
			}
		}
		if (generation == null || errors.size() > before) return null;
		EntityType type = new EntityType(d.type(), d.name(), ids, shape, idClass, idClassFields, generation, d.constructor(),
			new ArrayList<>(domain.properties().keySet()));
		type.attributes().addAll(attributes);
		for (FieldDescriptor f : d.fields()) {
			if (f.kind() != FieldKind.ONE && f.kind() != FieldKind.MANY) continue;
			String at = where + "." + f.field().getName();
			try {
				relation(type, domain, f, at, errors);
			} catch (PersistenceError e) {
				errors.add(at + ": " + e.getMessage());
			}
		}
		return type;
	}

	private static Attribute basic(FieldDescriptor f, DomainEntity domain, String at, List<String> errors) {
		if (!domain.properties().containsKey(f.name())) {
			errors.add(at + ": " + domain.name() + " has no property " + f.name() + " (@Transient if it is not one)");
			return null;
		}
		return Attribute.of(f.name(), Accessor.of(f.field()), f.value());
	}

	/**
	 * The fields of an embedded value as attributes of the entity: the property of each is the one of its
	 * {@code @AttributeOverride}, else the prefix and its name ({@code addressStreet}) or its name ({@code street}), the
	 * one the domain has (its name first for an id).
	 */
	private static void flatten(FieldDescriptor f, List<Accessor> path, List<Embeddable> holders, String prefix, String inner,
		Map<String, String> overrides, boolean id, DomainEntity domain, String at, List<Attribute> out, List<String> errors) {
		List<Accessor> to = new ArrayList<>(path);
		to.add(Accessor.of(f.field()));
		List<Embeddable> through = new ArrayList<>(holders);
		through.add(Embeddable.of(f.field().getType()));
		for (FieldDescriptor g : f.fields()) {
			String in = inner.isEmpty() ? g.field().getName() : inner + "." + g.field().getName();
			String here = at + "." + g.field().getName();
			switch (g.kind()) {
				case EMBEDDED -> {
					Map<String, String> all = new LinkedHashMap<>(overrides);
					g.overrides().forEach((k, v) -> all.putIfAbsent(g.field().getName() + "." + k, v));
					flatten(g, to, through, prefix + capitalize(g.name()), in, all, id, domain, here, out, errors);
				}
				case BASIC, ID -> {
					String property = property(overrides.get(in), prefix + capitalize(g.name()), g.name(), id, domain);
					if (property == null) {
						errors.add(here + ": " + domain.name() + " has no property " + (overrides.containsKey(in) ? overrides.get(in)
							: prefix + capitalize(g.name()) + " nor " + g.name()) + " (@AttributeOverride names it)");
						continue;
					}
					List<Accessor> leaf = new ArrayList<>(to);
					leaf.add(Accessor.of(g.field()));
					out.add(new Attribute(property, leaf, through, g.value()));
				}
				default -> errors.add(here + ": a relation inside an embeddable is not supported");
			}
		}
	}

	private static String property(String override, String prefixed, String bare, boolean id, DomainEntity domain) {
		if (override != null) return domain.properties().containsKey(override) ? override : null;
		String first = id ? bare : prefixed;
		String second = id ? prefixed : bare;
		if (domain.properties().containsKey(first)) return first;
		if (domain.properties().containsKey(second)) return second;
		return null;
	}

	private static String capitalize(String name) {
		return name.isEmpty() ? name : Character.toUpperCase(name.charAt(0)) + name.substring(1);
	}

	private static EntityType.IdShape shape(EntityDescriptor d, int idFields, boolean embeddedId, String where, List<String> errors) {
		if (embeddedId) {
			if (idFields > 0) {
				errors.add(where + ": an @EmbeddedId and an @Id together");
				return null;
			}
			return EntityType.IdShape.EMBEDDED;
		}
		if (idFields == 0) {
			errors.add(where + " has no @Id");
			return null;
		}
		if (d.idClass() != null) return EntityType.IdShape.ID_CLASS;
		if (idFields > 1) {
			errors.add(where + ": several @Id need an @IdClass (or an @EmbeddedId)");
			return null;
		}
		return EntityType.IdShape.SIMPLE;
	}

	/** The attributes of the id in the order of the primary key of the domain, which they have to be */
	private static List<Attribute> ordered(List<Attribute> ids, DomainEntity domain, String where, List<String> errors) {
		List<String> names = ids.stream().map(Attribute::name).toList();
		if (domain.primaryKey().isEmpty()) return ids;
		if (!new java.util.HashSet<>(names).equals(new java.util.HashSet<>(domain.primaryKey()))) {
			errors.add(where + ": the id (" + String.join(", ", names) + ") is not the primary key of " + domain.name() + " ("
				+ String.join(", ", domain.primaryKey()) + ")");
			return null;
		}
		List<Attribute> sorted = new ArrayList<>();
		for (String p : domain.primaryKey()) sorted.add(ids.get(names.indexOf(p)));
		return sorted;
	}

	private static EntityType.Generation generation(FieldDescriptor generated, EntityType.IdShape shape, DomainEntity domain, String where,
		List<String> errors) {
		if (generated == null) return EntityType.Generation.NONE;
		String field = where + "." + generated.field().getName();
		if (shape != EntityType.IdShape.SIMPLE) {
			errors.add(field + ": a part of a composite id can't be generated");
			return null;
		}
		Class<?> type = generated.field().getType();
		boolean uuid = type == java.util.UUID.class;
		String strategy = generated.generation();
		if ("UUID".equals(strategy) || ("AUTO".equals(strategy) && uuid)) {
			if (!uuid && type != String.class) {
				errors.add(field + ": a UUID is generated in a UUID or a String, not a " + type.getSimpleName());
				return null;
			}
			return EntityType.Generation.UUID;
		}
		// IDENTITY, SEQUENCE, TABLE, AUTO: λORM generates it (autoIncrement, or the sequence of the mapping)
		if (!domain.properties().get(generated.name()).autoIncrement()) {
			errors.add(field + ": the id is generated (" + strategy + "), but " + domain.name() + "." + generated.name() + " is not autoIncrement in the domain");
			return null;
		}
		return EntityType.Generation.SOURCE;
	}

	private static void relation(EntityType type, DomainEntity domain, FieldDescriptor f, String at, List<String> errors) {
		DomainRelation relation = domain.relations().get(f.name());
		if (relation == null) {
			errors.add(at + ": " + type.name() + " has no relation " + f.name());
		} else if (relation.from().isEmpty() || relation.from().size() != relation.to().size()) {
			errors.add(at + ": the relation " + f.name() + " has no key (from and to)");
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
