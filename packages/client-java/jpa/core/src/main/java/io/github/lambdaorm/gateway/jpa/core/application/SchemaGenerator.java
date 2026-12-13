package io.github.lambdaorm.gateway.jpa.core.application;

import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import io.github.lambdaorm.gateway.jpa.core.domain.Cascade;
import io.github.lambdaorm.gateway.jpa.core.domain.EntityDescriptor;
import io.github.lambdaorm.gateway.jpa.core.domain.FieldDescriptor;
import io.github.lambdaorm.gateway.jpa.core.domain.FieldDescriptor.FieldKind;
import io.github.lambdaorm.gateway.jpa.core.domain.FieldMapping;
import io.github.lambdaorm.gateway.jpa.core.domain.ValueType;
import io.github.lambdaorm.gateway.jpa.core.domain.Values;
import java.math.BigDecimal;
import java.math.BigInteger;
import java.util.ArrayList;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * The schema of λORM of the entity classes of a unit (P1b of the analysis, §3.1): its domain (an entity for each class,
 * with the names the provider associates: the entity of {@code @Entity(name)}, the property of each field) and its
 * mapping (the table of {@code @Table}, the column of {@code @Column} and {@code @JoinColumn}, the defaults of JPA
 * otherwise), to be reviewed and pushed as any change of the schema ({@code dgw push}, with its preview). It does not
 * touch the gateway.
 *
 * <p>
 * What JPA maps without a column of its own becomes one: the key of a relation to one is a property of the entity
 * ({@code country} → {@code countryIso3}, its column {@code country_iso3}); a {@code @ManyToMany} is an
 * {@code intermediate} entity (its join table); an {@code @ElementCollection} a child entity (its collection table,
 * with a generated {@code id}); a subclass of {@code SINGLE_TABLE} keeps its fields in the entity of its root (with the
 * discriminator), one of {@code JOINED} has an entity of its own with the key of the root. What it can't write goes to
 * its notes.
 */
public final class SchemaGenerator {
	/**
	 * The schema generated.
	 *
	 * @param schema the {@code domain} and the {@code infrastructure.mappings} of a {@code lambdaORM.yaml}
	 * @param notes what was not generated, and why
	 */
	public record Generated(ObjectNode schema, List<String> notes) {
		/** @return the schema in YAML, with its notes as comments */
		public String yaml() {
			return Yaml.write(schema, notes);
		}
	}

	private static final class Prop {
		String name;
		String type;
		int length;
		boolean required;
		boolean autoIncrement;
		String column;
		String sequence;
		String dbType;
	}

	private static final class Rel {
		String name;
		boolean many;
		/** a relation to one of a one-to-one (its key unique): oneToOne of λORM, whose inverse is to one too */
		boolean oneToOne;
		boolean composite;
		List<String> from;
		String entity;
		List<String> to;
		String target;
	}

	private static final class Ent {
		String name;
		String table;
		boolean intermediate;
		final Map<String, Prop> props = new LinkedHashMap<>();
		final List<String> primaryKey = new ArrayList<>();
		final List<List<String>> unique = new ArrayList<>();
		final List<Rel> relations = new ArrayList<>();

		Prop byColumn(String column) {
			for (Prop p : props.values()) {
				if (p.column != null && p.column.equalsIgnoreCase(column)) return p;
			}
			return null;
		}
	}

	private final Map<Class<?>, EntityDescriptor> byClass = new LinkedHashMap<>();
	private final Map<String, Ent> entities = new LinkedHashMap<>();
	/** the entity each class keeps its own fields in */
	private final Map<Class<?>, Ent> home = new LinkedHashMap<>();
	/** the entities of the secondary tables of each class, by their tables (in lower case) */
	private final Map<Class<?>, Map<String, Ent>> secondaries = new LinkedHashMap<>();
	/** the properties of the key of the relations to one that own it: by class and field */
	private final Map<String, List<String>> keys = new LinkedHashMap<>();
	private final List<String> notes = new ArrayList<>();

	private SchemaGenerator() {
	}

	/**
	 * @param descriptors the entity classes of the unit (and the others it describes, which are skipped)
	 * @param mapping the name of the mapping ({@code infrastructure.mappings[].name}), the one of the sources
	 * @return the schema
	 */
	public static Generated generate(Collection<EntityDescriptor> descriptors, String mapping) {
		SchemaGenerator g = new SchemaGenerator();
		for (EntityDescriptor d : descriptors) {
			if (d != null && d.name() != null) g.byClass.put(d.type(), d);
		}
		g.run();
		return new Generated(g.schema(mapping), List.copyOf(g.notes));
	}

	// ---- the classes and their hierarchies

	private EntityDescriptor parent(EntityDescriptor d) {
		for (Class<?> c = d.type().getSuperclass(); c != null && c != Object.class; c = c.getSuperclass()) {
			if (byClass.containsKey(c)) return byClass.get(c);
		}
		return null;
	}

	private EntityDescriptor root(EntityDescriptor d) {
		EntityDescriptor r = d;
		for (EntityDescriptor p = parent(d); p != null; p = parent(p)) r = p;
		return r;
	}

	private boolean joined(EntityDescriptor d) {
		return "JOINED".equals(root(d).inheritance());
	}

	private boolean hasSubclasses(EntityDescriptor d) {
		for (EntityDescriptor x : byClass.values()) {
			if (parent(x) == d) return true;
		}
		return false;
	}

	/** The fields a class declares itself (and the ones of its mapped superclasses), not those of its parent entity */
	private List<FieldDescriptor> own(EntityDescriptor d) {
		EntityDescriptor p = parent(d);
		if (p == null) return d.fields();
		return d.fields().stream().filter(f -> !f.field().getDeclaringClass().isAssignableFrom(p.type())).toList();
	}

	private static int depth(Class<?> c) {
		int n = 0;
		for (Class<?> x = c; x != null; x = x.getSuperclass()) n++;
		return n;
	}

	private void run() {
		List<EntityDescriptor> ordered = new ArrayList<>(byClass.values());
		ordered.sort((a, b) -> Integer.compare(depth(a.type()), depth(b.type())));
		for (EntityDescriptor d : ordered) {
			d.problems().forEach(p -> notes.add(d.type().getName() + ": " + p));
			if ("TABLE_PER_CLASS".equals(root(d).inheritance())) {
				notes.add(d.type().getName() + ": @Inheritance(TABLE_PER_CLASS) is not supported (SINGLE_TABLE and JOINED are): not generated");
				continue;
			}
			EntityDescriptor parent = parent(d);
			Ent e;
			if (parent == null) {
				e = entity(d.name(), d.table().table());
			} else if (joined(d)) {
				e = entity(d.name(), d.table().table());
				joinedKey(d, e, home.get(parent.type()));
			} else {
				e = home.get(parent.type());
			}
			if (e == null) continue;
			home.put(d.type(), e);
			secondaryEntities(d, e);
			boolean optional = parent != null && !joined(d);
			for (FieldDescriptor f : own(d)) basic(d, e, f, optional);
			secondaryKeys(d, e);
			if (parent == null && hasSubclasses(d) && !joined(d)) discriminator(d, e);
			unique(d, e);
		}
		// the relations, once every entity has its properties (the keys of the targets)
		for (EntityDescriptor d : ordered) {
			Ent e = home.get(d.type());
			if (e == null) continue;
			secondaryRelations(d, e);
			for (FieldDescriptor f : own(d)) {
				if (f.kind() == FieldKind.ONE && f.mapping().mappedBy() == null) toOne(d, e, f, parent(d) != null && !joined(d));
			}
		}
		for (EntityDescriptor d : ordered) {
			Ent e = home.get(d.type());
			if (e == null) continue;
			for (FieldDescriptor f : own(d)) {
				String at = d.type().getName() + "." + f.field().getName();
				switch (f.kind()) {
					case ONE -> {
						if (f.mapping().mappedBy() != null) inverse(d, e, f, at);
					}
					case MANY -> inverse(d, e, f, at);
					case MANY_TO_MANY -> {
						if (f.mappedBy() == null) manyToMany(d, e, f, at);
					}
					case ELEMENTS -> elements(d, e, f, at);
					default -> {
						// properties: done
					}
				}
			}
		}
	}

	private Ent entity(String name, String table) {
		Ent e = new Ent();
		e.name = name;
		e.table = table != null ? table : name;
		entities.put(name, e);
		return e;
	}

	// ---- properties

	/**
	 * The entities of the secondary tables of a class ({@code @SecondaryTable}): each one named as its table, its key
	 * the one of the entity (in the columns of its {@code pkJoinColumns}), with the properties of the fields in it
	 */
	private void secondaryEntities(EntityDescriptor d, Ent e) {
		if (d.table().secondaryTables().isEmpty()) return;
		Map<String, Ent> byTable = new LinkedHashMap<>();
		for (io.github.lambdaorm.gateway.jpa.core.domain.TableMapping.Secondary s : d.table().secondaryTables()) {
			byTable.put(s.table().toLowerCase(Locale.ROOT), entity(s.table(), s.table()));
		}
		secondaries.put(d.type(), byTable);
	}

	/** The keys of the entities of the secondary tables of a class: those of its entity, once it has them */
	private void secondaryKeys(EntityDescriptor d, Ent e) {
		Map<String, Ent> byTable = secondaries.get(d.type());
		if (byTable == null) return;
		for (io.github.lambdaorm.gateway.jpa.core.domain.TableMapping.Secondary s : d.table().secondaryTables()) {
			Ent sec = byTable.get(s.table().toLowerCase(Locale.ROOT));
			int i = 0;
			for (String k : e.primaryKey) {
				Prop id = e.props.get(k);
				Prop p = new Prop();
				p.name = id.name;
				p.type = id.type;
				p.length = id.length;
				p.required = true;
				p.column = i < s.primaryKeyJoinColumns().size() && !s.primaryKeyJoinColumns().get(i).isEmpty() ? s.primaryKeyJoinColumns().get(i) : id.column;
				if (sec.props.containsKey(p.name)) notes.add(d.type().getName() + ": @SecondaryTable " + s.table() + " has the property " + p.name + " twice");
				sec.props.put(p.name, p);
				sec.primaryKey.add(p.name);
				i++;
			}
		}
	}

	/** The relation of the entity of a secondary table to the entity of its class: a one-to-one by their keys */
	private void secondaryRelations(EntityDescriptor d, Ent e) {
		Map<String, Ent> byTable = secondaries.get(d.type());
		if (byTable == null) return;
		for (Ent sec : byTable.values()) {
			Rel r = new Rel();
			r.name = uncapitalize(d.type().getSimpleName());
			r.from = List.copyOf(sec.primaryKey);
			r.entity = e.name;
			r.to = List.copyOf(e.primaryKey);
			r.target = camel(sec.table.toLowerCase(Locale.ROOT));
			r.oneToOne = true;
			sec.relations.add(r);
		}
	}

	/** The entity of the secondary table of a basic field ({@code @Column(table)}), or null */
	private Ent secondaryOf(EntityDescriptor d, FieldDescriptor f) {
		Map<String, Ent> byTable = secondaries.get(d.type());
		String table = f.mapping().table();
		if (byTable == null || table == null) return null;
		return byTable.get(table.toLowerCase(Locale.ROOT));
	}

	private void basic(EntityDescriptor d, Ent e, FieldDescriptor f, boolean optional) {
		String at = d.type().getName() + "." + f.field().getName();
		if (f.kind() == FieldKind.BASIC && secondaryOf(d, f) != null) {
			// a field of a secondary table: a property of its entity
			Ent sec = secondaryOf(d, f);
			Prop p = prop(sec, f.name(), f.value(), f.field().getType(), f.mapping(), f.mapping().column() != null ? f.mapping().column() : f.field().getName(), at);
			p.required = !optional && (f.field().getType().isPrimitive() || !f.mapping().nullable());
			return;
		}
		switch (f.kind()) {
			case ID, BASIC, VERSION -> {
				Prop p = prop(e, f.name(), f.value(), f.field().getType(), f.mapping(), f.mapping().column() != null ? f.mapping().column() : f.field().getName(), at);
				p.required = f.kind() == FieldKind.ID || !optional && (f.field().getType().isPrimitive() || !f.mapping().nullable());
				if (f.kind() == FieldKind.ID) {
					e.primaryKey.add(p.name);
					if (f.generation() != null && !"UUID".equals(f.generation()) && !("AUTO".equals(f.generation()) && f.field().getType() == java.util.UUID.class)) {
						p.autoIncrement = true;
						p.sequence = f.mapping().sequence() == null || f.mapping().sequence().isEmpty() ? null : f.mapping().sequence();
					}
				}
				if (f.mapping().unique() && f.kind() != FieldKind.ID) e.unique.add(List.of(p.name));
			}
			case EMBEDDED, EMBEDDED_ID -> flatten(e, f, f.name(), "", f.overrides(), f.kind() == FieldKind.EMBEDDED_ID, optional, at);
			default -> {
				// relations: after
			}
		}
	}

	/** The fields of an embedded value: the property and column of its override, else the prefix and its name (an id: its name) */
	private void flatten(Ent e, FieldDescriptor f, String prefix, String inner, Map<String, String> overrides, boolean id, boolean optional, String at) {
		for (FieldDescriptor g : f.fields()) {
			String in = inner.isEmpty() ? g.field().getName() : inner + "." + g.field().getName();
			switch (g.kind()) {
				case EMBEDDED -> {
					Map<String, String> all = new LinkedHashMap<>(overrides);
					g.overrides().forEach((k, v) -> all.putIfAbsent(g.field().getName() + "." + k, v));
					flatten(e, g, prefix + capitalize(g.name()), in, all, id, optional, at + "." + g.field().getName());
				}
				case BASIC, ID -> {
					String override = overrides.get(in);
					String name = override != null ? override : id ? g.name() : prefix + capitalize(g.name());
					String column = override != null ? override : g.mapping().column() != null ? g.mapping().column() : g.field().getName();
					Prop p = prop(e, name, g.value(), g.field().getType(), g.mapping(), column, at + "." + g.field().getName());
					p.required = id || !optional && (g.field().getType().isPrimitive() || !g.mapping().nullable());
					if (id) e.primaryKey.add(p.name);
				}
				default -> notes.add(at + "." + g.field().getName() + ": a relation inside an embeddable is not supported: not generated");
			}
		}
	}

	private Prop prop(Ent e, String name, ValueType value, Class<?> java, FieldMapping m, String column, String at) {
		Prop p = new Prop();
		p.name = name;
		p.column = column;
		p.type = type(value, java, at);
		if ("string".equals(p.type)) p.length = m.length() > 0 ? m.length() : 255;
		if ("decimal".equals(p.type) && m.precision() > 0) p.dbType = "decimal(" + m.precision() + "," + m.scale() + ")";
		if (e.props.containsKey(name)) notes.add(at + ": " + e.name + " has the property " + name + " twice");
		e.props.put(name, p);
		return p;
	}

	/** The type of λORM of a value: the one of its source when a converter writes it, an enum by its name or ordinal */
	private String type(ValueType value, Class<?> java, String at) {
		Class<?> t = java;
		if (value != null && value.converter() != null) t = value.converter().sourceType();
		if (value != null && value.ordinal() && t.isEnum()) return "integer";
		if (t.isEnum() || t == String.class || t == char.class || t == Character.class) return "string";
		if (t == int.class || t == Integer.class || t == long.class || t == Long.class || t == short.class || t == Short.class || t == byte.class
			|| t == Byte.class || t == BigInteger.class) {
			return "integer";
		}
		// number has no column type (L13): decimal
		if (t == double.class || t == Double.class || t == float.class || t == Float.class || t == BigDecimal.class) return "decimal";
		if (t == boolean.class || t == Boolean.class) return "boolean";
		if (t == java.time.LocalDate.class || t == java.sql.Date.class) return "date";
		if (t == java.time.LocalTime.class || t == java.sql.Time.class || t == java.time.OffsetTime.class) return "time";
		if (t == java.time.LocalDateTime.class || t == java.time.Instant.class || t == java.time.OffsetDateTime.class || t == java.time.ZonedDateTime.class
			|| t == java.sql.Timestamp.class || t == java.util.Date.class || t == java.util.Calendar.class) {
			return "dateTime";
		}
		// uuid has no column type (L13): a text of 36
		if (t == java.util.UUID.class) return "string";
		if (t == byte[].class || t == Byte[].class) return "buffer";
		notes.add(at + ": " + t.getName() + " has no type of λORM: generated as a string");
		return "string";
	}

	private void discriminator(EntityDescriptor d, Ent e) {
		String column = d.discriminatorColumn() != null ? d.discriminatorColumn() : "DTYPE";
		String name = d.discriminatorColumn() != null ? d.discriminatorColumn() : "dtype";
		if (e.byColumn(column) != null || e.props.containsKey(name)) return;
		Prop p = new Prop();
		p.name = name;
		p.column = column;
		p.type = "string";
		p.length = 31;
		e.props.put(name, p);
	}

	private void unique(EntityDescriptor d, Ent e) {
		for (List<String> columns : d.table().uniqueConstraints()) {
			List<String> names = new ArrayList<>();
			for (String c : columns) {
				Prop p = e.byColumn(c);
				if (p == null) {
					notes.add(d.type().getName() + ": @UniqueConstraint: no property of the column " + c + ": not generated");
					names = null;
					break;
				}
				names.add(p.name);
			}
			if (names != null) e.unique.add(names);
		}
	}

	/** The table of a subclass of JOINED: the key of the root (its columns, those of its @PrimaryKeyJoinColumn) and its relation up */
	private void joinedKey(EntityDescriptor d, Ent e, Ent parent) {
		Ent root = home.get(root(d).type());
		List<String> pkColumns = d.table().primaryKeyJoinColumns();
		int i = 0;
		for (String k : root.primaryKey) {
			Prop r = root.props.get(k);
			Prop p = new Prop();
			p.name = r.name;
			p.type = r.type;
			p.length = r.length;
			p.required = true;
			p.column = i < pkColumns.size() && !pkColumns.get(i).isEmpty() ? pkColumns.get(i) : r.column;
			e.props.put(p.name, p);
			e.primaryKey.add(p.name);
			i++;
		}
		Rel up = new Rel();
		up.name = uncapitalize(parent(d).type().getSimpleName());
		up.from = List.copyOf(root.primaryKey);
		up.entity = parent.name;
		up.to = List.copyOf(root.primaryKey);
		up.target = uncapitalize(d.type().getSimpleName());
		e.relations.add(up);
	}

	// ---- relations

	/** The ids of the entity of a class: the properties of the primary key of its root */
	private Ent target(FieldDescriptor f, String at) {
		EntityDescriptor t = f.target() == null ? null : byClass.get(f.target());
		Ent e = t == null ? null : home.get(t.type());
		if (e == null) notes.add(at + ": the class of the relation is not an entity of the unit: not generated");
		return e;
	}

	private List<Prop> ids(Class<?> type) {
		EntityDescriptor d = byClass.get(type);
		Ent root = home.get(root(d).type());
		List<Prop> ids = new ArrayList<>();
		for (String k : root.primaryKey) ids.add(root.props.get(k));
		return ids;
	}

	/** A relation to one that owns its key: a property for each column of its key (one of the entity when a field maps it) */
	private void toOne(EntityDescriptor d, Ent e, FieldDescriptor f, boolean optional) {
		String at = d.type().getName() + "." + f.field().getName();
		Ent t = target(f, at);
		if (t == null) return;
		List<Prop> ids = ids(f.target());
		List<String> joins = f.mapping().joinColumns();
		List<String> from = new ArrayList<>();
		for (int i = 0; i < ids.size(); i++) {
			Prop id = ids.get(i);
			String column = i < joins.size() && !joins.get(i).isEmpty() ? joins.get(i) : f.field().getName() + "_" + id.column;
			Prop p = e.byColumn(column);
			if (p == null) {
				p = new Prop();
				p.name = camel(f.name() + capitalize(id.name));
				p.type = id.type;
				p.length = id.length;
				p.column = column;
				p.required = !optional && !f.mapping().nullable();
				if (e.props.containsKey(p.name)) notes.add(at + ": " + e.name + " has the property " + p.name + " twice");
				e.props.put(p.name, p);
			}
			from.add(p.name);
		}
		keys.put(d.type().getName() + "#" + f.field().getName(), from);
		Rel r = new Rel();
		r.name = f.name();
		r.from = from;
		r.entity = t.name;
		r.to = ids.stream().map(p -> p.name).toList();
		r.oneToOne = f.mapping().unique();
		e.relations.add(r);
	}

	/** The side of a relation without its key: {@code mappedBy} (the key of the owner), or a @OneToMany with its @JoinColumn */
	private void inverse(EntityDescriptor d, Ent e, FieldDescriptor f, String at) {
		Ent t = target(f, at);
		if (t == null) return;
		List<Prop> ids = ids(d.type());
		List<String> to;
		String mappedBy = f.mapping().mappedBy();
		if (mappedBy != null) {
			to = null;
			for (Class<?> c = f.target(); c != null && c != Object.class && to == null; c = c.getSuperclass()) to = keys.get(c.getName() + "#" + mappedBy);
			if (to == null) {
				notes.add(at + ": mappedBy = \"" + mappedBy + "\": " + f.target().getSimpleName() + " has no relation to one " + mappedBy + " that owns the key: not generated");
				return;
			}
		} else if (f.kind() == FieldKind.MANY && !f.mayBeViaLinks()) {
			// a @OneToMany with its @JoinColumn: the key in the table of the target
			to = new ArrayList<>();
			List<String> joins = f.mapping().joinColumns();
			for (int i = 0; i < ids.size(); i++) {
				String column = i < joins.size() && !joins.get(i).isEmpty() ? joins.get(i) : f.field().getName() + "_" + ids.get(i).column;
				Prop p = t.byColumn(column);
				if (p == null) {
					p = new Prop();
					p.name = camel(column);
					p.type = ids.get(i).type;
					p.length = ids.get(i).length;
					p.column = column;
					t.props.put(p.name, p);
				}
				to.add(p.name);
			}
		} else {
			// a @OneToMany without mappedBy nor @JoinColumn: by a join table, the default of JPA, as a many-to-many
			manyToMany(d, e, f.viaLinks(), at);
			return;
		}
		Rel r = new Rel();
		r.name = f.name();
		r.many = f.kind() == FieldKind.MANY;
		r.composite = r.many && (f.orphanRemoval() || f.cascade().contains(Cascade.REMOVE));
		r.from = ids.stream().map(p -> p.name).toList();
		r.entity = t.name;
		r.to = to;
		r.oneToOne = !r.many;
		e.relations.add(r);
	}

	/** The owner of a @ManyToMany: the intermediate entity of its join table, with a relation to each side (λORM completes their lists) */
	private void manyToMany(EntityDescriptor d, Ent e, FieldDescriptor f, String at) {
		Ent t = target(f, at);
		if (t == null) return;
		FieldMapping m = f.mapping();
		String table = m.table() != null ? m.table() : f.link() != null ? f.link() : e.table + "_" + t.table;
		// the field of the other side, for the default name of the columns of the owner
		String inverseField = null;
		EntityDescriptor td = byClass.get(f.target());
		for (FieldDescriptor x : td.fields()) {
			if (x.kind() == FieldKind.MANY_TO_MANY && (f.field().getName().equals(x.mappedBy()) || f.name().equals(x.mappedBy()))) inverseField = x.field().getName();
		}
		Ent link = entity(table, table);
		link.intermediate = true;
		List<String> ownerKeys = linkKeys(link, ids(d.type()), m.joinColumns(), inverseField != null ? inverseField : e.name);
		List<String> targetKeys = linkKeys(link, ids(f.target()), m.inverseColumns(), f.field().getName());
		link.primaryKey.addAll(ownerKeys);
		link.primaryKey.addAll(targetKeys);
		boolean self = e == t;
		String base = uncapitalize(camel(table));
		Rel a = new Rel();
		a.name = uncapitalize(d.type().getSimpleName());
		a.from = ownerKeys;
		a.entity = e.name;
		a.to = ids(d.type()).stream().map(p -> p.name).toList();
		a.target = base;
		Rel b = new Rel();
		b.name = self ? f.field().getName() : uncapitalize(f.target().getSimpleName());
		b.from = targetKeys;
		b.entity = t.name;
		b.to = ids(f.target()).stream().map(p -> p.name).toList();
		b.target = self ? base + "Inverse" : base;
		link.relations.add(a);
		link.relations.add(b);
	}

	private static List<String> linkKeys(Ent link, List<Prop> ids, List<String> joins, String prefix) {
		List<String> names = new ArrayList<>();
		for (int i = 0; i < ids.size(); i++) {
			Prop id = ids.get(i);
			String column = i < joins.size() && !joins.get(i).isEmpty() ? joins.get(i) : prefix + "_" + id.column;
			Prop p = new Prop();
			p.name = camel(column);
			p.type = id.type;
			p.length = id.length;
			p.column = column;
			p.required = true;
			link.props.put(p.name, p);
			names.add(p.name);
		}
		return names;
	}

	/** A collection of values: a child entity (its collection table) with an id, the key of the owner, the value (or its fields), its position */
	private void elements(EntityDescriptor d, Ent e, FieldDescriptor f, String at) {
		FieldMapping m = f.mapping();
		String table = m.table() != null ? m.table() : e.name + "_" + f.field().getName();
		Ent child = entity(table, table);
		List<Prop> ids = ids(d.type());
		List<String> fk = new ArrayList<>();
		List<String> joins = m.joinColumns();
		// its own key: id, or elementId when a column of the owner's key is named id (@JoinColumn(name = "ID"))
		boolean taken = false;
		for (int i = 0; i < ids.size(); i++) {
			String column = i < joins.size() && !joins.get(i).isEmpty() ? joins.get(i) : e.name + "_" + ids.get(i).column;
			taken |= camel(column).equalsIgnoreCase("id");
		}
		Prop id = new Prop();
		id.name = taken ? "elementId" : "id";
		id.column = taken ? "element_id" : "id";
		id.type = "integer";
		id.required = true;
		id.autoIncrement = true;
		child.props.put(id.name, id);
		child.primaryKey.add(id.name);
		for (int i = 0; i < ids.size(); i++) {
			String column = i < joins.size() && !joins.get(i).isEmpty() ? joins.get(i) : e.name + "_" + ids.get(i).column;
			Prop p = new Prop();
			p.name = camel(column);
			p.type = ids.get(i).type;
			p.length = ids.get(i).length;
			p.column = column;
			p.required = true;
			child.props.put(p.name, p);
			fk.add(p.name);
		}
		if (f.value() != null) {
			String override = f.overrides().get("");
			String name = override != null ? override : f.field().getName();
			Prop p = prop(child, name, f.value(), f.target(), m, name, at);
			p.required = false;
		} else {
			for (FieldDescriptor g : f.fields()) {
				if (g.kind() == FieldKind.EMBEDDED) {
					Map<String, String> all = new LinkedHashMap<>(f.overrides());
					g.overrides().forEach((k, v) -> all.putIfAbsent(g.field().getName() + "." + k, v));
					flatten(child, g, g.name(), g.field().getName(), all, false, true, at + "." + g.field().getName());
					continue;
				}
				if (g.kind() != FieldKind.BASIC && g.kind() != FieldKind.ID) {
					notes.add(at + "." + g.field().getName() + ": only basic and embedded fields in the values of an @ElementCollection: not generated");
					continue;
				}
				String override = f.overrides().get(g.field().getName());
				String name = override != null ? override : g.name();
				String column = override != null ? override : g.mapping().column() != null ? g.mapping().column() : g.field().getName();
				prop(child, name, g.value(), g.field().getType(), g.mapping(), column, at + "." + g.field().getName());
			}
		}
		if (f.orderColumn() != null) {
			Prop p = new Prop();
			p.name = f.orderColumn();
			p.column = f.orderColumn();
			p.type = "integer";
			child.props.put(p.name, p);
		}
		Rel down = new Rel();
		down.name = f.name();
		down.many = true;
		down.composite = true;
		down.from = ids.stream().map(p -> p.name).toList();
		down.entity = child.name;
		down.to = fk;
		e.relations.add(down);
		Rel up = new Rel();
		up.name = uncapitalize(d.type().getSimpleName());
		up.from = fk;
		up.entity = e.name;
		up.to = down.from;
		child.relations.add(up);
	}

	// ---- the schema

	private ObjectNode schema(String mapping) {
		ObjectNode root = Values.object();
		ArrayNode list = root.putObject("domain").putArray("entities");
		for (Ent e : entities.values()) {
			ObjectNode n = list.addObject();
			n.put("name", e.name);
			if (e.intermediate) n.put("intermediate", true);
			if (!e.primaryKey.isEmpty()) keys(n, "primaryKey", e.primaryKey);
			if (!e.unique.isEmpty()) {
				keys(n, "uniqueKey", e.unique.get(0));
				for (List<String> other : e.unique.subList(1, e.unique.size())) {
					notes.add(e.name + ": λORM has one uniqueKey for each entity: " + other + " is not generated");
				}
			}
			ArrayNode props = n.putArray("properties");
			for (Prop p : e.props.values()) {
				ObjectNode x = props.addObject();
				x.put("name", p.name);
				x.put("type", p.type);
				if (p.length > 0) x.put("length", p.length);
				if (p.required) x.put("required", true);
				if (p.autoIncrement) x.put("autoIncrement", true);
			}
			if (!e.relations.isEmpty()) {
				ArrayNode rels = n.putArray("relations");
				for (Rel r : e.relations) {
					ObjectNode x = rels.addObject();
					x.put("name", r.name);
					if (r.many) x.put("type", "manyToOne");
					else if (r.oneToOne) x.put("type", "oneToOne");
					if (r.composite) x.put("composite", true);
					key(x, "from", r.from);
					x.put("entity", r.entity);
					key(x, "to", r.to);
					if (r.target != null) x.put("target", r.target);
				}
			}
		}
		ObjectNode m = root.putObject("infrastructure").putArray("mappings").addObject();
		m.put("name", mapping);
		ArrayNode mapped = m.putArray("entities");
		for (Ent e : entities.values()) {
			ObjectNode n = mapped.addObject();
			n.put("name", e.name);
			n.put("mapping", e.table);
			ArrayNode props = n.putArray("properties");
			for (Prop p : e.props.values()) {
				ObjectNode x = props.addObject();
				x.put("name", p.name);
				x.put("mapping", p.column);
				if (p.sequence != null) x.put("sequence", p.sequence);
				if (p.dbType != null) x.put("dbType", p.dbType);
			}
		}
		return root;
	}

	private static void keys(ObjectNode n, String field, List<String> keys) {
		ArrayNode a = n.putArray(field);
		keys.forEach(a::add);
	}

	private static void key(ObjectNode n, String field, List<String> keys) {
		if (keys.size() == 1) {
			n.put(field, keys.get(0));
		} else {
			keys(n, field, keys);
		}
	}

	// ---- names

	private static String capitalize(String s) {
		return s.isEmpty() ? s : Character.toUpperCase(s.charAt(0)) + s.substring(1);
	}

	private static String uncapitalize(String s) {
		return s.isEmpty() ? s : Character.toLowerCase(s.charAt(0)) + s.substring(1);
	}

	/** A name of a property from a column or a path: {@code country_iso3} → {@code countryIso3}, {@code PRODUCT_ID} → {@code productId} */
	static String camel(String s) {
		boolean upper = s.equals(s.toUpperCase(Locale.ROOT)) && s.chars().anyMatch(Character::isLetter);
		StringBuilder out = new StringBuilder();
		boolean next = false;
		for (char c : (upper ? s.toLowerCase(Locale.ROOT) : s).toCharArray()) {
			if (c == '_' || c == '-' || c == ' ' || c == '.') {
				next = out.length() > 0;
				continue;
			}
			out.append(next ? Character.toUpperCase(c) : out.length() == 0 ? Character.toLowerCase(c) : c);
			next = false;
		}
		return out.toString();
	}
}
