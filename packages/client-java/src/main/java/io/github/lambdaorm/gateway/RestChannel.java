package io.github.lambdaorm.gateway;

import com.fasterxml.jackson.core.JsonParseException;
import com.fasterxml.jackson.core.JsonParser;
import com.fasterxml.jackson.core.JsonToken;
import com.fasterxml.jackson.core.io.JsonEOFException;
import com.fasterxml.jackson.databind.JavaType;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.ObjectReader;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.NullNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.fasterxml.jackson.databind.node.TextNode;
import java.io.ByteArrayInputStream;
import java.io.EOFException;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.function.Consumer;

/** The REST API: each operation a request under the route of the schema */
final class RestChannel implements Channel, Channel.Streamer {
	/** The rows in binary, from a gateway that has them ({@link RowsParser}); from another one, JSON */
	private static final String ROWS_OR_JSON = RowsParser.MEDIA_TYPE + ", application/json;q=0.9";
	private static final String ROWS_OR_LINES = RowsParser.MEDIA_TYPE + ", application/x-ndjson;q=0.9";

	private final Target target;
	private final Http http;

	RestChannel(Target target, Http http) {
		this.target = target;
		this.http = http;
	}

	@Override
	public void open() {
	}

	@Override
	public void close() {
		http.close();
	}

	@Override
	public JsonNode call(String operation, ObjectNode args) {
		Operations.RestRoute route = route(operation, args);
		try (Http.Answer answer = send(operation, route, args)) {
			if (!isRows(answer)) return tree(route, answer);
			RowsParser rows = new RowsParser(answer.body(), answer.length, target.sharing);
			try {
				return finish(rows.readNode(), answer);
			} catch (IOException e) {
				throw failure(rows, e);
			}
		} catch (IOException e) {
			throw cut(e);
		}
	}

	/** The result read from the bytes of the answer while they arrive: neither its text nor its tree is made */
	@Override
	public <T> T call(String operation, ObjectNode args, JavaType type, ObjectMapper mapper) {
		Operations.RestRoute route = route(operation, args);
		try (Http.Answer answer = send(operation, route, args)) {
			if (isRows(answer)) {
				RowsParser rows = new RowsParser(answer.body(), answer.length, target.sharing);
				try {
					return finish(mapper.readerFor(type).<T>readValue(rows), answer);
				} catch (GatewayException e) {
					throw e;
				} catch (IOException | RuntimeException e) {
					throw decoding(rows, e);
				}
			}
			if (!answer.ok() || answer.status == 204 || !answer.contentType.startsWith("application/json")) {
				return mapper.convertValue(tree(route, answer), type);
			}
			try (JsonParser parser = mapper.getFactory().createParser(answer.body())) {
				if (parser.nextToken() == null) return null;
				T value = mapper.readerFor(type).readValue(parser);
				if (parser.nextToken() != null) throw notJson(route, null);
				return value;
			} catch (GatewayException e) {
				throw e;
			} catch (IOException | RuntimeException e) {
				for (Throwable cause = e; cause != null; cause = cause.getCause()) {
					if (cause instanceof GatewayException g) throw g;
					if (cause instanceof JsonParseException || cause instanceof JsonEOFException) throw notJson(route, (IOException) cause);
				}
				throw new IllegalArgumentException(e.getMessage(), e);
			}
		} catch (IOException e) {
			throw cut(e);
		}
	}

	/** The rows of an answer that is complete before the first one: neither its text nor its tree is made */
	@Override
	public JsonNode rows(String operation, ObjectNode args, Consumer<JsonNode> each) {
		Operations.RestRoute route = route(operation, args);
		boolean binary;
		byte[] bytes;
		try (Http.Answer answer = send(operation, route, args)) {
			if (!answer.ok() || answer.status == 204) return tree(route, answer);
			binary = isRows(answer);
			bytes = answer.body().readAllBytes();
		} catch (IOException e) {
			throw cut(e);
		}
		return rows(route, binary, new ByteArrayInputStream(bytes), bytes.length, each);
	}

	@Override
	public JsonNode arriving(String operation, ObjectNode args, Consumer<JsonNode> each) {
		Operations.RestRoute route = route(operation, args);
		try (Http.Answer answer = send(operation, route, args)) {
			if (!answer.ok() || answer.status == 204) return tree(route, answer);
			return finish(rows(route, isRows(answer), answer.body(), -1, each), answer);
		} catch (IOException e) {
			throw cut(e);
		}
	}

	private JsonNode rows(Operations.RestRoute route, boolean binary, InputStream body, long size, Consumer<JsonNode> each) {
		if (binary) return binaryRows(body, size, each);
		try (JsonParser parser = Json.MAPPER.getFactory().createParser(body)) {
			JsonToken first = next(parser, route);
			if (first == null) return NullNode.getInstance();
			if (first != JsonToken.START_ARRAY) return tree(parser, route);
			while (next(parser, route) != JsonToken.END_ARRAY) each.accept(tree(parser, route));
			return null;
		} catch (IOException e) {
			throw notJson(route, e);
		}
	}

	private JsonNode binaryRows(InputStream body, long size, Consumer<JsonNode> each) {
		RowsParser rows;
		try {
			rows = new RowsParser(body, size, target.sharing);
			if (!rows.openRows()) {
				JsonNode result = rows.readNode();
				if (!(result instanceof ArrayNode list)) return result;
				for (int i = 0; i < list.size(); i++) each.accept(list.set(i, (JsonNode) null));
				return null;
			}
		} catch (IOException e) {
			throw cut(e);
		}
		while (true) {
			JsonNode row;
			try {
				row = rows.nextRow();
			} catch (IOException e) {
				throw failure(rows, e);
			}
			if (row == null) return null;
			each.accept(row);
		}
	}

	private static boolean isRows(Http.Answer answer) {
		return answer.status == 200 && answer.contentType.startsWith(RowsParser.MEDIA_TYPE);
	}

	/** What comes after the last value is only the end of the body: read, the connection is for another request */
	private static <T> T finish(T value, Http.Answer answer) throws IOException {
		if (answer.body().read() >= 0) throw new IOException("the answer has more than its rows");
		return value;
	}

	private static GatewayException cut(IOException e) {
		return GatewayException.transport(Transport.HTTP, "the answer was cut: " + GatewayException.cause(e), e);
	}

	/** Why the rows could not be read: the error of the gateway that ended them, or the connection */
	private static GatewayException failure(RowsParser rows, IOException e) {
		if (rows.failed == null) return cut(e);
		return failure(Json.parse(rows.failed.error), 500, "");
	}

	private static RuntimeException decoding(RowsParser rows, Exception e) {
		for (Throwable cause = e; cause != null; cause = cause.getCause()) {
			if (cause instanceof GatewayException g) return g;
			if (cause == rows.failed || cause instanceof EOFException) return failure(rows, (IOException) cause);
		}
		return new IllegalArgumentException(e.getMessage(), e);
	}

	private static JsonToken next(JsonParser parser, Operations.RestRoute route) {
		try {
			return parser.nextToken();
		} catch (IOException e) {
			throw notJson(route, e);
		}
	}

	private static JsonNode tree(JsonParser parser, Operations.RestRoute route) {
		try {
			return Json.MAPPER.readTree(parser);
		} catch (IOException e) {
			throw notJson(route, e);
		}
	}

	private static GatewayException notJson(Operations.RestRoute route, IOException e) {
		return GatewayException.transport(Transport.HTTP, route.method() + " " + route.path() + " answered something that is not JSON", e);
	}

	private static Operations.RestRoute route(String operation, ObjectNode args) {
		Operations.RestRoute route = Operations.rest(operation, args);
		if (route == null) throw GatewayException.unsupported(Transport.HTTP, operation);
		return route;
	}

	private Http.Answer send(String operation, Operations.RestRoute route, ObjectNode args) {
		// in an interactive transaction (G1): its id
		JsonNode transaction = args == null ? null : args.get("transaction");
		boolean rows = operation.equals("execute") || operation.equals("query");
		return http.send(operation, route.method(), route.path(), rows ? ROWS_OR_JSON : "application/json",
			transaction != null && transaction.isTextual() ? transaction.asText() : null, route.body() == null ? null : Json.bytes(route.body()), false);
	}

	/** An answer that is JSON, a text or an error */
	private static JsonNode tree(Operations.RestRoute route, Http.Answer answer) throws IOException {
		if (answer.status == 204) return NullNode.getInstance();
		byte[] bytes = answer.body().readAllBytes();
		if (!answer.ok()) throw error(answer.status, new String(bytes, StandardCharsets.UTF_8).trim());
		// typings: the declarations of TypeScript, a text; as a string of JSON, like the other transports
		if (answer.contentType.startsWith("text/plain")) return TextNode.valueOf(new String(bytes, StandardCharsets.UTF_8));
		try {
			JsonNode value = Json.MAPPER.readTree(bytes);
			return value == null || value.isMissingNode() ? NullNode.getInstance() : value;
		} catch (IOException e) {
			throw notJson(route, e);
		}
	}

	private static GatewayException error(int status, String text) {
		return failure(text.isEmpty() ? null : Json.parse(text), status, !text.isEmpty() ? text : "HTTP " + status);
	}

	/** An error of the gateway by its body; its status is that of the answer, or its own when it came after the first rows */
	private static GatewayException failure(JsonNode body, int status, String otherwise) {
		Rpc.ErrorBody error = Rpc.ErrorBody.of(body);
		String message = error.message() != null && !error.message().isEmpty() ? error.message() : otherwise;
		return GatewayException.gateway(Transport.HTTP, status == 500 && error.status() != 0 ? error.status() : status, error.error(), error.code(),
			message, error.suggestions(), error);
	}

	/**
	 * POST /execute with Accept: application/x-ndjson (or the rows in binary): within the timeout of the connection, its
	 * headers; then the rows as they come, up to the end or an error. Closing it before its end closes the connection,
	 * which stops the read in the gateway.
	 */
	@Override
	public RowStream.Source stream(ObjectNode args) {
		Http.Answer answer = http.send("stream", "POST", "/execute", ROWS_OR_LINES, null, Json.bytes(args), true);
		try {
			if (answer.ok() && answer.contentType.startsWith(RowsParser.MEDIA_TYPE)) return new Batches(answer, target.sharing);
			if (answer.ok() && answer.contentType.contains("ndjson")) return new Ndjson(answer);
			String text = new String(answer.body().readAllBytes(), StandardCharsets.UTF_8).trim();
			answer.close();
			if (answer.ok()) throw GatewayException.transport(Transport.HTTP, "POST /execute did not answer NDJSON: a gateway older than 8.2", null);
			throw error(answer.status, text);
		} catch (IOException e) {
			answer.close();
			throw cut(e);
		}
	}

	/** The batches of a stream in binary */
	private static final class Batches implements RowStream.Source {
		private final Http.Answer answer;
		private final RowsParser rows;
		private boolean finished;

		Batches(Http.Answer answer, boolean sharing) throws IOException {
			this.answer = answer;
			this.rows = new RowsParser(answer.body(), -1, sharing);
			if (!rows.openRows()) throw new IOException("the answer is not a stream");
		}

		@Override
		public ArrayNode next() {
			ArrayNode batch = Json.NODES.arrayNode();
			return read(() -> batch.add(rows.nextRow())) ? batch : null;
		}

		@Override
		public <T> List<T> next(JavaType row, ObjectMapper mapper) {
			ObjectReader reader = mapper.readerFor(row);
			List<T> batch = new ArrayList<>();
			return read(() -> batch.add(reader.readValue(rows))) ? batch : null;
		}

		private interface Read {
			void row() throws IOException;
		}

		/** The rows of the next batch that has any; false at the end */
		private boolean read(Read each) {
			if (finished) return false;
			try {
				while (rows.openBatch()) {
					if (!rows.moreInBatch()) continue;
					while (rows.moreInBatch()) each.row();
					return true;
				}
				finished = true;
				finish(null, answer);
				return false;
			} catch (GatewayException e) {
				finished = true;
				throw e;
			} catch (IOException | RuntimeException e) {
				finished = true;
				throw decoding(rows, e);
			}
		}

		@Override
		public void close() {
			finished = true;
			answer.close();
		}
	}

	/** The lines of NDJSON of a stream: the rows of what each read brought */
	private static final class Ndjson implements RowStream.Source {
		private final Http.Answer answer;
		private final InputStream body;
		private byte[] buffer = new byte[64 * 1024];
		/** the bytes of the buffer that are of a line without its end yet */
		private int pending;
		private static final byte[] END = "{\"@end\"".getBytes(StandardCharsets.US_ASCII);
		private static final byte[] ERROR = "{\"@error\"".getBytes(StandardCharsets.US_ASCII);
		private boolean ended;
		private boolean finished;
		private GatewayException failed;

		Ndjson(Http.Answer answer) {
			this.answer = answer;
			this.body = answer.body();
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
				if (pending == buffer.length) buffer = Arrays.copyOf(buffer, buffer.length * 2);
				int read;
				try {
					read = body.read(buffer, pending, buffer.length - pending);
				} catch (IOException e) {
					finished = true;
					throw GatewayException.transport(Transport.HTTP, "the stream was cut: " + GatewayException.cause(e), e);
				}
				if (read < 0) {
					finished = true;
					if (!ended) throw GatewayException.transport(Transport.HTTP, "the stream was cut before its end", null);
					return null;
				}
				int have = pending + read;
				int cut = have - 1;
				while (cut >= pending && buffer[cut] != '\n') cut--;
				if (cut < pending) {
					pending = have;
					continue;
				}
				ArrayNode rows = Json.NODES.arrayNode();
				for (int start = 0; start <= cut;) {
					int end = start;
					while (buffer[end] != '\n') end++;
					GatewayException e = line(start, end - start, rows);
					start = end + 1;
					if (e == null) continue;
					if (rows.isEmpty()) {
						finished = true;
						throw e;
					}
					failed = e;
					return rows;
				}
				pending = have - cut - 1;
				System.arraycopy(buffer, cut + 1, buffer, 0, pending);
				if (!rows.isEmpty()) return rows;
			}
			return null;
		}

		/** A row to the rows, the end, or the error of the gateway that is in the line */
		private GatewayException line(int start, int length, ArrayNode rows) {
			if (starts(start, length, END)) {
				ended = true;
				return null;
			}
			JsonNode row;
			try {
				row = Json.MAPPER.readTree(buffer, start, length);
			} catch (IOException e) {
				return GatewayException.transport(Transport.HTTP, "the stream has a line that is not JSON", e);
			}
			if (starts(start, length, ERROR)) return failure(row.get("@error"), 500, "");
			if (!row.isMissingNode()) rows.add(row);
			return null;
		}

		private boolean starts(int start, int length, byte[] with) {
			return length >= with.length && Arrays.equals(buffer, start, start + with.length, with, 0, with.length);
		}

		@Override
		public void close() {
			finished = true;
			answer.close();
		}
	}
}
