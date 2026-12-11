package io.github.lambdaorm.gateway.jpa.core.domain;

import com.fasterxml.jackson.databind.JsonNode;
import java.lang.reflect.Field;

/**
 * A basic field of an entity class: a property of its entity in the domain.
 *
 * @param field the field
 * @param name the property
 * @param ordinal an enum written by its ordinal
 */
public record Attribute(Field field, String name, boolean ordinal) {
	/**
	 * @param entity an entity
	 * @return the value of the field
	 */
	public Object get(Object entity) {
		return Values.get(field, entity);
	}

	/**
	 * @param entity an entity
	 * @return the value of the field as JSON
	 */
	public JsonNode json(Object entity) {
		return Values.toJson(get(entity), ordinal);
	}

	/**
	 * @param entity an entity
	 * @param value its value as JSON
	 */
	public void set(Object entity, JsonNode value) {
		Values.set(field, entity, Values.fromJson(value, field.getType()));
	}
}
