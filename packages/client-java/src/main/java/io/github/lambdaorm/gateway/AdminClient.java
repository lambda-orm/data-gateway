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
import java.util.ArrayList;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.atomic.AtomicLong;

/**
 * The administration of a gateway: its management port ({@code http(s)://host:port[/basePath]}), the API of dgw and the
 * IDE. A session opened with a credential ({@link #login}), the workspaces and their lambdaORM.yaml, the commands of λORM
 * on a stage as jobs ({@link #command}: from the preview to the result), the code of a schema ({@link #build}) and what
 * its databases have ({@link #structure}). A failure is a {@link GatewayException}.
 *
 * <p>By REST (the default) or by the MCP of management ({@link AdminTransport#MCP}: {@code POST /admin/mcp}, each method
 * the tool of its endpoint, with the same answer). Over MCP, {@link #login} and {@link #logout} stay on REST (the session
 * is opened by {@code POST /sessions}) and {@link #request} is {@link ErrorCode#UNSUPPORTED}; {@link #tools} and
 * {@link #callTool} use the MCP of management on both.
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

	/**
	 * A tool of the MCP of management.
	 *
	 * @param name its name ({@code admin_workspaces}, {@code admin_schema_get}, …)
	 * @param title its title
	 * @param description what it does
	 * @param inputSchema the JSON Schema of its arguments
	 * @param annotations its hints (readOnlyHint, destructiveHint, …)
	 */
	public record Tool(String name, String title, String description, JsonNode inputSchema, JsonNode annotations) {
	}

	private final String base;
	private final HttpClient http;
	private final Duration timeout;
	private final AdminTransport transport;
	private final AtomicLong rpcIds = new AtomicLong();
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
		this(url, session, timeout, http, AdminTransport.REST);
	}

	/**
	 * A client of the management port of a gateway, by REST or by its MCP.
	 *
	 * @param url {@code http(s)://host:port[/basePath]}
	 * @param transport {@link AdminTransport#REST} (also when null) or {@link AdminTransport#MCP}
	 */
	public AdminClient(String url, AdminTransport transport) {
		this(url, null, GatewayOptions.DEFAULT_TIMEOUT, null, transport);
	}

	/**
	 * A client of the management port of a gateway, by REST or by its MCP.
	 *
	 * @param url {@code http(s)://host:port[/basePath]}
	 * @param session the token of a session already opened, or null
	 * @param timeout how long a request waits
	 * @param http the HttpClient, or null for one of its own
	 * @param transport {@link AdminTransport#REST} (also when null) or {@link AdminTransport#MCP}
	 */
	public AdminClient(String url, String session, Duration timeout, HttpClient http, AdminTransport transport) {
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
		this.transport = transport == null ? AdminTransport.REST : transport;
	}

	/** @return how the client reaches management: REST or MCP */
	public AdminTransport transport() {
		return transport;
	}

	private boolean mcp() {
		return transport == AdminTransport.MCP;
	}

	/** The transport of the errors: http, or mcp+http over the MCP of management */
	private Transport wire() {
		return mcp() ? Transport.MCP_HTTP : Transport.HTTP;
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
		if (mcp()) return tool("me", "admin_me", Json.object());
		return raw("me", "GET", "/admin/me", null);
	}

	/**
	 * Another route of the management port, with the session. Only by REST: over MCP it is {@link ErrorCode#UNSUPPORTED}
	 * (use {@link #callTool}).
	 *
	 * @param method GET, POST…
	 * @param path the route
	 * @param body its body, or null
	 * @return the answer as JSON
	 */
	public JsonNode request(String method, String path, Object body) {
		if (mcp()) throw unsupported("request");
		return raw(method + " " + path, method, path, body);
	}

	// ─── workspaces ─────────────────────────────────────────────────────────────────────────────────────────────────

	/** @return the workspaces of the schemas the session reads */
	public JsonNode workspaces() {
		if (mcp()) return tool("workspaces", "admin_workspaces", Json.object());
		return raw("workspaces", "GET", "/admin/workspaces", null);
	}

	/**
	 * The lambdaORM.yaml of a schema and its version.
	 *
	 * @param schema the route of the schema ("" or ~: the one at the root)
	 * @return {text, version}
	 */
	public JsonNode readSchema(String schema) {
		if (mcp()) return tool("readSchema", "admin_schema_get", schemaArgs(schema));
		return raw("readSchema", "GET", workspace(schema) + "/schema", null);
	}

	/**
	 * The variables of a schema.
	 *
	 * @param schema the route of the schema
	 * @return their names, whether they have a value, where it comes from
	 */
	public JsonNode variables(String schema) {
		if (mcp()) return tool("variables", "admin_variables", schemaArgs(schema));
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
		JsonNode answer = mcp() ? tool("preview", "admin_command_preview", commandArgs(schema, command, request))
			: raw("preview", "POST", workspace(schema) + "/commands/" + segment(command) + "/preview", request == null ? Map.of() : request);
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
		JsonNode answer = mcp() ? tool("run", "admin_command_run", commandArgs(schema, command, request))
			: raw("run", "POST", workspace(schema) + "/commands/" + segment(command), request == null ? Map.of() : request);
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
		if (mcp()) {
			ObjectNode args = schemaArgs(schema).put("id", id);
			JsonNode answer = tool("job", "admin_job", args);
			try {
				return Json.MAPPER.convertValue(answer, Job.class);
			} catch (IllegalArgumentException e) {
				throw GatewayException.transport(Transport.MCP_HTTP, "admin_job answered something that is not a job", e).at(Transport.MCP_HTTP, "job");
			}
		}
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
				throw new GatewayException(ErrorCode.TIMEOUT, "interrupted waiting for the job " + id, null, 0, null, null, wire(), e);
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
				error == null ? null : error.name(), status, null, null, wire(), null);
			throw e.at(wire(), command);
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
		if (mcp()) {
			ObjectNode args = argsOf(request, "build");
			boolean content = args.path("content").asBoolean(false);
			args.put("schema", schemaName(schema));
			JsonNode built = tool("build", "admin_build", args);
			// the tool always answers the text of the files; REST only with content: true
			if (!content) for (JsonNode file : built.path("files")) if (file instanceof ObjectNode f) f.remove("content");
			return built;
		}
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
		if (mcp()) {
			ObjectNode args = schemaArgs(schema);
			if (source != null) args.put("source", source);
			if (stage != null) args.put("stage", stage);
			return tool("structure", "admin_structure", args);
		}
		String route = source == null ? workspace(schema) + "/structure" : workspace(schema) + "/sources/" + segment(source) + "/structure";
		if (stage != null) route += "?stage=" + segment(stage);
		return raw("structure", "GET", route, null);
	}

	// ─── the MCP of management ──────────────────────────────────────────────────────────────────────────────────────────

	/**
	 * The tools of the MCP of management the gateway offers (those that write only with its {@code mcp.adminWrites}),
	 * on both transports.
	 *
	 * @return their names, descriptions and the schemas of their arguments
	 */
	public List<Tool> tools() {
		JsonNode result = rpc("tools", "tools/list", Json.object());
		List<Tool> tools = new ArrayList<>();
		for (JsonNode t : result.path("tools")) {
			tools.add(new Tool(Json.text(t, "name"), Json.text(t, "title"), Json.text(t, "description"), t.get("inputSchema"), t.get("annotations")));
		}
		return tools;
	}

	/**
	 * Calls a tool of the MCP of management by its name, on both transports.
	 *
	 * @param name the tool ({@code admin_workspaces}, {@code admin_command_preview}, …)
	 * @param arguments its arguments (a map, a record, a JsonNode), or null
	 * @return what it answers, as JSON
	 */
	public JsonNode callTool(String name, Object arguments) {
		JsonNode args = Json.of(arguments, "the arguments of " + name);
		if (args != null && !(args instanceof ObjectNode)) throw invalid("the arguments of " + name + " are an object").at(Transport.MCP_HTTP, name);
		return tool(name, name, args == null ? Json.object() : (ObjectNode) args);
	}

	private GatewayException unsupported(String operation) {
		return new GatewayException(ErrorCode.UNSUPPORTED, operation + " is not available on mcp: the MCP of management has no tool for it", null, 0,
			null, null, Transport.MCP_HTTP, null).at(Transport.MCP_HTTP, operation);
	}

	private static String schemaName(String schema) {
		return schema == null || "~".equals(schema) ? "" : schema;
	}

	private static ObjectNode schemaArgs(String schema) {
		return Json.object().put("schema", schemaName(schema));
	}

	private static ObjectNode argsOf(Map<String, Object> request, String operation) {
		JsonNode node = Json.of(request == null ? Map.of() : request, "the request of " + operation);
		return node instanceof ObjectNode o ? o : Json.object();
	}

	private static ObjectNode commandArgs(String schema, String command, Map<String, Object> request) {
		ObjectNode args = argsOf(request, command);
		args.put("schema", schemaName(schema));
		args.put("command", command);
		return args;
	}

	/** tools/call of one tool: its result, or its error with the codes of REST */
	private JsonNode tool(String operation, String name, ObjectNode args) {
		ObjectNode params = Json.object().put("name", name);
		params.set("arguments", args);
		JsonNode result = rpc(operation, "tools/call", params);
		try {
			return McpChannel.toolResult(Transport.MCP_HTTP, result, true);
		} catch (GatewayException e) {
			// the codes REST gives these statuses of management (412, 428, 501)
			if (e.status() != 412 && e.status() != 428 && e.status() != 501) throw e.at(Transport.MCP_HTTP, operation);
			throw new GatewayException(codeOf(e.status()), e.getMessage(), e.name(), e.status(), e.dbCode(), e.suggestions(), Transport.MCP_HTTP, null)
				.at(Transport.MCP_HTTP, operation);
		}
	}

	/** One request of JSON-RPC to {basePath}/admin/mcp (stateless: no initialize), with the session */
	private JsonNode rpc(String operation, String method, ObjectNode params) {
		String path = "/admin/mcp";
		ObjectNode body = Rpc.request(rpcIds.incrementAndGet(), method, params);
		HttpRequest.Builder request = HttpRequest.newBuilder(URI.create(base + path)).timeout(timeout)
			.header("Accept", "application/json, text/event-stream").header("Content-Type", "application/json")
			.POST(HttpRequest.BodyPublishers.ofString(body.toString()));
		if (session != null) request.header(SESSION_HEADER, session);
		HttpResponse<String> response = send(request.build(), "POST", path, operation, Transport.MCP_HTTP);
		int status = response.statusCode();
		String text = response.body() == null ? "" : response.body().trim();
		if (response.headers().firstValue("Content-Type").orElse("").contains("text/event-stream")) text = McpChannel.lastData(text);
		Rpc.Message message = text.isEmpty() ? null : Rpc.Message.parse(text);
		if (message == null || (message.result() == null && message.error() == null)) {
			if (status >= 400) throw failure(status, text, Transport.MCP_HTTP, operation);
			throw GatewayException.transport(Transport.MCP_HTTP, "POST " + path + " answered something that is not JSON-RPC", null)
				.at(Transport.MCP_HTTP, operation);
		}
		if (message.error() != null) throw rpcError(message.error(), params).at(Transport.MCP_HTTP, operation);
		return message.result();
	}

	/** An error of JSON-RPC: a tool the gateway doesn't offer is not_found, or forbidden when it writes (mcp.adminWrites) */
	private static GatewayException rpcError(Rpc.Error error, ObjectNode params) {
		String message = error.message();
		if (message.startsWith("unknown tool")) {
			if (message.contains("mcp.adminWrites")) {
				String tool = Json.text(params, "name");
				return new GatewayException(ErrorCode.FORBIDDEN, tool + " is not offered by the MCP of management: the tools that write need "
					+ "mcp.adminWrites: true in the gateway (" + message + ")", "McpError", 403, null, null, Transport.MCP_HTTP, null);
			}
			return new GatewayException(ErrorCode.NOT_FOUND, message, "McpError", 404, null, null, Transport.MCP_HTTP, null);
		}
		return McpChannel.rpcError(Transport.MCP_HTTP, error);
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
		HttpResponse<String> response = send(request.build(), method, path, operation, Transport.HTTP);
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
		throw failure(status, text, Transport.HTTP, operation);
	}

	private HttpResponse<String> send(HttpRequest request, String method, String path, String operation, Transport wire) {
		try {
			return http.send(request, HttpResponse.BodyHandlers.ofString());
		} catch (HttpTimeoutException e) {
			throw new GatewayException(ErrorCode.TIMEOUT, method + " " + base + path + ": no answer in " + timeout.toMillis() + " ms", null, 0, null,
				null, wire, e).at(wire, operation);
		} catch (IOException e) {
			throw GatewayException.transport(wire, method + " " + base + path + ": " + e.getMessage(), e).at(wire, operation);
		} catch (InterruptedException e) {
			Thread.currentThread().interrupt();
			throw GatewayException.transport(wire, "interrupted", e).at(wire, operation);
		}
	}

	/** The code of an error of management by its status (412: the version changed; 428: it needs one; 501: not here) */
	private static ErrorCode codeOf(int status) {
		return switch (status) {
			case 501 -> ErrorCode.UNSUPPORTED;
			case 412 -> ErrorCode.CONFLICT;
			case 428 -> ErrorCode.INVALID;
			default -> ErrorCode.of(status, null);
		};
	}

	/** An answer of management that is not 2xx: its body {error, message} */
	private static GatewayException failure(int status, String text, Transport wire, String operation) {
		JsonNode error = Json.parse(text);
		String name = error == null ? null : error.path("error").asText(null);
		String message = error == null ? null : error.path("message").asText(null);
		return new GatewayException(codeOf(status), message != null ? message : text.isEmpty() ? String.valueOf(status) : text, name, status, null,
			null, wire, null).at(wire, operation);
	}
}
