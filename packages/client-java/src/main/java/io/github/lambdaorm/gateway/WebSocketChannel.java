package io.github.lambdaorm.gateway;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.NullNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import java.net.http.HttpClient;
import java.util.Map;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.function.Consumer;

/** The JSON-RPC 2.0 API of the gateway over WebSocket, with its notifications */
final class WebSocketChannel implements Channel, Channel.Notifier, Channel.Streamer {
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
		if (message.error() != null) throw failure(message.error());
		return message.result() == null ? NullNode.getInstance() : message.result();
	}

	/** The exception of an answer of JSON-RPC with an error */
	static GatewayException failure(Rpc.Error error) {
		Rpc.ErrorBody data = Rpc.ErrorBody.of(error.data());
		if (error.code() == Rpc.CLOSED_CODE && data.status() == 0) return GatewayException.transport(Transport.WEBSOCKET, error.message(), null);
		// a JSON-RPC error of its own (an unknown method, invalid params) has no status: the codes say which
		int status = data.status() != 0 ? data.status() : switch (error.code()) {
			case -32601 -> 404;
			case -32602 -> 400;
			default -> 500;
		};
		return GatewayException.gateway(Transport.WEBSOCKET, status, data.name(), data.code(), error.message(), data.suggestions(), data);
	}

	/** query.stream: its rows in query.rows notifications with the id of its request, then its answer */
	@Override
	public RowStream.Source stream(ObjectNode args) {
		Map.Entry<Long, CompletableFuture<Rpc.Message>> begun = socket.begin();
		if (begun == null) throw GatewayException.transport(Transport.WEBSOCKET, "the connection is closed", null);
		long id = begun.getKey();
		CompletableFuture<Rpc.Message> answer = begun.getValue();
		BlockingQueue<Object> batches = new LinkedBlockingQueue<>();
		AutoCloseable off = socket.on("query.rows", params -> {
			if (params != null && params.path("id").asLong(-1) == id && params.get("rows") instanceof ArrayNode rows) batches.add(rows);
		});
		// every query.rows came before its answer, on the same socket: the answer ends the batches
		answer.whenComplete((message, e) -> batches.add(message == null ? Rpc.Message.closed("the connection was closed") : message));
		socket.send(id, "query.stream", args);
		return new RowStream.Source() {
			private boolean ended;

			@Override
			public ArrayNode next() {
				if (ended) return null;
				Object next;
				try {
					next = batches.take();
				} catch (InterruptedException e) {
					Thread.currentThread().interrupt();
					throw GatewayException.transport(Transport.WEBSOCKET, "stream was interrupted", e);
				}
				if (next instanceof ArrayNode rows) return rows;
				ended = true;
				quiet(off);
				Rpc.Message message = (Rpc.Message) next;
				if (message.error() != null) throw failure(message.error());
				return null;
			}

			@Override
			public void close() {
				quiet(off);
				if (!ended && !answer.isDone()) {
					ended = true;
					socket.forget(id);
					socket.notify("query.cancel", Json.object().put("id", id));
				}
			}
		};
	}

	private static void quiet(AutoCloseable off) {
		try {
			off.close();
		} catch (Exception e) {
			// nothing to undo
		}
	}
}
