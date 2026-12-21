package io.github.lambdaorm.gateway;

import io.opentelemetry.api.trace.Span;
import io.opentelemetry.api.trace.SpanContext;

/**
 * The traceparent of the current span of OpenTelemetry: loaded only when {@code opentelemetry-api} is on the class path
 * (an optional dependency), so that the client works without it
 */
final class OpenTelemetryTrace {
	private static final boolean PRESENT = present();

	private OpenTelemetryTrace() {
	}

	private static boolean present() {
		try {
			Class.forName("io.opentelemetry.api.trace.Span", false, OpenTelemetryTrace.class.getClassLoader());
			return true;
		} catch (ClassNotFoundException | LinkageError e) {
			return false;
		}
	}

	/** @return the traceparent of {@code Span.current()}, or null: no valid span, or no OpenTelemetry */
	static String current() {
		return PRESENT ? Current.traceparent() : null;
	}

	/** Apart, so that the classes of OpenTelemetry are loaded only when they are there */
	private static final class Current {
		static String traceparent() {
			SpanContext c = Span.current().getSpanContext();
			return c.isValid() ? "00-" + c.getTraceId() + "-" + c.getSpanId() + "-" + c.getTraceFlags().asHex() : null;
		}
	}
}
