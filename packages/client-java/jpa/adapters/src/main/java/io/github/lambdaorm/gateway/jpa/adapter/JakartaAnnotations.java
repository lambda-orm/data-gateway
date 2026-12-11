package io.github.lambdaorm.gateway.jpa.adapter;

import com.fasterxml.jackson.annotation.JsonProperty;
import io.github.lambdaorm.gateway.jpa.core.application.port.EntityMetadata;
import io.github.lambdaorm.gateway.jpa.core.domain.Cascade;
import io.github.lambdaorm.gateway.jpa.core.domain.EntityDescriptor;
import io.github.lambdaorm.gateway.jpa.core.domain.FieldDescriptor;
import io.github.lambdaorm.gateway.jpa.core.domain.ValueType;
import jakarta.persistence.AttributeOverride;
import jakarta.persistence.AttributeOverrides;
import jakarta.persistence.Basic;
import jakarta.persistence.CascadeType;
import jakarta.persistence.CollectionTable;
import jakarta.persistence.Column;
import jakarta.persistence.Convert;
import jakarta.persistence.Converter;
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
import jakarta.persistence.MappedSuperclass;
import jakarta.persistence.MapsId;
import jakarta.persistence.OneToMany;
import jakarta.persistence.OneToOne;
import jakarta.persistence.OrderBy;
import jakarta.persistence.OrderColumn;
import jakarta.persistence.PrimaryKeyJoinColumn;
import jakarta.persistence.PrimaryKeyJoinColumns;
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
	private final List<String> problems = new ArrayList<>();

	/** Without the classes of the unit: no converter applies by itself */
	public JakartaAnnotations() {
		this(List.of());
	}

	private JakartaCallbacks callbacks = new JakartaCallbacks(null, Map.of());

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
		return callbacks.of(type);
	}

	private JakartaAnnotations(Collection<Class<?>> classes, boolean converters) {
		for (Class<?> c : classes) {
			Converter converter = c.getAnnotation(Converter.class);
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
		// a class of the unit that is not an entity: the entities that use it describe it
		if (type.getAnnotation(Entity.class) == null
			&& (type.isAnnotationPresent(Embeddable.class) || type.isAnnotationPresent(Converter.class) || type.isAnnotationPresent(MappedSuperclass.class))) {
			return null;
		}
		List<String> problems = new ArrayList<>(this.problems);
		Entity entity = type.getAnnotation(Entity.class);
		String name = entity == null ? null : entity.name().isEmpty() ? type.getSimpleName() : entity.name();
		IdClass idClass = type.getAnnotation(IdClass.class);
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
			if (c.isAnnotationPresent(Inheritance.class)) {
				String strategy = c.getAnnotation(Inheritance.class).strategy().name();
				// one strategy per hierarchy: the one of its root
				if (inheritance != null && !inheritance.equals(strategy)) {
					problems.add("@Inheritance(" + inheritance + ") in a hierarchy of " + strategy + " (" + c.getSimpleName() + "): one strategy per hierarchy");
				}
				inheritance = strategy;
			}
			if (column == null && c.isAnnotationPresent(DiscriminatorColumn.class)) column = c.getAnnotation(DiscriminatorColumn.class).name();
		}
		DiscriminatorValue value = type.getAnnotation(DiscriminatorValue.class);
		return new EntityDescriptor(type, name, constructor, idClass == null ? null : idClass.value(), fields(type, problems, ""), problems, inheritance,
			column == null || column.isEmpty() ? null : column, value == null ? null : value.value(), table(type));
	}

	/** The persistent fields of a class (an entity, or an embeddable) and its superclasses */
	private List<FieldDescriptor> fields(Class<?> type, List<String> problems, String in) {
		List<FieldDescriptor> fields = new ArrayList<>();
		for (Field f : persistent(type)) {
			String at = in + f.getName() + ": ";
			if (f.isAnnotationPresent(ManyToMany.class)) {
				ManyToMany m = f.getAnnotation(ManyToMany.class);
				JoinTable join = f.getAnnotation(JoinTable.class);
				if (!Collection.class.isAssignableFrom(f.getType())) problems.add(at + "@ManyToMany needs a List, a Set or a Collection");
				fields.add(FieldDescriptor.manyToMany(f, nameOf(f), m.targetEntity() != void.class ? m.targetEntity() : elementOf(f),
					m.fetch() == FetchType.EAGER, cascade(m.cascade()), m.mappedBy().isEmpty() ? null : m.mappedBy(),
					join == null || join.name().isEmpty() ? null : join.name()));
			} else if (f.isAnnotationPresent(ElementCollection.class)) {
				fields.add(elements(f, problems, at, in));
			} else if (f.isAnnotationPresent(MapsId.class)) {
				problems.add(at + "@MapsId is not supported yet: map the key of the relation as a field");
			} else if (f.isAnnotationPresent(EmbeddedId.class) || f.isAnnotationPresent(Embedded.class)
				|| f.getType().isAnnotationPresent(Embeddable.class)) {
				fields.add(FieldDescriptor.embedded(f, nameOf(f), f.isAnnotationPresent(EmbeddedId.class), fields(f.getType(), problems, in + f.getName() + "."),
					overrides(f)));
			} else {
				fields.add(describe(f, problems, at));
			}
		}
		// the order of the collections: @OrderBy, @OrderColumn; the mapping of each field
		List<FieldDescriptor> ordered = new ArrayList<>();
		for (FieldDescriptor m : fields) {
			FieldDescriptor d = m.mapped(mapping(m.field(), type));
			OrderBy orderBy = d.field().getAnnotation(OrderBy.class);
			OrderColumn orderColumn = d.field().getAnnotation(OrderColumn.class);
			if (orderBy == null && orderColumn == null) {
				ordered.add(d);
				continue;
			}
			String column = orderColumn == null ? null : orderColumn.name().isEmpty() ? d.field().getName() + "Order" : orderColumn.name();
			ordered.add(d.ordered(orderBy == null ? null : orderBy.value(), column));
		}
		return ordered;
	}

	/** A collection of values: basic ones (with the value type of the field), or of an embeddable class */
	private FieldDescriptor elements(Field f, List<String> problems, String at, String in) {
		ElementCollection ec = f.getAnnotation(ElementCollection.class);
		Class<?> element = ec.targetClass() != void.class ? ec.targetClass() : elementOf(f);
		if (!Collection.class.isAssignableFrom(f.getType())) problems.add(at + "@ElementCollection needs a List, a Set or a Collection");
		if (element == null) {
			problems.add(at + "the class of the values is not known (List<…> or targetClass)");
			element = Object.class;
		}
		boolean eager = ec.fetch() == FetchType.EAGER;
		if (element.isAnnotationPresent(Embeddable.class)) {
			return FieldDescriptor.elements(f, nameOf(f), element, eager, null, fields(element, problems, in + f.getName() + "."), overrides(f));
		}
		Map<String, String> overrides = new LinkedHashMap<>();
		Column column = f.getAnnotation(Column.class);
		if (column != null && !column.name().isEmpty()) overrides.put("", column.name());
		return FieldDescriptor.elements(f, nameOf(f), element, eager, value(f, element, problems, at), List.of(), overrides);
	}

	private FieldDescriptor describe(Field f, List<String> problems, String at) {
		String name = nameOf(f);
		OneToMany oneToMany = f.getAnnotation(OneToMany.class);
		ManyToOne manyToOne = f.getAnnotation(ManyToOne.class);
		OneToOne oneToOne = f.getAnnotation(OneToOne.class);
		if (oneToMany != null) {
			Class<?> target = oneToMany.targetEntity() != void.class ? oneToMany.targetEntity() : elementOf(f);
			if (!Collection.class.isAssignableFrom(f.getType())) problems.add(at + "@OneToMany needs a List, a Set or a Collection");
			return FieldDescriptor.relation(f, name, true, target, oneToMany.fetch() == FetchType.EAGER, cascade(oneToMany.cascade()),
				oneToMany.orphanRemoval());
		}
		if (manyToOne != null || oneToOne != null) {
			Class<?> declared = manyToOne != null ? manyToOne.targetEntity() : oneToOne.targetEntity();
			FetchType fetch = manyToOne != null ? manyToOne.fetch() : oneToOne.fetch();
			return FieldDescriptor.relation(f, name, false, declared != void.class ? declared : f.getType(), fetch == FetchType.EAGER,
				cascade(manyToOne != null ? manyToOne.cascade() : oneToOne.cascade()), oneToOne != null && oneToOne.orphanRemoval());
		}
		ValueType value = value(f, problems, at);
		if (f.isAnnotationPresent(Version.class)) return FieldDescriptor.version(f, name, value);
		if (f.isAnnotationPresent(Id.class)) {
			GeneratedValue generated = f.getAnnotation(GeneratedValue.class);
			return FieldDescriptor.id(f, name, generated == null ? null : generated.strategy().name(), value);
		}
		return FieldDescriptor.basic(f, name, value);
	}

	/** Its type, an enum by its ordinal, its converter: its own {@code @Convert}, or one with autoApply for its type */
	private ValueType value(Field f, List<String> problems, String at) {
		return value(f, f.getType(), problems, at);
	}

	/** The value type of a field whose values are of a type (its own, or the one of the values of its collection) */
	private ValueType value(Field f, Class<?> type, List<String> problems, String at) {
		Enumerated enumerated = f.getAnnotation(Enumerated.class);
		// an enum by its name unless @Enumerated(ORDINAL): the domain of λORM keeps them as texts
		boolean ordinal = enumerated != null && enumerated.value() == EnumType.ORDINAL;
		Convert convert = f.getAnnotation(Convert.class);
		Class<?> converter = null;
		if (convert != null && !convert.disableConversion() && convert.converter() != void.class) {
			converter = convert.converter();
		} else if ((convert == null || !convert.disableConversion()) && !f.isAnnotationPresent(Id.class) && enumerated == null) {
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
	private static Map<String, String> overrides(Field f) {
		Map<String, String> overrides = new LinkedHashMap<>();
		List<AttributeOverride> all = new ArrayList<>();
		AttributeOverride one = f.getAnnotation(AttributeOverride.class);
		if (one != null) all.add(one);
		AttributeOverrides many = f.getAnnotation(AttributeOverrides.class);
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
	static String nameOf(Field field) {
		JsonProperty json = field.getAnnotation(JsonProperty.class);
		return json != null && !json.value().isEmpty() ? json.value() : field.getName();
	}

	/** The persistent fields of a class and its superclasses: not static, not transient, not @Transient */
	private static List<Field> persistent(Class<?> type) {
		List<Class<?>> chain = new ArrayList<>();
		for (Class<?> c = type; c != null && c != Object.class; c = c.getSuperclass()) chain.add(0, c);
		List<Field> fields = new ArrayList<>();
		for (Class<?> c : chain) {
			for (Field f : c.getDeclaredFields()) {
				int m = f.getModifiers();
				if (Modifier.isStatic(m) || Modifier.isTransient(m) || f.isSynthetic() || f.isAnnotationPresent(Transient.class)) continue;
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

	// ---- the mapping (@Table, @Column, @JoinColumn, @JoinTable, @CollectionTable): P1b, P1a

	/** The table of an entity class: its {@code @Table}, its unique constraints, the key of the table of a subclass of JOINED */
	private static io.github.lambdaorm.gateway.jpa.core.domain.TableMapping table(Class<?> type) {
		Table t = type.getAnnotation(Table.class);
		List<List<String>> unique = new ArrayList<>();
		if (t != null) {
			for (UniqueConstraint u : t.uniqueConstraints()) unique.add(List.of(u.columnNames()));
		}
		List<String> pk = new ArrayList<>();
		PrimaryKeyJoinColumn one = type.getAnnotation(PrimaryKeyJoinColumn.class);
		if (one != null) pk.add(one.name());
		PrimaryKeyJoinColumns many = type.getAnnotation(PrimaryKeyJoinColumns.class);
		if (many != null) {
			for (PrimaryKeyJoinColumn c : many.value()) pk.add(c.name());
		}
		return new io.github.lambdaorm.gateway.jpa.core.domain.TableMapping(t == null || t.name().isEmpty() ? null : t.name(), List.copyOf(unique),
			List.copyOf(pk));
	}

	/** How a field is mapped: its {@code @Column}, the columns of its relation, its join or collection table, its sequence */
	private static io.github.lambdaorm.gateway.jpa.core.domain.FieldMapping mapping(Field f, Class<?> owner) {
		Column c = f.getAnnotation(Column.class);
		String column = c == null || c.name().isEmpty() ? null : c.name();
		int length = c == null ? 255 : c.length();
		int precision = c == null ? 0 : c.precision();
		int scale = c == null ? 0 : c.scale();
		boolean nullable = c == null || c.nullable();
		Basic basic = f.getAnnotation(Basic.class);
		if (basic != null && !basic.optional()) nullable = false;
		ManyToOne manyToOne = f.getAnnotation(ManyToOne.class);
		OneToOne oneToOne = f.getAnnotation(OneToOne.class);
		OneToMany oneToMany = f.getAnnotation(OneToMany.class);
		if (manyToOne != null && !manyToOne.optional() || oneToOne != null && !oneToOne.optional()) nullable = false;
		List<String> joins = new ArrayList<>();
		List<String> referenced = new ArrayList<>();
		List<JoinColumn> joinColumns = new ArrayList<>();
		if (f.isAnnotationPresent(JoinColumn.class)) joinColumns.add(f.getAnnotation(JoinColumn.class));
		if (f.isAnnotationPresent(JoinColumns.class)) joinColumns.addAll(List.of(f.getAnnotation(JoinColumns.class).value()));
		String table = null;
		List<String> inverse = new ArrayList<>();
		JoinTable joinTable = f.getAnnotation(JoinTable.class);
		CollectionTable collection = f.getAnnotation(CollectionTable.class);
		if (joinTable != null) {
			table = joinTable.name().isEmpty() ? null : joinTable.name();
			joinColumns.addAll(List.of(joinTable.joinColumns()));
			for (JoinColumn j : joinTable.inverseJoinColumns()) inverse.add(j.name());
		} else if (collection != null) {
			table = collection.name().isEmpty() ? null : collection.name();
			joinColumns.addAll(List.of(collection.joinColumns()));
		}
		for (JoinColumn j : joinColumns) {
			joins.add(j.name());
			referenced.add(j.referencedColumnName());
			if (!j.nullable() && joinTable == null && collection == null) nullable = false;
		}
		String mappedBy = oneToMany != null && !oneToMany.mappedBy().isEmpty() ? oneToMany.mappedBy()
			: oneToOne != null && !oneToOne.mappedBy().isEmpty() ? oneToOne.mappedBy() : null;
		return new io.github.lambdaorm.gateway.jpa.core.domain.FieldMapping(column, length, precision, scale, nullable, c != null && c.unique(),
			List.copyOf(joins), List.copyOf(referenced), table, List.copyOf(inverse), mappedBy, sequence(f, owner));
	}

	/** The sequence of a generated id: the {@code sequenceName} of the {@code @SequenceGenerator} its {@code @GeneratedValue} names */
	private static String sequence(Field f, Class<?> owner) {
		GeneratedValue generated = f.getAnnotation(GeneratedValue.class);
		if (generated == null || generated.strategy() != GenerationType.SEQUENCE && generated.strategy() != GenerationType.AUTO) return null;
		List<SequenceGenerator> all = new ArrayList<>();
		if (f.isAnnotationPresent(SequenceGenerator.class)) all.add(f.getAnnotation(SequenceGenerator.class));
		for (Class<?> c = owner; c != null && c != Object.class; c = c.getSuperclass()) {
			if (c.isAnnotationPresent(SequenceGenerator.class)) all.add(c.getAnnotation(SequenceGenerator.class));
		}
		for (SequenceGenerator g : all) {
			if (generated.generator().isEmpty() || g.name().equals(generated.generator())) {
				return g.sequenceName().isEmpty() ? g.name() : g.sequenceName();
			}
		}
		return generated.strategy() == GenerationType.SEQUENCE ? "" : null;
	}
}
