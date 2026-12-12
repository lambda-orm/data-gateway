package io.github.lambdaorm.gateway.jpa.adapter;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.function.Supplier;
import org.junit.jupiter.api.Test;

class TraceparentsTest {
	@Test
	void aSupplierOrNone() {
		Supplier<String> s = Traceparents.of((Supplier<String>) () -> "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01");
		assertEquals("00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01", s.get());
		assertNull(Traceparents.of(null));
	}

	@Test
	void openTelemetryNeedsItsApiAndAnotherValueIsAnError() {
		IllegalArgumentException e = assertThrows(IllegalArgumentException.class, () -> Traceparents.of("opentelemetry"));
		assertTrue(e.getMessage().contains("opentelemetry-api"), e.getMessage());
		e = assertThrows(IllegalArgumentException.class, () -> Traceparents.of("zipkin"));
		assertTrue(e.getMessage().contains("not zipkin"), e.getMessage());
	}
}
