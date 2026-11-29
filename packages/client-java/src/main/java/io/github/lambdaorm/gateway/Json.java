package io.github.lambdaorm.gateway;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.JsonNodeFactory;
import com.fasterxml.jackson.databind.node.NullNode;
import com.fasterxml.jackson.databind.node.ObjectNode;

/** The JSON of the client: Jackson, without the nulls, tolerant of the fields it doesn't know */
final class Json {
	static final ObjectMapper MAPPER = new ObjectMapper()
		.setSerializationInclusion(JsonInclude.Include.NON_NULL)
		.configure(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES, false);

	static final JsonNodeFactory NODES = JsonNodeFactory.instance;

	private Json() {
	}

	static ObjectNode object() {
		return NODES.objectNode();
	}

	/** A value as JSON (a map, a record, a POJO by its getters, a JsonNode as it is); null stays null */
	static JsonNode of(Object value, String what) {
		if (value == null) return null;
		if (value instanceof JsonNode node) return node.deepCopy();
		try {
			return MAPPER.valueToTree(value);
		} catch (IllegalArgumentException e) {
			throw new GatewayException(ErrorCode.INVALID, what + " is not JSON: " + e.getMessage());
		}
	}

	/** The text of a JSON, or null when it is not JSON */
	static JsonNode parse(String text) {
		try {
			JsonNode node = MAPPER.readTree(text);
			return node == null ? NullNode.getInstance() : node;
		} catch (JsonProcessingException e) {
			return null;
		}
	}

	static String text(JsonNode node, String key) {
		JsonNode value = node == null ? null : node.get(key);
		return value != null && value.isTextual() ? value.asText() : null;
	}

	static boolean isNull(JsonNode node) {
		return node == null || node.isNull() || node.isMissingNode();
	}
}
