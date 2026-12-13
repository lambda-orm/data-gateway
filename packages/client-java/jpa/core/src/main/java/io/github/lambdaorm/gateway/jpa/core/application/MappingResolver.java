package io.github.lambdaorm.gateway.jpa.core.application;

import io.github.lambdaorm.gateway.jpa.core.domain.DomainEntity;
import io.github.lambdaorm.gateway.jpa.core.domain.DomainEntity.DomainRelation;
import io.github.lambdaorm.gateway.jpa.core.domain.EntityDescriptor;
import io.github.lambdaorm.gateway.jpa.core.domain.EntityMapping;
import io.github.lambdaorm.gateway.jpa.core.domain.FieldDescriptor;
import io.github.lambdaorm.gateway.jpa.core.domain.FieldDescriptor.FieldKind;
import io.github.lambdaorm.gateway.jpa.core.domain.FieldMapping;
import io.github.lambdaorm.gateway.jpa.core.domain.TableMapping;
import java.util.ArrayList;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * The association by the mapping (P1a of the analysis, §3.1): the classes of a JPA application that name their tables
 * and columns ({@code @Table}, {@code @Column}, {@code @JoinColumn}, {@code @JoinTable}, {@code @CollectionTable}) are
 * associated with the entities of λORM that map those tables and columns, whatever their names in the domain (a schema
 * of {@code dgw introspect}, of another application). It gives the descriptors the names of the domain; the binding
 * ({@code EntityModel}) is the same. A class whose entity name is in the domain and names no table stays associated by
 * its names, as before.
 */
public final class MappingResolver {
	private final Map<String, DomainEntity> domain = new LinkedHashMap<>();
	private final Map<String, EntityMapping> mappings;
	/** the entity of each table, by its name in lower case */
	private final Map<String, String> byTable = new LinkedHashMap<>();
	private final Map<Class<?>, String> entityOf = new LinkedHashMap<>();
	private final Map<Class<?>, EntityDescriptor> byClass = new LinkedHashMap<>();

	private MappingResolver(Collection<DomainEntity> domain, Map<String, EntityMapping> mappings) {
		for (DomainEntity e : domain) this.domain.put(e.name(), e);
		this.mappings = mappings;
		for (EntityMapping m : mappings.values()) {
			if (m.table() != null) byTable.putIfAbsent(m.table().toLowerCase(Locale.ROOT), m.entity());
		}
	}

	/**
	 * @param descriptors the classes of the unit
	 * @return whether some class names its tables or columns, or its entity is not one of the domain: the mapping is needed
	 */
	public static boolean needed(Collection<EntityDescriptor> descriptors, Collection<DomainEntity> domain) {
		List<String> names = domain.stream().map(DomainEntity::name).toList();
		for (EntityDescriptor d : descriptors) {
			if (d == null || d.name() == null) continue;
			if (d.table().table() != null || !names.contains(d.name())) return true;
		}
		return false;
	}

	/**
	 * @param descriptors the classes of the unit
	 * @param domain the domain of the gateway
	 * @param mappings the mapping of its entities
	 * @return the descriptors, with the names of the domain of the entities that map their tables and columns
	 */
	public static List<EntityDescriptor> resolve(List<EntityDescriptor> descriptors, Collection<DomainEntity> domain, Map<String, EntityMapping> mappings) {
		MappingResolver r = new MappingResolver(domain, mappings);
		for (EntityDescriptor d : descriptors) {
			if (d != null && d.name() != null) r.byClass.put(d.type(), d);
		}
		// the entities first: the relations need those of their targets
		for (EntityDescriptor d : r.byClass.values()) r.entityOf.put(d.type(), r.entity(d));
		List<EntityDescriptor> out = new ArrayList<>();
		for (EntityDescriptor d : descriptors) {
			if (d == null || d.name() == null) {
				out.add(d);
				continue;
			}
			out.add(r.associate(d));
		}
		return out;
	}

	// ---- entities

	/** The entity of a class: the one of its table, else its own name */
	private String entity(EntityDescriptor d) {
		String table = d.table().table();
		if (table != null) {
			String e = byTable.get(table.toLowerCase(Locale.ROOT));
			if (e != null) return e;
		} else if (domain.containsKey(d.name())) {
			return d.name();
		} else if (singleTableSubclass(d)) {
			// its table is the one of its root, not one named as the class
			return d.name();
		} else {
			// the default table of JPA: the name of the entity
			String e = byTable.get(d.name().toLowerCase(Locale.ROOT));
			if (e != null) return e;
		}
		// a subclass of SINGLE_TABLE without an entity of its own: the one of its root (the binding takes it)
		return d.name();
	}

	/** @return a subclass of an entity of a hierarchy in one table (SINGLE_TABLE, the default) */
	private boolean singleTableSubclass(EntityDescriptor d) {
		EntityDescriptor root = null;
		for (Class<?> c = d.type().getSuperclass(); c != null && c != Object.class; c = c.getSuperclass()) {
			if (byClass.containsKey(c)) root = byClass.get(c);
		}
		return root != null && (root.inheritance() == null || root.inheritance().equalsIgnoreCase("SINGLE_TABLE"));
	}

	/** The entity a class keeps its own fields in: its own, else (SINGLE_TABLE) the one of the entity class above it */
	private String home(Class<?> type) {
		for (Class<?> c = type; c != null && c != Object.class; c = c.getSuperclass()) {
			String e = entityOf.get(c);
			if (e != null && domain.containsKey(e)) return e;
		}
		return entityOf.get(type);
	}

	/** the entity name of JPA of the class being associated: the default collection table is {@code <name>_<field>} */
	private String jpaName;

	private EntityDescriptor associate(EntityDescriptor d) {
		jpaName = d.name();
		String name = entityOf.get(d.type());
		DomainEntity e = domain.get(home(d.type()));
		if (e == null) return d;
		List<FieldDescriptor> fields = new ArrayList<>();
		for (FieldDescriptor f : d.fields()) {
			// a field the class inherits is kept in the entity of the class that declares it; one of a secondary table, in
			// the entity of that table
			DomainEntity in = domain.get(home(declaring(f, d)));
			TableMapping.Secondary secondary = f.mapping().table() == null || f.kind() == FieldKind.MANY_TO_MANY || f.kind() == FieldKind.ELEMENTS ? null
				: byClass.get(declaring(f, d)).table().secondary(f.mapping().table());
			if (secondary != null && domain.get(secondaryEntity(secondary)) != null) in = domain.get(secondaryEntity(secondary));
			fields.add(field(in != null ? in : e, f));
		}
		String discriminator = d.discriminatorColumn() == null ? null : propertyOf(e, d.discriminatorColumn(), d.discriminatorColumn());
		List<TableMapping.Secondary> secondaries = new ArrayList<>();
		for (TableMapping.Secondary s : d.table().secondaryTables()) secondaries.add(new TableMapping.Secondary(s.table(), s.primaryKeyJoinColumns(), secondaryEntity(s)));
		return d.associated(name, fields, discriminator).withTable(d.table().withSecondaryTables(secondaries));
	}

	/** The entity of a secondary table: the one that maps it, else the one of its name */
	private String secondaryEntity(TableMapping.Secondary s) {
		String e = byTable.get(s.table().toLowerCase(Locale.ROOT));
		return e != null ? e : s.table();
	}

	/** The entity class that declares a field: the class, or an entity class above it */
	private Class<?> declaring(FieldDescriptor f, EntityDescriptor d) {
		Class<?> declared = f.field().getDeclaringClass();
		for (Class<?> c = declared; c != null && c != Object.class; c = c.getSuperclass()) {
			if (byClass.containsKey(c)) return c;
		}
		// a mapped superclass: the class itself
		return d.type();
	}

	// ---- fields

	private FieldDescriptor field(DomainEntity e, FieldDescriptor f) {
		FieldMapping m = f.mapping();
		switch (f.kind()) {
			case ID, BASIC, VERSION -> {
				String column = m.column() != null ? m.column() : f.field().getName();
				String property = propertyOf(e, column, f.name());
				return property == null ? f : f.named(property);
			}
			case EMBEDDED, EMBEDDED_ID -> {
				Map<String, String> overrides = new LinkedHashMap<>();
				embedded(e, f, "", f.overrides(), overrides);
				return f.overridden(overrides);
			}
			case ONE -> {
				if (m.mappedBy() != null) return inverse(e, f);
				return toOne(e, f);
			}
			case MANY -> {
				FieldDescriptor list = inverse(e, f);
				DomainRelation mine = e.relations().get(list.name());
				if (f.orderColumn() != null && mine != null && mine.many() && domain.containsKey(mine.entity())) {
					// the column of its positions (@OrderColumn), a property of the target: by its name, or the default of
					// JPA (employees_ORDER)
					DomainEntity target = domain.get(mine.entity());
					String order = propertyOf(target, f.orderColumn(), null);
					if (order == null && f.orderColumn().equals(f.field().getName() + "Order")) order = propertyOf(target, f.field().getName() + "_ORDER", null);
					if (order != null) list = list.ordered(f.orderBy(), order);
				}
				if (f.mayBeViaLinks() && (mine == null || !mine.many())) {
					// by a table of links (the default of JPA) when the entity has no list to the target
					FieldDescriptor links = manyToMany(e, f.viaLinks());
					if (links.link() != null) return links;
				}
				return list;
			}
			case MANY_TO_MANY -> {
				return manyToMany(e, f);
			}
			case ELEMENTS -> {
				return elements(e, f);
			}
			default -> {
				return f;
			}
		}
	}

	/**
	 * The property of a column: when the field's own name is a property mapped to that column (or the entity has no
	 * mapping), that one; else the property mapped to the column; else its own name
	 */
	private String propertyOf(DomainEntity e, String column, String own) {
		EntityMapping m = mappings.get(e.name());
		if (m == null) return own;
		if (own != null) {
			String mine = m.columns().get(own);
			if (e.properties().containsKey(own) && (mine == null || mine.equalsIgnoreCase(column))) return own;
		}
		for (Map.Entry<String, String> c : m.columns().entrySet()) {
			if (c.getValue() != null && c.getValue().equalsIgnoreCase(column)) return c.getKey();
		}
		return own;
	}

	/** The fields of an embedded value: the property of the column of each (its override, its @Column, its name), by its path */
	private void embedded(DomainEntity e, FieldDescriptor f, String inner, Map<String, String> given, Map<String, String> out) {
		for (FieldDescriptor g : f.fields()) {
			String in = inner.isEmpty() ? g.field().getName() : inner + "." + g.field().getName();
			if (g.kind() == FieldKind.EMBEDDED) {
				Map<String, String> all = new LinkedHashMap<>(given);
				g.overrides().forEach((k, v) -> all.putIfAbsent(g.field().getName() + "." + k, v));
				embedded(e, g, in, all, out);
				continue;
			}
			String column = given.containsKey(in) ? given.get(in) : g.mapping().column() != null ? g.mapping().column() : g.field().getName();
			String property = propertyOf(e, column, null);
			if (property != null) {
				out.put(in, property);
			} else if (given.containsKey(in)) {
				out.put(in, given.get(in));
			}
		}
	}

	private String target(FieldDescriptor f) {
		return f.target() == null ? null : home(f.target());
	}

	/** A relation to one that owns its key: the one of the domain to its target whose key is in its join columns */
	private FieldDescriptor toOne(DomainEntity e, FieldDescriptor f) {
		String target = target(f);
		DomainRelation mine = e.relations().get(f.name());
		if (mine != null && !mine.many() && mine.entity().equals(target) && f.mapping().joinColumns().stream().allMatch(String::isEmpty)) return f;
		List<DomainRelation> candidates = e.relations().values().stream().filter(r -> !r.many() && r.entity().equals(target)).toList();
		DomainRelation found = pick(e, candidates, f.mapping().joinColumns(), true);
		return found == null ? f : f.named(found.name());
	}

	/**
	 * The side without the key: a list (or one) of the domain to its target whose key is the one of the relation that
	 * owns it ({@code mappedBy}), or of its join columns
	 */
	private FieldDescriptor inverse(DomainEntity e, FieldDescriptor f) {
		FieldDescriptor out = inverseOf(e, f);
		DomainEntity t = domain.get(target(f));
		if (f.mapKeyColumn() != null && t != null) {
			// the column of the keys of a Map (@MapKeyColumn): the property of the child that maps it
			out = out.keyedByColumn(propertyOf(t, f.mapKeyColumn(), f.mapKeyColumn()));
		}
		return out;
	}

	private FieldDescriptor inverseOf(DomainEntity e, FieldDescriptor f) {
		String target = target(f);
		boolean many = f.kind() == FieldKind.MANY;
		DomainRelation mine = e.relations().get(f.name());
		if (mine != null && mine.many() == many && mine.entity().equals(target)) return f;
		List<DomainRelation> candidates = e.relations().values().stream().filter(r -> r.many() == many && r.entity().equals(target)).toList();
		if (candidates.size() > 1 && f.mapping().mappedBy() != null && f.target() != null) {
			// the key of the owner: the relation of the target the mappedBy field is associated with
			DomainEntity t = domain.get(target);
			FieldDescriptor owner = ownerField(f.target(), f.mapping().mappedBy());
			if (t != null && owner != null) {
				FieldDescriptor resolved = toOne(t, owner);
				DomainRelation back = t.relations().get(resolved.name());
				if (back != null) {
					candidates = candidates.stream().filter(r -> r.to().equals(back.from())).toList();
				}
			}
		} else if (candidates.size() > 1 && !f.mapping().joinColumns().isEmpty()) {
			DomainRelation found = pick(domain.get(target), candidates, f.mapping().joinColumns(), false);
			return found == null ? f : f.named(found.name());
		}
		// relations with the same keys are the same one (a database with two foreign keys of the same columns)
		if (candidates.size() > 1 && candidates.stream().map(r -> r.from() + "→" + r.to()).distinct().count() == 1) {
			return f.named(candidates.get(0).name());
		}
		return candidates.size() == 1 ? f.named(candidates.get(0).name()) : f;
	}

	private FieldDescriptor ownerField(Class<?> type, String name) {
		for (Class<?> c = type; c != null && c != Object.class; c = c.getSuperclass()) {
			EntityDescriptor d = byClass.get(c);
			if (d == null) continue;
			for (FieldDescriptor f : d.fields()) {
				if (f.field().getName().equals(name) && f.kind() == FieldKind.ONE) return f;
			}
		}
		return null;
	}

	/** Of several relations, the one whose key (its from, or its to) is mapped to the join columns; the only one without them */
	private DomainRelation pick(DomainEntity keys, List<DomainRelation> candidates, List<String> joinColumns, boolean from) {
		if (candidates.size() == 1) return candidates.get(0);
		if (keys == null || joinColumns.isEmpty() || joinColumns.stream().allMatch(String::isEmpty)) return null;
		EntityMapping m = mappings.get(keys.name());
		if (m == null) return null;
		for (DomainRelation r : candidates) {
			List<String> props = from ? r.from() : r.to();
			List<String> columns = props.stream().map(p -> m.columns().getOrDefault(p, p)).toList();
			boolean all = columns.size() == joinColumns.size();
			for (int i = 0; all && i < columns.size(); i++) {
				all = joinColumns.get(i).isEmpty() || columns.get(i).equalsIgnoreCase(joinColumns.get(i));
			}
			if (all) return r;
		}
		return null;
	}

	/** A many-to-many: the entity of its join table is its entity of links */
	private FieldDescriptor manyToMany(DomainEntity e, FieldDescriptor f) {
		String table = f.mapping().table() != null ? f.mapping().table() : f.link();
		if (table == null) {
			// the default join table of JPA: the tables of the owner and of the target
			EntityMapping mine = mappings.get(e.name());
			EntityMapping other = mappings.get(target(f));
			if (mine != null && other != null) table = mine.table() + "_" + other.table();
		}
		String link = table == null ? null : byTable.get(table.toLowerCase(Locale.ROOT));
		if (link == null && f.link() != null && domain.containsKey(f.link())) link = f.link();
		return link == null ? f : f.linked(link);
	}

	/** A collection of values: the list of the domain to the entity of its collection table; its value by its column */
	private FieldDescriptor elements(DomainEntity e, FieldDescriptor f) {
		DomainRelation mine = e.relations().get(f.name());
		String table = f.mapping().table();
		String found = table != null ? byTable.get(table.toLowerCase(Locale.ROOT)) : mine != null ? mine.entity() : byTable.get((e.name() + "_" + f.field().getName()).toLowerCase(Locale.ROOT));
		if (found == null && table == null && mine == null && jpaName != null) {
			found = byTable.get((jpaName + "_" + f.field().getName()).toLowerCase(Locale.ROOT));
		}
		String child = found;
		if (child == null || !domain.containsKey(child)) return f;
		FieldDescriptor out = f;
		if (mine == null || !mine.many() || !mine.entity().equals(child)) {
			List<DomainRelation> lists = e.relations().values().stream().filter(r -> r.many() && r.entity().equals(child)).toList();
			if (lists.size() > 1 && !f.mapping().joinColumns().isEmpty()) {
				// several (a foreign key of the database too): the one by the join columns of its @CollectionTable
				List<String> keys = new ArrayList<>();
				for (String column : f.mapping().joinColumns()) keys.add(propertyOf(domain.get(child), column, null));
				lists = lists.stream().filter(r -> r.to().equals(keys)).toList();
			}
			if (lists.size() == 1) out = out.named(lists.get(0).name());
		}
		DomainEntity c = domain.get(child);
		Map<String, String> overrides = new LinkedHashMap<>();
		if (f.value() != null) {
			String column = f.overrides().getOrDefault("", f.mapping().column() != null ? f.mapping().column() : f.field().getName());
			String property = propertyOf(c, column, null);
			if (property != null) overrides.put("", property);
			else if (f.overrides().containsKey("")) overrides.put("", f.overrides().get(""));
		} else {
			embedded(c, f, "", f.overrides(), overrides);
		}
		out = out.overridden(overrides);
		if (f.orderColumn() != null) {
			String order = propertyOf(c, f.orderColumn(), f.orderColumn());
			out = out.ordered(f.orderBy(), order);
		}
		return out;
	}
}
