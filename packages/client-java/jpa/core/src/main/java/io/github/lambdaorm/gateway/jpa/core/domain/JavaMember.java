package io.github.lambdaorm.gateway.jpa.core.domain;

import java.lang.annotation.Annotation;
import java.lang.reflect.AnnotatedElement;
import java.lang.reflect.Field;
import java.lang.reflect.Member;
import java.lang.reflect.Method;
import java.lang.reflect.Type;
import java.util.Objects;

/**
 * Where the value of an attribute is in its class: a field (field access of JPA), or a property, its getter and its
 * setter (property access), with a field of its own or without one ({@code getFirstName()} on a field {@code first}).
 * Its annotations are those of the field, or of the getter.
 */
public final class JavaMember implements AnnotatedElement {
	private final String name;
	private final Field field;
	private final Method getter;
	private final Method setter;

	private JavaMember(String name, Field field, Method getter, Method setter) {
		this.name = name;
		this.field = field;
		this.getter = getter;
		this.setter = setter;
	}

	/**
	 * @param field a field
	 * @return the member of the field
	 */
	public static JavaMember of(Field field) {
		return new JavaMember(field.getName(), field, null, null);
	}

	/**
	 * @param name the name of the property ({@code firstName} of {@code getFirstName})
	 * @param getter its getter
	 * @param setter its setter, or null
	 * @param field the field of its name, or null
	 * @return the member of the property
	 */
	public static JavaMember property(String name, Method getter, Method setter, Field field) {
		return new JavaMember(name, field, getter, setter);
	}

	/** @return its name: of the field, or of the property */
	public String getName() {
		return name;
	}

	/** @return the type of its value */
	public Class<?> getType() {
		return getter != null ? getter.getReturnType() : field.getType();
	}

	/** @return the generic type of its value */
	public Type getGenericType() {
		return getter != null ? getter.getGenericReturnType() : field.getGenericType();
	}

	/** @return the class that declares it */
	public Class<?> getDeclaringClass() {
		return getter != null ? getter.getDeclaringClass() : field.getDeclaringClass();
	}

	/** @return its field, or null (a property without a field of its name) */
	public Field field() {
		return field;
	}

	/** @return its getter, or null (a field) */
	public Method getter() {
		return getter;
	}

	/** @return its setter, or null */
	public Method setter() {
		return setter;
	}

	/** @return the member of reflection of it (the Metamodel: getJavaMember): the getter of a property, else the field */
	public Member member() {
		return getter != null ? getter : field;
	}

	private AnnotatedElement source() {
		return getter != null ? getter : field;
	}

	@Override
	public <T extends Annotation> T getAnnotation(Class<T> annotationClass) {
		return source().getAnnotation(annotationClass);
	}

	@Override
	public Annotation[] getAnnotations() {
		return source().getAnnotations();
	}

	@Override
	public Annotation[] getDeclaredAnnotations() {
		return source().getDeclaredAnnotations();
	}

	@Override
	public boolean equals(Object o) {
		return o instanceof JavaMember m && m.name.equals(name) && m.getDeclaringClass() == getDeclaringClass() && Objects.equals(m.getter, getter);
	}

	@Override
	public int hashCode() {
		return Objects.hash(name, getDeclaringClass());
	}

	@Override
	public String toString() {
		return getDeclaringClass().getName() + "." + name;
	}
}
