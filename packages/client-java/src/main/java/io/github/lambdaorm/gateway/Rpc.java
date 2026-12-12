package io.github.lambdaorm.gateway;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.util.List;

/** The messages of JSON-RPC 2.0, and the fields of an error as the gateway gives it */
final class Rpc {
	private Rpc() {
	}

	/** The code of the error a request gets when the connection closes before its answer */
	static final int CLOSED_CODE = -32603;

	record Error(int code, String message, JsonNode data) {
	}

	record Message(JsonNode id, String method, JsonNode params, JsonNode result, Error error) {
		static Message closed(String message) {
			return new Message(null, null, null, null, new Error(CLOSED_CODE, message, null));
		}

		static Message empty() {
			return new Message(null, null, null, null, null);
		}

		/** The text of a message, or null when it is not one */
		static Message parse(String text) {
			if (!(Json.parse(text) instanceof ObjectNode o)) return null;
			Error error = null;
			if (o.get("error") instanceof ObjectNode e) {
				String message = Json.text(e, "message");
				error = new Error(e.path("code").asInt(0), message == null ? "" : message, e.get("data"));
			}
			return new Message(o.get("id"), Json.text(o, "method"), o.get("params"), o.get("result"), error);
		}

		/** The id of an answer, or null when it is a notification */
		Long answerId() {
			return id != null && id.canConvertToLong() && id.isIntegralNumber() ? id.asLong() : null;
		}
	}

	static ObjectNode request(long id, String method, JsonNode params) {
		ObjectNode o = Json.object().put("jsonrpc", "2.0").put("id", id).put("method", method);
		o.set("params", params);
		return o;
	}

	static ObjectNode notification(String method) {
		return Json.object().put("jsonrpc", "2.0").put("method", method);
	}

	static ObjectNode notification(String method, JsonNode params) {
		ObjectNode o = notification(method);
		o.set("params", params);
		return o;
	}

	/** The fields of an error as the gateway gives it, on any transport */
	record ErrorBody(String error, String name, int status, JsonNode code, String message, List<Suggestion> suggestions, String category,
		String entity, String action) {
		static ErrorBody of(JsonNode node) {
			if (!(node instanceof ObjectNode o)) return new ErrorBody(null, null, 0, null, null, null, null, null, null);
			List<Suggestion> suggestions = null;
			JsonNode s = o.get("suggestions");
			if (s != null && s.isArray()) {
				try {
					suggestions = Json.MAPPER.convertValue(s, new TypeReference<List<Suggestion>>() {
					});
				} catch (IllegalArgumentException e) {
					// without them
				}
			}
			return new ErrorBody(Json.text(o, "error"), Json.text(o, "name"), o.path("status").asInt(0), o.get("code"), Json.text(o, "message"),
				suggestions, Json.text(o, "category"), Json.text(o, "entity"), Json.text(o, "action"));
		}
	}
}
