package io.github.lambdaorm.gateway;

import static org.junit.jupiter.api.Assertions.assertEquals;

import com.fasterxml.jackson.databind.JsonNode;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CopyOnWriteArrayList;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;

/** callProcedure: POST /call/{name} with its parameters and options (G3) */
class CallTest {
	private HttpServer server;
	private final List<String> seen = new CopyOnWriteArrayList<>();

	@AfterEach
	void stop() {
		if (server != null) server.stop(0);
	}

	@Test
	void aProcedureByItsRouteWithItsParameters() throws IOException {
		server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
		server.createContext("/", exchange -> {
			String body = new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
			seen.add(exchange.getRequestMethod() + " " + exchange.getRequestURI().getPath() + " " + body);
			byte[] answer = "{\"out\":{\"count\":3},\"rows\":[]}".getBytes(StandardCharsets.UTF_8);
			exchange.getResponseHeaders().add("Content-Type", "application/json");
			exchange.sendResponseHeaders(200, answer.length);
			try (OutputStream out = exchange.getResponseBody()) {
				out.write(answer);
			}
		});
		server.start();
		String url = "http://127.0.0.1:" + server.getAddress().getPort() + "/lab";
		try (GatewayClient client = GatewayClient.connect(url, GatewayOptions.builder().env(name -> null).build())) {
			JsonNode result = client.callProcedure("raise", Map.of("rate", 0.5), null);
			assertEquals(3, result.path("out").path("count").asInt());
		}
		assertEquals(1, seen.size());
		String request = seen.get(0);
		assertEquals(true, request.startsWith("POST /lab/call/raise "), request);
		assertEquals(true, request.contains("\"parameters\":{\"rate\":0.5}"), request);
	}
}
