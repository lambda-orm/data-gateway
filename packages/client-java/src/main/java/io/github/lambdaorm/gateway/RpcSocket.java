package io.github.lambdaorm.gateway;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.WebSocket;
import java.net.http.WebSocketHandshakeException;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionStage;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicLong;
import java.util.concurrent.locks.ReentrantLock;
import java.util.function.Consumer;

/**
 * JSON-RPC 2.0 over a WebSocket: requests matched to their answers by id, and the notifications of the server to
 * their listeners. The handshake carries the headers (the credential).
 */
final class RpcSocket implements WebSocket.Listener {
	final String url;
	private final Map<Long, CompletableFuture<Rpc.Message>> pending = new ConcurrentHashMap<>();
	private final Map<String, List<Consumer<JsonNode>>> listeners = new ConcurrentHashMap<>();
	private final AtomicLong next = new AtomicLong();
	private final StringBuilder partial = new StringBuilder();
	// locks, not synchronized: a virtual thread waiting on one does not pin its carrier (Java 21)
	private final ReentrantLock reading = new ReentrantLock();
	private final ReentrantLock writing = new ReentrantLock();
	private final CompletableFuture<Void> done = new CompletableFuture<>();
	private volatile boolean closed;
	private volatile WebSocket socket;
	private CompletableFuture<WebSocket> sending = CompletableFuture.completedFuture(null);
	private volatile Target target;

	RpcSocket(String url) {
		this.url = url;
	}

	/** Opens the socket with the headers of the moment, within the timeout of the connection */
	void open(Target target, HttpClient http) {
		this.target = target;
		WebSocket.Builder builder = http.newWebSocketBuilder();
		target.headersNow().forEach(builder::header);
		CompletableFuture<WebSocket> opening = builder.buildAsync(URI.create(url), this).exceptionally(e -> {
			Throwable cause = e;
			while (cause.getCause() != null && !(cause instanceof WebSocketHandshakeException)) cause = cause.getCause();
			if (cause instanceof WebSocketHandshakeException h && h.getResponse().statusCode() >= 400) {
				int status = h.getResponse().statusCode();
				throw GatewayException.gateway(target.transport, status, "HandshakeError", null, "the handshake of " + url + " was rejected: " + status, null);
			}
			throw GatewayException.transport(target.transport,
				"can't connect to " + url + " (refused, or the credential was rejected): " + GatewayException.cause(e), e);
		});
		socket = target.await("connect", opening);
	}

	@Override
	public CompletionStage<?> onText(WebSocket webSocket, CharSequence data, boolean last) {
		String text = null;
		reading.lock();
		try {
			partial.append(data);
			if (last) {
				text = partial.toString();
				partial.setLength(0);
			}
		} finally {
			reading.unlock();
		}
		if (text != null) receive(text);
		webSocket.request(1);
		return null;
	}

	@Override
	public CompletionStage<?> onClose(WebSocket webSocket, int statusCode, String reason) {
		ended();
		return null;
	}

	@Override
	public void onError(WebSocket webSocket, Throwable error) {
		ended();
	}

	private void ended() {
		closed = true;
		for (Long id : pending.keySet()) {
			CompletableFuture<Rpc.Message> waiting = pending.remove(id);
			if (waiting != null) waiting.complete(Rpc.Message.closed("the connection was closed"));
		}
		done.complete(null);
	}

	private void receive(String text) {
		Rpc.Message message = Rpc.Message.parse(text);
		if (message == null) return;
		if (message.id() != null && !message.id().isNull()) {
			Long id = message.answerId();
			CompletableFuture<Rpc.Message> waiting = id == null ? null : pending.remove(id);
			if (waiting != null) waiting.complete(message);
			return;
		}
		if (message.method() == null) return;
		List<Consumer<JsonNode>> now = listeners.get(message.method());
		if (now != null) for (Consumer<JsonNode> listener : now) listener.accept(message.params());
	}

	/** Sends a text: one at a time (a WebSocket of java.net.http takes a send only when the previous one ended) */
	private CompletableFuture<WebSocket> send(ObjectNode message) {
		writing.lock();
		try {
			WebSocket ws = socket;
			sending = sending.handle((r, e) -> null).thenCompose(x -> ws.sendText(message.toString(), true));
			return sending;
		} finally {
			writing.unlock();
		}
	}

	/** The params of a message with the traceparent of the moment in its {@code _meta}, when there is one */
	private JsonNode traced(JsonNode params) {
		Target t = target;
		String trace = t == null ? null : t.traceparent();
		if (trace == null || !(params == null || params.isObject())) return params;
		ObjectNode copy = params == null ? Json.object() : ((ObjectNode) params).deepCopy();
		JsonNode meta = copy.get("_meta");
		ObjectNode m = meta != null && meta.isObject() ? (ObjectNode) meta : copy.putObject("_meta");
		m.put("traceparent", trace);
		return copy;
	}

	/** Sends a request: the future of its answer (the caller bounds it with the timeout) */
	CompletableFuture<Rpc.Message> request(String method, JsonNode params) {
		if (closed || socket == null) return CompletableFuture.completedFuture(Rpc.Message.closed("the connection is closed"));
		long id = next.incrementAndGet();
		CompletableFuture<Rpc.Message> waiting = new CompletableFuture<>();
		pending.put(id, waiting);
		waiting.whenComplete((r, e) -> pending.remove(id));
		send(Rpc.request(id, method, traced(params))).whenComplete((ws, e) -> {
			if (e != null) waiting.complete(Rpc.Message.closed("the connection was closed: " + GatewayException.cause(e)));
		});
		return waiting;
	}

	/**
	 * The id of a request to send with {@link #send(long, String, JsonNode)}, and the future of its answer; null when
	 * the connection is closed (query.stream: its rows come in notifications with this id, listened to before it goes)
	 */
	Map.Entry<Long, CompletableFuture<Rpc.Message>> begin() {
		if (closed || socket == null) return null;
		long id = next.incrementAndGet();
		CompletableFuture<Rpc.Message> waiting = new CompletableFuture<>();
		pending.put(id, waiting);
		waiting.whenComplete((r, e) -> pending.remove(id));
		return Map.entry(id, waiting);
	}

	void send(long id, String method, JsonNode params) {
		CompletableFuture<Rpc.Message> waiting = pending.get(id);
		send(Rpc.request(id, method, traced(params))).whenComplete((ws, e) -> {
			if (e != null && waiting != null) waiting.complete(Rpc.Message.closed("the connection was closed: " + GatewayException.cause(e)));
		});
	}

	void forget(long id) {
		pending.remove(id);
	}

	CompletableFuture<WebSocket> notify(String method, JsonNode params) {
		return send(Rpc.notification(method, params));
	}

	CompletableFuture<WebSocket> notify(String method) {
		return send(Rpc.notification(method));
	}

	AutoCloseable on(String method, Consumer<JsonNode> listener) {
		listeners.computeIfAbsent(method, m -> new CopyOnWriteArrayList<>()).add(listener);
		return () -> {
			List<Consumer<JsonNode>> list = listeners.get(method);
			if (list != null) list.remove(listener);
		};
	}

	void close() {
		WebSocket ws = socket;
		if (ws == null) return;
		if (!closed) {
			try {
				ws.sendClose(WebSocket.NORMAL_CLOSURE, "").get(5, TimeUnit.SECONDS);
				done.get(5, TimeUnit.SECONDS);
			} catch (Exception e) {
				// the server didn't close its side in time: the socket goes anyway
			}
		}
		ws.abort();
		ended();
	}
}
