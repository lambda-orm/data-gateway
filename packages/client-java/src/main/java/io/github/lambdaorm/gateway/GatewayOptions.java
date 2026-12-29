package io.github.lambdaorm.gateway;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.net.http.HttpClient;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.function.Function;
import java.util.function.Supplier;

/**
 * The options of {@link GatewayClient#connect}: the credential, the headers, the timeout, the stage. What is not
 * given comes from {@code DATA_GATEWAY_API_KEY}, {@code DATA_GATEWAY_TOKEN} and the query of the URL.
 *
 * <pre>{@code
 * GatewayOptions options = GatewayOptions.builder().apiKey(System.getenv("GATEWAY_KEY")).timeout(Duration.ofSeconds(10)).build();
 * }</pre>
 */
public final class GatewayOptions {
	/** How long an operation can take when neither the options nor the URL say it. */
	public static final Duration DEFAULT_TIMEOUT = Duration.ofSeconds(30);

	final String apiKey;
	final String apiKeyHeader;
	final String token;
	final Supplier<String> tokenSupplier;
	final String user;
	final String password;
	final Supplier<String> traceparent;
	final Map<String, String> headers;
	final Duration timeout;
	final String stage;
	final boolean truncatedRows;
	final HttpClient httpClient;
	final ObjectMapper objectMapper;
	final boolean sharedObjects;
	final Function<String, String> env;

	private GatewayOptions(Builder b) {
		apiKey = b.apiKey;
		apiKeyHeader = b.apiKeyHeader;
		token = b.token;
		tokenSupplier = b.tokenSupplier;
		user = b.user;
		password = b.password;
		traceparent = b.traceparent;
		headers = Map.copyOf(b.headers);
		timeout = b.timeout;
		stage = b.stage;
		truncatedRows = b.truncatedRows;
		httpClient = b.httpClient;
		objectMapper = b.objectMapper;
		sharedObjects = b.sharedObjects;
		env = b.env;
	}

	/**
	 * @return the traceparent of the current span of OpenTelemetry (W3C Trace Context), or null when there is no valid
	 * one or {@code opentelemetry-api} is not on the class path: what is sent when {@link Builder#traceparent} is not
	 * given
	 */
	public static String activeTraceparent() {
		return OpenTelemetryTrace.current();
	}

	/** @return the options of a connection, to fill */
	public static Builder builder() {
		return new Builder();
	}

	/** @return the default options: the credential of the environment */
	public static GatewayOptions defaults() {
		return builder().build();
	}

	/** The options of a connection, one by one. */
	public static final class Builder {
		private String apiKey;
		private String apiKeyHeader;
		private String token;
		private Supplier<String> tokenSupplier;
		private String user;
		private String password;
		private Supplier<String> traceparent;
		private final Map<String, String> headers = new LinkedHashMap<>();
		private Duration timeout;
		private String stage;
		private boolean truncatedRows;
		private HttpClient httpClient;
		private ObjectMapper objectMapper;
		private boolean sharedObjects;
		private Function<String, String> env = System::getenv;

		private Builder() {
		}

		/**
		 * @param key sent as the {@code X-Api-Key} header (or the one of {@link #apiKeyHeader}). Default: {@code DATA_GATEWAY_API_KEY}.
		 * @return this
		 */
		public Builder apiKey(String key) {
			apiKey = key;
			return this;
		}

		/**
		 * @param header the header of the API key, when the gateway uses another one than {@code X-Api-Key}
		 * @return this
		 */
		public Builder apiKeyHeader(String header) {
			apiKeyHeader = header;
			return this;
		}

		/**
		 * @param token sent as {@code Authorization: Bearer <token>}. Default: {@code DATA_GATEWAY_TOKEN}.
		 * @return this
		 */
		public Builder token(String token) {
			this.token = token;
			return this;
		}

		/**
		 * @param user a user of the gateway, sent with its password as {@code Authorization: Basic} (a gateway with the
		 *     authentication local of type basic). Default: {@code DATA_GATEWAY_USER} and {@code DATA_GATEWAY_PASSWORD}.
		 *     A token goes before them.
		 * @param password its password
		 * @return this builder
		 */
		public Builder basic(String user, String password) {
			this.user = user;
			this.password = password;
			return this;
		}

		/**
		 * @param supplier asked for the token on every request (and on opening a WebSocket), instead of a fixed one: the
		 *     token of an identity provider, refreshed
		 * @return this
		 */
		public Builder tokenSupplier(Supplier<String> supplier) {
			tokenSupplier = supplier;
			return this;
		}

		/**
		 * The context of the trace of each request (W3C Trace Context): the gateway continues it, and its log and its
		 * {@code traceresponse} carry its trace id. It is asked on the thread that calls, on every request: over HTTP it
		 * goes in the header {@code traceparent} (and in the handshake of a WebSocket), over a WebSocket in the
		 * {@code params._meta.traceparent} of each message. Without it, the current span of OpenTelemetry when
		 * {@code opentelemetry-api} is on the class path ({@link GatewayOptions#activeTraceparent()}): nothing to write
		 * to continue the application's trace. A supplier that gives null sends none.
		 *
		 * @param supplier the {@code traceparent} of the moment, or null / empty for none
		 * @return this
		 */
		public Builder traceparent(Supplier<String> supplier) {
			traceparent = supplier;
			return this;
		}

		/**
		 * @param name a header of every request (and of the handshake of a WebSocket)
		 * @param value its value
		 * @return this
		 */
		public Builder header(String name, String value) {
			headers.put(name, value);
			return this;
		}

		/**
		 * @param timeout how long each operation can take before it fails with {@link ErrorCode#TIMEOUT}. Default 30 s, or {@code ?timeout=<ms>}.
		 * @return this
		 */
		public Builder timeout(Duration timeout) {
			this.timeout = timeout;
			return this;
		}

		/**
		 * @param stage the stage of every query, unless its options say another one. Default: {@code ?stage=} of the URL.
		 * @return this
		 */
		public Builder stage(String stage) {
			this.stage = stage;
			return this;
		}

		/**
		 * On MCP, a list cut at the {@code mcp.maxRows} of the gateway gives its cut result ({@code { rows, truncated, … }})
		 * instead of an error with {@link ErrorCode#TRUNCATED} (the default: a program never gets incomplete data without
		 * knowing it).
		 *
		 * @return this
		 */
		public Builder truncatedRows() {
			truncatedRows = true;
			return this;
		}

		/**
		 * @param client the HttpClient of REST, MCP and the WebSockets. By default one of the connection, HTTP/1.1; and over
		 *     {@code http://} without a proxy, sockets of the client, that take less per call.
		 * @return this
		 */
		public Builder httpClient(HttpClient client) {
			httpClient = client;
			return this;
		}

		/**
		 * The mapper of Jackson that reads the results into your classes and writes the data of the queries: with your
		 * modules, your names of properties or your formats. By default one of the client, that leaves out the nulls,
		 * ignores the properties a class doesn't have and knows the dates of {@code java.time}.
		 *
		 * @param mapper the mapper, already configured
		 * @return this
		 */
		public Builder objectMapper(ObjectMapper mapper) {
			objectMapper = mapper;
			return this;
		}

		/**
		 * An object that is in several rows of a result (the customer of its orders) is read once, and all of them have
		 * the same object: less time and memory with includes, but what changes in one changes in all. Without it, that is
		 * only so for the records. Over {@code http(s)://} with a gateway that answers its binary format; not with
		 * {@link #objectMapper}, except for the results as {@code JsonNode}.
		 *
		 * @return this
		 */
		public Builder sharedObjects() {
			sharedObjects = true;
			return this;
		}

		Builder env(Function<String, String> env) {
			this.env = env;
			return this;
		}

		/** @return the options */
		public GatewayOptions build() {
			return new GatewayOptions(this);
		}
	}
}
