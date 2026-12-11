package io.github.lambdaorm.gateway.jpa.core.domain;

import java.lang.invoke.MethodHandle;
import java.lang.reflect.Constructor;
import java.lang.reflect.Field;
import java.lang.reflect.RecordComponent;
import java.util.ArrayList;
import java.util.List;

/**
 * A class whose instances are values inside an entity (an {@code @Embeddable}, an {@code @EmbeddedId}, an
 * {@code @IdClass}): created by its constructor without arguments and written field by field, or, for a record,
 * created by its canonical constructor and replaced to change a component (a record is immutable).
 */
public final class Embeddable {
	private final Class<?> type;
	private final MethodHandle creator;
	private final MethodHandle canonical;
	private final List<Accessor> components;

	private Embeddable(Class<?> type, MethodHandle creator, MethodHandle canonical, List<Accessor> components) {
		this.type = type;
		this.creator = creator;
		this.canonical = canonical;
		this.components = components;
	}

	/**
	 * @param type the class
	 * @return it
	 * @throws PersistenceError (MODEL) when it has no constructor without arguments (and it is not a record), or its
	 *     package is not open to the provider
	 */
	public static Embeddable of(Class<?> type) {
		if (type.isRecord()) {
			RecordComponent[] rc = type.getRecordComponents();
			Class<?>[] types = new Class<?>[rc.length];
			List<Accessor> components = new ArrayList<>();
			try {
				for (int i = 0; i < rc.length; i++) {
					types[i] = rc[i].getType();
					components.add(Accessor.of(type.getDeclaredField(rc[i].getName())));
				}
				Constructor<?> c = type.getDeclaredConstructor(types);
				return new Embeddable(type, null, Accessor.spreader(c, types.length), List.copyOf(components));
			} catch (NoSuchFieldException | NoSuchMethodException e) {
				throw new PersistenceError(PersistenceError.Kind.MODEL, type.getName() + ": its canonical constructor is not there: " + e.getMessage());
			}
		}
		try {
			return new Embeddable(type, Accessor.creator(type.getDeclaredConstructor()), null, List.of());
		} catch (NoSuchMethodException e) {
			throw new PersistenceError(PersistenceError.Kind.MODEL, type.getName() + " has no constructor without arguments");
		}
	}

	/** @return the class */
	public Class<?> type() {
		return type;
	}

	/** @return a new instance, its fields null (zero, for a primitive) */
	public Object empty() {
		if (canonical == null) return create(null);
		Object[] values = new Object[components.size()];
		for (int i = 0; i < values.length; i++) values[i] = Values.zero(components.get(i).field().getType());
		return create(values);
	}

	/**
	 * @param holder an instance
	 * @param field a field of the class
	 * @param value its new value
	 * @return the instance with the value: the same, or a new one for a record
	 */
	public Object with(Object holder, Accessor field, Object value) {
		if (canonical == null) {
			field.set(holder, value);
			return holder;
		}
		Object[] values = new Object[components.size()];
		for (int i = 0; i < values.length; i++) {
			Accessor c = components.get(i);
			values[i] = c.field().equals(field.field()) ? value : c.get(holder);
			if (values[i] == null) values[i] = Values.zero(c.field().getType());
		}
		return create(values);
	}

	/**
	 * @param name a field
	 * @return its accessor, or null
	 */
	public Accessor field(String name) {
		for (Class<?> c = type; c != null && c != Object.class; c = c.getSuperclass()) {
			for (Field f : c.getDeclaredFields()) {
				if (f.getName().equals(name)) return Accessor.of(f);
			}
		}
		return null;
	}

	/** By the constructor without arguments (values null), or the canonical one */
	private Object create(Object[] values) {
		try {
			return values == null ? (Object) creator.invokeExact() : (Object) canonical.invokeExact(values);
		} catch (RuntimeException | Error e) {
			throw e;
		} catch (Throwable e) {
			throw new PersistenceError(PersistenceError.Kind.STATE, type.getName() + " can't be created: " + e.getMessage());
		}
	}
}
