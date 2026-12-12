package io.github.lambdaorm.gateway.jpa.adapter;

import java.lang.reflect.Method;
import java.util.function.Supplier;

/**
 * The context of the trace the provider sends with each request to the gateway (G9, W3C {@code traceparent}): the
 * gateway continues it, so its log shows which operation of JPA each query and script came from.
 */
public final class Traceparents {
	private Traceparents() {
	}

	/**
	 * The value of {@code lambdaorm.gateway.traceparent}: a {@code Supplier<String>} of the traceparent of the moment,
	 * or {@code opentelemetry}, the current span of OpenTelemetry (its API on the class path; no dependency of this
	 * provider).
	 *
	 * @param value the value of the property, or null
	 * @return the supplier, or null for none
	 * @throws IllegalArgumentException for another value, or {@code opentelemetry} without its API
	 */
	public static Supplier<String> of(Object value) {
		if (value == null) return null;
		if (value instanceof Supplier<?> s) return () -> {
			Object v = s.get();
			return v == null ? null : v.toString();
		};
		if ("opentelemetry".equalsIgnoreCase(value.toString().trim())) return openTelemetry();
		throw new IllegalArgumentException("lambdaorm.gateway.traceparent is a Supplier<String> or opentelemetry, not " + value);
	}

	/**
	 * @return the traceparent of the current span of OpenTelemetry ({@code Span.current()}), null when it isn't valid
	 * @throws IllegalArgumentException when its API is not on the class path
	 */
	public static Supplier<String> openTelemetry() {
		try {
			Class<?> span = Class.forName("io.opentelemetry.api.trace.Span");
			Method current = span.getMethod("current");
			Method context = span.getMethod("getSpanContext");
			Class<?> spanContext = Class.forName("io.opentelemetry.api.trace.SpanContext");
			Method valid = spanContext.getMethod("isValid");
			Method traceId = spanContext.getMethod("getTraceId");
			Method spanId = spanContext.getMethod("getSpanId");
			Method flags = spanContext.getMethod("getTraceFlags");
			Method hex = Class.forName("io.opentelemetry.api.trace.TraceFlags").getMethod("asHex");
			return () -> {
				try {
					Object c = context.invoke(current.invoke(null));
					if (!(Boolean) valid.invoke(c)) return null;
					return "00-" + traceId.invoke(c) + "-" + spanId.invoke(c) + "-" + hex.invoke(flags.invoke(c));
				} catch (ReflectiveOperationException | RuntimeException e) {
					return null;
				}
			};
		} catch (ReflectiveOperationException e) {
			throw new IllegalArgumentException("lambdaorm.gateway.traceparent=opentelemetry needs the API of OpenTelemetry (io.opentelemetry:opentelemetry-api)", e);
		}
	}
}
