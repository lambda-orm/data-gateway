package io.github.lambdaorm.gateway;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.util.function.Consumer;

/** One of the five transports: an operation of the common API in, its result as JSON (or a GatewayException) out */
interface Channel extends AutoCloseable {
	void open();

	JsonNode call(String operation, ObjectNode args);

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
