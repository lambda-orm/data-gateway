package io.github.lambdaorm.gateway;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.NullNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicLong;

/**
 * The MCP server of a schema as a transport: each operation is the tool with its name ({@code orm_execute},
 * {@code schema_entities}, …), and its answer what REST answers. The channel (Streamable HTTP, the legacy HTTP+SSE or
 * a WebSocket) is what each subclass adds.
 */
abstract class McpChannel implements Channel {
	private static final String PROTOCOL_VERSION = "2025-03-26";

	protected final Target target;
	protected final HttpClient http;

	McpChannel(Target target, HttpClient http) {
		this.target = target;
		this.http = http;
	}

	/** Sends a request of JSON-RPC: the future of its answer */
	protected abstract CompletableFuture<Rpc.Message> request(String method, ObjectNode params);

	/** Opens the channel, before initialize */
	protected abstract void connect();

	/** Sends notifications/initialized */
	protected abstract CompletableFuture<?> initialized();

	static McpChannel of(Target target, HttpClient http) {
		return switch (target.transport) {
			case MCP_HTTP -> new StreamableHttp(target, http);
			case MCP_SSE -> new Sse(target, http);
			default -> new OverWebSocket(target, http);
		};
	}

	@Override
	public void open() {
		connect();
		ObjectNode initialize = Json.object().put("protocolVersion", PROTOCOL_VERSION);
		initialize.set("capabilities", Json.object());
		initialize.set("clientInfo", Json.object().put("name", "io.github.lambda-orm:data-gateway-client").put("version", GatewayClient.VERSION));
		Rpc.Message message = target.await("initialize", request("initialize", initialize));
		if (message.error() != null) throw rpcError(message.error());
		target.await("initialize", initialized());
	}

	@Override
	public JsonNode call(String operation, ObjectNode args) {
		// MCP's own ping: the server answers {}, so the result is the pong of the other transports
		if (operation.equals("ping")) {
			Rpc.Message message = target.await(operation, request("ping", Json.object()));
			if (message.error() != null) throw rpcError(message.error());
			return Json.object().put("message", "pong");
		}
		Operations.RpcRoute route = Operations.mcp(operation, args);
		if (route == null) throw GatewayException.unsupported(target.transport, operation);
		ObjectNode params = Json.object().put("name", route.method());
		params.set("arguments", route.params());
		Rpc.Message message = target.await(operation, request("tools/call", params));
		if (message.error() != null) throw rpcError(message.error());
		return toolResult(message.result());
	}

	/** A JSON-RPC error of the MCP server: not authenticated (-32001), an unknown tool, invalid arguments */
	private GatewayException rpcError(Rpc.Error e) {
		return rpcError(target.transport, e);
	}

	/** A JSON-RPC error of an MCP server of the gateway (of a schema or of management) as the error of the client */
	static GatewayException rpcError(Transport transport, Rpc.Error e) {
		if (e.code() == Rpc.CLOSED_CODE && e.message().contains("closed")) return GatewayException.transport(transport, e.message(), null);
		return GatewayException.gateway(transport, e.code() == -32001 ? 401 : 400, "McpError", null, e.message(), null);
	}

	/** The JSON of the text, or the error of an isError result with the name, status and code of its structuredContent */
	private JsonNode toolResult(JsonNode raw) {
		return toolResult(target.transport, raw, target.truncatedRows);
	}

	/**
	 * The result of a tool of an MCP server of the gateway (of a schema or of management): the JSON of its text, or the
	 * error of an isError result
	 */
	static JsonNode toolResult(Transport transport, JsonNode raw, boolean truncatedRows) {
		if (!(raw instanceof ObjectNode result)) throw GatewayException.transport(transport, "the answer of tools/call is not a result of a tool", null);
		String text = null;
		for (JsonNode content : result.path("content")) {
			if ("text".equals(Json.text(content, "type")) && content.get("text") != null && content.get("text").isTextual()) {
				text = content.get("text").asText();
				break;
			}
		}
		if (result.path("isError").asBoolean(false)) {
			String message = text == null ? "error" : text;
			String name = text != null && text.indexOf(':') > 0 ? text.substring(0, text.indexOf(':')) : null;
			Rpc.ErrorBody body = Rpc.ErrorBody.of(result.get("structuredContent"));
			if (body.error() != null && !body.error().isEmpty()) name = body.error();
			if (body.message() != null && !body.message().isEmpty()) message = body.message();
			throw GatewayException.gateway(transport, body.status(), name, body.code(), message, body.suggestions(), body);
		}
		if (text == null || text.isEmpty()) return NullNode.getInstance();
		JsonNode value = Json.parse(text);
		if (value == null) throw GatewayException.transport(transport, "the text of the result of the tool is not JSON", null);
		if (!truncatedRows && value instanceof ObjectNode cut && cut.path("truncated").asBoolean(false) && cut.path("rows").isArray()) {
			String hint = Json.text(cut, "hint");
			throw new GatewayException(ErrorCode.TRUNCATED, cut.path("returned") + " of " + cut.path("total") + " rows (mcp.maxRows of the gateway): "
				+ (hint == null || hint.isEmpty() ? "ask for less with page()" : hint), null, 0, null, null, transport, null);
		}
		return value;
	}

	/** The last data of a stream of events: the answer of a POST of Streamable HTTP that answers with a stream */
	static String lastData(String payload) {
		String last = "";
		for (String line : payload.replace("\r\n", "\n").split("\n")) {
			if (line.startsWith("data:") && !line.substring(5).trim().isEmpty()) last = line.substring(5).trim();
		}
		return last;
	}

	protected HttpRequest.Builder httpRequest(String url) {
		HttpRequest.Builder request = HttpRequest.newBuilder(URI.create(url));
		target.headersNow().forEach(request::header);
		return request;
	}

	protected GatewayException failed(String what, Throwable e) {
		return GatewayException.transport(target.transport, what + ": " + GatewayException.cause(e), e);
	}

	// --------------------------------------------------------------------------------------------- Streamable HTTP

	/** MCP Streamable HTTP: every request a POST to {schema}/mcp (the answer as JSON, or as one event of a stream) */
	static final class StreamableHttp extends McpChannel {
		private final AtomicLong next = new AtomicLong();
		private volatile String session;

		StreamableHttp(Target target, HttpClient http) {
			super(target, http);
		}

		private String endpoint() {
			return target.url + "/mcp";
		}

		private HttpRequest.Builder to() {
			HttpRequest.Builder request = httpRequest(endpoint());
			String s = session;
			if (s != null) request.header("Mcp-Session-Id", s);
			return request;
		}

		@Override
		protected void connect() {
		}

		private CompletableFuture<Rpc.Message> post(ObjectNode body, boolean isRequest) {
			HttpRequest request = to().header("Content-Type", "application/json").header("Accept", "application/json, text/event-stream")
				.POST(HttpRequest.BodyPublishers.ofString(body.toString())).build();
			return http.sendAsync(request, HttpResponse.BodyHandlers.ofString()).exceptionally(e -> {
				throw failed("POST " + endpoint(), e);
			}).thenApply(response -> {
				response.headers().firstValue("Mcp-Session-Id").ifPresent(s -> session = s);
				if (!isRequest) return Rpc.Message.empty();
				int status = response.statusCode();
				String payload = response.body() == null ? "" : response.body();
				if (response.headers().firstValue("Content-Type").orElse("").contains("text/event-stream")) payload = lastData(payload);
				if (payload.trim().isEmpty()) {
					throw GatewayException.gateway(target.transport, status, "McpError", null, "POST " + endpoint() + " answered " + status + " without a body", null);
				}
				Rpc.Message message = Rpc.Message.parse(payload);
				if (message != null) return message;
				if (status >= 400) throw GatewayException.gateway(target.transport, status, "McpError", null, payload.trim(), null);
				throw GatewayException.transport(target.transport, "POST " + endpoint() + " answered something that is not JSON-RPC", null);
			});
		}

		@Override
		protected CompletableFuture<?> initialized() {
			return post(Rpc.notification("notifications/initialized"), false);
		}

		@Override
		protected CompletableFuture<Rpc.Message> request(String method, ObjectNode params) {
			return post(Rpc.request(next.incrementAndGet(), method, params), true);
		}

		/** Ends the session of a stateful server */
		@Override
		public void close() {
			if (session == null) return;
			try {
				http.sendAsync(to().DELETE().build(), HttpResponse.BodyHandlers.discarding()).get(target.timeout.toMillis(), TimeUnit.MILLISECONDS);
			} catch (Exception e) {
				// the session ends anyway when the server forgets it
			}
		}
	}

	// -------------------------------------------------------------------------------------------- HTTP+SSE (legacy)

	/**
	 * MCP HTTP+SSE (legacy): GET {schema}/sse opens the stream; its first event says where to POST the requests, and
	 * the answers come by the stream
	 */
	static final class Sse extends McpChannel {
		private final AtomicLong next = new AtomicLong();
		private final Map<Long, CompletableFuture<Rpc.Message>> pending = new ConcurrentHashMap<>();
		private volatile boolean closed;
		private volatile InputStream stream;
		private Thread reader;
		private String messages;

		Sse(Target target, HttpClient http) {
			super(target, http);
		}

		private String sse() {
			return target.url + "/sse";
		}

		@Override
		protected void connect() {
			HttpRequest request = httpRequest(sse()).header("Accept", "text/event-stream").GET().build();
			HttpResponse<InputStream> response = target.await("connect", http.sendAsync(request, HttpResponse.BodyHandlers.ofInputStream()).exceptionally(e -> {
				throw failed("GET " + sse(), e);
			}));
			if (response.statusCode() != 200) {
				try {
					response.body().close();
				} catch (IOException e) {
					// closed anyway
				}
				throw GatewayException.gateway(target.transport, response.statusCode(), "McpError", null, "GET " + sse() + " answered " + response.statusCode(), null);
			}
			stream = response.body();
			CompletableFuture<String> endpoint = new CompletableFuture<>();
			reader = new Thread(() -> read(endpoint), "data-gateway-sse");
			reader.setDaemon(true);
			reader.start();
			String path;
			try {
				path = target.await("connect", endpoint);
			} catch (GatewayException e) {
				close();
				throw e.is(ErrorCode.TIMEOUT) ? GatewayException.transport(target.transport, sse() + " sent no endpoint event", null) : e;
			}
			try {
				messages = URI.create(sse()).resolve(path).toString();
			} catch (IllegalArgumentException e) {
				close();
				throw GatewayException.transport(target.transport, "the endpoint event of " + sse() + " is not a URL: " + path, e);
			}
		}

		private void read(CompletableFuture<String> endpoint) {
			try (BufferedReader lines = new BufferedReader(new InputStreamReader(stream, StandardCharsets.UTF_8))) {
				String event = "message";
				List<String> data = new ArrayList<>();
				String line;
				while ((line = lines.readLine()) != null) {
					if (line.isEmpty()) {
						if (!data.isEmpty() || event.equals("endpoint")) {
							String text = String.join("\n", data);
							if (event.equals("endpoint")) endpoint.complete(text);
							else if (event.equals("message")) receive(text);
						}
						event = "message";
						data.clear();
					} else if (line.startsWith("event:")) {
						event = line.substring(6).trim();
					} else if (line.startsWith("data:")) {
						String value = line.substring(5);
						data.add(value.startsWith(" ") ? value.substring(1) : value);
					}
				}
			} catch (IOException e) {
				// the stream was closed
			}
			closed = true;
			endpoint.completeExceptionally(GatewayException.transport(target.transport, sse() + " closed before its endpoint event", null));
			for (Long id : pending.keySet()) {
				CompletableFuture<Rpc.Message> waiting = pending.remove(id);
				if (waiting != null) waiting.complete(Rpc.Message.closed("the SSE stream was closed"));
			}
		}

		private void receive(String text) {
			Rpc.Message message = Rpc.Message.parse(text);
			Long id = message == null ? null : message.answerId();
			CompletableFuture<Rpc.Message> waiting = id == null ? null : pending.remove(id);
			if (waiting != null) waiting.complete(message);
		}

		private CompletableFuture<Void> post(ObjectNode body) {
			HttpRequest request = httpRequest(messages).header("Content-Type", "application/json").POST(HttpRequest.BodyPublishers.ofString(body.toString())).build();
			return http.sendAsync(request, HttpResponse.BodyHandlers.discarding()).exceptionally(e -> {
				throw failed("POST " + messages, e);
			}).thenAccept(response -> {
				if (response.statusCode() >= 400) {
					throw GatewayException.gateway(target.transport, response.statusCode(), "McpError", null, "POST " + messages + " answered " + response.statusCode(), null);
				}
			});
		}

		@Override
		protected CompletableFuture<?> initialized() {
			return post(Rpc.notification("notifications/initialized"));
		}

		@Override
		protected CompletableFuture<Rpc.Message> request(String method, ObjectNode params) {
			if (closed) return CompletableFuture.completedFuture(Rpc.Message.closed("the SSE stream is closed"));
			long id = next.incrementAndGet();
			CompletableFuture<Rpc.Message> waiting = new CompletableFuture<>();
			pending.put(id, waiting);
			waiting.whenComplete((r, e) -> pending.remove(id));
			post(Rpc.request(id, method, params)).whenComplete((r, e) -> {
				if (e != null) waiting.completeExceptionally(e);
			});
			return waiting;
		}

		@Override
		public void close() {
			closed = true;
			InputStream s = stream;
			if (s != null) {
				try {
					s.close();
				} catch (IOException e) {
					// closed anyway
				}
			}
			if (reader != null) reader.interrupt();
		}
	}

	// --------------------------------------------------------------------------------------------------- WebSocket

	/** MCP over WebSocket (not standard): the same JSON-RPC messages on a socket at {schema}/mcp */
	static final class OverWebSocket extends McpChannel {
		private final RpcSocket socket;

		OverWebSocket(Target target, HttpClient http) {
			super(target, http);
			socket = new RpcSocket(target.url + "/mcp");
		}

		@Override
		protected void connect() {
			socket.open(target, http);
		}

		@Override
		protected CompletableFuture<?> initialized() {
			return socket.notify("notifications/initialized").exceptionally(e -> {
				throw failed("notifications/initialized", e);
			});
		}

		@Override
		protected CompletableFuture<Rpc.Message> request(String method, ObjectNode params) {
			return socket.request(method, params);
		}

		@Override
		public void close() {
			socket.close();
		}
	}
}
