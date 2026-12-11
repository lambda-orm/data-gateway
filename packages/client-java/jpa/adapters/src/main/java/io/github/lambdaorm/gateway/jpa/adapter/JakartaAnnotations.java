package io.github.lambdaorm.gateway.jpa.adapter;

import com.fasterxml.jackson.annotation.JsonProperty;
import io.github.lambdaorm.gateway.jpa.core.application.port.EntityMetadata;
import io.github.lambdaorm.gateway.jpa.core.domain.Cascade;
import io.github.lambdaorm.gateway.jpa.core.domain.EntityDescriptor;
import io.github.lambdaorm.gateway.jpa.core.domain.FieldDescriptor;
import io.github.lambdaorm.gateway.jpa.core.domain.FieldDescriptor.FieldKind;
import jakarta.persistence.CascadeType;
import jakarta.persistence.Embedded;
import jakarta.persistence.EmbeddedId;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.Id;
import jakarta.persistence.IdClass;
import jakarta.persistence.ManyToMany;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.OneToMany;
import jakarta.persistence.OneToOne;
import jakarta.persistence.Transient;
import java.lang.reflect.Constructor;
import java.lang.reflect.Field;
import java.lang.reflect.InaccessibleObjectException;
import java.lang.reflect.Modifier;
import java.lang.reflect.ParameterizedType;
import java.lang.reflect.Type;
import java.util.ArrayList;
import java.util.EnumSet;
import java.util.List;
import java.util.Set;

/**
 * The port {@code EntityMetadata} on the annotations of Jakarta Persistence (the same in 3.1 and 3.2). The names are
 * those of the domain of λORM: {@code @Entity(name)} is the entity (the simple name of the class by default) and a
 * field is the property or relation of its {@code @JsonProperty} (as {@code dgw build --jpa} writes them) or of its
 * own name. {@code @Table}, {@code @Column} and {@code @JoinColumn} are not needed: λORM maps the domain to the sources.
 * Field access.
 */
public final class JakartaAnnotations implements EntityMetadata {
	@Override
	public EntityDescriptor describe(Class<?> type) {
		List<String> problems = new ArrayList<>();
		Entity entity = type.getAnnotation(Entity.class);
		String name = entity == null ? null : entity.name().isEmpty() ? type.getSimpleName() : entity.name();
		if (type.isAnnotationPresent(IdClass.class)) problems.add("@IdClass is not supported yet (a single @Id)");
		Constructor<?> constructor = null;
		try {
			constructor = type.getDeclaredConstructor();
			constructor.setAccessible(true);
		} catch (NoSuchMethodException e) {
			// the core says it
		} catch (InaccessibleObjectException e) {
			problems.add("its package is not open to io.github.lambdaorm.gateway.jpa.core (opens … in module-info.java)");
		}
		List<FieldDescriptor> fields = new ArrayList<>();
		for (Field f : fields(type, problems)) {
			String at = f.getName() + ": ";
			if (f.isAnnotationPresent(EmbeddedId.class)) problems.add(at + "@EmbeddedId is not supported yet (a single @Id)");
			if (f.isAnnotationPresent(Embedded.class)) problems.add(at + "@Embedded is not supported yet");
			if (f.isAnnotationPresent(ManyToMany.class)) problems.add(at + "@ManyToMany is not supported: map the entity of the link, with two @ManyToOne");
			if (f.isAnnotationPresent(EmbeddedId.class) || f.isAnnotationPresent(Embedded.class) || f.isAnnotationPresent(ManyToMany.class)) continue;
			fields.add(describe(f, problems));
		}
		return new EntityDescriptor(type, name, constructor, fields, problems);
	}

	private static FieldDescriptor describe(Field f, List<String> problems) {
		String name = nameOf(f);
		Enumerated enumerated = f.getAnnotation(Enumerated.class);
		boolean ordinal = enumerated != null && enumerated.value() == EnumType.ORDINAL;
		OneToMany oneToMany = f.getAnnotation(OneToMany.class);
		ManyToOne manyToOne = f.getAnnotation(ManyToOne.class);
		OneToOne oneToOne = f.getAnnotation(OneToOne.class);
		if (oneToMany != null) {
			Class<?> target = oneToMany.targetEntity() != void.class ? oneToMany.targetEntity() : elementOf(f);
			if (!java.util.Collection.class.isAssignableFrom(f.getType())) problems.add(f.getName() + ": @OneToMany needs a List, a Set or a Collection");
			return new FieldDescriptor(f, name, FieldKind.MANY, null, false, target, false, oneToMany.fetch() == FetchType.EAGER,
				cascade(oneToMany.cascade()), oneToMany.orphanRemoval());
		}
		if (manyToOne != null || oneToOne != null) {
			Class<?> declared = manyToOne != null ? manyToOne.targetEntity() : oneToOne.targetEntity();
			FetchType fetch = manyToOne != null ? manyToOne.fetch() : oneToOne.fetch();
			return new FieldDescriptor(f, name, FieldKind.ONE, null, false, declared != void.class ? declared : f.getType(), oneToOne != null,
				fetch == FetchType.EAGER, cascade(manyToOne != null ? manyToOne.cascade() : oneToOne.cascade()),
				oneToOne != null && oneToOne.orphanRemoval());
		}
		if (f.isAnnotationPresent(Id.class)) {
			GeneratedValue generated = f.getAnnotation(GeneratedValue.class);
			return new FieldDescriptor(f, name, FieldKind.ID, generated == null ? null : generated.strategy().name(), ordinal, null, false, false,
				Set.of(), false);
		}
		return FieldDescriptor.basic(f, name, ordinal);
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
	private static List<Field> fields(Class<?> type, List<String> problems) {
		List<Class<?>> chain = new ArrayList<>();
		for (Class<?> c = type; c != null && c != Object.class; c = c.getSuperclass()) chain.add(0, c);
		List<Field> fields = new ArrayList<>();
		for (Class<?> c : chain) {
			for (Field f : c.getDeclaredFields()) {
				int m = f.getModifiers();
				if (Modifier.isStatic(m) || Modifier.isTransient(m) || f.isSynthetic() || f.isAnnotationPresent(Transient.class)) continue;
				try {
					f.setAccessible(true);
				} catch (InaccessibleObjectException e) {
					problems.add(f.getName() + ": its package is not open to the provider (opens … in module-info.java)");
					continue;
				}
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
