package io.github.lambdaorm.gateway.jpa.core.domain;

import com.fasterxml.jackson.databind.JsonNode;
import java.lang.reflect.Field;

/**
 * A basic field of an entity class: a property of its entity in the domain.
 *
 * @param access its accessor (the field)
 * @param name the property
 * @param ordinal an enum written by its ordinal
 */
public record Attribute(Accessor access, String name, boolean ordinal) {
	/** @return the field */
	public Field field() {
		return access.field();
	}

	/**
	 * @param entity an entity
	 * @return the value of the field
	 */
	public Object get(Object entity) {
		return access.get(entity);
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
		access.set(entity, Values.fromJson(value, field().getType()));
	}
}
