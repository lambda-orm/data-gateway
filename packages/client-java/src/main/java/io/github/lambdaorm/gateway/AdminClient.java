package io.github.lambdaorm.gateway;

import com.fasterxml.jackson.annotation.JsonIgnore;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.io.IOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.net.http.HttpTimeoutException;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * The administration of a gateway: its management port ({@code http(s)://host:port[/basePath]}), the API of dgw and the
 * IDE. A session opened with a credential ({@link #login}), the workspaces and their lambdaORM.yaml, the commands of λORM
 * on a stage as jobs ({@link #command}: from the preview to the result), the code of a schema ({@link #build}) and what
 * its databases have ({@link #structure}). A failure is a {@link GatewayException}.
 */
public final class AdminClient {
	/** The header that carries the token of a session. */
	public static final String SESSION_HEADER = "X-Data-Gateway-Session";

	private static final Set<String> PREVIEWED = Set.of("push", "drop", "import", "migrate", "seed", "pull", "introspect", "incorporate");

	/**
	 * A credential to open a session: the header it goes in and its value.
	 *
	 * @param header the header
	 * @param value its value
	 */
	public record Credential(String header, String value) {
	}

	/**
	 * A session just opened: its token is secret.
	 *
	 * @param id its id
	 * @param token its token
	 * @param credential the name of its credential
	 * @param permissions what it can do
	 * @param expiresAt when it expires
	 */
	public record Login(String id, String token, String credential, List<String> permissions, String expiresAt) {
	}

	/**
	 * Why a job failed.
	 *
	 * @param name the name of the error
	 * @param message its message
	 * @param status its status
	 */
	public record JobError(String name, String message, Integer status) {
	}

	/**
	 * A command run by the gateway: status running, done or failed; result only from {@link #job}.
	 *
	 * @param id its id
	 * @param schema its schema
	 * @param command its command
	 * @param stage its stage
	 * @param status running, done or failed
	 * @param startedAt when it started
	 * @param finishedAt when it finished
	 * @param result what it answered
	 * @param error why it failed
	 */
	public record Job(String id, String schema, String command, String stage, String status, String startedAt, String finishedAt,
		JsonNode result, JobError error) {
		/** @return whether it has not finished */
		@JsonIgnore
		public boolean running() {
			return "running".equals(status);
		}
	}

	private final String base;
	private final HttpClient http;
	private final Duration timeout;
	private String session;

	/**
	 * A client of the management port of a gateway.
	 *
	 * @param url {@code http(s)://host:port[/basePath]}
	 */
	public AdminClient(String url) {
		this(url, null, GatewayOptions.DEFAULT_TIMEOUT, null);
	}

	/**
	 * A client of the management port of a gateway.
	 *
	 * @param url {@code http(s)://host:port[/basePath]}
	 * @param session the token of a session already opened, or null
	 * @param timeout how long a request waits
	 * @param http the HttpClient, or null for one of its own
	 */
	public AdminClient(String url, String session, Duration timeout, HttpClient http) {
		URI parsed;
		try {
			parsed = URI.create(url);
		} catch (IllegalArgumentException e) {
			throw invalid("the URL of management is http(s)://host:port[/basePath], not " + url);
		}
		if (!"http".equals(parsed.getScheme()) && !"https".equals(parsed.getScheme()))
			throw invalid("the URL of management is http(s)://host:port[/basePath], not " + url);
		if (parsed.getUserInfo() != null || parsed.getQuery() != null) throw invalid("a credential is never part of the URL of management");
		this.base = url.replaceAll("/+$", "");
		this.session = session;
		this.timeout = timeout == null ? GatewayOptions.DEFAULT_TIMEOUT : timeout;
		this.http = http == null ? HttpClient.newHttpClient() : http;
	}

	private static GatewayException invalid(String message) {
		return new GatewayException(ErrorCode.INVALID, message, null, 0, null, null, Transport.HTTP, null);
	}

	/**
	 * A user and a password (Authorization: Basic).
	 *
	 * @param user the user
	 * @param password the password
	 * @return the credential
	 */
	public static Credential basic(String user, String password) {
		return new Credential("Authorization", "Basic " + Base64.getEncoder().encodeToString((user + ":" + password).getBytes(StandardCharsets.UTF_8)));
	}

	/**
	 * An API key, in X-Api-Key.
	 *
	 * @param key the key
	 * @return the credential
	 */
	public static Credential apiKey(String key) {
		return new Credential("X-Api-Key", key);
	}

	/**
	 * A token of an identity provider (Authorization: Bearer).
	 *
	 * @param token the token
	 * @return the credential
	 */
	public static Credential bearer(String token) {
		return new Credential("Authorization", "Bearer " + token);
	}

	/** @return the token of the session, or null */
	public String session() {
		return session;
	}

	private static String workspace(String schema) {
		if (schema == null || schema.isEmpty() || "~".equals(schema)) return "/admin/workspaces/~";
		return "/admin/workspaces/" + URLEncoder.encode(schema, StandardCharsets.UTF_8).replace("+", "%20");
	}

	private static String segment(String text) {
		return URLEncoder.encode(text, StandardCharsets.UTF_8).replace("+", "%20");
	}

	// ─── sessions ───────────────────────────────────────────────────────────────────────────────────────────────────

	/**
	 * Opens a session with a credential; the client keeps its token for the requests that follow.
	 *
	 * @param credential the credential
	 * @return the session
	 */
	public Login login(Credential credential) {
		Login login = call("login", "POST", "/sessions", Map.of("client", Map.of("app", "client-java")), credential, new TypeReference<Login>() {
		});
		session = login.token();
		return login;
	}

	/** Closes the session of the client. */
	public void logout() {
		call("logout", "DELETE", "/sessions/current", null, null, new TypeReference<JsonNode>() {
		});
		session = null;
	}

	/** @return who the session is: its credential, its roles and permissions */
	public JsonNode me() {
		return raw("me", "GET", "/admin/me", null);
	}

	/**
	 * Another route of the management port, with the session.
	 *
	 * @param method GET, POST…
	 * @param path the route
	 * @param body its body, or null
	 * @return the answer as JSON
	 */
	public JsonNode request(String method, String path, Object body) {
		return raw(method + " " + path, method, path, body);
	}

	// ─── workspaces ─────────────────────────────────────────────────────────────────────────────────────────────────

	/** @return the workspaces of the schemas the session reads */
	public JsonNode workspaces() {
		return raw("workspaces", "GET", "/admin/workspaces", null);
	}

	/**
	 * The lambdaORM.yaml of a schema and its version.
	 *
	 * @param schema the route of the schema ("" or ~: the one at the root)
	 * @return {text, version}
	 */
	public JsonNode readSchema(String schema) {
		return raw("readSchema", "GET", workspace(schema) + "/schema", null);
	}

	/**
	 * The variables of a schema.
	 *
	 * @param schema the route of the schema
	 * @return their names, whether they have a value, where it comes from
	 */
	public JsonNode variables(String schema) {
		return raw("variables", "GET", workspace(schema) + "/variables", null);
	}

	// ─── commands and jobs ──────────────────────────────────────────────────────────────────────────────────────────

	/**
	 * What a command would do: the sentences, the rows, the diff of the lambdaORM.yaml…, and its previewId.
	 *
	 * @param schema the route of the schema
	 * @param command push, pull, introspect…
	 * @param request what it runs on (stage, source, entities, data, name…), or null
	 * @return the preview
	 */
	public ObjectNode preview(String schema, String command, Map<String, Object> request) {
		JsonNode answer = raw("preview", "POST", workspace(schema) + "/commands/" + segment(command) + "/preview", request == null ? Map.of() : request);
		return answer instanceof ObjectNode o ? o : Json.object();
	}

	/**
	 * Starts a command: the job started (version answers at once: its result is the answer).
	 *
	 * @param schema the route of the schema
	 * @param command the command
	 * @param request previewId, allowDestructive, save, functions; stage, source, entities of those without a preview
	 * @return the job
	 */
	public Job run(String schema, String command, Map<String, Object> request) {
		JsonNode answer = raw("run", "POST", workspace(schema) + "/commands/" + segment(command), request == null ? Map.of() : request);
		if (answer != null && answer.hasNonNull("id") && answer.hasNonNull("status")) return Json.MAPPER.convertValue(answer, Job.class);
		return new Job(null, schema, command, null, "done", null, null, answer, null);
	}

	/**
	 * One job, with its result.
	 *
	 * @param schema the route of the schema
	 * @param id the id of the job
	 * @return the job
	 */
	public Job job(String schema, String id) {
		return call("job", "GET", workspace(schema) + "/jobs/" + segment(id), null, null, new TypeReference<Job>() {
		});
	}

	/**
	 * Asks for a job every 500 ms until it finishes.
	 *
	 * @param schema the route of the schema
	 * @param id the id of the job
	 * @return the job finished
	 */
	public Job waitJob(String schema, String id) {
		while (true) {
			Job job = job(schema, id);
			if (!job.running()) return job;
			try {
				Thread.sleep(500);
			} catch (InterruptedException e) {
				Thread.currentThread().interrupt();
				throw new GatewayException(ErrorCode.TIMEOUT, "interrupted waiting for the job " + id, null, 0, null, null, Transport.HTTP, e);
			}
		}
	}

	/**
	 * A command from its preview to its result: the preview (for those that have one), the run and the wait for its job.
	 * A job that failed is a {@link GatewayException} with its status and message.
	 *
	 * @param schema the route of the schema
	 * @param command the command
	 * @param request what it runs on (stage, source, entities, data, name…), or null
	 * @param run allowDestructive, save, functions, or null
	 * @return the job finished
	 */
	public Job command(String schema, String command, Map<String, Object> request, Map<String, Object> run) {
		Map<String, Object> asked = request == null ? Map.of() : request;
		Map<String, Object> body = new LinkedHashMap<>(run == null ? Map.of() : run);
		if (PREVIEWED.contains(command)) {
			body.put("previewId", preview(schema, command, asked).path("previewId").asText(null));
		} else {
			for (String key : List.of("stage", "source", "entities")) if (asked.containsKey(key)) body.put(key, asked.get(key));
		}
		Job job = run(schema, command, body);
		if (job.running()) job = waitJob(schema, job.id());
		if ("failed".equals(job.status())) {
			JobError error = job.error();
			int status = error == null || error.status() == null ? 0 : error.status();
			GatewayException e = new GatewayException(ErrorCode.of(status, null), error == null ? command + " failed" : error.message(),
				error == null ? null : error.name(), status, null, null, Transport.HTTP, null);
			throw e.at(Transport.HTTP, command);
		}
		return job;
	}

	/**
	 * A command from its preview to its result, without options.
	 *
	 * @param schema the route of the schema
	 * @param command the command
	 * @param request what it runs on, or null
	 * @return the job finished
	 */
	public Job command(String schema, String command, Map<String, Object> request) {
		return command(schema, command, request, null);
	}

	// ─── code and structure ─────────────────────────────────────────────────────────────────────────────────────────

	/**
	 * The code of the domain of a schema for a language.
	 *
	 * @param schema the route of the schema
	 * @param request language (node, go, csharp, java, kotlin), model, repositories, view, namespace, write, content
	 * @return {language, base, files}
	 */
	public JsonNode build(String schema, Map<String, Object> request) {
		return raw("build", "POST", workspace(schema) + "/build", request == null ? Map.of() : request);
	}

	/**
	 * What λORM reads of the databases of a source in a stage: tables, columns, keys, relations.
	 *
	 * @param schema the route of the schema
	 * @param source the source, or null for every source of the stage
	 * @param stage the stage, or null for the first one
	 * @return the mappings
	 */
	public JsonNode structure(String schema, String source, String stage) {
		String route = source == null ? workspace(schema) + "/structure" : workspace(schema) + "/sources/" + segment(source) + "/structure";
		if (stage != null) route += "?stage=" + segment(stage);
		return raw("structure", "GET", route, null);
	}

	// ─── the request ────────────────────────────────────────────────────────────────────────────────────────────────

	private JsonNode raw(String operation, String method, String path, Object body) {
		return call(operation, method, path, body, null, new TypeReference<JsonNode>() {
		});
	}

	private <T> T call(String operation, String method, String path, Object body, Credential credential, TypeReference<T> type) {
		HttpRequest.Builder request = HttpRequest.newBuilder(URI.create(base + path)).timeout(timeout).header("Accept", "application/json");
		if (body != null) {
			String text;
			try {
				text = Json.MAPPER.writeValueAsString(body);
			} catch (IOException e) {
				throw invalid("the body is not JSON: " + e.getMessage()).at(Transport.HTTP, operation);
			}
			request.header("Content-Type", "application/json").method(method, HttpRequest.BodyPublishers.ofString(text));
		} else {
			request.method(method, HttpRequest.BodyPublishers.noBody());
		}
		if (credential != null) request.header(credential.header(), credential.value());
		else if (session != null) request.header(SESSION_HEADER, session);
		HttpResponse<String> response;
		try {
			response = http.send(request.build(), HttpResponse.BodyHandlers.ofString());
		} catch (HttpTimeoutException e) {
			throw new GatewayException(ErrorCode.TIMEOUT, method + " " + base + path + ": no answer in " + timeout.toMillis() + " ms", null, 0, null,
				null, Transport.HTTP, e).at(Transport.HTTP, operation);
		} catch (IOException e) {
			throw GatewayException.transport(Transport.HTTP, method + " " + base + path + ": " + e.getMessage(), e).at(Transport.HTTP, operation);
		} catch (InterruptedException e) {
			Thread.currentThread().interrupt();
			throw GatewayException.transport(Transport.HTTP, "interrupted", e).at(Transport.HTTP, operation);
		}
		int status = response.statusCode();
		String text = response.body() == null ? "" : response.body().trim();
		if (status >= 200 && status < 300) {
			if (status == 204 || text.isEmpty()) return null;
			try {
				return Json.MAPPER.readValue(text, type);
			} catch (IOException e) {
				throw GatewayException.transport(Transport.HTTP, method + " " + path + " answered something that is not JSON", e).at(Transport.HTTP,
					operation);
			}
		}
		JsonNode error = Json.parse(text);
		String name = error == null ? null : error.path("error").asText(null);
		String message = error == null ? null : error.path("message").asText(null);
		ErrorCode code = switch (status) {
			case 501 -> ErrorCode.UNSUPPORTED;
			case 412 -> ErrorCode.CONFLICT;
			case 428 -> ErrorCode.INVALID;
			default -> ErrorCode.of(status, null);
		};
		throw new GatewayException(code, message != null ? message : text.isEmpty() ? String.valueOf(status) : text, name, status, null, null,
			Transport.HTTP, null).at(Transport.HTTP, operation);
	}
}
