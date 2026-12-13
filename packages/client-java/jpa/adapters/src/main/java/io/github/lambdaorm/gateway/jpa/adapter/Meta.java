package io.github.lambdaorm.gateway.jpa.adapter;

import io.github.lambdaorm.gateway.jpa.core.domain.JavaMember;
import java.lang.annotation.Annotation;
import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.util.Map;
import java.util.function.Supplier;

/**
 * Where the adapters read an annotation of a class or of an attribute (P12): the orm.xml of the unit first (its
 * annotation of that kind), then the annotations of the class, unless the XML says the class is complete
 * ({@code metadata-complete}, or {@code xml-mapping-metadata-complete} for every class). The orm.xml is the one of the
 * unit being read, on its thread ({@link #with}).
 */
final class Meta {
	private static final ThreadLocal<OrmXml> CURRENT = new ThreadLocal<>();

	private Meta() {
	}

	/**
	 * Reads with the orm.xml of a unit.
	 *
	 * @param <T> what it gives
	 * @param xml the orm.xml, or null
	 * @param read what reads
	 * @return what it gives
	 */
	static <T> T with(OrmXml xml, Supplier<T> read) {
		OrmXml before = CURRENT.get();
		CURRENT.set(xml);
		try {
			return read.get();
		} finally {
			if (before == null) {
				CURRENT.remove();
			} else {
				CURRENT.set(before);
			}
		}
	}

	/** @return the orm.xml being read, or null */
	static OrmXml xml() {
		return CURRENT.get();
	}

	/** @return what the orm.xml says of a class, or null */
	static OrmXml.Declared declared(Class<?> type) {
		OrmXml xml = CURRENT.get();
		return xml == null || type == null ? null : xml.classes.get(type.getName());
	}

	/** @return whether the annotations of a class are not read (the XML says it is complete) */
	static boolean complete(Class<?> type) {
		OrmXml xml = CURRENT.get();
		if (xml == null) return false;
		OrmXml.Declared d = xml.classes.get(type.getName());
		return d != null && (d.metadataComplete || xml.complete);
	}

	@SuppressWarnings("unchecked")
	static <A extends Annotation> A get(Class<?> type, Class<A> annotation) {
		OrmXml.Declared d = declared(type);
		if (d != null) {
			Annotation a = d.annotations.get(annotation);
			// an <entity> without a name: the name of its @Entity, when the XML is not complete
			if (a instanceof jakarta.persistence.Entity e && e.name().isEmpty() && !complete(type)
				&& type.getAnnotation(jakarta.persistence.Entity.class) != null) {
				return (A) type.getAnnotation(jakarta.persistence.Entity.class);
			}
			if (a != null) return (A) a;
			if (complete(type)) return null;
		}
		return type.getAnnotation(annotation);
	}

	static boolean has(Class<?> type, Class<? extends Annotation> annotation) {
		return get(type, annotation) != null;
	}

	@SuppressWarnings("unchecked")
	private static <A extends Annotation> A of(Class<?> owner, String name, Class<A> annotation, Supplier<A> own) {
		OrmXml.Declared d = declared(owner);
		if (d != null) {
			Map<Class<? extends Annotation>, Annotation> attribute = d.attributes.get(name);
			if (attribute != null && attribute.containsKey(annotation)) return (A) attribute.get(annotation);
			if (complete(owner)) return null;
			// an attribute the XML maps as one kind (basic, a relation…): the annotations of other kinds of the class don't count
			if (attribute != null && !attribute.isEmpty() && kind(annotation) && attribute.keySet().stream().anyMatch(Meta::kind)) return null;
		}
		return own.get();
	}

	/** an annotation that says what kind of attribute it is */
	private static boolean kind(Class<? extends Annotation> annotation) {
		return annotation == jakarta.persistence.Id.class || annotation == jakarta.persistence.Basic.class || annotation == jakarta.persistence.Version.class
			|| annotation == jakarta.persistence.Transient.class || annotation == jakarta.persistence.ManyToOne.class
			|| annotation == jakarta.persistence.OneToOne.class || annotation == jakarta.persistence.OneToMany.class
			|| annotation == jakarta.persistence.ManyToMany.class || annotation == jakarta.persistence.ElementCollection.class
			|| annotation == jakarta.persistence.Embedded.class || annotation == jakarta.persistence.EmbeddedId.class;
	}

	static <A extends Annotation> A get(JavaMember member, Class<A> annotation) {
		return of(member.getDeclaringClass(), member.getName(), annotation, () -> member.getAnnotation(annotation));
	}

	static boolean has(JavaMember member, Class<? extends Annotation> annotation) {
		return get(member, annotation) != null;
	}

	static <A extends Annotation> A get(Field field, Class<A> annotation) {
		return of(field.getDeclaringClass(), field.getName(), annotation, () -> field.getAnnotation(annotation));
	}

	static boolean has(Field field, Class<? extends Annotation> annotation) {
		return get(field, annotation) != null;
	}

	/**
	 * @param getter a getter
	 * @param property the name of its property
	 */
	static <A extends Annotation> A get(Method getter, String property, Class<A> annotation) {
		return of(getter.getDeclaringClass(), property, annotation, () -> getter.getAnnotation(annotation));
	}
}
