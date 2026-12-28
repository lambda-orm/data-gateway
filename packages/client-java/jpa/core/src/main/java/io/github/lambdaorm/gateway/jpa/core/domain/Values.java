package io.github.lambdaorm.gateway.jpa.core.domain;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.YearMonth;
import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.SerializationFeature;
import com.fasterxml.jackson.databind.node.JsonNodeFactory;
import com.fasterxml.jackson.databind.node.NullNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.fasterxml.jackson.datatype.jsr310.JavaTimeModule;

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
		// a Character[] is a text, as a char[] is
		if (value instanceof Character[] chars) {
			StringBuilder b = new StringBuilder(chars.length);
			for (Character c : chars) b.append(c == null ? '\0' : c);
			return NODES.textNode(b.toString());
		}
		// the most common ones, as Jackson writes them
		if (value instanceof String text) return NODES.textNode(text);
		if (value instanceof Integer n) return NODES.numberNode(n.intValue());
		if (value instanceof Long n) return NODES.numberNode(n.longValue());
		if (value instanceof Double n) return NODES.numberNode(n.doubleValue());
		if (value instanceof Boolean b) return NODES.booleanNode(b);
		if (value instanceof LocalDate date) return NODES.textNode(date.toString());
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
		if (type == Character[].class && node.isTextual()) {
			String text = node.asText();
			Character[] chars = new Character[text.length()];
			for (int i = 0; i < chars.length; i++) chars[i] = text.charAt(i);
			return chars;
		}
		Object value = common(node, type);
		if (value != null) return value;
		try {
			return MAPPER.treeToValue(node, type);
		} catch (Exception e) {
			throw new PersistenceError(PersistenceError.Kind.ARGUMENT, "the value " + node + " is not a " + type.getSimpleName() + ": " + e.getMessage());
		}
	}

	/** The value of the most common types from the JSON they come in, as Jackson reads it; null: Jackson reads it */
	private static Object common(JsonNode node, Class<?> type) {
		if (node.isTextual()) {
			if (type == String.class) return node.textValue();
			if (type == LocalDate.class) return date(node.textValue());
			if (type == LocalDateTime.class) return dateTime(node.textValue());
			return null;
		}
		if (node.isInt()) {
			if (type == Integer.class || type == int.class) return node.intValue();
			if (type == Long.class || type == long.class) return node.longValue();
			if (type == Double.class || type == double.class) return node.doubleValue();
			if (type == BigDecimal.class) return node.decimalValue();
			return null;
		}
		if (node.isDouble()) {
			if (type == Double.class || type == double.class) return node.doubleValue();
			if (type == BigDecimal.class) return node.decimalValue();
			return null;
		}
		if (node.isLong()) return type == Long.class || type == long.class ? node.longValue() : null;
		if (node.isBoolean()) return type == Boolean.class || type == boolean.class ? node.booleanValue() : null;
		return null;
	}

	/** {@code 1996-03-13} or {@code 1996-03-13T00:00:00.000Z}, as the gateway writes a date; null: another text */
	private static LocalDate date(String text) {
		int length = text.length();
		if (length != 10 && !(length == 24 && time(text))) return null;
		int year = digits(text, 0, 4);
		int month = digits(text, 5, 2);
		int day = digits(text, 8, 2);
		if (text.charAt(4) != '-' || text.charAt(7) != '-' || year < 0 || month < 1 || month > 12 || day < 1) return null;
		if (day > 28 && day > YearMonth.of(year, month).lengthOfMonth()) return null;
		return LocalDate.of(year, month, day);
	}

	private static LocalDateTime dateTime(String text) {
		if (text.length() != 24) return null;
		LocalDate date = date(text);
		return date == null ? null : LocalDateTime.of(date, LocalTime.of(digits(text, 11, 2), digits(text, 14, 2), digits(text, 17, 2),
			digits(text, 20, 3) * 1_000_000));
	}

	/** The text goes on with {@code T10:15:54.123Z} */
	private static boolean time(String text) {
		int hour = digits(text, 11, 2);
		int minute = digits(text, 14, 2);
		int second = digits(text, 17, 2);
		return text.charAt(10) == 'T' && text.charAt(13) == ':' && text.charAt(16) == ':' && text.charAt(19) == '.' && text.charAt(23) == 'Z' && hour >= 0
			&& hour < 24 && minute >= 0 && minute < 60 && second >= 0 && second < 60 && digits(text, 20, 3) >= 0;
	}

	private static int digits(String text, int from, int count) {
		int n = 0;
		for (int i = from; i < from + count; i++) {
			int digit = text.charAt(i) - '0';
			if (digit < 0 || digit > 9) return -1;
			n = n * 10 + digit;
		}
		return n;
	}

	/**
	 * @param type the type of a value
	 * @return its values don't change: who keeps one has it as it was
	 */
	static boolean immutable(Class<?> type) {
		return type.isPrimitive() || type.isEnum() || type == String.class || type == Boolean.class || type == Character.class || type == BigDecimal.class
			|| type == java.math.BigInteger.class || type == java.util.UUID.class || type.getName().startsWith("java.time.")
			|| Number.class.isAssignableFrom(type) && type.getName().startsWith("java.lang.");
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

	/**
	 * @param type a type
	 * @return its class of objects: Integer for int; itself when it is not primitive
	 */
	public static Class<?> boxed(Class<?> type) {
		if (!type.isPrimitive()) return type;
		if (type == boolean.class) return Boolean.class;
		if (type == char.class) return Character.class;
		if (type == long.class) return Long.class;
		if (type == double.class) return Double.class;
		if (type == float.class) return Float.class;
		if (type == short.class) return Short.class;
		if (type == byte.class) return Byte.class;
		return Integer.class;
	}

	/**
	 * @param type a type
	 * @return its default value: zero (false) for a primitive, else null
	 */
	public static Object zero(Class<?> type) {
		if (!type.isPrimitive()) return null;
		if (type == boolean.class) return false;
		if (type == char.class) return '\0';
		if (type == long.class) return 0L;
		if (type == double.class) return 0d;
		if (type == float.class) return 0f;
		if (type == short.class) return (short) 0;
		if (type == byte.class) return (byte) 0;
		return 0;
	}
}
