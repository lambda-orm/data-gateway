package io.github.lambdaorm.gateway.jpa.core.domain;

import java.lang.invoke.MethodHandle;
import java.lang.invoke.MethodHandles;
import java.lang.invoke.MethodType;
import java.lang.reflect.Constructor;
import java.lang.reflect.Field;
import java.lang.reflect.InaccessibleObjectException;
import java.lang.reflect.Modifier;

/**
 * Reads and writes a field of an entity class by method handles (not {@code Field.get}/{@code set}): faster, and what
 * the module system expects. The handles come from a private lookup in the class, so on the module path its package
 * has to be open to this module ({@code opens com.acme.domain to io.github.lambdaorm.gateway.jpa.core}).
 */
public final class Accessor {
	private static final MethodType GETTER = MethodType.methodType(Object.class, Object.class);
	private static final MethodType SETTER = MethodType.methodType(void.class, Object.class, Object.class);
	private static final MethodType CREATOR = MethodType.methodType(Object.class);

	private final JavaMember field;
	private final MethodHandle getter;
	private final MethodHandle setter;

	private Accessor(JavaMember field, MethodHandle getter, MethodHandle setter) {
		this.field = field;
		this.getter = getter;
		this.setter = setter;
	}

	/**
	 * @param field a field of an entity class (not static)
	 * @return its accessor
	 * @throws PersistenceError (MODEL) when its package is not open to the provider
	 */
	public static Accessor of(Field field) {
		return of(JavaMember.of(field));
	}

	/**
	 * The accessor of a field, or of a property (property access of JPA): read by its getter and written by its setter.
	 *
	 * @param member a field or a property of an entity class (not static)
	 * @return its accessor
	 * @throws PersistenceError (MODEL) when its package is not open to the provider
	 */
	public static Accessor of(JavaMember member) {
		java.lang.reflect.Method getter = member.getter();
		if (getter != null) {
			java.lang.reflect.Method setter = member.setter();
			try {
				MethodHandle get = lookup(getter.getDeclaringClass()).unreflect(getter).asType(GETTER);
				MethodHandle set = setter == null ? null : lookup(setter.getDeclaringClass()).unreflect(setter).asType(SETTER);
				return new Accessor(member, get, set);
			} catch (IllegalAccessException | InaccessibleObjectException e) {
				throw notOpen(getter.getDeclaringClass(), e);
			}
		}
		Field field = member.field();
		try {
			MethodHandles.Lookup lookup = lookup(field.getDeclaringClass());
			// a final field: JPA says it shouldn't be, but it can be written once it is accessible (not static)
			// the component of a record can't be written: the record is created again (Embeddable)
			if (field.getDeclaringClass().isRecord()) return new Accessor(member, lookup.unreflectGetter(field).asType(GETTER), null);
			if (Modifier.isFinal(field.getModifiers())) field.setAccessible(true);
			return new Accessor(member, lookup.unreflectGetter(field).asType(GETTER), lookup.unreflectSetter(field).asType(SETTER));
		} catch (IllegalAccessException | InaccessibleObjectException e) {
			throw notOpen(field.getDeclaringClass(), e);
		}
	}

	/**
	 * @param constructor the constructor without arguments of an entity class
	 * @return a handle that creates an instance: {@code () -> Object}
	 * @throws PersistenceError (MODEL) when its package is not open to the provider
	 */
	public static MethodHandle creator(Constructor<?> constructor) {
		try {
			return lookup(constructor.getDeclaringClass()).unreflectConstructor(constructor).asType(CREATOR);
		} catch (IllegalAccessException | InaccessibleObjectException e) {
			throw notOpen(constructor.getDeclaringClass(), e);
		}
	}

	/**
	 * @param constructor a constructor of a class
	 * @param count its number of parameters
	 * @return a handle that creates an instance from its arguments: {@code (Object[]) -> Object}
	 * @throws PersistenceError (MODEL) when its package is not open to the provider
	 */
	public static MethodHandle spreader(Constructor<?> constructor, int count) {
		try {
			return lookup(constructor.getDeclaringClass()).unreflectConstructor(constructor)
				.asType(MethodType.genericMethodType(count)).asSpreader(Object[].class, count);
		} catch (IllegalAccessException | InaccessibleObjectException e) {
			throw notOpen(constructor.getDeclaringClass(), e);
		}
	}

	/**
	 * @param method a method of an entity class or of a listener (a callback): private ones too
	 * @return a handle that calls it on an instance with its arguments, every one an Object, its result dropped:
	 *     {@code (Object, Object…) -> void}
	 * @throws PersistenceError (MODEL) when its package is not open to the provider
	 */
	public static MethodHandle method(java.lang.reflect.Method method) {
		try {
			MethodType type = MethodType.genericMethodType(method.getParameterCount() + 1).changeReturnType(void.class);
			return lookup(method.getDeclaringClass()).unreflect(method).asType(type);
		} catch (IllegalAccessException | InaccessibleObjectException e) {
			throw notOpen(method.getDeclaringClass(), e);
		}
	}

	private static MethodHandles.Lookup lookup(Class<?> type) throws IllegalAccessException {
		Accessor.class.getModule().addReads(type.getModule());
		return MethodHandles.privateLookupIn(type, MethodHandles.lookup());
	}

	private static PersistenceError notOpen(Class<?> type, Exception e) {
		return new PersistenceError(PersistenceError.Kind.MODEL, type.getName() + ": its package is not open to the provider (opens "
			+ type.getPackageName() + " to " + Accessor.class.getModule().getName() + " in module-info.java): " + e.getMessage());
	}

	/** @return the field, or the property */
	public JavaMember field() {
		return field;
	}

	/**
	 * @param entity an entity
	 * @return the value of the field
	 */
	public Object get(Object entity) {
		try {
			return (Object) getter.invokeExact(entity);
		} catch (RuntimeException | Error e) {
			throw e;
		} catch (Throwable e) {
			throw new PersistenceError(PersistenceError.Kind.STATE, "the field " + field.getName() + " can't be read: " + e.getMessage());
		}
	}

	/**
	 * @param entity an entity
	 * @param value its value
	 */
	public void set(Object entity, Object value) {
		if (setter == null) throw new PersistenceError(PersistenceError.Kind.STATE, "the field " + field.getName() + " can't be written: a component of a record, or a property without a setter");
		try {
			setter.invokeExact(entity, value);
		} catch (ClassCastException e) {
			throw new PersistenceError(PersistenceError.Kind.STATE, "the field " + field.getName() + " can't take a " + value.getClass().getName());
		} catch (RuntimeException | Error e) {
			throw e;
		} catch (Throwable e) {
			throw new PersistenceError(PersistenceError.Kind.STATE, "the field " + field.getName() + " can't be written: " + e.getMessage());
		}
	}
}
