package io.github.lambdaorm.gateway.jpa.adapter;

import io.github.lambdaorm.gateway.jpa.core.domain.Converter;
import jakarta.persistence.AttributeConverter;
import java.lang.reflect.ParameterizedType;
import java.lang.reflect.Type;

/** The port {@code Converter} of the core on an {@code AttributeConverter} of Jakarta Persistence */
final class JakartaConverter implements Converter {
	private final AttributeConverter<Object, Object> converter;
	private final Class<?> entityType;
	private final Class<?> sourceType;

	@SuppressWarnings("unchecked")
	private JakartaConverter(AttributeConverter<?, ?> converter, Class<?> entityType, Class<?> sourceType) {
		this.converter = (AttributeConverter<Object, Object>) converter;
		this.entityType = entityType;
		this.sourceType = sourceType;
	}

	/**
	 * @param type a class that implements {@code AttributeConverter<X, Y>}
	 * @return its converter (a new instance, by its public constructor without arguments)
	 * @throws IllegalArgumentException when it is not one, or it can't be created
	 */
	static JakartaConverter of(Class<?> type) {
		Class<?>[] types = arguments(type);
		if (types == null) throw new IllegalArgumentException(type.getName() + " is not an AttributeConverter<X, Y> with its types");
		try {
			return new JakartaConverter((AttributeConverter<?, ?>) type.getConstructor().newInstance(), types[0], types[1]);
		} catch (ReflectiveOperationException | RuntimeException e) {
			throw new IllegalArgumentException(type.getName() + " can't be created (a public constructor without arguments?): " + e, e);
		}
	}

	/** The X and Y of the AttributeConverter a class implements, or null */
	private static Class<?>[] arguments(Class<?> type) {
		for (Class<?> c = type; c != null && c != Object.class; c = c.getSuperclass()) {
			for (Type t : c.getGenericInterfaces()) {
				if (t instanceof ParameterizedType p && p.getRawType() == AttributeConverter.class) {
					Type[] args = p.getActualTypeArguments();
					if (args[0] instanceof Class<?> x && args[1] instanceof Class<?> y) return new Class<?>[] { x, y };
				}
			}
		}
		return null;
	}

	/** @return the type of the attribute it converts (X) */
	Class<?> entityType() {
		return entityType;
	}

	@Override
	public Class<?> sourceType() {
		return sourceType;
	}

	@Override
	public Object toSource(Object value) {
		try {
			return converter.convertToDatabaseColumn(value);
		} catch (jakarta.persistence.PersistenceException e) {
			throw e;
		} catch (RuntimeException e) {
			// an exception of a converter is a PersistenceException (§3.9 of the specification)
			throw new jakarta.persistence.PersistenceException("the converter " + converter.getClass().getName() + ": " + e.getMessage(), e);
		}
	}

	@Override
	public Object toEntity(Object value) {
		try {
			return converter.convertToEntityAttribute(value);
		} catch (jakarta.persistence.PersistenceException e) {
			throw e;
		} catch (RuntimeException e) {
			throw new jakarta.persistence.PersistenceException("the converter " + converter.getClass().getName() + ": " + e.getMessage(), e);
		}
	}
}
