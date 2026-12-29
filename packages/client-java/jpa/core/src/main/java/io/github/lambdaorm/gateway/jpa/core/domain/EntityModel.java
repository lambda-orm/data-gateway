package io.github.lambdaorm.gateway.jpa.core.domain;

import io.github.lambdaorm.gateway.jpa.core.domain.DomainEntity.DomainRelation;
import io.github.lambdaorm.gateway.jpa.core.domain.FieldDescriptor.FieldKind;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * The entity classes of a persistence unit, checked against the domain of the gateway: an entity, a property or a
 * relation the domain doesn't have is an error when the model is made, not in the first query. All the problems go
 * together in one error.
 */
public final class EntityModel {
	private final Map<Class<?>, EntityType> byType = new LinkedHashMap<>();
	private final Map<Class<?>, Unassociated> unassociated = new LinkedHashMap<>();
	private final List<String> warnings = new ArrayList<>();

	private EntityModel() {
	}

	/**
	 * @param classes the entity classes, as an adapter of metadata read them
	 * @param domain the entities of the domain of the gateway
	 * @return the model
	 * @throws PersistenceError of kind MODEL, with every problem found
	 */
	public static EntityModel of(Collection<EntityDescriptor> classes, Collection<DomainEntity> domain) {
		return of(classes, domain, false);
	}

	/**
	 * @param classes the entity classes
	 * @param domain the entities of the domain of λORM
	 * @param lenient a class whose entity is not in the domain is left out (not associated) instead of an error: using
	 *        it fails, with why
	 * @return the model
	 * @throws PersistenceError of kind MODEL when the classes are not the domain
	 */
	public static EntityModel of(Collection<EntityDescriptor> classes, Collection<DomainEntity> domain, boolean lenient) {
		Map<String, DomainEntity> entities = new LinkedHashMap<>();
		for (DomainEntity e : domain) entities.put(e.name(), e);
		EntityModel model = new EntityModel();
		List<String> errors = new ArrayList<>();
		// the superclasses first: a subclass reads on its parent
		List<EntityDescriptor> sorted = new ArrayList<>();
		for (EntityDescriptor descriptor : classes) {
			// null: a class of the unit that is not an entity (an embeddable, a converter…)
			if (descriptor != null) sorted.add(descriptor);
		}
		sorted.sort(java.util.Comparator.comparingInt(x -> depth(x.type())));
		for (EntityDescriptor descriptor : sorted) {
			EntityType parent = descriptor.name() == null ? null : model.get(descriptor.type().getSuperclass());
			if (lenient && parent == null && descriptor.name() != null && !entities.containsKey(descriptor.name())) {
				model.unassociated.put(descriptor.type(), new Unassociated(descriptor.name(), descriptor.type().getName() + " is not associated: the domain of the gateway has no entity "
					+ descriptor.name() + " (lambdaorm.gateway.validation is lenient)"));
				continue;
			}
			if (lenient && descriptor.type().getSuperclass() != null && model.unassociated.containsKey(descriptor.type().getSuperclass())) {
				model.unassociated.put(descriptor.type(), new Unassociated(descriptor.name(), descriptor.type().getName() + " is not associated: its superclass is not"));
				continue;
			}
			// lenient: a class with problems is left out with them, not an error of the unit
			List<String> own = lenient ? new ArrayList<>() : errors;
			EntityType type = parent != null ? readSub(descriptor, parent, entities, own) : read(descriptor, entities, own);
			if (lenient && !own.isEmpty()) {
				model.unassociated.put(descriptor.type(), new Unassociated(descriptor.name(), descriptor.type().getName() + " is not associated: "
					+ String.join("; ", own) + " (lambdaorm.gateway.validation is lenient)"));
				continue;
			}
			if (type != null) {
				type.entityName(descriptor.name());
				model.byType.put(descriptor.type(), type);
			}
		}
		hierarchies(model, entities, errors);
		// lenient: a class whose relations have problems (its target left out…) is left out too, until none has
		while (lenient) {
			boolean removed = false;
			for (EntityType type : List.copyOf(model.byType.values())) {
				List<String> own = new ArrayList<>();
				relations(model, type, entities, own);
				if (!own.isEmpty()) {
					model.byType.remove(type.type());
					model.unassociated.put(type.type(), new Unassociated(type.entityName(), type.type().getName() + " is not associated: "
						+ String.join("; ", own) + " (lambdaorm.gateway.validation is lenient)"));
					removed = true;
				}
			}
			if (!removed) break;
		}
		for (EntityType type : model.byType.values()) relations(model, type, entities, errors);
		// the derived identities: the id of the other entity
		for (EntityType type : model.byType.values()) {
			List<Attribute> derived = new ArrayList<>(type.ids());
			for (Attribute[] pair : type.mapsIds()) derived.add(pair[1]);
			for (Attribute a : derived) {
				if (!(a instanceof DerivedAttribute d) || d.target() != null) continue;
				EntityType target = model.byType.get(d.targetType());
				String problem = target == null ? null : d.target(target);
				if (problem != null) errors.add(problem);
			}
		}
		for (EntityType type : model.byType.values()) {
			for (Relation r : type.declared()) {
				if (!r.many() && !r.mappedOne() || !r.ofEntities() || r.target() == null || r.manyToMany()) continue;
				for (Relation back : r.target().relations()) {
					if (!back.many() && !back.mappedOne() && back.targetType().isAssignableFrom(type.type()) && back.from().equals(r.to()) && back.to().equals(r.from())) {
						r.inverse(back);
					}
				}
			}
		}
		check(model, sorted, entities);
		if (!errors.isEmpty()) {
			throw new PersistenceError(PersistenceError.Kind.MODEL, "the entity classes are not the domain of the gateway:\n  " + String.join("\n  ", errors));
		}
		return model;
	}

	/** The relations of an entity class resolved on the model: their targets, keys, order, links; their problems */
	private static void relations(EntityModel model, EntityType type, Map<String, DomainEntity> entities, List<String> errors) {
		{
			for (Relation r : type.declared()) {
				if (!r.ofEntities()) continue;
				EntityType target = model.byType.get(r.targetType());
				r.target(target);
				if (target == null) {
					errors.add(r + ": " + r.targetType().getName() + " is not an entity of the persistence unit");
					continue;
				}
				if (r.mapKey() != null) key(r, target, errors);
				if (r.orderBy() != null) {
					List<Attribute> by = r.orderBy().isBlank() ? target.ids() : target.attributes();
					r.sort(sort(r.orderBy(), by, r.toString(), errors));
				}
				if (r.manyToMany()) {
					link(type, r, target, entities, errors);
					continue;
				}
				DomainEntity.DomainRelation domainRelation = entities.get(home(type)).relations().get(r.name());
				r.left(domainRelation.left());
				String entity = domainRelation.entity();
				if (!target.name().equals(entity) && !home(target).equals(entity)) {
					errors.add(r + ": the relation " + r.name() + " of " + type.name() + " is of the entity " + entity + ", not of " + target.name());
				}
			}
		}
	}

	/**
	 * @param type a class
	 * @return it is an entity class itself (not one that extends an entity)
	 */
	public boolean isEntity(Class<?> type) {
		return byType.containsKey(type);
	}

	/**
	 * @param type a class
	 * @return the entity of the class, or of the class it extends; null when there is none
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
		if (entity == null && type != null) {
			for (Class<?> c = type; c != null && c != Object.class; c = c.getSuperclass()) {
				if (unassociated.containsKey(c)) throw new PersistenceError(PersistenceError.Kind.MODEL, unassociated.get(c).why());
			}
		}
		if (entity == null) {
			throw new PersistenceError(PersistenceError.Kind.ARGUMENT, (type == null ? "null" : type.getName()) + " is not an entity of the persistence unit");
		}
		return entity;
	}

	private final Map<EntityType, Boolean> byId = new java.util.concurrent.ConcurrentHashMap<>();

	/**
	 * @param type an entity
	 * @return its id is all the others need of it: no relation, nor link, takes another of its properties as its key
	 */
	public boolean referencedById(EntityType type) {
		return byId.computeIfAbsent(type, t -> {
			java.util.Set<String> ids = new java.util.HashSet<>();
			for (Attribute a : t.ids()) ids.add(a.name());
			for (EntityType other : byType.values()) {
				for (Relation r : other.relations()) {
					if (r.target() != t) continue;
					if (!ids.containsAll(r.link() != null ? r.link().targetProperties() : r.many() || r.mappedOne() ? List.of() : r.to())) return false;
				}
			}
			return true;
		});
	}

	/** @return what the checks found that is not an error: rules of JPA, types and nullability (§3.4) */
	public List<String> warnings() {
		return Collections.unmodifiableList(warnings);
	}

	/**
	 * The warnings: the rules of JPA this provider doesn't need (final, the constructor, equals of the id), the types of
	 * the fields against those of the properties of λORM, a primitive on a property that may be null.
	 */
	private static void check(EntityModel model, List<EntityDescriptor> descriptors, Map<String, DomainEntity> entities) {
		for (EntityDescriptor d : descriptors) {
			EntityType type = model.byType.get(d.type());
			if (type == null) continue;
			Checks.rules(type, d.constructor(), model.warnings);
		}
		for (EntityType type : model.byType.values()) {
			List<String> homes = new ArrayList<>();
			homes.add(type.name());
			for (EntityType.Part part : type.parts()) homes.add(part.entity());
			for (Attribute a : type.attributes()) {
				// an inherited attribute is checked on the class that declares it
				if (type.superType() != null && type.superType().attributes().contains(a)) continue;
				DomainEntity.DomainProperty property = null;
				for (String home : homes) {
					DomainEntity e = entities.get(home);
					if (e != null && e.properties().containsKey(a.name())) property = e.properties().get(a.name());
				}
				if (property == null) continue;
				String at = a.root().field().getDeclaringClass().getName() + "." + a.fieldPath();
				if (!Checks.compatible(property.type(), a.value())) {
					Class<?> java = a.value().converter() != null ? a.value().converter().sourceType() : a.value().type();
					model.warnings.add(at + ": a " + java.getSimpleName() + " on the property " + a.name() + " of λORM, of type "
						+ (property.type() == null ? "string" : property.type()));
				}
				if (a.field().getType().isPrimitive() && !property.required() && !type.ids().contains(a) && a != type.version()) {
					model.warnings.add(at + ": a " + a.field().getType() + " on the property " + a.name() + " that may be null (a null is read as its zero)");
				}
			}
		}
	}

	private static int depth(Class<?> type) {
		int depth = 0;
		for (Class<?> c = type; c != null; c = c.getSuperclass()) depth++;
		return depth;
	}

	/**
	 * @param entityName the name of an entity in JPA (its {@code @Entity(name)}), or the simple name of its class
	 * @return its entity, or null
	 */
	public EntityType byName(String entityName) {
		for (EntityType t : byType.values()) {
			if (t.entityName().equals(entityName)) return t;
		}
		for (EntityType t : byType.values()) {
			if (entityName.equals(t.jpaName())) return t;
		}
		for (EntityType t : byType.values()) {
			if (t.type().getSimpleName().equals(entityName)) return t;
		}
		return null;
	}

	/** @return the entity classes left out (lenient), for the metamodel: it is of the classes, not of the domain */
	public java.util.Set<Class<?>> unassociatedTypes() {
		return java.util.Collections.unmodifiableSet(unassociated.keySet());
	}

	/**
	 * @param entityName the name of an entity class (its {@code @Entity(name)} or its simple name)
	 * @return why it is not associated (lenient validation), or null
	 */
	public String unassociated(String entityName) {
		for (Map.Entry<Class<?>, Unassociated> e : unassociated.entrySet()) {
			if (e.getValue().name().equals(entityName) || e.getKey().getSimpleName().equals(entityName)) return e.getValue().why();
		}
		return null;
	}

	/** A class left out by the lenient validation: its entity name, and why */
	private record Unassociated(String name, String why) {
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
		Attribute version = null;
		int idFields = 0;
		boolean embeddedId = false;
		Set<String> derivedFrom = new LinkedHashSet<>();
		// the parts of the id a relation gives (@MapsId): the property of its key, by their path in the embedded id
		// (empty: the id)
		Map<String, String> mapped = new LinkedHashMap<>();
		for (FieldDescriptor f : d.fields()) {
			if (f.mapsId() == null) continue;
			DomainEntity.DomainRelation relation = domain.relations().get(f.name());
			if (relation == null || relation.many() || relation.from().size() != relation.to().size()) continue;
			if (relation.from().size() == 1) {
				mapped.put(f.mapsId(), relation.from().get(0));
			} else {
				for (int i = 0; i < relation.from().size(); i++) {
					mapped.put((f.mapsId().isEmpty() ? "" : f.mapsId() + ".") + relation.to().get(i), relation.from().get(i));
				}
			}
		}
		Map<TableMapping.Secondary, List<String>> inSecondary = new LinkedHashMap<>();
		for (FieldDescriptor f : d.fields()) {
			String at = where + "." + f.field().getName();
			try {
				switch (f.kind()) {
					case VERSION -> {
						Attribute a = basic(f, domain, at, errors);
						if (a == null) continue;
						if (!EntityType.versionType(f.field().getType())) {
							errors.add(at + ": a @Version is an int, a long, a short (or their classes), a Timestamp, an Instant or a LocalDateTime");
							continue;
						}
						if (version != null) errors.add(at + ": a second @Version");
						version = a;
						attributes.add(a);
					}
					case ID, BASIC -> {
						TableMapping.Secondary secondary = secondaryOf(f, d.table(), at, errors);
						if (secondary != null) {
							// a field of a secondary table: a property of its entity
							if (f.kind() == FieldKind.ID) errors.add(at + ": an id in a secondary table (@Column(table)) is not supported");
							DomainEntity in = entities.get(secondary.entityName());
							if (in == null) {
								errors.add(at + ": the domain has no entity " + secondary.entityName() + " (of the @SecondaryTable " + secondary.table() + ")");
								continue;
							}
							Attribute a = basic(f, in, at, errors);
							if (a == null) continue;
							attributes.add(a);
							inSecondary.computeIfAbsent(secondary, k -> new ArrayList<>()).add(a.name());
							continue;
						}
						// an id a relation gives (@MapsId): the property of its key
						Attribute a = f.kind() == FieldKind.ID && mapped.containsKey("") && domain.properties().containsKey(mapped.get(""))
							? Attribute.of(mapped.get(""), f.accessor(), f.value()) : basic(f, domain, at, errors);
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
						Map<String, String> overrides = new LinkedHashMap<>(f.overrides());
						if (id) mapped.forEach((path, property) -> {
							if (!path.isEmpty()) overrides.putIfAbsent(path, property);
						});
						flatten(f, List.of(), List.of(), f.name(), "", overrides, id, domain, at, flat, errors);
						attributes.addAll(flat);
						if (id) {
							ids.addAll(flat);
							embeddedId = true;
						}
					}
					case ONE -> {
						// a relation of the id (a derived identity): its key, a part of the id (the relation is read after)
						if (!f.derived()) continue;
						DomainEntity.DomainRelation relation = domain.relations().get(f.name());
						if (relation == null || relation.many() || relation.from().size() != relation.to().size()) continue;
						for (int i = 0; i < relation.from().size(); i++) {
							ids.add(new DerivedAttribute(relation.from().get(i), f.accessor(), f.target(), relation.to().get(i)));
						}
						derivedFrom.add(f.name());
						idFields++;
					}
					case MANY, MANY_TO_MANY, ELEMENTS -> {
						// after: the relations need the type
					}
				}
			} catch (PersistenceError e) {
				errors.add(at + ": " + e.getMessage());
			}
		}
		// the id of the entity of one relation, alone: its id (the class of its id is the one of that entity)
		EntityType.IdShape shape = derivedFrom.size() == 1 && idFields == 1 ? EntityType.IdShape.DERIVED : shape(d, idFields, embeddedId, where, errors);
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
				if (a instanceof DerivedAttribute && in != null) {
					// its type: the one of the id of the other entity
					idClassFields.put(field, in);
				} else if (in == null || in.field().getType() != a.field().getType()) {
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
		type.version(version);
		type.inheritance(inheritance(d.inheritance(), where, errors));
		type.discriminator(d.discriminatorColumn());
		type.discriminatorValue(d.discriminatorValue() != null ? d.discriminatorValue() : d.name());
		type.secondaries(secondaries(domain, inSecondary, entities, where, errors));
		if (generation != EntityType.Generation.SOURCE) {
			type.assigned(type.attributes().stream().map(Attribute::name)
				.filter(n -> domain.properties().containsKey(n) && domain.properties().get(n).autoIncrement()).toList());
		}
		relations(type, domain, d.fields(), entities, where, errors);
		// the parts of the id a relation gives (@MapsId): copied from the id of its entity
		for (FieldDescriptor f : d.fields()) {
			if (f.mapsId() == null) continue;
			DomainEntity.DomainRelation relation = domain.relations().get(f.name());
			if (relation == null || relation.many()) continue;
			for (int i = 0; i < relation.from().size(); i++) {
				String property = relation.from().get(i);
				Attribute id = ids.stream().filter(a -> a.name().equals(property)).findFirst().orElse(null);
				if (id == null) {
					errors.add(where + "." + f.field().getName() + ": @MapsId: the id has no part of the key " + property + " of the relation");
					continue;
				}
				type.mapsIds().add(new Attribute[] { id, new DerivedAttribute(property, f.accessor(), f.target(), relation.to().get(i)) });
			}
		}
		for (FieldDescriptor f : d.fields()) {
			if (f.kind() == FieldKind.BASIC || f.kind() == FieldKind.ID || f.kind() == FieldKind.VERSION) written(type, f, List.of(f.name()));
		}
		type.settleReadOnly();
		return type;
	}

	/** The properties of a field an insert or an update doesn't write ({@code insertable}, {@code updatable}) */
	private static void written(EntityType type, FieldDescriptor f, List<String> properties) {
		if (!f.mapping().insertable()) type.readOnly(f.name(), properties, true);
		if (!f.mapping().updatable()) type.readOnly(f.name(), properties, false);
	}

	private static EntityType.Inheritance inheritance(String strategy, String where, List<String> errors) {
		if (strategy == null) return EntityType.Inheritance.NONE;
		if ("JOINED".equals(strategy)) return EntityType.Inheritance.JOINED;
		if ("TABLE_PER_CLASS".equals(strategy)) errors.add(where + ": @Inheritance(TABLE_PER_CLASS) is not supported (SINGLE_TABLE and JOINED are)");
		return EntityType.Inheritance.SINGLE_TABLE;
	}

	/** The relations (and collections of values) of the fields of a class, on the entity of the domain they are in */
	private static void relations(EntityType type, DomainEntity domain, List<FieldDescriptor> fields, Map<String, DomainEntity> entities, String where,
		List<String> errors) {
		for (FieldDescriptor given : fields) {
			FieldDescriptor f = given;
			if (f.mayBeViaLinks() && (domain.relations().get(f.name()) == null || !domain.relations().get(f.name()).many())) {
				// a @OneToMany by a table of links (the default of JPA): the entity has no list of its name
				f = f.viaLinks();
			}
			if (f.kind() == FieldKind.ELEMENTS) {
				try {
					elements(type, domain, f, entities, where + "." + f.field().getName(), errors);
				} catch (PersistenceError e) {
					errors.add(where + "." + f.field().getName() + ": " + e.getMessage());
				}
				continue;
			}
			if (f.kind() == FieldKind.MANY_TO_MANY) {
				if (f.target() == null) {
					errors.add(where + "." + f.field().getName() + ": the class of the entities of the relation is not known (List<…> or targetEntity)");
				} else {
					Relation r = new Relation(f.accessor(), f.name(), f.target(), f.eager(), f.cascade(), f.mappedBy(), f.link());
					r.order(f.orderBy(), null);
					r.mapKey(f.mapKey());
					if (f.orderColumn() != null) errors.add(where + "." + f.field().getName() + ": @OrderColumn of a @ManyToMany is not supported (@OrderBy is)");
					type.relations().add(r);
					type.declared().add(r);
				}
				continue;
			}
			if (f.kind() != FieldKind.ONE && f.kind() != FieldKind.MANY) continue;
			String at = where + "." + f.field().getName();
			try {
				relation(type, domain, f, entities, at, errors);
			} catch (PersistenceError e) {
				errors.add(at + ": " + e.getMessage());
			}
		}
	}

	/**
	 * A subclass of an entity class: its id is the one of the root; its own fields are properties of its entity
	 * ({@code SINGLE_TABLE}: its own if the domain has it, else the one of the root) or of its child entity
	 * ({@code JOINED}: the one of its name, with a relation to one to its parent's entity).
	 */
	private static EntityType readSub(EntityDescriptor d, EntityType parent, Map<String, DomainEntity> entities, List<String> errors) {
		String where = d.type().getName();
		EntityType root = parent.root();
		if (d.constructor() == null && !java.lang.reflect.Modifier.isAbstract(d.type().getModifiers())) {
			errors.add(where + " has no constructor without arguments");
			return null;
		}
		List<FieldDescriptor> own = d.fields().stream().filter(f -> !f.field().getDeclaringClass().isAssignableFrom(parent.type())).toList();
		for (FieldDescriptor f : own) {
			if (f.kind() == FieldKind.ID || f.kind() == FieldKind.EMBEDDED_ID) errors.add(where + "." + f.field().getName() + ": the id of a subclass is the one of its root");
			if (f.kind() == FieldKind.VERSION) errors.add(where + "." + f.field().getName() + ": the @Version of a hierarchy is the one of its root");
		}
		String name;
		DomainEntity domain;
		List<String> properties = new ArrayList<>();
		List<EntityType.Part> parts = new ArrayList<>(parent.parts());
		if (root.inheritance() == EntityType.Inheritance.JOINED) {
			domain = entities.get(d.name());
			if (domain == null) {
				errors.add(where + ": JOINED: the domain has no entity " + d.name() + " (the child entity of the subclass)");
				return null;
			}
			String parentEntity = parts.isEmpty() ? root.name() : parts.get(parts.size() - 1).entity();
			DomainRelation up = null;
			for (DomainRelation r : domain.relations().values()) {
				if (!r.many() && r.entity().equals(parentEntity) && !r.from().isEmpty()) up = r;
			}
			DomainRelation down = null;
			if (up != null) {
				for (DomainRelation r : entities.get(parentEntity).relations().values()) {
					if (r.entity().equals(domain.name()) && r.from().equals(up.to()) && r.to().equals(up.from())) down = r;
				}
			}
			if (up == null || down == null) {
				errors.add(where + ": JOINED: " + domain.name() + " needs a relation to one to " + parentEntity + " by its key (and " + parentEntity
					+ " the one back, that λORM completes)");
				return null;
			}
			parts.add(new EntityType.Part(domain.name(), down.name(), up.from(), up.to(), List.copyOf(domain.properties().keySet())));
			name = root.name();
			properties.addAll(parent.properties());
			for (String prop : domain.properties().keySet()) {
				if (!properties.contains(prop)) properties.add(prop);
			}
		} else {
			name = entities.containsKey(d.name()) ? d.name() : root.name();
			domain = entities.get(name);
			properties.addAll(domain.properties().keySet());
		}
		int before = errors.size();
		EntityType t = EntityType.sub(parent, d.type(), name, d.constructor(), properties);
		t.parts(parts);
		t.secondaries(parent.secondaries());
		t.assigned(parent.assigned());
		t.discriminatorValue(d.discriminatorValue() != null ? d.discriminatorValue() : d.name());
		for (FieldDescriptor f : own) {
			String at = where + "." + f.field().getName();
			try {
				switch (f.kind()) {
					case BASIC -> {
						if (f.mapping().table() != null && (d.table().table() == null || !f.mapping().table().equalsIgnoreCase(d.table().table()))) {
							errors.add(at + ": a field of a subclass in a secondary table (@Column(table)) is not supported");
							continue;
						}
						Attribute a = basic(f, domain, at, errors);
						if (a != null) t.attributes().add(a);
					}
					case EMBEDDED -> flatten(f, List.of(), List.of(), f.name(), "", f.overrides(), false, domain, at, t.attributes(), errors);
					default -> {
						// the relations, after
					}
				}
			} catch (PersistenceError e) {
				errors.add(at + ": " + e.getMessage());
			}
		}
		relations(t, domain, own, entities, where, errors);
		for (FieldDescriptor f : own) {
			if (f.kind() == FieldKind.BASIC) written(t, f, List.of(f.name()));
		}
		t.settleReadOnly();
		return errors.size() > before ? null : t;
	}

	/**
	 * The hierarchies, once every class is read: one without a strategy is {@code SINGLE_TABLE}; its discriminator is
	 * the property of its {@code @DiscriminatorColumn}, else {@code dtype} if the domain has it (needed when classes
	 * share an entity); each class registers its value.
	 */
	private static void hierarchies(EntityModel model, Map<String, DomainEntity> entities, List<String> errors) {
		for (EntityType root : model.byType.values()) {
			if (root.superType() != null || root.subTypes().isEmpty()) continue;
			if (root.inheritance() == EntityType.Inheritance.NONE) {
				for (EntityType t : root.subtree()) t.inheritance(EntityType.Inheritance.SINGLE_TABLE);
			}
			DomainEntity domain = entities.get(root.name());
			String column = root.discriminator();
			if (column != null && !domain.properties().containsKey(column)) {
				// DTYPE, the default of @DiscriminatorColumn, as the domain writes it (dtype)
				for (String prop : domain.properties().keySet()) {
					if (prop.equalsIgnoreCase(column)) column = prop;
				}
			}
			if (column != null && !domain.properties().containsKey(column)) {
				errors.add(root + ": @DiscriminatorColumn(name = \"" + column + "\"): " + root.name() + " has no property " + column);
				column = null;
			}
			if (column == null) {
				for (String prop : domain.properties().keySet()) {
					if (prop.equalsIgnoreCase("dtype")) column = prop;
				}
			}
			root.discriminator(column);
			boolean shared = root.inheritance() == EntityType.Inheritance.SINGLE_TABLE
				&& root.subtree().stream().anyMatch(t -> t != root && t.name().equals(root.name()));
			if (column == null && shared) {
				errors.add(root + ": SINGLE_TABLE: the classes share the entity " + root.name() + ": @DiscriminatorColumn(name = \"…\") names the property that says the class");
			}
			for (EntityType t : root.subtree()) {
				if (t.discriminatorValue() == null) continue;
				EntityType other = root.byDiscriminator(t.discriminatorValue());
				if (other != null && other != t) {
					errors.add(t + ": the value of the discriminator " + t.discriminatorValue() + " is the one of " + other + " too (@DiscriminatorValue)");
				}
				root.register(t.discriminatorValue(), t);
			}
		}
	}

	/** @return the entity of the domain a class keeps its own properties and relations in */
	static String home(EntityType type) {
		return type.parts().isEmpty() ? type.name() : type.parts().get(type.parts().size() - 1).entity();
	}


	/**
	 * The entity of links of a many-to-many between A and B: one with a relation to one A and one to one B (the one of
	 * {@code @JoinTable(name)}, else the only one, an intermediate first), and the list of A to it (λORM completes it).
	 * The side with mappedBy takes the relations the other way.
	 */
	private static void link(EntityType a, Relation r, EntityType b, Map<String, DomainEntity> entities, List<String> errors) {
		String at = r + ": @ManyToMany";
		// the side of mappedBy: the entity of links of the side that owns it (its @JoinTable)
		String linkEntity = r.linkEntity();
		if (linkEntity.isEmpty() && r.mappedBy() != null) {
			for (Relation x : b.relations()) {
				if ((x.toString().endsWith("." + r.mappedBy()) || x.name().equals(r.mappedBy())) && x.manyToMany()) linkEntity = x.linkEntity();
			}
		}
		List<DomainEntity> candidates = new ArrayList<>();
		for (DomainEntity e : entities.values()) {
			if (!linkEntity.isEmpty() && !e.name().equals(linkEntity)) continue;
			if (toOne(e, a.name()).isEmpty() || toOne(e, b.name()).isEmpty()) continue;
			// to itself: an entity with two relations to it
			if (a.name().equals(b.name()) && toOne(e, a.name()).size() < 2) continue;
			candidates.add(e);
		}
		if (candidates.size() > 1) {
			List<DomainEntity> intermediate = candidates.stream().filter(DomainEntity::intermediate).toList();
			if (!intermediate.isEmpty()) candidates = intermediate;
		}
		if (candidates.size() != 1) {
			errors.add(at + (candidates.isEmpty() ? ": the domain has no entity of links between " + a.name() + " and " + b.name()
				: ": several entities of links between " + a.name() + " and " + b.name() + " (" + String.join(", ", candidates.stream().map(DomainEntity::name).toList())
					+ "): @JoinTable(name = \"…\") names one"));
			return;
		}
		if (r.mappedBy() != null) {
			Relation owner = null;
			for (Relation x : b.relations()) {
				if (x.toString().endsWith("." + r.mappedBy()) || x.name().equals(r.mappedBy())) owner = x;
			}
			if (owner == null || !owner.manyToMany() || owner.mappedBy() != null || !owner.targetType().isAssignableFrom(a.type())) {
				errors.add(at + "(mappedBy = \"" + r.mappedBy() + "\"): " + b.type().getSimpleName()
					+ " has no @ManyToMany " + r.mappedBy() + " of " + a.type().getSimpleName() + " that owns the link (without mappedBy)");
				return;
			}
		}
		DomainEntity e = candidates.get(0);
		List<DomainRelation> toA = toOne(e, a.name());
		List<DomainRelation> toB = toOne(e, b.name());
		DomainRelation ra;
		DomainRelation rb;
		if (a.name().equals(b.name())) {
			// to itself: the owner takes the first relation as its own, the other side the second one
			if (toA.size() < 2) {
				errors.add(at + ": " + e.name() + " needs two relations to " + a.name());
				return;
			}
			boolean owner = r.mappedBy() == null;
			ra = toA.get(owner ? 0 : 1);
			rb = toA.get(owner ? 1 : 0);
		} else {
			if (toA.size() != 1 || toB.size() != 1) {
				errors.add(at + ": " + e.name() + " has several relations to " + a.name() + " or to " + b.name());
				return;
			}
			ra = toA.get(0);
			rb = toB.get(0);
		}
		DomainRelation list = null;
		for (DomainRelation x : entities.get(a.name()).relations().values()) {
			if (x.many() && x.entity().equals(e.name()) && x.from().equals(ra.to()) && x.to().equals(ra.from())) list = x;
		}
		if (list == null) {
			errors.add(at + ": " + a.name() + " has no relation to the list of its " + e.name());
			return;
		}
		r.link(new Relation.Link(e.name(), list.name(), rb.name(), ra.from(), ra.to(), rb.from(), rb.to(), r.mappedBy() == null));
	}

	/**
	 * A collection of values: the relation of the domain with its name, a list to a child entity; a basic value is the
	 * property of its {@code @Column}, else the only property of the child that is not the key of the owner nor
	 * generated; the fields of an embeddable one are the properties of their names (or of their overrides), those of an
	 * embedded value inside it flattened as in an entity.
	 */
	private static void elements(EntityType type, DomainEntity domain, FieldDescriptor f, Map<String, DomainEntity> entities, String at,
		List<String> errors) {
		DomainRelation relation = domain.relations().get(f.name());
		if (relation == null || !relation.many()) {
			errors.add(at + ": @ElementCollection is a list relation of " + type.name() + " to the entity of its values; it has no " + f.name());
			return;
		}
		DomainEntity child = entities.get(relation.entity());
		if (child == null) {
			errors.add(at + ": the domain has no entity " + relation.entity());
			return;
		}
		Relation.Elements elements;
		if (f.value() != null) {
			String property = f.overrides().get("");
			if (property == null) {
				List<String> candidates = child.properties().values().stream()
					.filter(p -> !relation.to().contains(p.name()) && !p.autoIncrement() && !p.name().equals(f.orderColumn()))
					.map(DomainEntity.DomainProperty::name).toList();
				if (candidates.size() != 1) {
					errors.add(at + ": which property of " + child.name() + " is the value? " + candidates + " (@Column(name = \"…\"))");
					return;
				}
				property = candidates.get(0);
			} else if (!child.properties().containsKey(property)) {
				errors.add(at + ": " + child.name() + " has no property " + property);
				return;
			}
			elements = new Relation.Elements(child.name(), relation.to(), relation.from(), property, f.value(), null, List.of());
		} else {
			Embeddable embeddable = Embeddable.of(f.target());
			List<Attribute> fields = new ArrayList<>();
			for (FieldDescriptor g : f.fields()) {
				if (g.kind() == FieldKind.EMBEDDED) {
					// an embedded value inside the value: its fields flattened, by a path from the value
					Map<String, String> all = new LinkedHashMap<>(f.overrides());
					g.overrides().forEach((k, v) -> all.putIfAbsent(g.field().getName() + "." + k, v));
					flatten(g, List.of(), List.of(), g.name(), g.field().getName(), all, false, child, at + "." + g.field().getName(), fields, errors);
					continue;
				}
				if (g.kind() != FieldKind.BASIC && g.kind() != FieldKind.ID) {
					errors.add(at + "." + g.field().getName() + ": only basic and embedded fields in the values of an @ElementCollection");
					continue;
				}
				String property = property(f.overrides().get(g.field().getName()), g.name(), g.name(), true, child);
				if (property == null) {
					errors.add(at + "." + g.field().getName() + ": " + child.name() + " has no property " + g.name());
					continue;
				}
				fields.add(Attribute.of(property, g.accessor(), g.value()));
			}
			elements = new Relation.Elements(child.name(), relation.to(), relation.from(), null, null, embeddable, fields);
		}
		Relation r = new Relation(f.accessor(), f.name(), elements, f.eager());
		r.order(f.orderBy(), f.orderColumn());
		if (f.orderColumn() != null && !child.properties().containsKey(f.orderColumn())) {
			errors.add(at + ": " + child.name() + " has no property " + f.orderColumn() + " (@OrderColumn)");
		}
		if (f.orderBy() != null) r.sort(sort(f.orderBy(), elements.property() != null ? null : elements.fields(), at, errors));
		type.relations().add(r);
		type.declared().add(r);
	}

	/**
	 * The keys of an {@code @OrderBy}: {@code "name desc, address.city"}, the attributes by the names of their fields (a
	 * path for one inside an embedded value); empty: the id (or the value itself).
	 */
	private static List<Relation.Sort> sort(String orderBy, List<Attribute> attributes, String at, List<String> errors) {
		List<Relation.Sort> sort = new ArrayList<>();
		if (orderBy.isBlank()) {
			if (attributes == null) return List.of(new Relation.Sort(null, false));
			for (Attribute a : attributes) sort.add(new Relation.Sort(a, false));
			return sort;
		}
		for (String part : orderBy.split(",")) {
			String[] words = part.trim().split("\\s+");
			// @OrderBy("DESC") of a collection of basic values: by the value
			if (attributes == null && words.length == 1 && (words[0].equalsIgnoreCase("asc") || words[0].equalsIgnoreCase("desc"))) {
				sort.add(new Relation.Sort(null, words[0].equalsIgnoreCase("desc")));
				continue;
			}
			boolean desc = words.length > 1 && words[1].equalsIgnoreCase("desc");
			Attribute found = null;
			if (attributes != null) {
				for (Attribute a : attributes) {
					// a field of an embedded value of the values: its path (zipcode.zip); a property of a getter (getZipCode):
					// its name, in any case
					String path = fieldPath(a).toLowerCase(java.util.Locale.ROOT);
					String wanted = words[0].toLowerCase(java.util.Locale.ROOT);
					if (path.equals(wanted) || path.endsWith("." + wanted)) found = a;
				}
			}
			if (found == null) {
				errors.add(at + ": @OrderBy(\"" + orderBy + "\"): no field " + words[0]
					+ (attributes == null ? "" : " (" + String.join(", ", attributes.stream().map(EntityModel::fieldPath).toList()) + ")"));
				continue;
			}
			sort.add(new Relation.Sort(found, desc));
		}
		return sort;
	}

	/** The key of the entities of a Map: the attribute of {@code @MapKey(name)}, or else their id */
	private static void key(Relation r, EntityType target, List<String> errors) {
		if (r.mapKey().isEmpty()) return;
		for (Attribute a : target.attributes()) {
			if (fieldPath(a).equals(r.mapKey())) {
				r.keyAttribute(a);
				return;
			}
		}
		errors.add(r + ": @MapKey(name = \"" + r.mapKey() + "\"): " + target.type().getSimpleName() + " has no field " + r.mapKey());
	}

	/** The names of the fields of the path of an attribute: {@code name}, {@code address.city} */
	private static String fieldPath(Attribute a) {
		return a.fieldPath();
	}

	/** The relations to one of an entity to another one */
	private static List<DomainRelation> toOne(DomainEntity e, String other) {
		return e.relations().values().stream().filter(x -> !x.many() && x.entity().equals(other) && !x.from().isEmpty()).toList();
	}

	/**
	 * The secondary table of a basic field ({@code @Column(table)}): null for one of the primary table (without a table,
	 * or the one of its {@code @Table})
	 */
	private static TableMapping.Secondary secondaryOf(FieldDescriptor f, TableMapping table, String at, List<String> errors) {
		String name = f.mapping().table();
		if (name == null || table.table() != null && name.equalsIgnoreCase(table.table())) return null;
		TableMapping.Secondary secondary = table.secondary(name);
		if (secondary == null && table.table() == null && table.secondaryTables().isEmpty()) return null;
		if (secondary == null) errors.add(at + ": @Column(table = \"" + name + "\") is not a @SecondaryTable of the class");
		return secondary;
	}

	/**
	 * The secondary tables of an entity class with fields in them: each one by the relation of the entity to its
	 * entity (the one back of λORM, of the key of the secondary one to the key of the entity)
	 */
	private static List<EntityType.Secondary> secondaries(DomainEntity domain, Map<TableMapping.Secondary, List<String>> inSecondary,
		Map<String, DomainEntity> entities, String where, List<String> errors) {
		List<EntityType.Secondary> out = new ArrayList<>();
		java.util.Set<String> seen = new java.util.HashSet<>(domain.properties().keySet());
		for (Map.Entry<TableMapping.Secondary, List<String>> e : inSecondary.entrySet()) {
			String entity = e.getKey().entityName();
			DomainRelation found = null;
			for (DomainRelation r : domain.relations().values()) {
				if (r.entity().equals(entity) && !r.from().isEmpty() && r.from().equals(domain.primaryKey())) found = r;
			}
			if (found == null) {
				errors.add(where + ": @SecondaryTable " + e.getKey().table() + ": " + domain.name() + " needs a relation to " + entity
					+ " by its key (the one back of a relation of " + entity + " to it, that λORM completes)");
				continue;
			}
			for (String property : e.getValue()) {
				if (!seen.add(property)) {
					errors.add(where + ": @SecondaryTable " + e.getKey().table() + ": the property " + property + " of " + entity + " is one of "
						+ domain.name() + " or of another secondary table too");
				}
			}
			out.add(new EntityType.Secondary(e.getKey().table(), entity, found.name(), found.to(), found.from(), List.copyOf(e.getValue())));
		}
		return out;
	}

	private static Attribute basic(FieldDescriptor f, DomainEntity domain, String at, List<String> errors) {
		if (!domain.properties().containsKey(f.name())) {
			errors.add(at + ": " + domain.name() + " has no property " + f.name() + " (@Transient if it is not one)");
			return null;
		}
		return Attribute.of(f.name(), f.accessor(), f.value());
	}

	/**
	 * The fields of an embedded value as attributes of the entity: the property of each is the one of its
	 * {@code @AttributeOverride}, else the prefix and its name ({@code addressStreet}) or its name ({@code street}), the
	 * one the domain has (its name first for an id).
	 */
	private static void flatten(FieldDescriptor f, List<Accessor> path, List<Embeddable> holders, String prefix, String inner,
		Map<String, String> overrides, boolean id, DomainEntity domain, String at, List<Attribute> out, List<String> errors) {
		List<Accessor> to = new ArrayList<>(path);
		to.add(f.accessor());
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
					leaf.add(g.accessor());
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

	/**
	 * @param lazy the relations to one LAZY aren't read with their entity; those that are a part of its id always are
	 *     (its key is the one of the other entity)
	 */
	public void lazyToOne(boolean lazy) {
		for (EntityType type : entities()) {
			for (Relation r : type.relations()) {
				boolean ofId = type.ids().stream().anyMatch(a -> a instanceof DerivedAttribute d && d.relationField().equals(r.fieldName()));
				r.lazyOne(lazy && !ofId);
			}
		}
	}

	private static void relation(EntityType type, DomainEntity domain, FieldDescriptor f, Map<String, DomainEntity> entities, String at,
		List<String> errors) {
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
			Relation r = new Relation(f.accessor(), f.name(), relation.many(), f.target(), relation.from(), relation.to(), f.eager(),
				f.cascade(), f.orphanRemoval());
			r.order(f.orderBy(), f.orderColumn());
			r.mapKey(f.mapKey());
			r.mapKeyColumn(f.mapKeyColumn(), f.mapKeyWrites());
			r.mappedOne(!relation.many() && f.mapping().mappedBy() != null);
			if (!relation.many() && !r.mappedOne()) written(type, f, relation.from());
			if (f.orderColumn() != null && !entities.get(relation.entity()).properties().containsKey(f.orderColumn())) {
				errors.add(at + ": " + relation.entity() + " has no property " + f.orderColumn() + " (@OrderColumn)");
			}
			if (f.mapKeyColumn() != null && !entities.get(relation.entity()).properties().containsKey(f.mapKeyColumn())) {
				errors.add(at + ": " + relation.entity() + " has no property " + f.mapKeyColumn() + " (@MapKeyColumn)");
			}
			type.relations().add(r);
			type.declared().add(r);
		}
	}
}
