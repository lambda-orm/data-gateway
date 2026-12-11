package io.github.lambdaorm.gateway.jpa;

import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.SerializationFeature;
import com.fasterxml.jackson.databind.node.JsonNodeFactory;
import com.fasterxml.jackson.databind.node.NullNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.fasterxml.jackson.datatype.jsr310.JavaTimeModule;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.PersistenceException;
import java.lang.reflect.Field;

/** The values of the fields of an entity as JSON, and back: Jackson, with the dates as ISO texts */
final class Values {
	static final ObjectMapper MAPPER = new ObjectMapper()
		.registerModule(new JavaTimeModule())
		.disable(SerializationFeature.WRITE_DATES_AS_TIMESTAMPS)
		.disable(DeserializationFeature.ADJUST_DATES_TO_CONTEXT_TIME_ZONE)
		.configure(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES, false);

	static final JsonNodeFactory NODES = JsonNodeFactory.instance;

	private Values() {
	}

	static ObjectNode object() {
		return NODES.objectNode();
	}

	/** The value of a field as JSON: an enum by its name (or its ordinal with {@code @Enumerated(ORDINAL)}) */
	static JsonNode toJson(Object value, Field field) {
		if (value == null) return NullNode.getInstance();
		if (value instanceof Enum<?> e) {
			Enumerated enumerated = field == null ? null : field.getAnnotation(Enumerated.class);
			return enumerated != null && enumerated.value() == EnumType.ORDINAL ? NODES.numberNode(e.ordinal()) : NODES.textNode(e.name());
		}
		return MAPPER.valueToTree(value);
	}

	/** A JSON value as the value of a field of the type */
	static Object fromJson(JsonNode node, Class<?> type) {
		if (node == null || node.isNull() || node.isMissingNode()) return null;
		if (type.isEnum()) return enumOf(node, type);
		try {
			return MAPPER.treeToValue(node, type);
		} catch (Exception e) {
			throw new PersistenceException("the value " + node + " is not a " + type.getSimpleName() + ": " + e.getMessage(), e);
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
		throw new PersistenceException("the value " + node + " is not one of " + type.getSimpleName());
	}

	static Object get(Field field, Object entity) {
		try {
			return field.get(entity);
		} catch (IllegalAccessException e) {
			throw new PersistenceException("the field " + field.getName() + " can't be read: " + e.getMessage(), e);
		}
	}

	static void set(Field field, Object entity, Object value) {
		try {
			field.set(entity, value);
		} catch (IllegalAccessException e) {
			throw new PersistenceException("the field " + field.getName() + " can't be written: " + e.getMessage(), e);
		}
	}
}
