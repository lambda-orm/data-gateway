package io.github.lambdaorm.gateway.jpa.core.domain;

/**
 * A conversion of the value of a field to the value of its property in the source, and back (an
 * {@code AttributeConverter} of JPA, through its adapter). It runs in memory: when an entity is read, when it is
 * written, and on the parameters of the queries.
 */
public interface Converter {
	/** @return the type of the value in the source (the property of λORM) */
	Class<?> sourceType();

	/**
	 * @param value the value of the field, or null
	 * @return the value of the property
	 */
	Object toSource(Object value);

	/**
	 * @param value the value of the property, or null
	 * @return the value of the field
	 */
	Object toEntity(Object value);
}
