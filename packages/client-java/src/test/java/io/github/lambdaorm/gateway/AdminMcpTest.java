package io.github.lambdaorm.gateway;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.function.Function;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;

/** The admin client over the MCP of management: each method the tool of its endpoint, with the answer of REST */
class AdminMcpTest {
	private HttpServer server;
	/** what the fake gateway saw: "METHOD path session body" */
	private final List<String> seen = new CopyOnWriteArrayList<>();
	/** the JSON-RPC requests to /admin/mcp */
	private final List<JsonNode> rpc = new CopyOnWriteArrayList<>();

	@AfterEach
	void stop() {
		if (server != null) server.stop(0);
	}

	private static String ok(JsonNode id, JsonNode value) {
		ObjectNode result = Json.object().put("isError", false);
		result.putArray("content").addObject().put("type", "text").put("text", value.toString());
		if (value.isObject()) result.set("structuredContent", value);
		ObjectNode answer = Json.object().put("jsonrpc", "2.0");
		answer.set("id", id);
		answer.set("result", result);
		return answer.toString();
	}

	private static String failed(JsonNode id, String name, int status, String message) {
		ObjectNode result = Json.object().put("isError", true);
		result.putArray("content").addObject().put("type", "text").put("text", name + ": " + message);
		result.putObject("structuredContent").put("error", name).put("status", status).put("message", message);
		ObjectNode answer = Json.object().put("jsonrpc", "2.0");
		answer.set("id", id);
		answer.set("result", result);
		return answer.toString();
	}

	private static String rpcFailure(JsonNode id, int code, String message) {
		ObjectNode answer = Json.object().put("jsonrpc", "2.0");
		answer.set("id", id);
		answer.putObject("error").put("code", code).put("message", message);
		return answer.toString();
	}

	/** A gateway whose /admin/mcp answers each request with the function, and POST /sessions a session */
	private String gateway(Function<JsonNode, String> answer) throws IOException {
		server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
		server.createContext("/", exchange -> {
			String body = new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
			String path = exchange.getRequestURI().getPath();
			seen.add(exchange.getRequestMethod() + " " + path + " " + exchange.getRequestHeaders().getFirst(AdminClient.SESSION_HEADER) + " " + body);
			String text;
			int status = 200;
			if (path.equals("/gw/sessions")) {
				text = "{\"id\":\"s1\",\"token\":\"tok\",\"credential\":\"admin\",\"permissions\":[\"admin\"]}";
				status = 201;
			} else if (path.equals("/gw/admin/mcp")) {
				JsonNode message = Json.parse(body);
				rpc.add(message);
				text = answer.apply(message);
			} else {
				text = "{\"error\":\"NotFoundError\",\"message\":\"no route\"}";
				status = 404;
			}
			byte[] bytes = text.getBytes(StandardCharsets.UTF_8);
			exchange.getResponseHeaders().add("Content-Type", "application/json");
			exchange.sendResponseHeaders(status, bytes.length);
			try (OutputStream out = exchange.getResponseBody()) {
				out.write(bytes);
			}
		});
		server.start();
		return "http://127.0.0.1:" + server.getAddress().getPort() + "/gw";
	}

	private static String tool(JsonNode message) {
		return message.path("params").path("name").asText();
	}

	private static JsonNode args(JsonNode message) {
		return message.path("params").path("arguments");
	}

	@Test
	void theMethodsAreTheToolsOfTheirEndpointsWithTheAnswerOfRest() throws IOException {
		String url = gateway(message -> {
			JsonNode id = message.get("id");
			return switch (tool(message)) {
				case "admin_workspaces" -> ok(id, Json.parse("[{\"path\":\"\",\"state\":\"ready\"},{\"path\":\"iot/v1\",\"state\":\"ready\"}]"));
				case "admin_schema_get" -> ok(id, Json.parse("{\"text\":\"domain: {}\",\"version\":\"v7\"}"));
				case "admin_structure" -> ok(id, Json.parse("{\"mappings\":[]}"));
				case "admin_command_preview" -> ok(id, Json.parse("{\"previewId\":\"p1\",\"sentences\":[]}"));
				case "admin_command_run" -> ok(id, Json.parse("{\"id\":\"j1\",\"schema\":\"iot/v1\",\"command\":\"push\",\"status\":\"running\"}"));
				case "admin_job" -> ok(id, Json.parse("{\"id\":\"j1\",\"schema\":\"iot/v1\",\"command\":\"push\",\"status\":\"done\",\"result\":{\"ok\":true}}"));
				case "admin_build" -> ok(id, Json.parse("{\"language\":\"java\",\"files\":[{\"path\":\"a.java\",\"bytes\":3,\"content\":\"abc\"}]}"));
				default -> rpcFailure(id, -32602, "unknown tool \"" + tool(message) + "\"");
			};
		});
		AdminClient admin = new AdminClient(url, AdminTransport.MCP);
		assertEquals(AdminTransport.MCP, admin.transport());
		// login stays on REST, and its session goes with the requests to /admin/mcp
		assertEquals("tok", admin.login(AdminClient.apiKey("k")).token());
		assertTrue(seen.get(0).startsWith("POST /gw/sessions "), seen.get(0));

		JsonNode workspaces = admin.workspaces();
		assertTrue(workspaces.isArray());
		assertEquals("iot/v1", workspaces.get(1).path("path").asText());
		assertTrue(seen.get(1).startsWith("POST /gw/admin/mcp tok "), seen.get(1));
		JsonNode first = rpc.get(0);
		assertEquals("tools/call", first.path("method").asText());
		assertEquals("admin_workspaces", tool(first));

		assertEquals("v7", admin.readSchema("~").path("version").asText());
		assertEquals("admin_schema_get", tool(rpc.get(1)));
		assertEquals("", args(rpc.get(1)).path("schema").asText());

		admin.structure("iot/v1", "db", "dev");
		JsonNode structure = args(rpc.get(2));
		assertEquals("iot/v1", structure.path("schema").asText());
		assertEquals("db", structure.path("source").asText());
		assertEquals("dev", structure.path("stage").asText());

		// a command: its preview, its run with the previewId and the job until it finishes, each by its tool
		AdminClient.Job job = admin.command("iot/v1", "push", Map.of("stage", "dev"), Map.of("allowDestructive", true));
		assertEquals("done", job.status());
		assertTrue(job.result().path("ok").asBoolean());
		assertEquals("admin_command_preview", tool(rpc.get(3)));
		assertEquals("push", args(rpc.get(3)).path("command").asText());
		assertEquals("dev", args(rpc.get(3)).path("stage").asText());
		assertEquals("admin_command_run", tool(rpc.get(4)));
		assertEquals("p1", args(rpc.get(4)).path("previewId").asText());
		assertTrue(args(rpc.get(4)).path("allowDestructive").asBoolean());
		assertEquals("admin_job", tool(rpc.get(5)));
		assertEquals("j1", args(rpc.get(5)).path("id").asText());

		// build: the text of the files only when asked, as REST
		JsonNode built = admin.build("iot/v1", Map.of("language", "java"));
		assertFalse(built.path("files").get(0).has("content"));
		assertEquals(3, built.path("files").get(0).path("bytes").asInt());
		built = admin.build("iot/v1", Map.of("language", "java", "content", true));
		assertEquals("abc", built.path("files").get(0).path("content").asText());

		// stateless: no initialize
		assertTrue(rpc.stream().noneMatch(m -> "initialize".equals(m.path("method").asText())));
	}

	@Test
	void anErrorOfAToolHasTheCodeOfRest() throws IOException {
		String url = gateway(message -> switch (tool(message)) {
			case "admin_schema_get" -> failed(message.get("id"), "NotFoundError", 404, "the schema nope doesn't exist");
			default -> failed(message.get("id"), "PreconditionFailed", 412, "the schema changed");
		});
		AdminClient admin = new AdminClient(url, AdminTransport.MCP);
		GatewayException e = assertThrows(GatewayException.class, () -> admin.readSchema("nope"));
		assertEquals(ErrorCode.NOT_FOUND, e.code());
		assertEquals("NotFoundError", e.name());
		assertEquals("the schema nope doesn't exist", e.getMessage());
		assertEquals(Transport.MCP_HTTP, e.transport());
		assertEquals("readSchema", e.operation());
		e = assertThrows(GatewayException.class, () -> admin.variables("iot"));
		assertEquals(ErrorCode.CONFLICT, e.code());
		assertEquals(412, e.status());
	}

	@Test
	void aToolThatWritesWithoutAdminWritesIsForbidden() throws IOException {
		String url = gateway(message -> rpcFailure(message.get("id"), -32602,
			"unknown tool \"" + tool(message) + "\" (the tools that write need mcp.adminWrites)"));
		AdminClient admin = new AdminClient(url, AdminTransport.MCP);
		GatewayException e = assertThrows(GatewayException.class, () -> admin.run("iot", "version", null));
		assertEquals(ErrorCode.FORBIDDEN, e.code());
		assertTrue(e.getMessage().contains("mcp.adminWrites"), e.getMessage());
		assertTrue(e.getMessage().contains("admin_command_run"), e.getMessage());
		assertEquals("run", e.operation());
	}

	@Test
	void anUnknownToolIsNotFound() throws IOException {
		String url = gateway(message -> rpcFailure(message.get("id"), -32602, "unknown tool \"" + tool(message) + "\""));
		AdminClient admin = new AdminClient(url, AdminTransport.MCP);
		GatewayException e = assertThrows(GatewayException.class, () -> admin.callTool("admin_nope", null));
		assertEquals(ErrorCode.NOT_FOUND, e.code());
	}

	@Test
	void aMethodWithoutToolIsUnsupported() throws IOException {
		String url = gateway(message -> ok(message.get("id"), Json.object()));
		AdminClient admin = new AdminClient(url, AdminTransport.MCP);
		GatewayException e = assertThrows(GatewayException.class, () -> admin.request("GET", "/admin/workbench", null));
		assertEquals(ErrorCode.UNSUPPORTED, e.code());
		assertEquals("request is not available on mcp: the MCP of management has no tool for it", e.getMessage());
		assertTrue(seen.isEmpty());
	}

	@Test
	void theToolsAndACallByNameOnBothTransports() throws IOException {
		String url = gateway(message -> {
			JsonNode id = message.get("id");
			if (message.path("method").asText().equals("tools/list")) {
				ObjectNode answer = Json.object().put("jsonrpc", "2.0");
				answer.set("id", id);
				ObjectNode t = answer.putObject("result").putArray("tools").addObject().put("name", "admin_me").put("title", "Who am I")
					.put("description", "Who the credential is");
				t.putObject("inputSchema").put("type", "object");
				return answer.toString();
			}
			return ok(id, Json.parse("{\"valid\":true}"));
		});
		AdminClient admin = new AdminClient(url);
		assertEquals(AdminTransport.REST, admin.transport());
		List<AdminClient.Tool> tools = admin.tools();
		assertEquals(1, tools.size());
		assertEquals("admin_me", tools.get(0).name());
		assertEquals("Who the credential is", tools.get(0).description());
		assertEquals("object", tools.get(0).inputSchema().path("type").asText());
		JsonNode valid = admin.callTool("admin_validate", Map.of("text", "domain: {}"));
		assertTrue(valid.path("valid").asBoolean());
		assertEquals("tools/call", rpc.get(1).path("method").asText());
		assertEquals("admin_validate", tool(rpc.get(1)));
		assertEquals("domain: {}", args(rpc.get(1)).path("text").asText());
		assertNull(rpc.get(1).path("params").path("arguments").get("schema"));
	}
}
