package io.github.lambdaorm.gateway;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.util.function.Consumer;

/** One of the five transports: an operation of the common API in, its result as JSON (or a GatewayException) out */
interface Channel extends AutoCloseable {
	void open();

	JsonNode call(String operation, ObjectNode args);

	/**
	 * The same, with the rows of its result one at a time, so that all of them are not in memory at once as JSON. The
	 * answer is complete before the first one: a connection that is cut gives an error, not a part of the rows.
	 *
	 * @return null when its result was a list; else its result
	 */
	default JsonNode rows(String operation, ObjectNode args, Consumer<JsonNode> each) {
		JsonNode result = call(operation, args);
		if (!(result instanceof ArrayNode rows)) return result;
		// each row, let go once it is given
		for (int i = 0; i < rows.size(); i++) each.accept(rows.set(i, (JsonNode) null));
		return null;
	}

	@Override
	void close();

	/** A transport with reads in streaming (the gateway ≥ 8.2): REST (NDJSON) and WebSocket (query.stream) */
	interface Streamer {
		RowStream.Source stream(ObjectNode args);
	}

	/** A transport with the notifications of the gateway: only the WebSocket (JSON-RPC) one */
	interface Notifier {
		AutoCloseable on(String method, Consumer<JsonNode> listener);
	}
}
