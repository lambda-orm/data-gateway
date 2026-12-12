package io.github.lambdaorm.gateway;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.NullNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.fasterxml.jackson.databind.node.TextNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.util.zip.GZIPInputStream;

/** The REST API: each operation a request under the route of the schema */
final class RestChannel implements Channel, Channel.Streamer {
	private final Target target;
	private final HttpClient http;

	RestChannel(Target target, HttpClient http) {
		this.target = target;
		this.http = http;
	}

	@Override
	public void open() {
	}

	@Override
	public void close() {
	}

	@Override
	public JsonNode call(String operation, ObjectNode args) {
		Operations.RestRoute route = Operations.rest(operation, args);
		if (route == null) throw GatewayException.unsupported(Transport.HTTP, operation);
		String url = target.url + route.path();
		// a large answer comes compressed (the gateway's server.compression); the JDK has gzip, not br
		HttpRequest.Builder request = HttpRequest.newBuilder(URI.create(url)).header("Accept", "application/json").header("Accept-Encoding", "gzip");
		target.headersNow().forEach(request::header);
		// in an interactive transaction (G1): its id
		JsonNode transaction = args == null ? null : args.get("transaction");
		if (transaction != null && transaction.isTextual()) request.header("X-Data-Gateway-Transaction", transaction.asText());
		if (route.body() != null) {
			request.header("Content-Type", "application/json").method(route.method(), HttpRequest.BodyPublishers.ofString(route.body().toString()));
		} else {
			request.method(route.method(), HttpRequest.BodyPublishers.noBody());
		}
		String what = route.method() + " " + url;
		HttpResponse<byte[]> response = target.await(operation, http.sendAsync(request.build(), HttpResponse.BodyHandlers.ofByteArray())
			.exceptionally(e -> {
				throw GatewayException.transport(Transport.HTTP, what + ": " + GatewayException.cause(e), e);
			}));
		int status = response.statusCode();
		if (status == 204) return NullNode.getInstance();
		String body = text(response);
		String text = body.trim();
		if (status >= 200 && status < 300) {
			// typings: the declarations of TypeScript, a text; as a string of JSON, like the other transports
			if (response.headers().firstValue("Content-Type").orElse("").startsWith("text/plain")) {
				return TextNode.valueOf(body);
			}
			if (text.isEmpty()) return NullNode.getInstance();
			JsonNode value = Json.parse(text);
			if (value == null) throw GatewayException.transport(Transport.HTTP, route.method() + " " + route.path() + " answered something that is not JSON", null);
			return value;
		}
		Rpc.ErrorBody error = Rpc.ErrorBody.of(text.isEmpty() ? null : Json.parse(text));
		String message = error.message() != null && !error.message().isEmpty() ? error.message() : !text.isEmpty() ? text : "HTTP " + status;
		throw GatewayException.gateway(Transport.HTTP, status, error.error(), error.code(), message, error.suggestions(), error);
	}

	/**
	 * POST /execute with Accept: application/x-ndjson: within the timeout of the connection, its headers; then a row
	 * per line as they come, the last one {"@end":…} or {"@error":…}. Closing it before its end closes the body, which
	 * stops the read in the gateway.
	 */
	@Override
	public RowStream.Source stream(ObjectNode args) {
		String url = target.url + "/execute";
		HttpRequest.Builder request = HttpRequest.newBuilder(URI.create(url)).header("Accept", "application/x-ndjson")
			.header("Content-Type", "application/json").POST(HttpRequest.BodyPublishers.ofString(args.toString()));
		target.headersNow().forEach(request::header);
		HttpResponse<InputStream> response = target.await("stream", http.sendAsync(request.build(), HttpResponse.BodyHandlers.ofInputStream())
			.exceptionally(e -> {
				throw GatewayException.transport(Transport.HTTP, "POST " + url + ": " + GatewayException.cause(e), e);
			}));
		int status = response.statusCode();
		boolean ndjson = response.headers().firstValue("Content-Type").orElse("").contains("ndjson");
		if (status < 200 || status >= 300 || !ndjson) {
			String text;
			try (InputStream body = response.body()) {
				text = new String(body.readAllBytes(), StandardCharsets.UTF_8).trim();
			} catch (IOException e) {
				text = "";
			}
			if (status >= 200 && status < 300) throw GatewayException.transport(Transport.HTTP, "POST /execute did not answer NDJSON: a gateway older than 8.2", null);
			Rpc.ErrorBody error = Rpc.ErrorBody.of(text.isEmpty() ? null : Json.parse(text));
			String message = error.message() != null && !error.message().isEmpty() ? error.message() : !text.isEmpty() ? text : "HTTP " + status;
			throw GatewayException.gateway(Transport.HTTP, status, error.error(), error.code(), message, error.suggestions(), error);
		}
		return new Ndjson(response.body());
	}

	/** The lines of NDJSON of a stream: the rows of what each read brought */
	static final class Ndjson implements RowStream.Source {
		private final InputStream body;
		private final byte[] buffer = new byte[64 * 1024];
		private final ByteArrayOutputStream pending = new ByteArrayOutputStream();
		private boolean ended;
		private boolean finished;
		private GatewayException failed;

		Ndjson(InputStream body) {
			this.body = body;
		}

		@Override
		public ArrayNode next() {
			if (failed != null) {
				GatewayException e = failed;
				failed = null;
				finished = true;
				throw e;
			}
			while (!finished) {
				int read;
				try {
					read = body.read(buffer);
				} catch (IOException e) {
					finished = true;
					throw GatewayException.transport(Transport.HTTP, "the stream was cut: " + GatewayException.cause(e), e);
				}
				if (read < 0) {
					finished = true;
					if (!ended) throw GatewayException.transport(Transport.HTTP, "the stream was cut before its end", null);
					return null;
				}
				pending.write(buffer, 0, read);
				byte[] bytes = pending.toByteArray();
				int cut = bytes.length - 1;
				while (cut >= 0 && bytes[cut] != '\n') cut--;
				if (cut < 0) continue;
				pending.reset();
				pending.write(bytes, cut + 1, bytes.length - cut - 1);
				ArrayNode rows = Json.MAPPER.createArrayNode();
				for (String line : new String(bytes, 0, cut, StandardCharsets.UTF_8).split("\n")) {
					String trimmed = line.trim();
					if (trimmed.isEmpty()) continue;
					if (trimmed.startsWith("{\"@end\"")) {
						ended = true;
						continue;
					}
					if (trimmed.startsWith("{\"@error\"")) {
						Rpc.ErrorBody error = Rpc.ErrorBody.of(Json.parse(trimmed).get("@error"));
						GatewayException e = GatewayException.gateway(Transport.HTTP, error.status() != 0 ? error.status() : 500, error.error(), error.code(),
							error.message() == null ? "" : error.message(), error.suggestions(), error);
						if (rows.isEmpty()) {
							finished = true;
							throw e;
						}
						failed = e;
						return rows;
					}
					rows.add(Json.parse(trimmed));
				}
				if (!rows.isEmpty()) return rows;
			}
			return null;
		}

		@Override
		public void close() {
			finished = true;
			try {
				body.close();
			} catch (IOException e) {
				// it was closed
			}
		}
	}

	/** The body as text, uncompressed when it came with Content-Encoding gzip */
	static String text(HttpResponse<byte[]> response) {
		byte[] bytes = response.body() == null ? new byte[0] : response.body();
		if (response.headers().firstValue("Content-Encoding").orElse("").equalsIgnoreCase("gzip")) {
			try (GZIPInputStream gzip = new GZIPInputStream(new ByteArrayInputStream(bytes))) {
				bytes = gzip.readAllBytes();
			} catch (IOException e) {
				throw new UncheckedIOException(e);
			}
		}
		return new String(bytes, StandardCharsets.UTF_8);
	}
}
