package io.github.lambdaorm.gateway;

import static org.junit.jupiter.api.Assertions.assertEquals;

import com.sun.net.httpserver.HttpServer;
import io.opentelemetry.api.trace.Span;
import io.opentelemetry.api.trace.SpanContext;
import io.opentelemetry.api.trace.TraceFlags;
import io.opentelemetry.api.trace.TraceState;
import io.opentelemetry.context.Context;
import java.io.IOException;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CopyOnWriteArrayList;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;

class TraceTest {
	private HttpServer server;
	private final List<String> seen = new CopyOnWriteArrayList<>();

	private String serve() throws IOException {
		server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
		server.createContext("/", exchange -> {
			exchange.getRequestBody().readAllBytes();
			seen.add(String.valueOf(exchange.getRequestHeaders().getFirst("traceparent")));
			byte[] body = "[]".getBytes(StandardCharsets.UTF_8);
			exchange.getResponseHeaders().add("Content-Type", "application/json");
			exchange.sendResponseHeaders(200, body.length);
			try (OutputStream out = exchange.getResponseBody()) {
				out.write(body);
			}
		});
		server.start();
		return "http://127.0.0.1:" + server.getAddress().getPort() + "/lab";
	}

	@AfterEach
	void stop() {
		if (server != null) server.stop(0);
	}

	@Test
	void eachRequestCarriesTheTraceparentOfTheMoment() throws IOException {
		String[] now = { "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01" };
		GatewayOptions options = GatewayOptions.builder().env(name -> null).traceparent(() -> now[0]).build();
		try (GatewayClient client = GatewayClient.connect(serve(), options)) {
			client.execute("Countries", Map.of(), null);
			now[0] = null;
			client.execute("Countries", Map.of(), null);
			now[0] = "boom";
			client.execute("Countries", Map.of(), null);
		}
		assertEquals(List.of("00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01", "null", "boom"), seen);
	}

	@Test
	void withoutASupplierTheCurrentSpanOfOpenTelemetry() throws IOException {
		GatewayOptions options = GatewayOptions.builder().env(name -> null).build();
		SpanContext span = SpanContext.create("4bf92f3577b34da6a3ce929d0e0e4736", "00f067aa0ba902b7", TraceFlags.getSampled(),
				TraceState.getDefault());
		try (GatewayClient client = GatewayClient.connect(serve(), options)) {
			Context.root().with(Span.wrap(span)).wrap((Runnable) () -> client.execute("Countries", Map.of(), null)).run();
			client.execute("Countries", Map.of(), null);
		}
		assertEquals(List.of("00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01", "null"), seen);
	}

	@Test
	void aSupplierThatFailsSendsNone() throws IOException {
		GatewayOptions options = GatewayOptions.builder().env(name -> null).traceparent(() -> {
			throw new IllegalStateException("no span");
		}).build();
		try (GatewayClient client = GatewayClient.connect(serve(), options)) {
			client.execute("Countries", Map.of(), null);
		}
		assertEquals(List.of("null"), seen);
	}
}
