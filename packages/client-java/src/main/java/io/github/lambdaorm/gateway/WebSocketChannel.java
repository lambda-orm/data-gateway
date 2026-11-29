package io.github.lambdaorm.gateway;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.NullNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.net.http.HttpClient;
import java.util.function.Consumer;

/** The JSON-RPC 2.0 API of the gateway over WebSocket, with its notifications */
final class WebSocketChannel implements Channel, Channel.Notifier {
	private final Target target;
	private final HttpClient http;
	private final RpcSocket socket;

	WebSocketChannel(Target target, HttpClient http) {
		this.target = target;
		this.http = http;
		this.socket = new RpcSocket(target.url);
	}

	@Override
	public void open() {
		socket.open(target, http);
	}

	@Override
	public void close() {
		socket.close();
	}

	@Override
	public AutoCloseable on(String method, Consumer<JsonNode> listener) {
		return socket.on(method, listener);
	}

	@Override
	public JsonNode call(String operation, ObjectNode args) {
		Operations.RpcRoute route = Operations.rpc(operation, args);
		if (route == null) throw GatewayException.unsupported(Transport.WEBSOCKET, operation);
		Rpc.Message message = target.await(operation, socket.request(route.method(), route.params()));
		if (message.error() != null) {
			Rpc.Error error = message.error();
			Rpc.ErrorBody data = Rpc.ErrorBody.of(error.data());
			if (error.code() == Rpc.CLOSED_CODE && data.status() == 0) throw GatewayException.transport(Transport.WEBSOCKET, error.message(), null);
			// a JSON-RPC error of its own (an unknown method, invalid params) has no status: the codes say which
			int status = data.status() != 0 ? data.status() : switch (error.code()) {
				case -32601 -> 404;
				case -32602 -> 400;
				default -> 500;
			};
			throw GatewayException.gateway(Transport.WEBSOCKET, status, data.name(), data.code(), error.message(), data.suggestions());
		}
		return message.result() == null ? NullNode.getInstance() : message.result();
	}
}
