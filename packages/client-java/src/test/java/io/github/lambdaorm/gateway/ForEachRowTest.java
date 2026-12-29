package io.github.lambdaorm.gateway;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.sun.net.httpserver.HttpServer;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.zip.GZIPOutputStream;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

/** forEachRow: the rows of an answer one at a time, with the results and the errors of execute */
class ForEachRowTest {
	private HttpServer server;
	private int status = 200;
	private String answer = "[]";
	private boolean gzip;
	private String transaction;
	private final List<String> rows = new ArrayList<>();

	@BeforeEach
	void start() throws IOException {
		server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
		server.createContext("/", exchange -> {
			exchange.getRequestBody().readAllBytes();
			String path = exchange.getRequestURI().getPath();
			if (path.endsWith("/execute")) transaction = exchange.getRequestHeaders().getFirst("X-Data-Gateway-Transaction");
			byte[] bytes = (path.contains("transaction") ? "{\"id\":\"t1\"}" : answer).getBytes(StandardCharsets.UTF_8);
			if (gzip) {
				ByteArrayOutputStream packed = new ByteArrayOutputStream();
				try (GZIPOutputStream out = new GZIPOutputStream(packed)) {
					out.write(bytes);
				}
				bytes = packed.toByteArray();
				exchange.getResponseHeaders().add("Content-Encoding", "gzip");
			}
			exchange.getResponseHeaders().add("Content-Type", "application/json");
			exchange.sendResponseHeaders(status, bytes.length == 0 ? -1 : bytes.length);
			try (OutputStream out = exchange.getResponseBody()) {
				out.write(bytes);
			}
		});
		server.start();
	}

	@AfterEach
	void stop() {
		server.stop(0);
	}

	private GatewayClient connect() {
		return GatewayClient.connect("http://127.0.0.1:" + server.getAddress().getPort() + "/lab", GatewayOptions.builder().env(name -> null).build());
	}

	private JsonNode read() {
		try (GatewayClient client = connect()) {
			return client.forEachRow("Products", Map.of(), null, row -> rows.add(row.toString()));
		}
	}

	@Test
	void eachRowOfAnAnswerPlainOrCompressed() {
		answer = " [ {\"id\":1,\"name\":\"ñandú\",\"tags\":[1,[2]]}, null, 3 ] ";
		List<String> expected = List.of("{\"id\":1,\"name\":\"ñandú\",\"tags\":[1,[2]]}", "null", "3");
		assertNull(read());
		assertEquals(expected, rows);
		rows.clear();
		gzip = true;
		assertNull(read());
		assertEquals(expected, rows);
	}

	@Test
	void theSameRowsWhileTheyArrive() {
		answer = " [ {\"id\":1,\"tags\":[1,[2]]}, null, 3 ] ";
		try (GatewayClient client = connect()) {
			assertNull(client.readRows("Products", Map.of(), null, row -> rows.add(row.toString())));
			assertEquals(List.of("{\"id\":1,\"tags\":[1,[2]]}", "null", "3"), rows);
			answer = "7";
			assertEquals(7, client.readRows("Products.update()", Map.of(), null, row -> rows.add("no")).asInt());
			status = 422;
			answer = "{\"error\":\"SyntaxError\",\"message\":\"no\"}";
			assertThrows(GatewayException.class, () -> client.readRows("Products", Map.of(), null, row -> rows.add("no")));
			assertEquals(3, rows.size());
		}
	}

	@Test
	void aResultThatIsNotAListIsGiven() {
		answer = "3";
		assertEquals(3, read().asInt());
		answer = "{\"id\":[1]}";
		assertEquals("{\"id\":[1]}", read().toString());
		answer = "";
		assertTrue(read().isNull());
		answer = "[]";
		assertNull(read());
		assertEquals(List.of(), rows);
	}

	@Test
	void anErrorComesBeforeAnyRow() {
		status = 400;
		answer = "{\"error\":\"SintaxisError\",\"message\":\"not well written\"}";
		GatewayException e = assertThrows(GatewayException.class, this::read);
		assertEquals(400, e.status());
		assertEquals("SintaxisError", e.name());
		assertEquals(List.of(), rows);
	}

	@Test
	void anAnswerThatIsNotJsonIsAnError() {
		for (String text : List.of("[{\"id\":1}", "[{\"id\":1},", "<html>")) {
			answer = text;
			assertTrue(assertThrows(GatewayException.class, this::read).getMessage().contains("not JSON"), text);
		}
	}

	@Test
	void anErrorOfWhoReadsTheRowsIsThatOne() {
		answer = "[1,2]";
		IllegalStateException mine = new IllegalStateException("mine");
		try (GatewayClient client = connect()) {
			assertEquals(mine, assertThrows(IllegalStateException.class, () -> client.forEachRow("Products", null, null, row -> {
				throw mine;
			})));
		}
	}

	@Test
	void inATransactionWithItsId() {
		answer = "[1]";
		try (GatewayClient client = connect(); Transaction tx = client.begin(null)) {
			assertNull(tx.forEachRow("Products", null, row -> rows.add(row.toString())));
			assertEquals("t1", transaction);
			assertEquals(List.of("1"), rows);
		}
	}
}
