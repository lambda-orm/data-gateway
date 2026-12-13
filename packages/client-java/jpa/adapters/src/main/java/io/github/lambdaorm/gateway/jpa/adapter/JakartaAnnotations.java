package io.github.lambdaorm.gateway.jpa.adapter;

import com.fasterxml.jackson.annotation.JsonProperty;
import io.github.lambdaorm.gateway.jpa.core.application.port.EntityMetadata;
import io.github.lambdaorm.gateway.jpa.core.domain.Cascade;
import io.github.lambdaorm.gateway.jpa.core.domain.EntityDescriptor;
import io.github.lambdaorm.gateway.jpa.core.domain.FieldDescriptor;
import io.github.lambdaorm.gateway.jpa.core.domain.JavaMember;
import io.github.lambdaorm.gateway.jpa.core.domain.ValueType;
import jakarta.persistence.AttributeOverride;
import jakarta.persistence.AttributeOverrides;
import jakarta.persistence.Basic;
import jakarta.persistence.CascadeType;
import jakarta.persistence.CollectionTable;
import jakarta.persistence.Column;
import jakarta.persistence.Convert;
import jakarta.persistence.Converter;
import jakarta.persistence.Converts;
import jakarta.persistence.DiscriminatorColumn;
import jakarta.persistence.DiscriminatorValue;
import jakarta.persistence.ElementCollection;
import jakarta.persistence.Embeddable;
import jakarta.persistence.Embedded;
import jakarta.persistence.EmbeddedId;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.IdClass;
import jakarta.persistence.Inheritance;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.JoinColumns;
import jakarta.persistence.JoinTable;
import jakarta.persistence.ManyToMany;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.MapKey;
import jakarta.persistence.MapKeyColumn;
import jakarta.persistence.MapKeyJoinColumn;
import jakarta.persistence.MapKeyJoinColumns;
import jakarta.persistence.MappedSuperclass;
import jakarta.persistence.MapsId;
import jakarta.persistence.OneToMany;
import jakarta.persistence.OneToOne;
import jakarta.persistence.OrderBy;
import jakarta.persistence.OrderColumn;
import jakarta.persistence.PrimaryKeyJoinColumn;
import jakarta.persistence.PrimaryKeyJoinColumns;
import jakarta.persistence.SecondaryTable;
import jakarta.persistence.SecondaryTables;
import jakarta.persistence.SequenceGenerator;
import jakarta.persistence.Table;
import jakarta.persistence.Transient;
import jakarta.persistence.UniqueConstraint;
import jakarta.persistence.Version;
import java.lang.reflect.Constructor;
import java.lang.reflect.Field;
import java.lang.reflect.Modifier;
import java.lang.reflect.ParameterizedType;
import java.lang.reflect.Type;
import java.util.ArrayList;
import java.util.Collection;
import java.util.EnumSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * The port {@code EntityMetadata} on the annotations of Jakarta Persistence (the same in 3.1 and 3.2). The names are
 * those of the domain of λORM: {@code @Entity(name)} is the entity (the simple name of the class by default) and a
 * field is the property or relation of its {@code @JsonProperty} (as {@code dgw build --jpa} writes them) or of its
 * own name. {@code @Table}, {@code @Column}, {@code @JoinColumn}, {@code @JoinTable} and {@code @CollectionTable} are
 * read as the mapping of each class and field: the association by the mapping (P1a) and the generation of the schema
 * (P1b) take them. Field access.
 */
public final class JakartaAnnotations implements EntityMetadata {
	/** the converters with autoApply of the unit, by the type they convert */
	private final Map<Class<?>, Class<?>> autoApply = new LinkedHashMap<>();
	/**
	 * The converters of attributes by their path ({@code @Convert(attributeName)}) that the class being described or the
	 * embedded field being described declares for the fields below it
	 */
	private final java.util.Deque<Map<String, Convert>> outerConverts = new java.util.ArrayDeque<>();
	/** the classes of the unit */
	private List<Class<?>> classes = List.of();
	private final List<String> problems = new ArrayList<>();

	/** Without the classes of the unit: no converter applies by itself */
	public JakartaAnnotations() {
		this(List.of());
	}

	private JakartaCallbacks callbacks = new JakartaCallbacks(null, Map.of());
	/** the orm.xml of the unit, or null (P12) */
	private OrmXml xml;

	/**
	 * @param xml the orm.xml of the unit, or null
	 * @return this, reading it over the annotations
	 */
	JakartaAnnotations xml(OrmXml xml) {
		this.xml = xml == null || xml.empty() ? null : xml;
		callbacks.xml(this.xml);
		// the converters the XML declares (<converter auto-apply>), and those it says are not auto-apply any more
		if (this.xml != null) Meta.with(this.xml, () -> {
			autoApply.clear();
			converters(classes);
			return null;
		});
		return this;
	}

	/** @param classes the classes of the unit: its converters with {@code autoApply} apply to their type */
	public JakartaAnnotations(Collection<Class<?>> classes) {
		this(classes, Map.of());
	}

	/**
	 * @param classes the classes of the unit: its converters with {@code autoApply} apply to their type
	 * @param properties the properties of the unit: the validation ({@code jakarta.persistence.validation.*}) and the
	 *     factory of the listeners ({@code lambdaorm.gateway.listeners})
	 */
	@SuppressWarnings("unchecked")
	public JakartaAnnotations(Collection<Class<?>> classes, Map<String, ?> properties) {
		this(classes, true);
		Object factory = properties.get(JakartaCallbacks.LISTENERS);
		callbacks = new JakartaCallbacks(factory instanceof java.util.function.Function<?, ?> f ? (java.util.function.Function<Class<?>, Object>) f : null,
			validation(properties));
	}

	/** The validation of the unit, when Bean Validation is in the classpath */
	private static Map<io.github.lambdaorm.gateway.jpa.core.domain.Callback.Event, io.github.lambdaorm.gateway.jpa.core.domain.Callback> validation(
		Map<String, ?> properties) {
		try {
			Class.forName("jakarta.validation.Validation", false, JakartaAnnotations.class.getClassLoader());
		} catch (ClassNotFoundException | LinkageError e) {
			if ("CALLBACK".equalsIgnoreCase(String.valueOf(properties.get(BeanValidation.MODE)))) {
				throw new IllegalStateException("validation mode CALLBACK, but jakarta.validation is not in the classpath");
			}
			return Map.of();
		}
		return BeanValidation.of(properties);
	}

	@Override
	public Map<io.github.lambdaorm.gateway.jpa.core.domain.Callback.Event, List<io.github.lambdaorm.gateway.jpa.core.domain.Callback>> callbacks(
		Class<?> type) {
		return Meta.with(xml, () -> callbacks.of(type));
	}

	private JakartaAnnotations(Collection<Class<?>> classes, boolean converters) {
		this.classes = List.copyOf(classes);
		converters(classes);
	}

	/** The converters with autoApply of the classes of the unit, by the type they convert */
	private void converters(Collection<Class<?>> classes) {
		for (Class<?> c : classes) {
			Converter converter = Meta.get(c, Converter.class);
			if (converter == null || !converter.autoApply()) continue;
			try {
				autoApply.put(JakartaConverter.of(c).entityType(), c);
			} catch (IllegalArgumentException e) {
				problems.add(e.getMessage());
			}
		}
	}

	@Override
	public EntityDescriptor describe(Class<?> type) {
		return Meta.with(xml, () -> describeIt(type));
	}

	private EntityDescriptor describeIt(Class<?> type) {
		// a class of the unit that is not an entity (an embeddable, a converter, a mapped superclass, or another class a
		// persistence.xml lists): not one of the model, as other providers take it
		if (Meta.get(type, Entity.class) == null) return null;
		List<String> problems = new ArrayList<>(this.problems);
		Entity entity = Meta.get(type, Entity.class);
		String name = entity == null ? null : entity.name().isEmpty() ? type.getSimpleName() : entity.name();
		IdClass idClass = Meta.get(type, IdClass.class);
		Constructor<?> constructor = null;
		try {
			// the core reaches it by a private lookup (its package open to the core on the module path)
			constructor = type.getDeclaredConstructor();
		} catch (NoSuchMethodException e) {
			// the core says it
		}
		// the hierarchy: the @Inheritance and @DiscriminatorColumn of this class or of the entity above that has them
		String inheritance = null;
		String column = null;
		for (Class<?> c = type; c != null && c != Object.class; c = c.getSuperclass()) {
			if (Meta.has(c, Inheritance.class)) {
				String strategy = Meta.get(c, Inheritance.class).strategy().name();
				// one strategy per hierarchy: the one of its root
				if (inheritance != null && !inheritance.equals(strategy)) {
					problems.add("@Inheritance(" + inheritance + ") in a hierarchy of " + strategy + " (" + c.getSimpleName() + "): one strategy per hierarchy");
				}
				inheritance = strategy;
			}
			if (column == null && Meta.has(c, DiscriminatorColumn.class)) column = Meta.get(c, DiscriminatorColumn.class).name();
		}
		DiscriminatorValue value = Meta.get(type, DiscriminatorValue.class);
		// the @Convert(attributeName) of the class and its superclasses: of fields of a mapped superclass (or its embedded)
		Map<String, Convert> classConverts = new LinkedHashMap<>();
		for (Class<?> c = type; c != null && c != Object.class; c = c.getSuperclass()) {
			for (Convert cv : converts(Meta.get(c, Convert.class), Meta.get(c, Converts.class))) classConverts.putIfAbsent(cv.attributeName(), cv);
		}
		outerConverts.push(classConverts);
		List<FieldDescriptor> fields;
		try {
			fields = fields(type, problems, "");
		} finally {
			outerConverts.pop();
		}
		return new EntityDescriptor(type, name, constructor, idClass == null ? null : idClass.value(), fields, problems, inheritance,
			column == null || column.isEmpty() ? null : column, value == null ? null : value.value(), table(type));
	}

	/** The persistent fields of a class (an entity, or an embeddable) and its superclasses */
	private List<FieldDescriptor> fields(Class<?> type, List<String> problems, String in) {
		List<FieldDescriptor> fields = new ArrayList<>();
		for (JavaMember f : persistent(type)) {
			String at = in + f.getName() + ": ";
			if (has(f, ManyToMany.class)) {
				ManyToMany m = ann(f, ManyToMany.class);
				JoinTable join = ann(f, JoinTable.class);
				if (!many(f)) problems.add(at + "@ManyToMany needs a List, a Set, a Collection or a Map");
				fields.add(FieldDescriptor.manyToMany(f, nameOf(f), m.targetEntity() != void.class ? m.targetEntity() : elementOf(f),
					m.fetch() == FetchType.EAGER, cascade(m.cascade()), m.mappedBy().isEmpty() ? null : m.mappedBy(),
					join == null || join.name().isEmpty() ? null : join.name()));
			} else if (has(f, ElementCollection.class)) {
				fields.add(elements(f, problems, at, in));
			} else if (has(f, MapsId.class) && (has(f, ManyToOne.class) || has(f, OneToOne.class))) {
				// the relation gives (a part of) the id: the attribute of the embedded id, or the whole id
				fields.add(describe(f, problems, at).mapsId(ann(f, MapsId.class).value()));
			} else if (has(f, EmbeddedId.class) || has(f, Embedded.class)
				|| Meta.has(f.getType(), Embeddable.class) || !in.isEmpty() && idClassOf(f)) {
				outerConverts.push(embeddedConverts(f));
				List<FieldDescriptor> inner;
				try {
					inner = fields(f.getType(), problems, in + f.getName() + ".");
				} finally {
					outerConverts.pop();
				}
				fields.add(FieldDescriptor.embedded(f, nameOf(f), has(f, EmbeddedId.class), inner, overrides(f)));
			} else {
				fields.add(describe(f, problems, at));
			}
		}
		// the order of the collections: @OrderBy, @OrderColumn; the mapping of each field
		List<FieldDescriptor> ordered = new ArrayList<>();
		for (FieldDescriptor m : fields) {
			FieldDescriptor d = m.mapped(mapping(m.field(), type));
			if ((d.kind() == FieldDescriptor.FieldKind.MANY || d.kind() == FieldDescriptor.FieldKind.MANY_TO_MANY) && Map.class.isAssignableFrom(d.field().getType())) {
				d = keyed(d, problems, in + d.field().getName() + ": ");
			}
			OrderBy orderBy = ann(d.field(), OrderBy.class);
			OrderColumn orderColumn = ann(d.field(), OrderColumn.class);
			if (orderBy == null && orderColumn == null) {
				ordered.add(d);
				continue;
			}
			String column = orderColumn == null ? null : orderColumn.name().isEmpty() ? d.field().getName() + "Order" : orderColumn.name();
			ordered.add(d.ordered(orderBy == null ? null : orderBy.value(), column));
		}
		return ordered;
	}

	/**
	 * A field of an embeddable whose class is the class of the id of another entity (not an embeddable): the part of an
	 * embedded id a relation gives ({@code @MapsId}), an embedded value of its fields
	 */
	private boolean idClassOf(JavaMember f) {
		Class<?> type = f.getType();
		if (type.isPrimitive() || type.isEnum() || type.isArray() || type.getName().startsWith("java") || has(f, Convert.class) || autoApply.containsKey(type)) {
			return false;
		}
		for (Class<?> c : classes) {
			if (Meta.has(c, IdClass.class) && Meta.get(c, IdClass.class).value() == type) return true;
		}
		return false;
	}

	/** A collection of values: basic ones (with the value type of the field), or of an embeddable class */
	private FieldDescriptor elements(JavaMember f, List<String> problems, String at, String in) {
		ElementCollection ec = ann(f, ElementCollection.class);
		Class<?> element = ec.targetClass() != void.class ? ec.targetClass() : elementOf(f);
		if (!Collection.class.isAssignableFrom(f.getType())) problems.add(at + "@ElementCollection needs a List, a Set or a Collection");
		if (element == null) {
			problems.add(at + "the class of the values is not known (List<…> or targetClass)");
			element = Object.class;
		}
		boolean eager = ec.fetch() == FetchType.EAGER;
		if (Meta.has(element, Embeddable.class)) {
			return FieldDescriptor.elements(f, nameOf(f), element, eager, null, fields(element, problems, in + f.getName() + "."), overrides(f));
		}
		Map<String, String> overrides = new LinkedHashMap<>();
		Column column = ann(f, Column.class);
		if (column != null && !column.name().isEmpty()) overrides.put("", column.name());
		return FieldDescriptor.elements(f, nameOf(f), element, eager, value(f, element, problems, at), List.of(), overrides);
	}

	private FieldDescriptor describe(JavaMember f, List<String> problems, String at) {
		String name = nameOf(f);
		OneToMany oneToMany = ann(f, OneToMany.class);
		ManyToOne manyToOne = ann(f, ManyToOne.class);
		OneToOne oneToOne = ann(f, OneToOne.class);
		if (oneToMany != null) {
			Class<?> target = oneToMany.targetEntity() != void.class ? oneToMany.targetEntity() : elementOf(f);
			if (!many(f)) problems.add(at + "@OneToMany needs a List, a Set, a Collection or a Map");
			return FieldDescriptor.relation(f, name, true, target, oneToMany.fetch() == FetchType.EAGER, cascade(oneToMany.cascade()),
				oneToMany.orphanRemoval());
		}
		if (manyToOne != null || oneToOne != null) {
			Class<?> declared = manyToOne != null ? manyToOne.targetEntity() : oneToOne.targetEntity();
			FetchType fetch = manyToOne != null ? manyToOne.fetch() : oneToOne.fetch();
			FieldDescriptor one = FieldDescriptor.relation(f, name, false, declared != void.class ? declared : f.getType(), fetch == FetchType.EAGER,
				cascade(manyToOne != null ? manyToOne.cascade() : oneToOne.cascade()), oneToOne != null && oneToOne.orphanRemoval());
			// @Id on it: a derived identity (the id of the other entity is a part of the id of this one)
			return has(f, Id.class) ? one.derivedId() : one;
		}
		ValueType value = value(f, problems, at);
		if (has(f, Version.class)) return FieldDescriptor.version(f, name, value);
		if (has(f, Id.class)) {
			GeneratedValue generated = ann(f, GeneratedValue.class);
			return FieldDescriptor.id(f, name, generated == null ? null : generated.strategy().name(), value);
		}
		return FieldDescriptor.basic(f, name, value);
	}

	/** Its type, an enum by its ordinal, its converter: its own {@code @Convert}, or one with autoApply for its type */
	private ValueType value(JavaMember f, List<String> problems, String at) {
		return value(f, f.getType(), problems, at);
	}

	/** The value type of a field whose values are of a type (its own, or the one of the values of its collection) */
	private ValueType value(JavaMember f, Class<?> type, List<String> problems, String at) {
		Enumerated enumerated = ann(f, Enumerated.class);
		// an enum by its name unless @Enumerated(ORDINAL): the domain of λORM keeps them as texts
		boolean ordinal = enumerated != null && enumerated.value() == EnumType.ORDINAL;
		// the @Convert(attributeName) of an entity (of a field of its superclass) or of an embedded field overrides the own one
		Convert convert = outerConverts.isEmpty() ? null : outerConverts.peek().get(f.getName());
		if (convert == null) convert = ann(f, Convert.class);
		Class<?> converter = null;
		if (convert != null && !convert.disableConversion() && convert.converter() != void.class) {
			converter = convert.converter();
		} else if ((convert == null || !convert.disableConversion()) && !has(f, Id.class) && enumerated == null) {
			converter = autoApply.get(boxed(type));
		}
		if (converter == null) return new ValueType(type, ordinal, null);
		try {
			JakartaConverter c = JakartaConverter.of(converter);
			if (!c.entityType().isAssignableFrom(boxed(type))) {
				problems.add(at + "the converter " + converter.getSimpleName() + " is of " + c.entityType().getSimpleName() + ", not of " + type.getSimpleName());
			}
			return new ValueType(type, false, c);
		} catch (IllegalArgumentException e) {
			problems.add(at + e.getMessage());
			return new ValueType(type, ordinal, null);
		}
	}

	/** The {@code @Convert} with an attributeName of a {@code @Convert} and a {@code @Converts} */
	private static List<Convert> converts(Convert one, Converts many) {
		List<Convert> all = new ArrayList<>();
		if (one != null) all.add(one);
		if (many != null) all.addAll(List.of(many.value()));
		all.removeIf(c -> c.attributeName().isEmpty());
		return all;
	}

	/**
	 * The converters of the fields of an embedded field: its own {@code @Convert(attributeName)}, and those of the outer
	 * ones whose path goes through it
	 */
	private Map<String, Convert> embeddedConverts(JavaMember f) {
		Map<String, Convert> map = new LinkedHashMap<>();
		for (Convert c : converts(ann(f, Convert.class), ann(f, Converts.class))) map.put(c.attributeName(), c);
		if (!outerConverts.isEmpty()) {
			String prefix = f.getName() + ".";
			outerConverts.peek().forEach((path, c) -> {
				if (path.startsWith(prefix)) map.putIfAbsent(path.substring(prefix.length()), c);
			});
		}
		return map;
	}

	private static Class<?> boxed(Class<?> type) {
		if (!type.isPrimitive()) return type;
		if (type == int.class) return Integer.class;
		if (type == long.class) return Long.class;
		if (type == boolean.class) return Boolean.class;
		if (type == double.class) return Double.class;
		if (type == float.class) return Float.class;
		if (type == short.class) return Short.class;
		if (type == byte.class) return Byte.class;
		return Character.class;
	}

	/** The properties of the fields of an embedded value, by their path: the {@code @Column} of its {@code @AttributeOverride} */
	private static Map<String, String> overrides(JavaMember f) {
		Map<String, String> overrides = new LinkedHashMap<>();
		List<AttributeOverride> all = new ArrayList<>();
		AttributeOverride one = ann(f, AttributeOverride.class);
		if (one != null) all.add(one);
		AttributeOverrides many = ann(f, AttributeOverrides.class);
		if (many != null) all.addAll(List.of(many.value()));
		for (AttributeOverride o : all) {
			if (!o.column().name().isEmpty()) overrides.put(o.name(), o.column().name());
		}
		return overrides;
	}

	private static Set<Cascade> cascade(CascadeType[] types) {
		Set<Cascade> cascade = EnumSet.noneOf(Cascade.class);
		for (CascadeType t : types) {
			switch (t) {
				case ALL -> cascade.addAll(EnumSet.allOf(Cascade.class));
				case PERSIST -> cascade.add(Cascade.PERSIST);
				case MERGE -> cascade.add(Cascade.MERGE);
				case REMOVE -> cascade.add(Cascade.REMOVE);
				case REFRESH -> cascade.add(Cascade.REFRESH);
				case DETACH -> cascade.add(Cascade.DETACH);
			}
		}
		return cascade;
	}

	/**
	 * @param field a field
	 * @return its name in the domain: the one of its {@code @JsonProperty}, or its own
	 */
	static String nameOf(JavaMember field) {
		JsonProperty json = ann(field, JsonProperty.class);
		return json != null && !json.value().isEmpty() ? json.value() : field.getName();
	}

	private static <A extends java.lang.annotation.Annotation> A ann(JavaMember f, Class<A> annotation) {
		return Meta.get(f, annotation);
	}

	private static boolean has(JavaMember f, Class<? extends java.lang.annotation.Annotation> annotation) {
		return Meta.has(f, annotation);
	}

	/**
	 * The access of a class (§2.3 of the specification): its {@code @Access}, or the one of a class above it; else where
	 * the {@code @Id} (or {@code @EmbeddedId}) of its hierarchy is, a field or a getter (on both, the side with more
	 * annotations of mapping); an embeddable without them, where its annotations are.
	 */
	static boolean propertyAccess(Class<?> type) {
		for (Class<?> c = type; c != null && c != Object.class; c = c.getSuperclass()) {
			jakarta.persistence.Access access = Meta.get(c, jakarta.persistence.Access.class);
			if (access != null) return access.value() == jakarta.persistence.AccessType.PROPERTY;
		}
		// the access of the unit its orm.xml says (persistence-unit-defaults), for a class it declares
		OrmXml xml = Meta.xml();
		if (xml != null && xml.access != null && Meta.declared(type) != null) return "PROPERTY".equalsIgnoreCase(xml.access);
		List<Class<?>> chain = new ArrayList<>();
		// the class and its managed superclasses: the state of one that is not an entity, a mapped superclass nor an
		// embeddable is not persistent (§2.11.3)
		for (Class<?> c = type; c != null && c != Object.class; c = c.getSuperclass()) {
			if (c == type || managed(c)) chain.add(0, c);
		}
		for (Class<?> c : chain) {
			boolean onField = false;
			boolean onGetter = false;
			for (Field f : c.getDeclaredFields()) {
				if (Meta.has(f, Id.class) || Meta.has(f, EmbeddedId.class)) onField = true;
			}
			for (java.lang.reflect.Method m : c.getDeclaredMethods()) {
				String property = propertyName(m);
				if (property != null && (Meta.get(m, property, Id.class) != null || Meta.get(m, property, EmbeddedId.class) != null)) onGetter = true;
			}
			// on both (ambiguous): the side with more annotations of mapping
			if (onField && onGetter) return mappedCount(c.getDeclaredMethods()) > mappedCount(c.getDeclaredFields());
			if (onField || onGetter) return onGetter;
		}
		// an embeddable (or a class without an id): where its annotations of mapping are
		for (Class<?> c : chain) {
			for (Field f : c.getDeclaredFields()) {
				if (mapped(f)) return false;
			}
			for (java.lang.reflect.Method m : c.getDeclaredMethods()) {
				if (mapped(m)) return true;
			}
		}
		return false;
	}

	private static int mappedCount(java.lang.reflect.AnnotatedElement[] elements) {
		int n = 0;
		for (java.lang.reflect.AnnotatedElement e : elements) {
			if (mapped(e)) n++;
		}
		return n;
	}

	private static boolean mapped(java.lang.reflect.AnnotatedElement e) {
		if (e instanceof java.lang.reflect.Member m) {
			OrmXml.Declared d = Meta.declared(m.getDeclaringClass());
			String name = e instanceof java.lang.reflect.Method method ? propertyName(method) : m.getName();
			if (d != null && name != null && d.attributes.containsKey(name)) return true;
			if (d != null && Meta.complete(m.getDeclaringClass())) return false;
		}
		for (java.lang.annotation.Annotation a : e.getAnnotations()) {
			if (a.annotationType().getPackageName().equals("jakarta.persistence")) return true;
		}
		return false;
	}

	/**
	 * The persistent attributes of a class and its superclasses: with field access, the fields not static, not transient,
	 * not {@code @Transient} (and the getters with {@code @Access(PROPERTY)}); with property access, the properties: a
	 * getter ({@code getX}, {@code isX}) and its setter, not {@code @Transient}, with a field of their name or without one.
	 */
	private static List<JavaMember> persistent(Class<?> type) {
		List<Class<?>> chain = new ArrayList<>();
		// the class and its managed superclasses: the state of one that is not an entity, a mapped superclass nor an
		// embeddable is not persistent (§2.11.3)
		for (Class<?> c = type; c != null && c != Object.class; c = c.getSuperclass()) {
			if (c == type || managed(c)) chain.add(0, c);
		}
		boolean property = propertyAccess(type);
		java.util.Set<String> seen = new java.util.HashSet<>();
		List<JavaMember> members = new ArrayList<>();
		for (Class<?> c : chain) members.addAll(declared(c, property, seen));
		return members;
	}

	private static boolean managed(Class<?> c) {
		return Meta.has(c, Entity.class) || Meta.has(c, MappedSuperclass.class) || Meta.has(c, Embeddable.class);
	}

	/**
	 * The persistent attributes a class declares (those of a managed type of the Metamodel).
	 *
	 * @param type a class
	 * @return its attributes, by the access of its hierarchy
	 */
	static List<JavaMember> declared(Class<?> type) {
		return declared(type, propertyAccess(type), new java.util.HashSet<>());
	}

	private static List<JavaMember> declared(Class<?> c, boolean property, java.util.Set<String> seen) {
		List<JavaMember> members = new ArrayList<>();
		for (java.lang.reflect.Method getter : c.getDeclaredMethods()) {
			String name = propertyName(getter);
			if (name == null || Meta.get(getter, name, Transient.class) != null) continue;
			jakarta.persistence.Access access = Meta.get(getter, name, jakarta.persistence.Access.class);
			boolean wanted = property || access != null && access.value() == jakarta.persistence.AccessType.PROPERTY;
			if (!wanted || !seen.add(name)) continue;
			members.add(JavaMember.property(name, getter, setterOf(c, name, getter.getReturnType()), fieldOf(c, name)));
		}
		if (property) return members;
		for (Field f : c.getDeclaredFields()) {
			int m = f.getModifiers();
			if (Modifier.isStatic(m) || Modifier.isTransient(m) || f.isSynthetic() || Meta.has(f, Transient.class) || seen.contains(f.getName())) continue;
			members.add(JavaMember.of(f));
		}
		return members;
	}

	/** The name of the property of a getter: getX, isX (a boolean), without parameters, not static */
	private static String propertyName(java.lang.reflect.Method m) {
		if (Modifier.isStatic(m.getModifiers()) || m.isSynthetic() || m.isBridge() || m.getParameterCount() != 0 || m.getReturnType() == void.class) return null;
		String n = m.getName();
		String rest;
		if (n.startsWith("get") && n.length() > 3) {
			rest = n.substring(3);
		} else if (n.startsWith("is") && n.length() > 2 && (m.getReturnType() == boolean.class || m.getReturnType() == Boolean.class)) {
			rest = n.substring(2);
		} else {
			return null;
		}
		// as JavaBeans (Introspector.decapitalize, without java.desktop): URL stays URL, Name is name
		if (rest.length() > 1 && Character.isUpperCase(rest.charAt(0)) && Character.isUpperCase(rest.charAt(1))) return rest;
		return Character.toLowerCase(rest.charAt(0)) + rest.substring(1);
	}

	private static Field fieldOf(Class<?> type, String name) {
		for (Class<?> c = type; c != null && c != Object.class; c = c.getSuperclass()) {
			for (Field f : c.getDeclaredFields()) {
				if (f.getName().equals(name) || f.getName().equalsIgnoreCase(name)) return f;
			}
		}
		return null;
	}

	private static java.lang.reflect.Method setterOf(Class<?> type, String name, Class<?> value) {
		String n = "set" + Character.toUpperCase(name.charAt(0)) + name.substring(1);
		for (Class<?> c = type; c != null && c != Object.class; c = c.getSuperclass()) {
			for (java.lang.reflect.Method m : c.getDeclaredMethods()) {
				if (m.getName().equals(n) && m.getParameterCount() == 1 && m.getParameterTypes()[0].isAssignableFrom(value)) return m;
			}
		}
		// a property of a getter not in camel case (getdescription): its setter in the same case
		for (Class<?> c = type; c != null && c != Object.class; c = c.getSuperclass()) {
			for (java.lang.reflect.Method m : c.getDeclaredMethods()) {
				if (m.getName().equalsIgnoreCase(n) && m.getParameterCount() == 1 && m.getParameterTypes()[0].isAssignableFrom(value)) return m;
			}
		}
		return null;
	}

	/** The class of the items of a collection: of a List, a Set, a Collection; of the values of a Map */
	private static Class<?> elementOf(JavaMember field) {
		Type generic = field.getGenericType();
		int i = Map.class.isAssignableFrom(field.getType()) ? 1 : 0;
		if (generic instanceof ParameterizedType p && p.getActualTypeArguments().length == i + 1
			&& p.getActualTypeArguments()[i] instanceof Class<?> c) {
			return c;
		}
		return null;
	}

	/** A field of a relation to many: a List, a Set, a Collection, or a Map */
	private static boolean many(JavaMember f) {
		return Collection.class.isAssignableFrom(f.getType()) || Map.class.isAssignableFrom(f.getType());
	}

	/**
	 * A relation that is a Map: of its entities by a field of theirs ({@code @MapKey(name)}), or by their id. A key that
	 * is not one of their fields (a column of its own: {@code @MapKeyColumn}, {@code @MapKeyJoinColumn}) is not
	 * supported.
	 */
	private static FieldDescriptor keyed(FieldDescriptor d, List<String> problems, String at) {
		if (has(d.field(), MapKeyJoinColumn.class) || has(d.field(), MapKeyJoinColumns.class)) {
			problems.add(at + "a Map by an entity as its key (@MapKeyJoinColumn) is not supported: @MapKey (a field of its entities) or @MapKeyColumn");
		}
		MapKeyColumn column = ann(d.field(), MapKeyColumn.class);
		if (column != null) {
			// the key in a column of the table of its entities (a @OneToMany by a foreign key): a property of the child
			if (d.kind() != FieldDescriptor.FieldKind.MANY || has(d.field(), JoinTable.class)) {
				problems.add(at + "@MapKeyColumn of a table of links or of values is not supported: only of a @OneToMany by a foreign key");
				return d;
			}
			return d.keyedByColumn(column.name().isEmpty() ? d.field().getName() + "_KEY" : column.name(), column.insertable(), column.updatable());
		}
		MapKey key = ann(d.field(), MapKey.class);
		return d.keyed(key == null ? "" : key.name());
	}

	// ---- the mapping (@Table, @Column, @JoinColumn, @JoinTable, @CollectionTable): P1b, P1a

	/** The table of an entity class: its {@code @Table}, its unique constraints, the key of the table of a subclass of JOINED */
	private static io.github.lambdaorm.gateway.jpa.core.domain.TableMapping table(Class<?> type) {
		Table t = Meta.get(type, Table.class);
		List<List<String>> unique = new ArrayList<>();
		if (t != null) {
			for (UniqueConstraint u : t.uniqueConstraints()) unique.add(List.of(u.columnNames()));
		}
		List<String> pk = new ArrayList<>();
		PrimaryKeyJoinColumn one = Meta.get(type, PrimaryKeyJoinColumn.class);
		if (one != null) pk.add(one.name());
		PrimaryKeyJoinColumns many = Meta.get(type, PrimaryKeyJoinColumns.class);
		if (many != null) {
			for (PrimaryKeyJoinColumn c : many.value()) pk.add(c.name());
		}
		List<io.github.lambdaorm.gateway.jpa.core.domain.TableMapping.Secondary> secondaries = new ArrayList<>();
		List<SecondaryTable> declared = new ArrayList<>();
		if (Meta.get(type, SecondaryTable.class) != null) declared.add(Meta.get(type, SecondaryTable.class));
		if (Meta.get(type, SecondaryTables.class) != null) declared.addAll(List.of(Meta.get(type, SecondaryTables.class).value()));
		for (SecondaryTable st : declared) {
			List<String> keys = new ArrayList<>();
			for (PrimaryKeyJoinColumn c : st.pkJoinColumns()) keys.add(c.name());
			secondaries.add(new io.github.lambdaorm.gateway.jpa.core.domain.TableMapping.Secondary(st.name(), List.copyOf(keys), null));
		}
		return new io.github.lambdaorm.gateway.jpa.core.domain.TableMapping(t == null || t.name().isEmpty() ? null : t.name(), List.copyOf(unique),
			List.copyOf(pk), List.copyOf(secondaries));
	}

	/** The column of a field of a superclass that a class from {@code owner} up overrides ({@code @AttributeOverride}), or null */
	private static Column classOverride(JavaMember f, Class<?> owner) {
		for (Class<?> k = owner; k != null && k != f.getDeclaringClass() && k != Object.class; k = k.getSuperclass()) {
			List<AttributeOverride> all = new ArrayList<>();
			if (Meta.has(k, AttributeOverride.class)) all.add(Meta.get(k, AttributeOverride.class));
			if (Meta.has(k, AttributeOverrides.class)) all.addAll(List.of(Meta.get(k, AttributeOverrides.class).value()));
			for (AttributeOverride o : all) {
				if (o.name().equals(f.getName())) return o.column();
			}
		}
		return null;
	}

	/** How a field is mapped: its {@code @Column}, the columns of its relation, its join or collection table, its sequence */
	private static io.github.lambdaorm.gateway.jpa.core.domain.FieldMapping mapping(JavaMember f, Class<?> owner) {
		Column c = ann(f, Column.class);
		String column = c == null || c.name().isEmpty() ? null : c.name();
		// a field of a superclass whose column the entity overrides (@AttributeOverride on the class)
		Column over = classOverride(f, owner);
		if (over != null && !over.name().isEmpty()) column = over.name();
		int length = c == null ? 255 : c.length();
		int precision = c == null ? 0 : c.precision();
		int scale = c == null ? 0 : c.scale();
		boolean nullable = c == null || c.nullable();
		Basic basic = ann(f, Basic.class);
		if (basic != null && !basic.optional()) nullable = false;
		ManyToOne manyToOne = ann(f, ManyToOne.class);
		OneToOne oneToOne = ann(f, OneToOne.class);
		OneToMany oneToMany = ann(f, OneToMany.class);
		if (manyToOne != null && !manyToOne.optional() || oneToOne != null && !oneToOne.optional()) nullable = false;
		List<String> joins = new ArrayList<>();
		List<String> referenced = new ArrayList<>();
		List<JoinColumn> joinColumns = new ArrayList<>();
		if (has(f, JoinColumn.class)) joinColumns.add(ann(f, JoinColumn.class));
		if (has(f, JoinColumns.class)) joinColumns.addAll(List.of(ann(f, JoinColumns.class).value()));
		String table = null;
		List<String> inverse = new ArrayList<>();
		JoinTable joinTable = ann(f, JoinTable.class);
		CollectionTable collection = ann(f, CollectionTable.class);
		if (joinTable != null) {
			table = joinTable.name().isEmpty() ? null : joinTable.name();
			joinColumns.addAll(List.of(joinTable.joinColumns()));
			for (JoinColumn j : joinTable.inverseJoinColumns()) inverse.add(j.name());
		} else if (collection != null) {
			table = collection.name().isEmpty() ? null : collection.name();
			joinColumns.addAll(List.of(collection.joinColumns()));
		} else if (c != null && !c.table().isEmpty()) {
			// a basic field of a secondary table
			table = c.table();
		}
		for (JoinColumn j : joinColumns) {
			joins.add(j.name());
			referenced.add(j.referencedColumnName());
			if (!j.nullable() && joinTable == null && collection == null) nullable = false;
		}
		String mappedBy = oneToMany != null && !oneToMany.mappedBy().isEmpty() ? oneToMany.mappedBy()
			: oneToOne != null && !oneToOne.mappedBy().isEmpty() ? oneToOne.mappedBy() : null;
		// the key of a one-to-one is unique: the owner of a @OneToOne, a @JoinColumn(unique = true)
		boolean unique = c != null && c.unique() || oneToOne != null && oneToOne.mappedBy().isEmpty() && joinTable == null
			|| joinColumns.stream().anyMatch(JoinColumn::unique);
		// written on insert and update: its column, and the columns of the key of its relation (not those of a table)
		boolean insertable = c == null || c.insertable();
		boolean updatable = c == null || c.updatable();
		if (joinTable == null && collection == null) {
			for (JoinColumn j : joinColumns) {
				insertable &= j.insertable();
				updatable &= j.updatable();
			}
		}
		return new io.github.lambdaorm.gateway.jpa.core.domain.FieldMapping(column, length, precision, scale, nullable, unique,
			List.copyOf(joins), List.copyOf(referenced), table, List.copyOf(inverse), mappedBy, sequence(f, owner), insertable, updatable);
	}

	/** The sequence of a generated id: the {@code sequenceName} of the {@code @SequenceGenerator} its {@code @GeneratedValue} names */
	private static String sequence(JavaMember f, Class<?> owner) {
		GeneratedValue generated = ann(f, GeneratedValue.class);
		if (generated == null || generated.strategy() != GenerationType.SEQUENCE && generated.strategy() != GenerationType.AUTO) return null;
		List<SequenceGenerator> all = new ArrayList<>();
		if (has(f, SequenceGenerator.class)) all.add(ann(f, SequenceGenerator.class));
		for (Class<?> c = owner; c != null && c != Object.class; c = c.getSuperclass()) {
			if (Meta.has(c, SequenceGenerator.class)) all.add(Meta.get(c, SequenceGenerator.class));
		}
		// those of the unit, in its orm.xml
		if (Meta.xml() != null) all.addAll(Meta.xml().sequenceGenerators);
		for (SequenceGenerator g : all) {
			if (generated.generator().isEmpty() || g.name().equals(generated.generator())) {
				return g.sequenceName().isEmpty() ? g.name() : g.sequenceName();
			}
		}
		return generated.strategy() == GenerationType.SEQUENCE ? "" : null;
	}
}
