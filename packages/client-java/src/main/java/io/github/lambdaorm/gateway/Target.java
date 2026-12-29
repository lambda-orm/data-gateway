package io.github.lambdaorm.gateway;

import java.net.URI;
import java.net.URISyntaxException;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.concurrent.CancellationException;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.function.Supplier;

/** A connection string resolved with its options */
final class Target {
	final Transport transport;
	/** The URL of the schema for the transport: http(s)://… or ws(s)://…, without a trailing slash */
	final String url;
	final Map<String, String> headers = new TreeMap<>(String.CASE_INSENSITIVE_ORDER);
	final Supplier<String> tokenSupplier;
	/** the traceparent of the moment (W3C Trace Context), or null */
	Supplier<String> traceparent;
	final Duration timeout;
	final boolean truncatedRows;
	final String stage;
	/** what reads the results and writes the data */
	com.fasterxml.jackson.databind.ObjectMapper mapper = Json.MAPPER;
	/** an object in several rows is the same one in all of them */
	boolean sharing;

	private Target(Transport transport, String url, Supplier<String> tokenSupplier, Duration timeout, boolean truncatedRows, String stage) {
		this.transport = transport;
		this.url = url;
		this.tokenSupplier = tokenSupplier;
		this.timeout = timeout;
		this.truncatedRows = truncatedRows;
		this.stage = stage;
	}

	private record Scheme(Transport transport, String protocol) {
	}

	private static final Map<String, Scheme> SCHEMES = Map.of(
		"http", new Scheme(Transport.HTTP, "http"),
		"https", new Scheme(Transport.HTTP, "https"),
		"ws", new Scheme(Transport.WEBSOCKET, "ws"),
		"wss", new Scheme(Transport.WEBSOCKET, "wss"),
		"mcp+http", new Scheme(Transport.MCP_HTTP, "http"),
		"mcp+https", new Scheme(Transport.MCP_HTTP, "https"),
		"mcp+sse", new Scheme(Transport.MCP_SSE, "http"),
		"mcp+sses", new Scheme(Transport.MCP_SSE, "https"),
		"mcp+ws", new Scheme(Transport.MCP_WEBSOCKET, "ws"),
		"mcp+wss", new Scheme(Transport.MCP_WEBSOCKET, "wss"));

	private static final Set<String> CREDENTIAL_PARAMS = Set.of("apikey", "api_key", "api-key", "key", "token", "access_token", "password", "secret");

	private static final String CREDENTIAL_HINT =
		"pass it with GatewayOptions.builder().apiKey(), token() or basic(), or by DATA_GATEWAY_API_KEY / DATA_GATEWAY_TOKEN / DATA_GATEWAY_USER";

	private static GatewayException invalid(String message) {
		return new GatewayException(ErrorCode.INVALID, message);
	}

	private static boolean empty(String s) {
		return s == null || s.isEmpty();
	}

	/**
	 * Resolves a connection string ({@code docs/DATA_GATEWAY_CLIENTS_PLAN.md} §2):
	 * {@code <scheme>://host[:port][/basePath]/<schema>[?timeout=<ms>&stage=<stage>]}. A credential in the URL is an error.
	 */
	static Target parse(String connection, GatewayOptions options) {
		String text = empty(connection) ? options.env.apply("DATA_GATEWAY_URL") : connection;
		if (empty(text)) throw invalid("no connection string: pass one (http://host/schema, ws://…, mcp+http://…) or set DATA_GATEWAY_URL");
		int at = text.indexOf("://");
		if (at <= 0) throw invalid("invalid connection string: " + text);
		String scheme = text.substring(0, at);
		Scheme known = SCHEMES.get(scheme.toLowerCase(Locale.ROOT));
		if (known == null) {
			throw invalid("unknown transport " + scheme + " (http, https, ws, wss, mcp+http, mcp+https, mcp+sse, mcp+sses, mcp+ws, mcp+wss)");
		}
		URI uri;
		try {
			// the URL with the protocol of the transport parses as a URL of the web
			uri = new URI(known.protocol + text.substring(at));
		} catch (URISyntaxException e) {
			throw invalid("invalid connection string: " + text);
		}
		if (empty(uri.getHost())) throw invalid("invalid connection string: " + text);
		if (uri.getRawUserInfo() != null) throw invalid("the connection string has a credential (user:password@): " + CREDENTIAL_HINT);
		Map<String, String> query = new LinkedHashMap<>();
		if (uri.getRawQuery() != null) {
			for (String pair : uri.getRawQuery().split("&")) {
				if (pair.isEmpty()) continue;
				int eq = pair.indexOf('=');
				String name = URLDecoder.decode(eq < 0 ? pair : pair.substring(0, eq), StandardCharsets.UTF_8);
				String value = eq < 0 ? "" : URLDecoder.decode(pair.substring(eq + 1), StandardCharsets.UTF_8);
				if (CREDENTIAL_PARAMS.contains(name.toLowerCase(Locale.ROOT))) {
					throw invalid("the connection string has a credential (" + name + "=): " + CREDENTIAL_HINT);
				}
				if (!name.equals("timeout") && !name.equals("stage")) throw invalid("unknown option of the connection string: " + name + " (timeout, stage)");
				query.put(name, value);
			}
		}
		Duration timeout = options.timeout;
		if (timeout == null || timeout.isZero() || timeout.isNegative()) {
			timeout = GatewayOptions.DEFAULT_TIMEOUT;
			try {
				long ms = Long.parseLong(query.getOrDefault("timeout", ""));
				if (ms > 0) timeout = Duration.ofMillis(ms);
			} catch (NumberFormatException e) {
				// the default
			}
		}
		String stage = !empty(options.stage) ? options.stage : empty(query.get("stage")) ? null : query.get("stage");
		String path = uri.getRawPath() == null ? "" : uri.getRawPath().replaceAll("/+$", "");
		Target target = new Target(known.transport, known.protocol + "://" + uri.getRawAuthority() + path, options.tokenSupplier, timeout,
			options.truncatedRows, stage);
		String apiKey = options.apiKey != null ? options.apiKey : options.env.apply("DATA_GATEWAY_API_KEY");
		if (!empty(apiKey)) target.headers.put(empty(options.apiKeyHeader) ? "X-Api-Key" : options.apiKeyHeader, apiKey);
		String token = options.token != null ? options.token : options.env.apply("DATA_GATEWAY_TOKEN");
		String user = options.user != null ? options.user : options.env.apply("DATA_GATEWAY_USER");
		if (!empty(user) && empty(token) && options.tokenSupplier == null) {
			if (user.contains(":")) throw invalid("the user of Authorization: Basic has no colon");
			String password = options.user != null ? options.password : options.env.apply("DATA_GATEWAY_PASSWORD");
			String pair = user + ":" + (password == null ? "" : password);
			target.headers.put("Authorization", "Basic " + java.util.Base64.getEncoder().encodeToString(pair.getBytes(java.nio.charset.StandardCharsets.UTF_8)));
		}
		if (!empty(token) && options.tokenSupplier == null) target.headers.put("Authorization", "Bearer " + token);
		target.headers.putAll(options.headers);
		target.sharing = options.sharedObjects;
		target.mapper = options.objectMapper != null ? options.objectMapper : options.sharedObjects ? Json.SHARING : Json.MAPPER;
		target.traceparent = options.traceparent != null ? options.traceparent : OpenTelemetryTrace::current;
		return target;
	}

	/** The headers of a request: the fixed ones, and the token of the moment when a supplier gives it */
	Map<String, String> headersNow() {
		Map<String, String> now = new TreeMap<>(String.CASE_INSENSITIVE_ORDER);
		now.putAll(headers);
		if (tokenSupplier != null) {
			String token;
			try {
				token = tokenSupplier.get();
			} catch (RuntimeException e) {
				throw GatewayException.transport(transport, "the token: " + e.getMessage(), e);
			}
			if (!empty(token)) now.put("Authorization", "Bearer " + token);
		}
		String trace = traceparent();
		if (trace != null) now.put("traceparent", trace);
		return now;
	}

	/** @return the traceparent of the moment, or null: none, or its supplier failed (a trace never fails a request) */
	String traceparent() {
		if (traceparent == null) return null;
		try {
			String trace = traceparent.get();
			return empty(trace) ? null : trace;
		} catch (RuntimeException e) {
			return null;
		}
	}

	/**
	 * Waits for the future of an operation within the timeout of the connection: past it, an error with
	 * {@link ErrorCode#TIMEOUT}; the error of the future as it is when it is a GatewayException
	 */
	<T> T await(String operation, CompletableFuture<T> future) {
		try {
			return future.get(timeout.toMillis(), TimeUnit.MILLISECONDS);
		} catch (TimeoutException e) {
			future.cancel(true);
			throw GatewayException.timeout(transport, operation, timeout);
		} catch (InterruptedException e) {
			future.cancel(true);
			Thread.currentThread().interrupt();
			throw GatewayException.transport(transport, operation + " was interrupted", e);
		} catch (CancellationException e) {
			throw GatewayException.transport(transport, operation + " was cancelled", e);
		} catch (ExecutionException e) {
			Throwable cause = e.getCause();
			while (cause instanceof java.util.concurrent.CompletionException && cause.getCause() != null) cause = cause.getCause();
			if (cause instanceof GatewayException g) throw g;
			if (cause instanceof java.net.http.HttpTimeoutException) throw GatewayException.timeout(transport, operation, timeout);
			throw GatewayException.transport(transport, operation + ": " + GatewayException.cause(cause), cause);
		}
	}
}
