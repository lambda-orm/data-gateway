package io.github.lambdaorm.gateway.jpa.core.application;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.JsonNodeFactory;
import io.github.lambdaorm.gateway.jpa.core.application.QueryPlan.Binding;
import io.github.lambdaorm.gateway.jpa.core.application.QueryPlan.Column;
import io.github.lambdaorm.gateway.jpa.core.domain.Attribute;
import io.github.lambdaorm.gateway.jpa.core.domain.EntityModel;
import io.github.lambdaorm.gateway.jpa.core.domain.EntityType;
import io.github.lambdaorm.gateway.jpa.core.domain.PersistenceError;
import io.github.lambdaorm.gateway.jpa.core.domain.PersistenceError.Kind;
import io.github.lambdaorm.gateway.jpa.core.domain.Relation;
import io.github.lambdaorm.gateway.jpa.core.domain.ValueType;
import io.github.lambdaorm.gateway.jpa.core.domain.Values;
import io.github.lambdaorm.gateway.jpa.core.domain.jpql.Jpql;
import io.github.lambdaorm.gateway.jpa.core.domain.jpql.Jpql.Expr;
import io.github.lambdaorm.gateway.jpa.core.domain.jpql.Jpql.Path;
import io.github.lambdaorm.gateway.jpa.core.domain.jpql.JpqlParser;
import java.math.BigDecimal;
import java.math.BigInteger;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * A statement of JPQL to a plan of λORM (§5.1, §5.2 of the analysis). The variables of JPQL are paths of {@code p},
 * the variable of the query of λORM: {@code o.customer.name} is {@code p.customer.name}, a field of an embedded value its
 * property ({@code p.addressCity}), the id of a relation to one its key ({@code p.customerId}), a join of a list the
 * path of the list ({@code p.lines.product}). Literals and parameters are variables of the query (nothing to escape);
 * a parameter compared with an attribute is converted as its value (an enum, a converter), one compared with an
 * entity is its key. What λORM can't do yet is an error that says what it needs.
 */
final class JpqlPlanner {
	private static final JsonNodeFactory NODES = JsonNodeFactory.instance;

	/**
	 * A variable of JPQL: its entity, its path in λORM, the relation it is reached by (null for the root), the path and
	 * the entity that have that relation (its key is there), and whether it is of a LEFT JOIN (or of a join from one)
	 */
	private record Alias(EntityType type, String prefix, Relation via, String owner, EntityType ownerType, boolean outer) {
		Alias(EntityType type, String prefix, Relation via) {
			this(type, prefix, via, null, null, false);
		}
	}

	/**
	 * What a path is: an attribute (its text and its value type), an entity (its prefix, and the relation to one it
	 * ends on, or null for a variable), or a value of a collection of values.
	 */
	private record Resolved(String text, Attribute attribute, ValueType value, EntityType entity, Relation relation, String owner) {
	}

	/** An expression of λORM, and how its value is read */
	private record Text(String text, ValueType type, Class<?> java) {
	}

	private final EntityModel model;
	private final String source;
	/** the variables, by their name: an identification variable of JPQL is not case sensitive */
	private final Map<String, Alias> aliases = new java.util.TreeMap<>(String.CASE_INSENSITIVE_ORDER);
	/** the variables of a JOIN of an embedded value (Spring Data writes one): the path they stand for */
	private final Map<String, Path> embeddedJoins = new java.util.TreeMap<>(String.CASE_INSENSITIVE_ORDER);
	/** the variables of the query: those of its subqueries too (they are written in the same text) */
	private final List<Binding> bindings;
	private final Set<String> parameters;
	/** the query is SELECT DISTINCT: an EXISTS may be its join even when that join gives several rows (inlined) */
	private boolean distinct;
	/** the variable of the arrows of this query: p, and s1, s2… in its subqueries */
	private final String var;
	/** how many subqueries the whole query has, for the variables of their arrows */
	private final int[] subqueries;
	private final Set<Relation> fetched = new LinkedHashSet<>();
	/**
	 * A path is in a condition of WHERE that rejects nulls (a comparison, LIKE, IN, BETWEEN) joined to the others by AND:
	 * there a LEFT JOIN and an inner join give the same rows
	 */
	private boolean rejectsNulls;
	/** the paths of the joins are being resolved */
	private boolean joining;
	private final Map<String, Text> itemAliases = new LinkedHashMap<>();
	private String rootVariable;

	private JpqlPlanner(EntityModel model, String source) {
		this.model = model;
		this.source = source;
		this.bindings = new ArrayList<>();
		this.parameters = new LinkedHashSet<>();
		this.var = "p";
		this.subqueries = new int[1];
	}

	/** The planner of a subquery: it sees the variables of JPQL of the enclosing ones, and shares their bindings */
	private JpqlPlanner(JpqlPlanner parent) {
		this.model = parent.model;
		this.source = parent.source;
		this.bindings = parent.bindings;
		this.parameters = parent.parameters;
		this.subqueries = parent.subqueries;
		this.var = "s" + ++subqueries[0];
		this.aliases.putAll(parent.aliases);
	}

	/**
	 * @param model the entity model
	 * @param jpql a statement of JPQL
	 * @return its plan
	 * @throws PersistenceError ARGUMENT when it is not valid JPQL or doesn't match the model, UNSUPPORTED when λORM
	 *     can't do it yet
	 */
	static QueryPlan plan(EntityModel model, String jpql) {
		Jpql.Statement statement = JpqlParser.parse(jpql);
		JpqlPlanner p = new JpqlPlanner(model, jpql);
		if (statement instanceof Jpql.Select s) return p.select(s);
		if (statement instanceof Jpql.Update u) return p.update(u);
		return p.delete((Jpql.Delete) statement);
	}

	private PersistenceError error(String what) {
		return new PersistenceError(Kind.ARGUMENT, "JPQL: " + what + ": " + source);
	}

	private PersistenceError unsupported(String what) {
		return new PersistenceError(Kind.UNSUPPORTED, "JPQL: " + what + ": " + source);
	}

	// ---- FROM and JOIN

	private EntityType from(Jpql.From from) {
		EntityType type = model.byName(from.entity());
		if (type == null && model.unassociated(from.entity()) != null) throw new PersistenceError(Kind.MODEL, model.unassociated(from.entity()));
		if (type == null) throw error(from.entity() + " is not an entity of the persistence unit");
		rootVariable = from.variable();
		aliases.put(from.variable(), new Alias(type, var, null));
		return type;
	}

	private void joins(List<Jpql.Join> joins) {
		joining = true;
		try {
			joinAll(joins);
		} finally {
			joining = false;
		}
	}

	private void joinAll(List<Jpql.Join> joins) {
		for (Jpql.Join j : joins) {
			// a JOIN of an embedded value (not a relation): its variable is the path of the value (Hibernate takes it)
			if (j.variable() != null && !j.fetch() && embedded(j.path())) {
				embeddedJoins.put(j.variable(), expand(j.path()));
				continue;
			}
			Resolved r = resolve(j.path());
			// a relation to entities, or a collection of values (@ElementCollection: its variable is the value)
			boolean values = r != null && r.relation() != null && r.relation().elements() != null;
			if (r == null || r.entity() == null && r.value() == null && !values) throw error(j.path() + " is not a relation to join");

			if (j.fetch()) {
				// the relations on the way, read with the entities
				Alias a = aliases.get(j.path().variable());
				EntityType t = a == null ? null : a.type();
				for (String field : j.path().fields()) {
					Relation rel = t == null ? null : relation(t, field);
					if (rel == null) break;
					fetched.add(rel);
					t = rel.target();
				}
			}
			if (j.variable() != null) {
				// a LEFT JOIN: λORM joins as an inner join (L9 of the analysis), so its variable is only where both give the
				// same rows (a condition that rejects nulls, the key of its relation)
				Alias from = aliases.get(j.path().variable());
				boolean outer = j.left() && !j.fetch() || from != null && from.outer();
				EntityType ownerType = from != null && j.path().fields().size() == 1 ? from.type() : null;
				aliases.put(j.variable(), new Alias(r.entity(), r.text(), r.relation(), r.owner(), ownerType, outer));
			}
		}
	}

	private static Relation relation(EntityType type, String field) {
		for (Relation r : type.relations()) {
			if (r.fieldName().equals(field)) return r;
		}
		return null;
	}

	// ---- paths

	/** A path through the variable of a JOIN of an embedded value: the same path from the variable of its owner */
	private Path expand(Path path) {
		Path base = embeddedJoins.get(path.variable());
		if (base == null) return path;
		List<String> fields = new ArrayList<>(base.fields());
		fields.addAll(path.fields());
		return new Path(base.variable(), fields);
	}

	/** The path is of an embedded value of the entity of its variable: the prefix of the field paths of its attributes */
	private boolean embedded(Path path) {
		Path full = expand(path);
		Alias a = aliases.get(full.variable());
		if (a == null || a.type() == null || full.fields().isEmpty() || a.via() != null && a.via().elements() != null) return false;
		String prefix = String.join(".", full.fields()) + ".";
		if (relation(a.type(), full.fields().get(0)) != null) return false;
		for (Attribute at : a.type().attributes()) {
			if (at.fieldPath().startsWith(prefix)) return true;
		}
		return false;
	}

	/** A path of JPQL in λORM; null when its first name is not a variable (a constant, a result variable) */
	private Resolved resolve(Path path) {
		path = expand(path);
		Alias a = aliases.get(path.variable());
		List<String> fields = path.fields();
		if (a == null) {
			// 3.2: a field of the entity of FROM without its variable (FROM Order: this)
			Alias self = aliases.get("this");
			if (self == null || !"this".equals(rootVariable)) return null;
			a = self;
			List<String> all = new ArrayList<>();
			all.add(path.variable());
			all.addAll(fields);
			fields = all;
		}
		EntityType type = a.type();
		String prefix = a.prefix();
		Relation via = a.via();
		// the id of the entity of a join of a relation to one: its key, in the entity that has it (no join)
		if (via != null && !via.many() && via.link() == null && via.elements() == null && a.owner() != null && fields.size() == 1
			&& via.to().size() == 1 && type != null && type.id() != null && type.id().fieldPath().equals(fields.get(0)) && type.id().name().equals(via.to().get(0))) {
			Attribute fk = a.ownerType() == null ? null : a.ownerType().attribute(via.from().get(0));
			Attribute id = fk != null ? fk : type.id();
			return new Resolved(a.owner() + "." + via.from().get(0), id, id.value(), null, null, a.owner());
		}
		// a variable of a LEFT JOIN out of a condition of WHERE that rejects nulls: where λORM joins its relation with LEFT
		// JOIN too (join: left in the schema), its path; else an inner join would lose rows
		if (a.outer() && !joining && !rejectsNulls && !leftAll(a)) {
			throw unsupported(path + ": a variable of a LEFT JOIN out of a condition of WHERE that rejects nulls (joined by AND): λORM joins the relation "
				+ (via == null ? "" : via.name() + " ") + "as an inner join; declare join: left in the relation of the schema (L9 of the analysis)");
		}
		if (via != null && via.elements() != null) {
			// a variable of a collection of values: the value, or a field of an embeddable one
			Relation.Elements e = via.elements();
			if (fields.isEmpty()) {
				if (e.property() == null) throw unsupported(path + ": a value of an embeddable collection alone (its fields are)");
				return new Resolved(prefix + "." + e.property(), null, e.value(), null, null, prefix);
			}
			String name = String.join(".", fields);
			for (Attribute f : e.fields()) {
				if (f.fieldPath().equals(name)) return new Resolved(prefix + "." + f.name(), f, f.value(), null, null, prefix);
			}
			throw error(path + ": the values of " + via + " have no field " + name);
		}
		if (fields.isEmpty()) return new Resolved(prefix, null, null, type, null, prefix);
		// the path of the entity that has the last relation (its key is there)
		String lastOwner = prefix;
		int i = 0;
		while (i < fields.size()) {
			Attribute found = null;
			int end = -1;
			for (Attribute at : type.attributes()) {
				String fp = at.fieldPath();
				for (int j = i; j < fields.size(); j++) {
					if (fp.equals(String.join(".", fields.subList(i, j + 1)))) {
						found = at;
						end = j;
					}
				}
			}
			if (found != null) {
				if (end != fields.size() - 1) throw error(path + ": " + fields.get(end) + " is a value, it has no fields");
				return new Resolved(partPrefix(type, prefix, found.name()) + "." + found.name(), found, found.value(), null, null, prefix);
			}
			Relation r = relation(type, fields.get(i));
			if (r == null) {
				// a field of a subclass (TREAT(e AS Sub).field): the subclass of the hierarchy that has it
				EntityType sub = subclassWith(type, fields.get(i));
				if (sub != null) {
					type = sub;
					continue;
				}
				throw error(path + ": " + type.entityName() + " has no attribute nor relation " + fields.get(i));
			}
			String owner = partPrefix(type, prefix, r.name());
			if (r.elements() != null) {
				if (i != fields.size() - 1) throw unsupported(path + ": a field of a collection of values needs a JOIN of it");
				return new Resolved(owner + "." + r.name(), null, null, null, r, owner);
			}
			// the id of a relation to one: its key, in the entity that has it (no join)
			if (!r.many() && r.link() == null && i + 1 == fields.size() - 1 && r.to().size() == 1 && r.target() != null) {
				Attribute id = r.target().id();
				if (id != null && id.fieldPath().equals(fields.get(i + 1)) && id.name().equals(r.to().get(0))) {
					Attribute fk = type.attribute(r.from().get(0));
					return new Resolved(owner + "." + r.from().get(0), fk != null ? fk : id, (fk != null ? fk : id).value(), null, null, owner);
				}
			}
			lastOwner = owner;
			prefix = owner + "." + (r.link() != null ? r.link().list() + "." + r.link().to() : r.name());
			type = r.target();
			via = r;
			i++;
		}
		return new Resolved(prefix, null, null, type, via, lastOwner);
	}

	/**
	 * The path of a property of a class of JOINED: its child entity (p.dog.barks), or the entity itself; of a secondary
	 * table: its entity
	 */
	private static String partPrefix(EntityType type, String prefix, String property) {
		// a property of a secondary table: by the relation to it (p.details.whouse)
		for (EntityType.Secondary secondary : type.secondaries()) {
			if (secondary.properties().contains(property)) return prefix + "." + secondary.list();
		}
		String text = prefix;
		for (EntityType.Part part : type.parts()) {
			text = text + "." + part.list();
			if (part.properties().contains(property) && !part.keys().contains(property)) return text;
		}
		return prefix;
	}

	// ---- variables of the query

	private String literal(Object value, ValueType type) {
		if (value == null) return "null";
		String name = "l" + bindings.size();
		JsonNode json = type != null ? type.normalize(value) : Values.toJson(value, false);
		bindings.add(new Binding(name, json, null, null, null, null, false));
		return name;
	}

	private String parameter(Jpql.Param p, ValueType type, boolean many) {
		parameters.add(p.name());
		String name = "a" + bindings.size();
		bindings.add(new Binding(name, null, p.name(), type, null, null, many));
		return name;
	}

	// ---- expressions

	private Text expr(Expr e, ValueType expected) {
		if (e instanceof Jpql.Literal l) return new Text(literal(l.value(), expected), expected, null);
		if (e instanceof Jpql.Param p) return new Text(parameter(p, expected, false), expected, null);
		if (e instanceof Path p) return path(p, expected);
		if (e instanceof Jpql.Binary b) {
			Text l = expr(b.left(), null);
			Text r = expr(b.right(), l.type());
			return new Text("(" + l.text() + " " + b.op() + " " + r.text() + ")", null, numeric(l, r));
		}
		if (e instanceof Jpql.Unary u) {
			Text t = expr(u.expr(), expected);
			return new Text("(0 - " + t.text() + ")", t.type(), t.java());
		}
		if (e instanceof Jpql.Call c && (c.name().equals("ID") || c.name().equals("VERSION")) && c.args().size() == 1 && c.args().get(0) instanceof Path p) {
			return path(identity(c.name(), p), expected);
		}
		if (e instanceof Jpql.Call c) return call(c);
		if (e instanceof Jpql.Subquery q) return new Text(subquery(q, true), expected, null);
		if (e instanceof Jpql.Quantified q) {
			String f = q.quantifier().equals("ALL") ? "all" : "some";
			return new Text(f + "(" + subquery(q.query(), true) + ")", expected, null);
		}
		if (e instanceof Jpql.New) throw error("NEW is only a selected item");
		if (e instanceof Jpql.Unsupported u) throw unsupported(u.what() + ": " + u.why());
		return new Text(condition(e), null, Boolean.class);
	}

	private static Class<?> numeric(Text l, Text r) {
		Class<?> a = javaOf(l);
		Class<?> b = javaOf(r);
		// the type of an arithmetic operation (4.8.6): Double, Float, BigDecimal, BigInteger, Long, Integer
		if (a == Double.class || b == Double.class || a == double.class || b == double.class) return Double.class;
		if (a == Float.class || b == Float.class || a == float.class || b == float.class) return Float.class;
		if (a == BigDecimal.class || b == BigDecimal.class) return BigDecimal.class;
		if (a == java.math.BigInteger.class || b == java.math.BigInteger.class) return java.math.BigInteger.class;
		if (a == Long.class || b == Long.class || a == long.class || b == long.class) return Long.class;
		if (a == Integer.class || b == Integer.class || a == int.class || b == int.class) return Integer.class;
		return null;
	}

	private static Class<?> javaOf(Text t) {
		if (t.java() != null) return t.java();
		return t.type() == null ? null : t.type().type();
	}

	private Text path(Path p, ValueType expected) {
		Resolved r = resolve(p);
		if (r == null) {
			Text item = itemAliases.get(p.toString());
			if (item != null) return item;
			Object constant = constant(p);
			return new Text(literal(constant, expected), expected, null);
		}
		if (r.attribute() == null && r.value() == null) {
			throw error(p + " is an entity: compare it (=, IS NULL) or take an attribute of it");
		}
		return new Text(r.text(), r.value(), null);
	}

	/** A constant of an enum by its name: com.acme.Status.ACTIVE */
	private Object constant(Path p) {
		List<String> all = new ArrayList<>();
		all.add(p.variable());
		all.addAll(p.fields());
		if (all.size() < 2) throw error(p + " is not a variable");
		String type = String.join(".", all.subList(0, all.size() - 1));
		String name = all.get(all.size() - 1);
		for (ClassLoader loader : new ClassLoader[] { Thread.currentThread().getContextClassLoader(), JpqlPlanner.class.getClassLoader() }) {
			try {
				Class<?> c = Class.forName(type, false, loader);
				if (c.isEnum()) {
					for (Object constant : c.getEnumConstants()) {
						if (((Enum<?>) constant).name().equals(name)) return constant;
					}
				}
				Object value = c.getField(name).get(null);
				return value;
			} catch (ReflectiveOperationException | RuntimeException | LinkageError e) {
				// the next loader
			}
		}
		throw error(p + " is not a variable nor a constant");
	}

	/** The subclass of an entity class (in the model) that has a field, or null */
	private EntityType subclassWith(EntityType type, String field) {
		for (EntityType sub : model.entities()) {
			if (sub == type || !type.type().isAssignableFrom(sub.type())) continue;
			if (relation(sub, field) != null) return sub;
			for (Attribute at : sub.attributes()) {
				if (at.fieldPath().equals(field) || at.fieldPath().startsWith(field + ".")) return sub;
			}
		}
		return null;
	}

	private static boolean isType(Expr e) {
		return e instanceof Jpql.Call c && c.name().equals("TYPE") && c.args().size() == 1 && c.args().get(0) instanceof Path;
	}

	/** TYPE(e) = Entity, TYPE(e) IN (Entity, …): its discriminator, with the values of those classes */
	private String type(Jpql.Call c, List<Expr> items, boolean not) {
		Path p = (Path) c.args().get(0);
		Resolved r = resolve(p);
		if (r == null || r.entity() == null || r.attribute() != null) throw error("TYPE() takes an entity: " + p);
		EntityType root = r.entity().root();
		if (root.discriminator() == null) throw unsupported("TYPE() of an entity without a discriminator (SINGLE_TABLE) is not there yet");
		List<String> values = new ArrayList<>();
		for (Expr item : items) {
			EntityType t = item instanceof Path n && n.fields().isEmpty() ? model.byName(n.variable()) : null;
			if (t == null) throw unsupported("TYPE() compared with " + item + " (an entity name is)");
			values.add(literal(t.discriminatorValue(), null));
		}
		String in = "in(" + r.text() + "." + root.discriminator() + ", [" + String.join(", ", values) + "])";
		return not ? "!" + in : in;
	}

	/** ID(e), VERSION(e) (3.2): the path of the id or of the version of the entity */
	private Path identity(String function, Path p) {
		Resolved r = resolve(p);
		if (r == null || r.entity() == null || r.attribute() != null) throw error(function + "() takes an entity: " + p);
		Attribute a;
		if (function.equals("ID")) {
			if (r.entity().ids().size() != 1) throw unsupported("ID() of an entity of a composite id is not there yet");
			a = r.entity().ids().get(0);
		} else {
			a = r.entity().version();
			if (a == null) throw error(r.entity().name() + " has no @Version: VERSION(" + p + ")");
		}
		List<String> fields = new ArrayList<>(p.fields());
		fields.addAll(List.of(a.fieldPath().split("\\.")));
		return new Path(p.variable(), List.copyOf(fields));
	}

	private Text call(Jpql.Call c) {
		List<Expr> args = c.args();
		String name = c.name();
		switch (name) {
			case "COUNT", "SUM", "AVG", "MIN", "MAX" -> {
				if (args.size() != 1) throw error(name + " takes one argument");
				if (c.distinct() && !name.equals("COUNT")) throw unsupported(name + "(DISTINCT …) is not there yet");
				Text arg = aggregated(args.get(0));
				if (c.distinct()) {
					// COUNT(DISTINCT x): count(distinct(x)) of λORM; of an entity of a composite key, its rows (λORM filters
					// by the relations to many as an EXISTS: they don't repeat)
					Resolved r = args.get(0) instanceof Path p ? resolve(p) : null;
					boolean composite = r != null && r.entity() != null && r.attribute() == null && r.entity().ids().size() > 1;
					return new Text(composite ? "count(1)" : "count(distinct(" + arg.text() + "))", null, Long.class);
				}
				Class<?> java = switch (name) {
					case "COUNT" -> Long.class;
					case "AVG" -> Double.class;
					case "SUM" -> sumType(javaOf(arg));
					default -> null;
				};
				return new Text(name.toLowerCase(Locale.ROOT) + "(" + arg.text() + ")", name.equals("MIN") || name.equals("MAX") ? arg.type() : null, java);
			}
			case "UPPER", "LOWER" -> {
				return new Text(name.toLowerCase(Locale.ROOT) + "(" + one(c).text() + ")", null, String.class);
			}
			case "TRIM", "LTRIM", "RTRIM" -> {
				// of spaces, or of the character given: trim(s, c) of λORM
				if (args.isEmpty() || args.size() > 2) throw error(name + " takes one argument or two");
				String of = expr(args.get(0), null).text();
				String text = args.size() == 1 ? of : of + ", " + expr(args.get(1), null).text();
				return new Text(name.toLowerCase(Locale.ROOT) + "(" + text + ")", null, String.class);
			}
			case "LENGTH" -> {
				return new Text("length(" + one(c).text() + ")", null, Integer.class);
			}
			case "ABS" -> {
				Text t = one(c);
				return new Text("abs(" + t.text() + ")", t.type(), t.java());
			}
			case "CONCAT" -> {
				List<String> parts = new ArrayList<>();
				for (Expr a : args) parts.add(expr(a, null).text());
				return new Text("concat(" + String.join(", ", parts) + ")", null, String.class);
			}
			case "SUBSTRING" -> {
				if (args.size() < 2 || args.size() > 3) throw error("SUBSTRING takes two or three arguments");
				Text s = expr(args.get(0), null);
				Text from = expr(args.get(1), null);
				String length = args.size() == 3 ? expr(args.get(2), null).text() : "length(" + s.text() + ")";
				return new Text("substring(" + s.text() + ", " + from.text() + ", " + length + ")", null, String.class);
			}
			case "MOD" -> {
				if (args.size() != 2) throw error("MOD takes two arguments");
				return new Text("(" + expr(args.get(0), null).text() + " % " + expr(args.get(1), null).text() + ")", null, Integer.class);
			}
			case "COALESCE" -> {
				if (args.size() < 2) throw error("COALESCE takes two arguments or more");
				Text first = expr(args.get(0), null);
				String text = expr(args.get(args.size() - 1), first.type()).text();
				for (int k = args.size() - 2; k >= 1; k--) text = "nvl(" + expr(args.get(k), first.type()).text() + ", " + text + ")";
				return new Text("nvl(" + first.text() + ", " + text + ")", first.type(), first.java());
			}
			case "CURRENT_DATE", "LOCAL_DATE" -> {
				return new Text("today()", null, java.time.LocalDate.class);
			}
			case "CURRENT_TIMESTAMP", "LOCAL_DATETIME" -> {
				return new Text("now()", null, name.equals("LOCAL_DATETIME") ? java.time.LocalDateTime.class : java.sql.Timestamp.class);
			}
			case "CURRENT_TIME", "LOCAL_TIME" -> {
				return new Text("curTime()", null, name.equals("LOCAL_TIME") ? java.time.LocalTime.class : java.sql.Time.class);
			}
			case "CASE_WHEN" -> {
				// when(condition, then, otherwise) of λORM, nested from the ELSE
				Text first = expr(args.get(1), null);
				String text = expr(args.get(args.size() - 1), first.type()).text();
				for (int k = args.size() - 3; k >= 0; k -= 2) {
					String value = k == 0 ? first.text() : expr(args.get(k + 1), first.type()).text();
					text = "when(" + condition(args.get(k)) + ", " + value + ", " + text + ")";
				}
				return new Text(text, first.type(), first.java());
			}
			case "NULLIF" -> {
				if (args.size() != 2) throw error("NULLIF takes two arguments");
				// NULLIF(a, b): when(a == b, null, a) of λORM
				Text first = expr(args.get(0), null);
				return new Text("when((" + first.text() + " == " + expr(args.get(1), first.type()).text() + "), null, " + first.text() + ")", first.type(),
					first.java());
			}
			case "SQRT", "EXP", "LN", "SIGN", "FLOOR", "CEILING" -> {
				String f = name.equals("CEILING") ? "ceil" : name.toLowerCase(Locale.ROOT);
				return new Text(f + "(" + one(c).text() + ")", null, name.equals("SIGN") || name.equals("FLOOR") || name.equals("CEILING") ? Integer.class : Double.class);
			}
			case "ROUND" -> {
				if (args.size() != 2) throw error("ROUND takes two arguments");
				return new Text("round(" + expr(args.get(0), null).text() + ", " + expr(args.get(1), null).text() + ")", null, java.math.BigDecimal.class);
			}
			case "LOCATE" -> {
				// LOCATE(sub, value[, start]): positionOf of λORM, from 1 (L17)
				if (args.size() < 2 || args.size() > 3) throw error("LOCATE takes two or three arguments");
				StringBuilder t = new StringBuilder("positionOf(").append(expr(args.get(0), null).text()).append(", ").append(expr(args.get(1), null).text());
				if (args.size() == 3) t.append(", ").append(expr(args.get(2), null).text());
				return new Text(t.append(')').toString(), null, Integer.class);
			}
			case "LEFT", "RIGHT" -> {
				if (args.size() != 2) throw error(name + " takes two arguments");
				return new Text(name.toLowerCase(Locale.ROOT) + "(" + expr(args.get(0), null).text() + ", " + expr(args.get(1), null).text() + ")", null, String.class);
			}
			case "REPLACE" -> {
				if (args.size() != 3) throw error("REPLACE takes three arguments");
				return new Text("replace(" + expr(args.get(0), null).text() + ", " + expr(args.get(1), null).text() + ", " + expr(args.get(2), null).text() + ")",
					null, String.class);
			}
			case "YEAR", "QUARTER", "MONTH", "WEEK", "DAY", "HOUR", "MINUTE", "SECOND" -> {
				Text of = one(c);
				String function = name.toLowerCase(Locale.ROOT);
				// the parts of a time (a TIME column): hourOfTime…, hour… take a date in λORM
				if (isTime(of.java()) && List.of("HOUR", "MINUTE", "SECOND").contains(name)) function += "OfTime";
				return new Text(function + "(" + of.text() + ")", null, Integer.class);
			}
			case "SIZE" -> {
				// the rows of the collection, counted by a subquery of λORM (L1)
				if (c.args().size() != 1) throw error("SIZE takes one argument");
				String rows = collection(resolveCollection(c.args().get(0)), null);
				String v = rows.substring(rows.indexOf(".filter(") + 8, rows.indexOf(" =>"));
				return new Text(rows + ".map(" + v + " => count(1))", null, Integer.class);
			}
			case "POWER" -> {
				if (args.size() != 2) throw error("POWER takes two arguments");
				return new Text("(" + expr(args.get(0), null).text() + " ** " + expr(args.get(1), null).text() + ")", null, Double.class);
			}
			case "CAST" -> throw unsupported(name + " is not there yet in λORM (L7 of the analysis)");
			case "FUNCTION" -> {
				// a function of the database the schema of λORM declares (domain.procedures, L10): by its name there
				if (args.isEmpty() || !(args.get(0) instanceof Jpql.Literal l) || !(l.value() instanceof String fn) || !fn.matches("[A-Za-z_][A-Za-z0-9_]*")) {
					throw error("FUNCTION takes the name of a function the schema declares, then its arguments");
				}
				List<String> parts = new ArrayList<>();
				for (Expr a : args.subList(1, args.size())) parts.add(expr(a, null).text());
				return new Text(fn + "(" + String.join(", ", parts) + ")", null, Object.class);
			}
			default -> throw error(name + " is not a function of JPQL");
		}
	}

	/** @return whether a type of Java is a time of the day (a TIME column), not a date */
	private static boolean isTime(Class<?> type) {
		return type == java.time.LocalTime.class || type == java.time.OffsetTime.class || type == java.sql.Time.class;
	}

	private Text one(Jpql.Call c) {
		if (c.args().size() != 1) throw error(c.name() + " takes one argument");
		return expr(c.args().get(0), null);
	}

	/** The argument of an aggregate: an entity is its id */
	private Text aggregated(Expr e) {
		if (e instanceof Path p) {
			Resolved r = resolve(p);
			if (r != null && r.entity() != null && r.attribute() == null) {
				Attribute id = r.entity().ids().get(0);
				return new Text(r.text() + "." + id.name(), id.value(), null);
			}
		}
		if (e instanceof Jpql.Literal) return new Text("1", null, Long.class);
		return expr(e, null);
	}

	private static Class<?> sumType(Class<?> arg) {
		if (arg == null) return null;
		if (arg == BigDecimal.class) return BigDecimal.class;
		if (arg == BigInteger.class) return BigInteger.class;
		if (arg == Double.class || arg == double.class || arg == Float.class || arg == float.class) return Double.class;
		return Long.class;
	}

	// ---- conditions

	/** The condition of WHERE: its paths of a LEFT JOIN, where it rejects nulls */
	private String where(Expr e) {
		if (e instanceof Jpql.And a) return "(" + where(a.left()) + " && " + where(a.right()) + ")";
		if (e instanceof Jpql.Exists x) {
			String inlined = inlined(x.query().select());
			if (inlined != null) return inlined;
		}
		boolean strict = e instanceof Jpql.Compare || e instanceof Jpql.Between b && !b.not() || e instanceof Jpql.Like l && !l.not()
			|| e instanceof Jpql.In in && !in.not();
		rejectsNulls = strict;
		try {
			return condition(e);
		} finally {
			rejectsNulls = false;
		}
	}

	/**
	 * An EXISTS of the WHERE (not under NOT nor OR) whose subquery stands for a join variable of this query (one that
	 * goes through a list): its conditions on that variable, as those of a join of this query. λORM doesn't correlate a
	 * subquery with a path through a list of the enclosing query; the same rows are those of the join.
	 * <ul>
	 * <li>{@code EXISTS (SELECT o FROM o.lines l WHERE l.quantity > 3)}: a JOIN o.lines l;</li>
	 * <li>{@code EXISTS (SELECT o2 FROM Order o2 JOIN o2.lines l WHERE o2 = o AND …)} (a join correlated by Criteria): o2 is
	 * o.</li>
	 * </ul>
	 *
	 * @return the condition, or null when the subquery is not one of those
	 */
	private String inlined(Jpql.Select s) {
		if (!s.groupBy().isEmpty() || s.having() != null || s.where() == null) return null;
		List<Jpql.Join> joins = new ArrayList<>();
		List<Expr> conditions = new ArrayList<>();
		conjuncts(s.where(), conditions);
		String alias = null;
		Alias same = null;
		if (s.from().entity().contains(".")) {
			List<String> parts = List.of(s.from().entity().split("\\."));
			Alias owner = aliases.get(parts.get(0));
			Path collection = new Path(parts.get(0), parts.subList(1, parts.size()));
			if (owner == null) return null;
			if (owner.via() == null) {
				// of the root: a subquery of λORM, but for a collection of links or of values (which it doesn't have)
				Resolved r = resolve(collection);
				if (r == null || r.relation() == null || r.relation().link() == null && r.relation().elements() == null) return null;
			}
			joins.add(new Jpql.Join(false, false, collection, s.from().variable()));
		} else {
			EntityType type = model.byName(s.from().entity());
			for (Expr c : conditions) {
				if (!(c instanceof Jpql.Compare cmp) || !cmp.op().equals("=") || !(cmp.left() instanceof Path l) || !(cmp.right() instanceof Path r)
					|| !l.fields().isEmpty() || !r.fields().isEmpty()) {
					continue;
				}
				String other = l.variable().equalsIgnoreCase(s.from().variable()) ? r.variable() : r.variable().equalsIgnoreCase(s.from().variable()) ? l.variable() : null;
				Alias a = other == null ? null : aliases.get(other);
				if (a != null && a.via() != null && a.type() == type) {
					alias = s.from().variable();
					same = a;
					conditions.remove(c);
					break;
				}
			}
			if (same == null || conditions.isEmpty()) return null;
		}
		joins.addAll(s.joins());
		// a join (of a collection) gives a row of each of its entities, an EXISTS one: the same rows only with DISTINCT
		if (!distinct && !joins.isEmpty()) return null;
		// its variables are new to this query
		List<String> added = new ArrayList<>();
		if (alias != null) added.add(alias);
		for (Jpql.Join j : joins) {
			if (j.variable() != null) added.add(j.variable());
		}
		for (String v : added) {
			if (aliases.containsKey(v)) return null;
		}
		try {
			if (same != null) aliases.put(alias, same);
			joins(joins);
			Expr rest = conditions.get(0);
			for (int i = 1; i < conditions.size(); i++) rest = new Jpql.And(rest, conditions.get(i));
			return where(rest);
		} finally {
			for (String v : added) aliases.remove(v);
		}
	}

	private static void conjuncts(Expr e, List<Expr> out) {
		if (e instanceof Jpql.And a) {
			conjuncts(a.left(), out);
			conjuncts(a.right(), out);
		} else {
			out.add(e);
		}
	}

	private String condition(Expr e) {
		if (e instanceof Jpql.And a) return "(" + condition(a.left()) + " && " + condition(a.right()) + ")";
		if (e instanceof Jpql.Or o) return "(" + condition(o.left()) + " || " + condition(o.right()) + ")";
		if (e instanceof Jpql.Not n) return "!(" + condition(n.expr()) + ")";
		if (e instanceof Jpql.Compare c && isType(c.left()) && (c.op().equals("=") || c.op().equals("<>"))) {
			return type((Jpql.Call) c.left(), List.of(c.right()), c.op().equals("<>"));
		}
		if (e instanceof Jpql.In in && isType(in.expr())) return type((Jpql.Call) in.expr(), in.items(), in.not());
		if (e instanceof Jpql.Compare c) return compare(c);
		if (e instanceof Jpql.Exists x) return "exists(" + subquery(x.query(), false) + ")";
		if (e instanceof Jpql.InSubquery in) {
			Text x = expr(in.expr(), null);
			String t = "in(" + x.text() + ", " + subquery(in.query(), true) + ")";
			return in.not() ? "!" + t : t;
		}
		if (e instanceof Jpql.Empty empty) {
			String t = "exists(" + collection(resolveCollection(empty.collection()), null) + ")";
			return empty.not() ? t : "!" + t;
		}
		if (e instanceof Jpql.MemberOf m) {
			String t = "exists(" + collection(resolveCollection(m.collection()), m.value()) + ")";
			return m.not() ? "!" + t : t;
		}
		if (e instanceof Jpql.Between b) {
			Text x = expr(b.expr(), null);
			String t = "between(" + x.text() + ", " + expr(b.low(), x.type()).text() + ", " + expr(b.high(), x.type()).text() + ")";
			return b.not() ? "!" + t : t;
		}
		if (e instanceof Jpql.Like l) {
			Text x = expr(l.expr(), null);
			String t = "like(" + x.text() + ", " + expr(l.pattern(), null).text();
			// ESCAPE '\\' is the default of PostgreSQL and MySQL, and a gateway before 9.6 has no like with an escape:
			// written only for another character (or a parameter): like(value, pattern, escape), L7
			boolean backslash = l.escape() instanceof Jpql.Literal lit && "\\".equals(lit.value());
			if (l.escape() != null && !backslash) t += ", " + expr(l.escape(), null).text();
			t += ")";
			return l.not() ? "!" + t : t;
		}
		if (e instanceof Jpql.In in && in.items().size() == 1 && in.items().get(0) instanceof Jpql.Subquery q) {
			// x IN ((SELECT …)), as Criteria writes it: a subquery
			return condition(new Jpql.InSubquery(in.expr(), q, in.not()));
		}
		if (e instanceof Jpql.In in) {
			Text x = expr(in.expr(), null);
			String list;
			if (in.items().size() == 1 && in.items().get(0) instanceof Jpql.Param p) {
				list = parameter(p, x.type(), true);
			} else {
				List<String> items = new ArrayList<>();
				for (Expr item : in.items()) items.add(expr(item, x.type()).text());
				list = "[" + String.join(", ", items) + "]";
			}
			String t = "in(" + x.text() + ", " + list + ")";
			return in.not() ? "!" + t : t;
		}
		if (e instanceof Jpql.IsNull n) {
			String t;
			Resolved r = n.expr() instanceof Path p ? resolve(p) : null;
			if (r != null && r.entity() != null && r.attribute() == null) {
				if (r.relation() == null || r.relation().many()) throw unsupported(n.expr() + " IS NULL: an entity that is not a relation to one");
				t = "isNull(" + r.owner() + "." + r.relation().from().get(0) + ")";
			} else {
				t = "isNull(" + expr(n.expr(), null).text() + ")";
			}
			return n.not() ? "!" + t : t;
		}
		if (e instanceof Jpql.Unsupported u) throw unsupported(u.what() + ": " + u.why());
		return expr(e, null).text();
	}

	private String compare(Jpql.Compare c) {
		String op = switch (c.op()) {
			case "=" -> "==";
			case "<>" -> "!=";
			default -> c.op();
		};
		Resolved left = c.left() instanceof Path p ? resolve(p) : null;
		Resolved right = c.right() instanceof Path p ? resolve(p) : null;
		if (left != null && left.entity() != null && left.attribute() == null) return entityCompare(left, c.right(), op);
		if (right != null && right.entity() != null && right.attribute() == null) return entityCompare(right, c.left(), op);
		Text l;
		Text r;
		if (c.left() instanceof Jpql.Literal || c.left() instanceof Jpql.Param) {
			// a parameter (or a literal) on the left: typed by the right one
			r = expr(c.right(), null);
			l = expr(c.left(), r.type());
		} else {
			l = expr(c.left(), null);
			r = expr(c.right(), l.type());
		}
		return "(" + l.text() + " " + op + " " + r.text() + ")";
	}

	/**
	 * An entity compared with another one (a parameter: its key; null): {@code o.customer = :c} is the key of the
	 * relation in the entity (p.customerId == …), {@code o = :o} the id of the entity.
	 */
	private String entityCompare(Resolved entity, Expr other, String op) {
		if (!op.equals("==") && !op.equals("!=")) throw error("an entity is compared with = or <>");
		List<String> mine = new ArrayList<>();
		List<String> theirs = new ArrayList<>();
		EntityType target = entity.entity();
		if (entity.relation() != null && !entity.relation().many() && entity.relation().link() == null) {
			for (String f : entity.relation().from()) mine.add(entity.owner() + "." + f);
			theirs.addAll(entity.relation().to());
		} else if (entity.relation() == null || entity.relation().link() != null || entity.relation().many()) {
			for (Attribute id : target.ids()) {
				mine.add(entity.text() + "." + id.name());
				theirs.add(id.name());
			}
		}
		List<String> parts = new ArrayList<>();
		if (other instanceof Jpql.Literal l && l.value() == null) {
			for (String m : mine) parts.add("isNull(" + m + ")");
		} else if (other instanceof Jpql.Param p) {
			parameters.add(p.name());
			for (int k = 0; k < mine.size(); k++) {
				String name = "a" + bindings.size();
				Attribute a = target.attribute(theirs.get(k));
				bindings.add(new Binding(name, null, p.name(), a == null ? null : a.value(), target, theirs.get(k), false));
				parts.add(mine.get(k) + " == " + name);
			}
		} else if (other instanceof Path p && resolve(p) != null && resolve(p).entity() != null && resolve(p).attribute() == null) {
			Resolved o = resolve(p);
			List<String> others = new ArrayList<>();
			if (o.relation() != null && !o.relation().many() && o.relation().link() == null) {
				for (String f : o.relation().from()) others.add(o.owner() + "." + f);
			} else {
				for (Attribute id : o.entity().ids()) others.add(o.text() + "." + id.name());
			}
			if (others.size() != mine.size()) throw error("two entities of different keys compared");
			for (int k = 0; k < mine.size(); k++) parts.add(mine.get(k) + " == " + others.get(k));
		} else {
			throw unsupported("an entity compared with " + other + " (with a parameter, another entity or NULL it is)");
		}
		String all = parts.size() == 1 ? parts.get(0) : "(" + String.join(" && ", parts) + ")";
		return op.equals("==") ? all : "!" + all;
	}

	// ---- subqueries (L1 of λORM, gateway ≥ 9.6)

	/**
	 * A SELECT inside an expression as a query of λORM: its entity filtered, and its value when it has to give one (IN,
	 * a comparison); the variables of JPQL of the enclosing queries are those of their arrows (a correlated subquery)
	 */
	private String subquery(Jpql.Subquery q, boolean value) {
		Jpql.Select s = q.select();
		if (!s.groupBy().isEmpty() || s.having() != null) throw unsupported("GROUP BY in a subquery");
		JpqlPlanner child = new JpqlPlanner(this);
		EntityType root;
		String correlation = null;
		if (s.from().entity().contains(".")) {
			// FROM c.orders o: the entity of the collection, with the keys of its owner (a correlated subquery)
			List<String> parts = List.of(s.from().entity().split("\\."));
			Path fromPath = new Path(parts.get(0), parts.subList(1, parts.size()));
			Resolved r = resolve(fromPath);
			if (r == null || r.relation() == null) throw error(fromPath + " is not a relation");
			Relation rel = r.relation();
			if (rel.link() != null || rel.elements() != null || rel.target() == null) {
				throw unsupported("a subquery FROM " + s.from().entity() + " (a collection of links or of values) is not there yet");
			}
			root = rel.target();
			child.rootVariable = s.from().variable();
			child.aliases.put(s.from().variable(), new Alias(root, child.var, null));
			List<String> keys = new ArrayList<>();
			for (int k = 0; k < rel.to().size(); k++) keys.add(child.var + "." + rel.to().get(k) + " == " + r.owner() + "." + rel.from().get(k));
			correlation = String.join(" && ", keys);
		} else {
			root = child.from(s.from());
		}
		child.joins(s.joins());
		String filter = s.where() == null ? null : child.where(s.where());
		if (correlation != null) filter = filter == null ? correlation : "(" + correlation + " && " + filter + ")";
		filter = child.withDiscriminator(root, filter);
		StringBuilder text = new StringBuilder(root.name());
		if (filter != null) text.append(".filter(").append(child.var).append(" => ").append(filter).append(')');
		if (value) {
			if (s.items().size() != 1) throw error("a subquery gives one value");
			Expr item = s.items().get(0).expr();
			String selected;
			if (item instanceof Path p && p.fields().isEmpty() && p.variable().equalsIgnoreCase(child.rootVariable)) {
				// the entity of its FROM: its id
				if (root.ids().size() != 1) throw unsupported("a subquery that selects an entity of a composite id");
				selected = child.var + "." + root.ids().get(0).name();
			} else {
				selected = child.expr(item, null).text();
			}
			text.append(".map(").append(child.var).append(" => ").append(s.distinct() ? "distinct(" + selected + ")" : selected).append(')');
		}
		return text.toString();
	}

	/** Whether λORM joins with LEFT JOIN the relation of a variable of a LEFT JOIN (join: left in the schema) */
	private static boolean leftAll(Alias a) {
		return a.via() != null && !a.via().many() && a.via().link() == null && a.via().elements() == null && a.via().left();
	}

	/** Whether a node of JPQL (or one inside it) is an aggregate: COUNT, SUM, AVG, MIN, MAX */
	private static boolean aggregates(Object node) {
		if (node == null) return false;
		if (node instanceof Jpql.Call c && List.of("COUNT", "SUM", "AVG", "MIN", "MAX").contains(c.name())) return true;
		if (node instanceof Jpql.Subquery) return false;
		if (node instanceof java.util.Collection<?> list) {
			for (Object o : list) if (aggregates(o)) return true;
			return false;
		}
		if (node instanceof Record r) {
			for (java.lang.reflect.RecordComponent c : r.getClass().getRecordComponents()) {
				try {
					if (aggregates(c.getAccessor().invoke(r))) return true;
				} catch (ReflectiveOperationException e) {
					return true;
				}
			}
		}
		return false;
	}

	/** Whether a node of JPQL (or one inside it) is a path of a variable */
	private static boolean uses(Object node, String variable) {
		if (node == null) return false;
		if (node instanceof Path p) return p.variable().equalsIgnoreCase(variable);
		if (node instanceof java.util.Collection<?> list) {
			for (Object o : list) if (uses(o, variable)) return true;
			return false;
		}
		if (node instanceof Record r) {
			for (java.lang.reflect.RecordComponent c : r.getClass().getRecordComponents()) {
				try {
					if (uses(c.getAccessor().invoke(r), variable)) return true;
				} catch (ReflectiveOperationException e) {
					return true;
				}
			}
		}
		return false;
	}

	/** The path of a collection of an entity (a relation to many, a collection of values) */
	private Resolved resolveCollection(Expr e) {
		Resolved r = e instanceof Path p ? resolve(p) : null;
		if (r == null || r.relation() == null || !(r.relation().many() || r.relation().link() != null || r.relation().elements() != null)) {
			throw error(e + " is not a collection");
		}
		return r;
	}

	/**
	 * An inner JOIN (also FETCH) of a relation of the root gives only the rows that have it: a relation to one, its key
	 * not null; a collection, it has a row (a subquery of λORM)
	 */
	private String innerJoins(List<Jpql.Join> joins, Expr where) {
		List<String> parts = new ArrayList<>();
		for (Jpql.Join j : joins) {
			if (j.left() || !j.path().variable().equalsIgnoreCase(rootVariable) || j.path().fields().size() != 1) continue;
			// its variable in the condition: the navigation there already needs the relation
			if (j.variable() != null && uses(where, j.variable())) continue;
			Resolved r;
			joining = true;
			try {
				r = resolve(j.path());
			} finally {
				joining = false;
			}
			if (r == null || r.relation() == null) continue;
			Relation rel = r.relation();
			if (rel.many() || rel.link() != null || rel.elements() != null || rel.mappedOne()) {
				parts.add("exists(" + collection(r, null) + ")");
			} else {
				for (String f : rel.from()) parts.add("!isNull(" + r.owner() + "." + f + ")");
			}
		}
		return parts.isEmpty() ? null : String.join(" && ", parts);
	}

	/**
	 * The rows of a collection of an entity as a query of λORM: those of its entity (or of its table of links, or of its
	 * values) whose keys are those of the owner; with a value, also the one that is it (MEMBER OF)
	 */
	private String collection(Resolved r, Expr member) {
		Relation rel = r.relation();
		String v = "s" + ++subqueries[0];
		String entity;
		List<String> keys;
		List<String> owner;
		List<String> memberKeys;
		EntityType memberType;
		List<String> memberProperties;
		if (rel.elements() != null) {
			entity = rel.elements().entity();
			keys = rel.elements().ownerKeys();
			owner = rel.elements().ownerProperties();
			memberKeys = rel.elements().property() == null ? List.of() : List.of(rel.elements().property());
			memberType = null;
			memberProperties = List.of();
		} else if (rel.link() != null) {
			entity = rel.link().entity();
			keys = rel.link().ownerKeys();
			owner = rel.link().ownerProperties();
			memberKeys = rel.link().targetKeys();
			memberType = rel.target();
			memberProperties = rel.link().targetProperties();
		} else {
			entity = rel.target().name();
			keys = rel.to();
			owner = rel.from();
			memberType = rel.target();
			memberKeys = new ArrayList<>();
			memberProperties = new ArrayList<>();
			for (Attribute id : rel.target().ids()) {
				memberKeys.add(id.name());
				memberProperties.add(id.name());
			}
		}
		List<String> parts = new ArrayList<>();
		for (int k = 0; k < keys.size(); k++) parts.add(v + "." + keys.get(k) + " == " + r.owner() + "." + owner.get(k));
		if (member != null) {
			if (member instanceof Jpql.Param p && memberType != null) {
				// an entity: its key
				parameters.add(p.name());
				for (int k = 0; k < memberKeys.size(); k++) {
					String name = "a" + bindings.size();
					Attribute a = memberType.attribute(memberProperties.get(k));
					bindings.add(new Binding(name, null, p.name(), a == null ? null : a.value(), memberType, memberProperties.get(k), false));
					parts.add(v + "." + memberKeys.get(k) + " == " + name);
				}
			} else if (member instanceof Path mp && memberType != null) {
				// an entity of the query (a variable, a relation to one): by its key
				Resolved mr = resolve(mp);
				if (mr == null || mr.entity() == null || mr.attribute() != null) throw unsupported("MEMBER OF with " + member + " (an entity is)");
				for (int k = 0; k < memberKeys.size(); k++) {
					Attribute id = memberType.attribute(memberProperties.get(k));
					if (id == null) throw unsupported("MEMBER OF with " + member + ": " + memberType.name() + "." + memberProperties.get(k) + " is not a field");
					List<String> fields = new ArrayList<>(mp.fields());
					fields.addAll(List.of(id.fieldPath().split("\\.")));
					parts.add(v + "." + memberKeys.get(k) + " == " + expr(new Path(mp.variable(), List.copyOf(fields)), id.value()).text());
				}
			} else if (memberKeys.size() == 1 && memberType == null) {
				// a value of a collection of values
				parts.add(v + "." + memberKeys.get(0) + " == " + expr(member, rel.elements().value()).text());
			} else {
				throw unsupported("MEMBER OF with " + member + " (a parameter of the entity it is)");
			}
		}
		return entity + ".filter(" + v + " => " + String.join(" && ", parts) + ")";
	}

	// ---- statements

	private QueryPlan select(Jpql.Select s) {
		EntityType root = from(s.from());
		joins(s.joins());
		distinct = s.distinct();
		String filter = s.where() == null ? null : where(s.where());
		String inner = innerJoins(s.joins(), s.where());
		if (inner != null) filter = filter == null ? inner : "(" + inner + " && " + filter + ")";
		filter = withDiscriminator(root, filter);
		// what it selects: the entity of FROM, or values
		boolean entities = s.items().size() == 1 && s.items().get(0).expr() instanceof Path p && p.fields().isEmpty()
			&& p.variable().equalsIgnoreCase(rootVariable);
		if (entities) {
			if (!s.groupBy().isEmpty() || s.having() != null) throw error("GROUP BY with the entities of FROM: select values");
			String sort = order(s.orderBy());
			return new QueryPlan(QueryPlan.Kind.ENTITIES, root, null, filter, sort, null, null, Set.copyOf(fetched), List.copyOf(bindings), List.of(), null,
				s.distinct(), Set.copyOf(parameters));
		}
		if (s.items().size() == 1 && s.items().get(0).expr() instanceof Path p && p.fields().isEmpty() && aliases.containsKey(p.variable())) {
			throw unsupported("selecting the entities of a JOIN (" + p + ") is not there yet: select those of FROM, with a JOIN FETCH");
		}
		List<Column> columns = new ArrayList<>();
		List<String> map = new ArrayList<>();
		String constructor = null;
		List<Expr> selected = new ArrayList<>();
		for (Jpql.Item item : s.items()) {
			if (item.expr() instanceof Jpql.New n) {
				if (s.items().size() != 1) throw error("NEW is the only selected item");
				constructor = n.type();
				selected.addAll(n.args());
			} else {
				selected.add(item.expr());
			}
		}
		for (int k = 0; k < selected.size(); k++) {
			Expr e = selected.get(k);
			Resolved selectedPath = e instanceof Path p ? resolve(p) : null;
			if (selectedPath != null && selectedPath.entity() != null && selectedPath.attribute() == null && selectedPath.value() == null) {
				throw unsupported("selecting an entity (" + e + ") with values is not there yet");
			}
			Text t = expr(e, null);
			String key = "c" + k;
			map.add(key + ": " + t.text());
			Jpql.Item item = constructor == null && k < s.items().size() ? s.items().get(k) : null;
			columns.add(new Column(key, t.type(), t.java(), null, item == null ? null : item.alias()));
			if (constructor == null && item != null && item.alias() != null) itemAliases.put(item.alias(), t);
		}
		// GROUP BY without an aggregate (in SELECT or HAVING) is a DISTINCT of what it selects, and its HAVING a
		// condition of the rows: λORM groups by the map when it has aggregates, so it is written so
		if (!s.groupBy().isEmpty() && !aggregates(s.items()) && !aggregates(s.having())) {
			String rows = s.having() == null ? filter : filter == null ? condition(s.having()) : "(" + filter + " && " + condition(s.having()) + ")";
			String sort = order(s.orderBy());
			return new QueryPlan(QueryPlan.Kind.SCALARS, root, null, rows, sort, "{" + String.join(", ", map) + "}", null, Set.of(), List.copyOf(bindings),
				List.copyOf(columns), constructor, true, Set.copyOf(parameters));
		}
		for (int k = 0; k < s.groupBy().size(); k++) {
			Text g = expr(s.groupBy().get(k), null);
			boolean there = false;
			for (String m : map) {
				if (m.endsWith(": " + g.text())) there = true;
			}
			if (!there) map.add("g" + k + ": " + g.text());
		}
		String having = s.having() == null ? null : condition(s.having());
		String sort = order(s.orderBy());
		return new QueryPlan(QueryPlan.Kind.SCALARS, root, null, filter, sort, "{" + String.join(", ", map) + "}", having, Set.of(), List.copyOf(bindings),
			List.copyOf(columns), constructor, s.distinct(), Set.copyOf(parameters));
	}

	private String order(List<Jpql.Order> orders) {
		if (orders.isEmpty()) return null;
		List<String> items = new ArrayList<>();
		for (Jpql.Order o : orders) {
			for (Expr e : byKey(o.expr())) {
				String t = expr(e, null).text();
				items.add(o.descending() ? "desc(" + t + ")" : t);
			}
		}
		return items.size() == 1 ? items.get(0) : "[" + String.join(", ", items) + "]";
	}

	/** An entity in ORDER BY: by its id (the key of the relation); else the expression */
	private List<Expr> byKey(Expr e) {
		Resolved r = e instanceof Path p ? resolve(p) : null;
		if (r == null || r.entity() == null || r.attribute() != null || r.value() != null) return List.of(e);
		Path p = (Path) e;
		List<Expr> keys = new ArrayList<>();
		for (Attribute id : r.entity().ids()) {
			List<String> fields = new ArrayList<>(p.fields());
			fields.addAll(List.of(id.fieldPath().split("\\.")));
			keys.add(new Path(p.variable(), List.copyOf(fields)));
		}
		return keys;
	}

	/** A subclass of SINGLE_TABLE on the entity of its root: only the rows of its classes */
	private String withDiscriminator(EntityType type, String filter) {
		if (type.superType() == null || type.inheritance() != EntityType.Inheritance.SINGLE_TABLE || type.discriminator() == null
			|| !type.name().equals(type.root().name())) {
			return filter;
		}
		var values = NODES.arrayNode();
		for (EntityType t : type.subtree()) {
			if (t.discriminatorValue() != null) values.add(t.discriminatorValue());
		}
		String name = "l" + bindings.size();
		bindings.add(new Binding(name, values, null, null, null, null, true));
		String in = "in(" + var + "." + type.discriminator() + ", " + name + ")";
		return filter == null ? in : "(" + filter + " && " + in + ")";
	}

	private QueryPlan update(Jpql.Update u) {
		EntityType root = from(u.from());
		if (!root.parts().isEmpty()) throw unsupported("UPDATE of a subclass of JOINED (its rows are in several entities)");
		List<String> sets = new ArrayList<>();
		for (Jpql.Set set : u.sets()) {
			Resolved r = resolve(set.path());
			if (r == null) throw error(set.path() + " is not an attribute");
			if (r.attribute() != null) {
				if (!r.text().startsWith("p.") || r.text().indexOf('.', 2) >= 0) throw unsupported("SET " + set.path() + ": an attribute of another entity");
				sets.add(r.text().substring(2) + ": " + expr(set.value(), r.value()).text());
			} else if (r.relation() != null && !r.relation().many() && r.relation().link() == null && r.owner().equals("p")) {
				// a relation to one: its key
				Expr v = set.value();
				for (int k = 0; k < r.relation().from().size(); k++) {
					String prop = r.relation().to().get(k);
					String value;
					if (v instanceof Jpql.Literal l && l.value() == null) {
						value = "null";
					} else if (v instanceof Jpql.Param p) {
						parameters.add(p.name());
						value = "a" + bindings.size();
						Attribute a = r.entity().attribute(prop);
						bindings.add(new Binding(value, null, p.name(), a == null ? null : a.value(), r.entity(), prop, false));
					} else {
						throw unsupported("SET " + set.path() + " = " + v + " (a parameter or NULL it is)");
					}
					sets.add(r.relation().from().get(k) + ": " + value);
				}
			} else {
				throw unsupported("SET " + set.path());
			}
		}
		String filter = withDiscriminator(root, u.where() == null ? null : condition(u.where()));
		String statement = root.name() + (filter == null ? ".updateAll(p => {" + String.join(", ", sets) + "})"
			: ".update(p => {" + String.join(", ", sets) + "}).filter(p => " + filter + ")");
		return new QueryPlan(QueryPlan.Kind.UPDATE, root, statement, null, null, null, null, Set.of(), List.copyOf(bindings), List.of(), null, false,
			Set.copyOf(parameters));
	}

	private QueryPlan delete(Jpql.Delete d) {
		EntityType root = from(d.from());
		if (!root.parts().isEmpty()) throw unsupported("DELETE of a subclass of JOINED (its rows are in several entities)");
		String filter = withDiscriminator(root, d.where() == null ? null : condition(d.where()));
		String statement = root.name() + (filter == null ? ".deleteAll()" : ".delete().filter(p => " + filter + ")");
		return new QueryPlan(QueryPlan.Kind.DELETE, root, statement, null, null, null, null, Set.of(), List.copyOf(bindings), List.of(), null, false,
			Set.copyOf(parameters));
	}
}
