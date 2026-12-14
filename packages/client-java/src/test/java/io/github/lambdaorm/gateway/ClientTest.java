package io.github.lambdaorm.gateway;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.node.IntNode;
import java.io.IOException;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;

class ClientTest {
	@Test
	void aSourceWithItsMappingOrWithout() throws IOException {
		Models.Source s = Json.MAPPER.readValue("{\"name\":\"main\",\"dialect\":\"PostgreSQL\",\"mapping\":\"default\"}", Models.Source.class);
		assertEquals(new Models.Source("main", "PostgreSQL", "default"), s);
		assertNull(Json.MAPPER.readValue("{\"name\":\"main\",\"dialect\":\"PostgreSQL\"}", Models.Source.class).mapping());
	}

	@Test
	void aSourceWithItsCapabilities() throws IOException {
		Models.Source s = Json.MAPPER.readValue("{\"name\":\"main\",\"dialect\":\"PostgreSQL\",\"mapping\":\"default\","
				+ "\"capabilities\":{\"transactions\":true,\"locks\":true,\"joins\":true,\"sequences\":false},\"entities\":[\"Orders\"]}",
				Models.Source.class);
		assertEquals(new Models.Capabilities(true, true, true, false), s.capabilities());
		assertEquals(List.of("Orders"), s.entities());
	}

	private static GatewayOptions.Builder noEnv() {
		return GatewayOptions.builder().env(name -> null);
	}

	@ParameterizedTest
	@CsvSource({
		"http://localhost:8080/northwind, HTTP, http://localhost:8080/northwind",
		"https://api.example.com/data/accounts/v1/, HTTP, https://api.example.com/data/accounts/v1",
		"ws://localhost:8083/northwind, WEBSOCKET, ws://localhost:8083/northwind",
		"mcp+http://localhost:8081/northwind, MCP_HTTP, http://localhost:8081/northwind",
		"mcp+sses://gw/northwind, MCP_SSE, https://gw/northwind",
		"mcp+wss://gw:8082/iot/v1, MCP_WEBSOCKET, wss://gw:8082/iot/v1",
		"http://localhost:8080/, HTTP, http://localhost:8080" })
	void theSchemeChoosesTheTransport(String text, Transport transport, String url) {
		Target target = Target.parse(text, noEnv().build());
		assertEquals(transport, target.transport);
		assertEquals(url, target.url);
	}

	@ParameterizedTest
	@ValueSource(strings = { "http://user:pass@gw/n", "http://gw/n?apiKey=1", "ws://gw/n?token=1", "http://gw/n?other=1", "ftp://gw/n", "gw/n", "" })
	void aCredentialOrAnUnknownOptionIsAnError(String text) {
		GatewayException e = assertThrows(GatewayException.class, () -> Target.parse(text, noEnv().build()));
		assertEquals(ErrorCode.INVALID, e.code());
	}

	@Test
	void theOptionsOfTheUrlAndTheEnvironment() {
		Map<String, String> env = Map.of("DATA_GATEWAY_URL", "http://gw:1/s?timeout=1500&stage=test", "DATA_GATEWAY_API_KEY", "key");
		Target target = Target.parse(null, GatewayOptions.builder().env(env::get).build());
		assertEquals(Duration.ofMillis(1500), target.timeout);
		assertEquals("test", target.stage);
		assertEquals("key", target.headers.get("X-Api-Key"));
		target = Target.parse(null, GatewayOptions.builder().env(env::get).apiKey("mine").apiKeyHeader("X-Key").stage("prod").token("tk").build());
		assertEquals("mine", target.headers.get("X-Key"));
		assertEquals("Bearer tk", target.headers.get("Authorization"));
		assertEquals("prod", target.stage);
	}

	@Test
	void aUserAndItsPasswordAreBasic() {
		Target target = Target.parse("http://gw/n", noEnv().basic("ana", "sécret").build());
		assertEquals("Basic YW5hOnPDqWNyZXQ=", target.headers.get("Authorization"));
		Map<String, String> env = Map.of("DATA_GATEWAY_USER", "bob", "DATA_GATEWAY_PASSWORD", "p");
		assertEquals("Basic Ym9iOnA=", Target.parse("http://gw/n", GatewayOptions.builder().env(env::get).build()).headers.get("Authorization"));
		// a token goes before them
		assertEquals("Bearer t", Target.parse("http://gw/n", GatewayOptions.builder().env(env::get).token("t").build()).headers.get("Authorization"));
		assertThrows(GatewayException.class, () -> Target.parse("http://gw/n", noEnv().basic("a:b", "p").build()));
	}

	@ParameterizedTest
	@CsvSource({ "400,, INVALID", "415,, INVALID", "422,, INVALID", "401,, UNAUTHORIZED", "403,, FORBIDDEN", "404,, NOT_FOUND", "409, 23505, UNIQUE",
		"409, ER_DUP_ENTRY, UNIQUE", "409, 23503, FOREIGN_KEY", "409, 547, FOREIGN_KEY", "409,, CONFLICT", "504,, TIMEOUT", "413,, TOO_LARGE",
		"429,, RATE_LIMITED", "503,, UNAVAILABLE", "501,, UNSUPPORTED", "412,, CONFLICT", "428,, INVALID", "500,, INTERNAL" })
	void theCodeOfAStatus(int status, String dbCode, ErrorCode code) {
		assertEquals(code, ErrorCode.of(status, dbCode));
	}

	@Test
	void aNumericDbCodeIsText() {
		GatewayException e = GatewayException.gateway(Transport.HTTP, 409, null, IntNode.valueOf(1062), "dup", null);
		assertEquals(ErrorCode.UNIQUE, e.code());
		assertEquals("1062", e.dbCode());
		assertEquals("unique: dup", e.toString());
		assertEquals("not_found", ErrorCode.NOT_FOUND.text());
	}

	@Test
	void anApprovalPending() {
		assertEquals("a1", GatewayClient.isApprovalPending(Json.parse("{\"approval\":\"a1\",\"status\":\"pending\"}")).approval());
		assertNull(GatewayClient.isApprovalPending(Json.parse("{\"approval\":\"a1\",\"status\":\"done\"}")));
		assertNull(GatewayClient.isApprovalPending(Json.parse("[1]")));
	}

	@Test
	void aWhoamiKeepsWhatItDoesntName() {
		Models.Whoami w = Json.MAPPER.convertValue(Json.parse("{\"name\":\"reader\",\"permissions\":[\"read\"],\"scripts\":true,\"roles\":[\"reader\"]}"),
			Models.Whoami.class);
		assertEquals("reader", w.name());
		assertEquals(List.of("read"), w.permissions());
		assertTrue(w.scripts());
		assertEquals(List.of("reader"), w.other().get("roles"));
	}

	@Test
	void theOptionsLeaveOutWhatIsNotGiven() {
		assertEquals("{\"stage\":\"s\",\"timeout\":5}", Json.MAPPER.valueToTree(new ScriptOptions().stage("s").timeout(5)).toString());
	}

	/** A port nobody listens on */
	private static int closedPort() throws IOException {
		try (ServerSocket s = new ServerSocket(0, 1, InetAddress.getLoopbackAddress())) {
			return s.getLocalPort();
		}
	}

	/** A server of one connection that answers what it is given, or nothing */
	private static int serve(String answer) throws IOException {
		ServerSocket server = new ServerSocket(0, 1, InetAddress.getLoopbackAddress());
		Thread thread = new Thread(() -> {
			try (server; Socket socket = server.accept()) {
				socket.getInputStream().read(new byte[4096]);
				if (answer == null) {
					Thread.sleep(5000);
					return;
				}
				OutputStream out = socket.getOutputStream();
				out.write(answer.getBytes(StandardCharsets.UTF_8));
				out.flush();
			} catch (IOException | InterruptedException e) {
				// the test ended
			}
		});
		thread.setDaemon(true);
		thread.start();
		return server.getLocalPort();
	}

	@Test
	void aConnectionRefusedIsATransportError() throws IOException {
		int port = closedPort();
		try (GatewayClient gw = GatewayClient.connect("http://127.0.0.1:" + port + "/northwind", noEnv().build())) {
			GatewayException e = assertThrows(GatewayException.class, () -> gw.execute("Products"));
			assertEquals(ErrorCode.TRANSPORT, e.code());
			assertEquals(Transport.HTTP, e.transport());
			assertEquals("execute", e.operation());
		}
		for (String scheme : List.of("ws", "mcp+http", "mcp+sse", "mcp+ws")) {
			GatewayException e = assertThrows(GatewayException.class, () -> GatewayClient.connect(scheme + "://127.0.0.1:" + port + "/northwind", noEnv().build()));
			assertEquals(ErrorCode.TRANSPORT, e.code(), scheme + ": " + e);
		}
	}

	@Test
	void anAnswerThatNeverComesIsATimeout() throws IOException {
		try (GatewayClient gw = GatewayClient.connect("http://127.0.0.1:" + serve(null) + "/northwind?timeout=200", noEnv().build())) {
			GatewayException e = assertThrows(GatewayException.class, () -> gw.general().health());
			assertEquals(ErrorCode.TIMEOUT, e.code());
		}
	}

	/** The rows of a stream whose answer is these lines of NDJSON, and the error that ended it (or null) */
	private static Map.Entry<Integer, GatewayException> drain(String lines) throws IOException {
		String answer = "HTTP/1.1 200 OK\r\nContent-Type: application/x-ndjson; charset=utf-8\r\nConnection: close\r\n\r\n" + lines;
		int rows = 0;
		try (GatewayClient gw = GatewayClient.connect("http://127.0.0.1:" + serve(answer) + "/northwind", noEnv().build());
			RowStream stream = gw.stream("Products.map(p => p.id)", null, new QueryOptions().batchSize(2))) {
			for (var batch = stream.nextBatch(); batch != null; batch = stream.nextBatch()) rows += batch.size();
		} catch (GatewayException e) {
			return new java.util.AbstractMap.SimpleEntry<>(rows, e);
		}
		return new java.util.AbstractMap.SimpleEntry<>(rows, null);
	}

	@Test
	void aStreamGivesItsRowsItsErrorAndACut() throws IOException {
		var ok = drain("{\"id\":1}\n{\"id\":2,\"n\":\"a\\nb\"}\n{\"id\":3}\n{\"@end\":{\"rows\":3}}\n");
		assertEquals(3, ok.getKey());
		assertEquals(null, ok.getValue());
		var failed = drain("{\"id\":1}\n{\"@error\":{\"error\":\"TooManyRowsError\",\"message\":\"more\",\"status\":422}}\n");
		assertEquals(1, failed.getKey());
		assertTrue(failed.getValue().is(ErrorCode.INVALID));
		assertEquals("TooManyRowsError", failed.getValue().name());
		var cut = drain("{\"id\":1}\n");
		assertEquals(1, cut.getKey());
		assertTrue(cut.getValue().is(ErrorCode.TRANSPORT));
	}

	@Test
	void anErrorOfTheGatewayHasItsCode() throws IOException {
		String body = "{\"error\":\"DbError\",\"code\":\"23505\",\"message\":\"duplicate key\"}";
		String answer = "HTTP/1.1 409 Conflict\r\nContent-Type: application/json\r\nContent-Length: " + body.length() + "\r\nConnection: close\r\n\r\n" + body;
		try (GatewayClient gw = GatewayClient.connect("http://127.0.0.1:" + serve(answer) + "/northwind", noEnv().build())) {
			GatewayException e = assertThrows(GatewayException.class, () -> gw.execute("Categories.insert()", Map.of("name", "x"), null));
			assertTrue(e.is(ErrorCode.UNIQUE));
			assertEquals(409, e.status());
			assertEquals("DbError", e.name());
			assertEquals("23505", e.dbCode());
		}
	}

	@Test
	void notificationsOnlyOnAWebSocket() throws IOException {
		try (GatewayClient gw = GatewayClient.connect("http://127.0.0.1:" + closedPort() + "/northwind", noEnv().build())) {
			assertEquals(ErrorCode.UNSUPPORTED, assertThrows(GatewayException.class, () -> gw.on(GatewayClient.QUEUE_COMPLETED, p -> {})).code());
			assertEquals(ErrorCode.UNSUPPORTED, assertThrows(GatewayException.class, () -> gw.subscribe(SubscribeTarget.entity("Orders"), e -> {})).code());
		}
	}

	@Test
	void theRoutesOfTheFilesAndTheGeneralOperations() {
		assertEquals("/ping", Operations.rest("ping", GatewayClient.args()).path());
		assertEquals("/typings", Operations.rest("typings", GatewayClient.args()).path());
		assertEquals("/schemas", Operations.rest("schemas", GatewayClient.args()).path());
		assertEquals("/files", Operations.rest("files", GatewayClient.args()).path());
		Operations.RestRoute upload = Operations.rest("fileUpload", GatewayClient.args("entity", "Order Details", "property", "pic", "type", "image/png", "size", 10));
		assertEquals("POST", upload.method());
		assertEquals("/files/Order%20Details/pic/upload", upload.path());
		assertEquals("{\"type\":\"image/png\",\"size\":10}", upload.body().toString());
		assertEquals("/files/Categories/name/url?key=a%2Fb+c.png", Operations.rest("fileUrl", GatewayClient.args("entity", "Categories", "property", "name", "key", "a/b c.png")).path());
		assertEquals("general.ping", Operations.rpc("ping", GatewayClient.args()).method());
		assertEquals("schema.typings", Operations.rpc("typings", GatewayClient.args()).method());
		assertEquals("gateway.schemas", Operations.rpc("schemas", GatewayClient.args()).method());
		assertEquals("files.list", Operations.rpc("files", GatewayClient.args()).method());
		Operations.RpcRoute rpc = Operations.rpc("fileUpload", GatewayClient.args("entity", "Categories", "property", "name", "name", "a.png", "size", 5));
		assertEquals("files.upload", rpc.method());
		assertEquals("{\"entity\":\"Categories\",\"property\":\"name\",\"name\":\"a.png\",\"size\":5}", rpc.params().toString());
		assertEquals("files.url", Operations.rpc("fileUrl", GatewayClient.args("entity", "E", "property", "p", "key", "k")).method());
		for (String op : List.of("schemas", "files", "fileUpload", "fileUrl")) assertNull(Operations.mcp(op, GatewayClient.args()), op);
		// every operation of a schema is a tool (the gateway ≥ 9.6)
		assertEquals("schema_typings", Operations.mcp("typings", GatewayClient.args()).method());
		assertEquals("gateway_whoami", Operations.mcp("whoami", GatewayClient.args()).method());
		assertEquals("general.whoami", Operations.rpc("whoami", GatewayClient.args()).method());
		assertEquals("queries_list", Operations.mcp("queries", GatewayClient.args()).method());
		assertEquals("orm_call", Operations.mcp("callProcedure", GatewayClient.args("name", "p")).method());
		assertEquals("t1", Operations.mcp("execute", GatewayClient.args("query", "Orders", "transaction", "t1")).params().get("transaction").asText());
		assertTrue(GatewayException.unsupported(Transport.MCP_HTTP, "schemas").getMessage().endsWith("to the root of the gateway"));
	}

	@Test
	void aTextOfTheRestApiIsAString() throws IOException {
		String body = "export interface Category { id: number }\n";
		String answer = "HTTP/1.1 200 OK\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Length: " + body.length() + "\r\nConnection: close\r\n\r\n" + body;
		try (GatewayClient gw = GatewayClient.connect("http://127.0.0.1:" + serve(answer) + "/northwind", noEnv().build())) {
			assertEquals(body, gw.schema().typings());
		}
	}
}
