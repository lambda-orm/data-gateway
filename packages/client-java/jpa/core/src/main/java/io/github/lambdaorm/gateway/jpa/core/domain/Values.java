package io.github.lambdaorm.gateway.jpa.core.domain;

import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.SerializationFeature;
import com.fasterxml.jackson.databind.node.JsonNodeFactory;
import com.fasterxml.jackson.databind.node.NullNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.fasterxml.jackson.datatype.jsr310.JavaTimeModule;
import java.lang.reflect.Field;

/** The values of the fields of an entity as JSON, and back: Jackson, with the dates as ISO texts */
public final class Values {
	/** The JSON of the core */
	public static final ObjectMapper MAPPER = new ObjectMapper()
		.registerModule(new JavaTimeModule())
		.disable(SerializationFeature.WRITE_DATES_AS_TIMESTAMPS)
		.disable(DeserializationFeature.ADJUST_DATES_TO_CONTEXT_TIME_ZONE)
		.configure(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES, false);

	private static final JsonNodeFactory NODES = JsonNodeFactory.instance;

	private Values() {
	}

	/** @return an empty object */
	public static ObjectNode object() {
		return NODES.objectNode();
	}

	/**
	 * A value as JSON: an enum by its name, or its ordinal.
	 *
	 * @param value the value, or null
	 * @param ordinal an enum by its ordinal
	 * @return the JSON
	 */
	public static JsonNode toJson(Object value, boolean ordinal) {
		if (value == null) return NullNode.getInstance();
		if (value instanceof Enum<?> e) return ordinal ? NODES.numberNode(e.ordinal()) : NODES.textNode(e.name());
		return MAPPER.valueToTree(value);
	}

	/**
	 * A JSON value as a value of a type.
	 *
	 * @param node the JSON, or null
	 * @param type the type
	 * @return the value, or null
	 */
	public static Object fromJson(JsonNode node, Class<?> type) {
		if (node == null || node.isNull() || node.isMissingNode()) return null;
		if (type.isEnum()) return enumOf(node, type);
		try {
			return MAPPER.treeToValue(node, type);
		} catch (Exception e) {
			throw new PersistenceError(PersistenceError.Kind.ARGUMENT, "the value " + node + " is not a " + type.getSimpleName() + ": " + e.getMessage());
		}
	}

	private static Object enumOf(JsonNode node, Class<?> type) {
		Object[] constants = type.getEnumConstants();
		if (node.isIntegralNumber()) {
			int i = node.asInt();
			if (i >= 0 && i < constants.length) return constants[i];
		}
		for (Object constant : constants) {
			if (((Enum<?>) constant).name().equals(node.asText())) return constant;
		}
		throw new PersistenceError(PersistenceError.Kind.ARGUMENT, "the value " + node + " is not one of " + type.getSimpleName());
	}

	static Object get(Field field, Object entity) {
		try {
			return field.get(entity);
		} catch (IllegalAccessException e) {
			throw new PersistenceError(PersistenceError.Kind.STATE, "the field " + field.getName() + " can't be read (opens its package?): " + e.getMessage());
		}
	}

	static void set(Field field, Object entity, Object value) {
		try {
			field.set(entity, value);
		} catch (IllegalAccessException e) {
			throw new PersistenceError(PersistenceError.Kind.STATE, "the field " + field.getName() + " can't be written (opens its package?): " + e.getMessage());
		}
	}
}
