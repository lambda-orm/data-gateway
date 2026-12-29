package io.github.lambdaorm.gateway.jpa.core.domain;

import com.fasterxml.jackson.databind.JsonNode;

/**
 * How the value of a field is the value of its property: its type, an enum by its ordinal, a converter.
 *
 * @param type the type of the field
 * @param ordinal an enum written by its ordinal (not by its name)
 * @param converter a converter, or null
 */
public record ValueType(Class<?> type, boolean ordinal, Converter converter) {
	/**
	 * @param type the type of the field
	 * @return its value type, without a converter
	 */
	public static ValueType of(Class<?> type) {
		return new ValueType(type, false, null);
	}

	/**
	 * @param value a value of the field, or null
	 * @return the value of the property, as JSON
	 */
	public JsonNode toJson(Object value) {
		if (converter != null) return Values.toJson(converter.toSource(value), false);
		return Values.toJson(value, ordinal);
	}

	/**
	 * @param node a value of the property, as JSON, or null
	 * @return the value of the field
	 */
	public Object fromJson(JsonNode node) {
		if (converter != null) return converter.toEntity(Values.fromJson(node, converter.sourceType()));
		return Values.fromJson(node, type);
	}

	/**
	 * @param node a value of the property, as JSON, not null
	 * @return the JSON of the value of the field it gives: the same node when it is already that one
	 */
	JsonNode canonical(JsonNode node) {
		if (converter == null && (type == Integer.class || type == int.class ? node.isInt() : type == Long.class || type == long.class ? node.isLong()
			: type == String.class && node.isTextual())) {
			return node;
		}
		return toJson(fromJson(node));
	}

	/** @return who keeps a value of the field has it as it was: it can't change inside */
	public boolean immutable() {
		return Values.immutable(type);
	}

	/**
	 * @param value a value given by the application (a key, a parameter): of the type of the field or one Jackson
	 *     converts to it (an Integer for a Long)
	 * @return the value of the property, as JSON, the same for the same value whatever its class
	 */
	public JsonNode normalize(Object value) {
		if (value == null || type.isInstance(value) || converter != null) return toJson(value);
		try {
			return toJson(Values.fromJson(Values.toJson(value, ordinal), type));
		} catch (PersistenceError e) {
			// a number that doesn't fit (10000000000 in an arithmetic with an int): as it is
			if (value instanceof Number) return Values.toJson(value, ordinal);
			throw e;
		}
	}
}
