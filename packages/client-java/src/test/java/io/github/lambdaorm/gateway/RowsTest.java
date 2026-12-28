package io.github.lambdaorm.gateway;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotSame;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.PropertyNamingStrategies;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.math.BigDecimal;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

/** The rows in binary, read into nodes, records and classes, by the sockets of the client */
class RowsTest {
	/** Writes the format, as the gateway */
	static final class Rows {
		final ByteArrayOutputStream out = new ByteArrayOutputStream();

		Rows() {
			raw('L', 'R', 1);
		}

		Rows raw(int... bytes) {
			for (int b : bytes) out.write(b);
			return this;
		}

		Rows varint(long n) {
			while ((n & ~0x7fL) != 0) {
				out.write((int) (n & 0x7f | 0x80));
				n >>>= 7;
			}
			return raw((int) n);
		}

		Rows zigzag(int tag, long n) {
			return raw(tag).varint(n << 1 ^ n >> 63);
		}

		Rows text(String text) {
			byte[] bytes = text.getBytes(StandardCharsets.UTF_8);
			raw(5).varint(bytes.length);
			out.writeBytes(bytes);
			return this;
		}

		Rows shortText(String text) {
			raw(0x40 | text.length());
			out.writeBytes(text.getBytes(StandardCharsets.US_ASCII));
			return this;
		}

		Rows decimal(double d) {
			raw(4);
			out.writeBytes(ByteBuffer.allocate(8).order(ByteOrder.LITTLE_ENDIAN).putDouble(d).array());
			return this;
		}

		Rows shape(int number, String... names) {
			raw(12).varint(number).varint(names.length);
			for (String name : names) {
				byte[] bytes = name.getBytes(StandardCharsets.UTF_8);
				varint(bytes.length);
				out.writeBytes(bytes);
			}
			return this;
		}

		byte[] bytes() {
			return out.toByteArray();
		}
	}

	private static final long DAY = LocalDate.of(1996, 3, 13).toEpochDay();
	private static final long AT = Instant.parse("1996-03-13T10:15:54.123Z").toEpochMilli();

	/** Orders whose customer, with its nation, is the same one; and enough of them to fill the buffer several times */
	private static Rows orders(int count, boolean batches) {
		Rows rows = new Rows().raw(10);
		for (int i = 0; i < count; i++) {
			boolean first = i == 0 || batches && i % 100 == 0;
			if (batches && first) rows.raw(17);
			if (first) rows.shape(0, "id", "price", "day", "at", "note", "customer", "tags");
			rows.raw(13).varint(0).zigzag(3, i * 100_000L).decimal(i + 0.37).zigzag(8, DAY + i).zigzag(7, AT).text("ñandú " + "x".repeat(i % 300));
			if (first) {
				rows.raw(14).varint(0).shape(1, "name", "nation").raw(13).varint(1).shortText("ana");
				rows.raw(14).varint(1).shape(2, "code").raw(13).varint(2).raw(0x80 | 7);
			} else if (i % 10 == 5) {
				rows.raw(0);
			} else {
				rows.raw(15).varint(0);
			}
			rows.raw(9).varint(2).raw(2, 0);
		}
		return rows.raw(11);
	}

	record Nation(int code) {
	}

	record Customer(String name, Nation nation) {
	}

	record Order(long id, BigDecimal price, LocalDate day, LocalDateTime at, String note, Customer customer, List<Boolean> tags) {
	}

	public static class CustomerBean {
		public String name;
		public Map<String, Object> nation;
	}

	public static class OrderBean {
		public Integer id;
		public double price;
		public String day;
		public Instant at;
		public CustomerBean customer;
	}

	private ServerSocket server;
	private volatile byte[] answer;
	private volatile String type = RowsParser.MEDIA_TYPE;
	private volatile boolean chunked;
	/** the connections close after each answer, without saying it */
	private volatile boolean closes;
	private final AtomicInteger connections = new AtomicInteger();
	private final List<String> requests = new ArrayList<>();

	@BeforeEach
	void start() throws IOException {
		server = new ServerSocket(0, 50, InetAddress.getLoopbackAddress());
		Thread accepting = new Thread(() -> {
			while (!server.isClosed()) {
				try {
					Socket socket = server.accept();
					connections.incrementAndGet();
					Thread thread = new Thread(() -> serve(socket));
					thread.setDaemon(true);
					thread.start();
				} catch (IOException e) {
					return;
				}
			}
		});
		accepting.setDaemon(true);
		accepting.start();
	}

	@AfterEach
	void stop() throws IOException {
		server.close();
	}

	private static String request(InputStream in) throws IOException {
		ByteArrayOutputStream head = new ByteArrayOutputStream();
		while (!head.toString(StandardCharsets.ISO_8859_1).endsWith("\r\n\r\n")) {
			int b = in.read();
			if (b < 0) return null;
			head.write(b);
		}
		String text = head.toString(StandardCharsets.ISO_8859_1);
		int at = text.indexOf("Content-Length: ");
		return at < 0 ? text : text + new String(in.readNBytes(Integer.parseInt(text.substring(at + 16, text.indexOf('\r', at)))), StandardCharsets.UTF_8);
	}

	private void serve(Socket socket) {
		try (socket) {
			for (String request = request(socket.getInputStream()); request != null; request = request(socket.getInputStream())) {
				synchronized (requests) {
					requests.add(request);
				}
				byte[] body = answer;
				OutputStream out = socket.getOutputStream();
				out.write(("HTTP/1.1 200 OK\r\ncontent-type: " + type + "\r\n" + (chunked ? "transfer-encoding: chunked" : "content-length: " + body.length) + "\r\n\r\n")
					.getBytes(StandardCharsets.US_ASCII));
				if (chunked) {
					for (int at = 0; at < body.length; at += 7001) {
						int length = Math.min(7001, body.length - at);
						out.write((Integer.toHexString(length) + "\r\n").getBytes(StandardCharsets.US_ASCII));
						out.write(body, at, length);
						out.write("\r\n".getBytes(StandardCharsets.US_ASCII));
					}
					out.write("0\r\n\r\n".getBytes(StandardCharsets.US_ASCII));
				} else {
					out.write(body);
				}
				out.flush();
				if (closes) return;
			}
		} catch (IOException e) {
			// the client left
		}
	}

	private GatewayClient connect(GatewayOptions.Builder options) {
		return GatewayClient.connect("http://127.0.0.1:" + server.getLocalPort() + "/lab", options.env(name -> null).build());
	}

	private GatewayClient connect() {
		return connect(GatewayOptions.builder());
	}

	@Test
	void theRowsAsNodes() {
		for (boolean parts : new boolean[] { false, true }) {
			chunked = parts;
			answer = orders(3000, false).bytes();
			try (GatewayClient gw = connect()) {
				JsonNode rows = gw.execute("Orders");
				assertEquals(3000, rows.size());
				assertEquals("{\"id\":0,\"price\":0.37,\"day\":\"1996-03-13\",\"at\":\"1996-03-13T10:15:54.123Z\",\"note\":\"ñandú \","
					+ "\"customer\":{\"name\":\"ana\",\"nation\":{\"code\":7}},\"tags\":[true,null]}", rows.get(0).toString());
				assertEquals(rows.get(0).get("customer"), rows.get(2999).get("customer"));
				assertTrue(rows.get(5).get("customer").isNull());
				// each row has its own: a change is only of that row
				((ObjectNode) rows.get(1).get("customer")).put("name", "bob").put("new", 1).remove("nation");
				assertEquals("{\"name\":\"bob\",\"new\":1}", rows.get(1).get("customer").toString());
				assertEquals("ana", rows.get(2).get("customer").get("name").asText());
				List<JsonNode> each = new ArrayList<>();
				assertNull(gw.forEachRow("Orders", null, null, each::add));
				assertEquals(3000, each.size());
				assertEquals(rows.get(2999), each.get(2999));
				each.clear();
				assertNull(gw.readRows("Orders", null, null, each::add));
				assertEquals(3000, each.size());
				assertEquals(rows.get(2999), each.get(2999));
			}
		}
	}

	@Test
	void theRowsAsRecordsAndClasses() {
		answer = orders(3000, false).bytes();
		chunked = true;
		try (GatewayClient gw = connect()) {
			List<Order> orders = gw.execute("Orders", null, null, new TypeReference<List<Order>>() {
			});
			assertEquals(3000, orders.size());
			Order last = orders.get(2999);
			assertEquals(299_900_000L, last.id());
			assertEquals(new BigDecimal("2999.37"), last.price());
			assertEquals(LocalDate.ofEpochDay(DAY + 2999), last.day());
			assertEquals(LocalDateTime.parse("1996-03-13T10:15:54.123"), last.at());
			assertEquals(new Customer("ana", new Nation(7)), last.customer());
			// a record does not change: the same one
			assertSame(orders.get(0).customer(), last.customer());
			assertNull(orders.get(5).customer());
			List<OrderBean> beans = gw.execute("Orders", null, null, new TypeReference<List<OrderBean>>() {
			});
			assertEquals("ana", beans.get(1).customer.name);
			assertEquals(Map.of("code", 7), beans.get(2999).customer.nation);
			assertEquals("1996-03-14", beans.get(1).day);
			assertNotSame(beans.get(1).customer, beans.get(2).customer);
		}
		try (GatewayClient gw = connect(GatewayOptions.builder().sharedObjects())) {
			OrderBean[] beans = gw.execute("Orders", null, null, OrderBean[].class);
			assertSame(beans[0].customer, beans[2999].customer);
			JsonNode rows = gw.execute("Orders");
			assertSame(rows.get(0).get("customer"), rows.get(2999).get("customer"));
		}
	}

	@Test
	void aStreamInBatches() {
		answer = orders(1000, true).bytes();
		chunked = true;
		try (GatewayClient gw = connect()) {
			int count = 0;
			try (RowStream stream = gw.stream("Orders", null, null)) {
				for (ArrayNode batch = stream.nextBatch(); batch != null; batch = stream.nextBatch()) {
					assertEquals(100, batch.size());
					assertEquals("ana", batch.get(99).get("customer").get("name").asText());
					count += batch.size();
				}
			}
			assertEquals(1000, count);
			try (RowStream stream = gw.stream("Orders", null, null)) {
				List<Order> batch = stream.nextBatch(Order.class);
				assertEquals(100, batch.size());
				assertEquals(7, batch.get(99).customer().nation().code());
			}
			// one was closed before its end: its connection is not used again
			assertEquals(1000, gw.execute("Orders").size());
			assertEquals(2, connections.get());
		}
	}

	@Test
	void anErrorAfterTheFirstRowsAndACut() {
		String error = "{\"error\":\"TooManyRowsError\",\"message\":\"more\",\"status\":422}";
		byte[] whole = orders(300, true).bytes();
		answer = java.util.Arrays.copyOf(whole, whole.length - 1);
		byte[] cut = answer;
		Rows failed = new Rows();
		failed.out.reset();
		failed.out.writeBytes(cut);
		failed.raw(16).text(error);
		try (GatewayClient gw = connect()) {
			answer = failed.bytes();
			assertEquals("TooManyRowsError", assertThrows(GatewayException.class, () -> gw.execute("Orders")).name());
			assertEquals(422, assertThrows(GatewayException.class, () -> gw.execute("Orders", null, null, Order[].class)).status());
			try (RowStream stream = gw.stream("Orders", null, null)) {
				for (int i = 0; i < 3; i++) assertEquals(100, stream.nextBatch(Order.class).size());
				assertTrue(assertThrows(GatewayException.class, () -> stream.nextBatch(Order.class)).is(ErrorCode.INVALID));
			}
			answer = cut;
			assertTrue(assertThrows(GatewayException.class, () -> gw.execute("Orders")).is(ErrorCode.TRANSPORT));
			// readRows gives those that came before the cut; forEachRow, none
			List<JsonNode> each = new ArrayList<>();
			assertTrue(assertThrows(GatewayException.class, () -> gw.readRows("Orders", null, null, each::add)).is(ErrorCode.TRANSPORT));
			assertEquals(300, each.size());
			each.clear();
			answer = java.util.Arrays.copyOf(cut, cut.length / 2);
			assertTrue(assertThrows(GatewayException.class, () -> gw.readRows("Orders", null, null, each::add)).is(ErrorCode.TRANSPORT));
			assertTrue(each.size() > 0 && each.size() < 300, "" + each.size());
			assertTrue(assertThrows(GatewayException.class, () -> gw.execute("Orders", null, null, Order[].class)).is(ErrorCode.TRANSPORT));
			answer = new Rows().raw(10).shortText("no").raw(11).bytes();
			assertEquals(ErrorCode.INTERNAL, assertThrows(GatewayException.class, () -> gw.execute("Orders", null, null, Order[].class)).code());
		}
	}

	@Test
	void theConnectionsAreUsedAgainAndOneThatWasClosedIsNot() throws InterruptedException {
		answer = "[{\"id\":1}]".getBytes(StandardCharsets.UTF_8);
		type = "application/json; charset=utf-8";
		try (GatewayClient gw = connect(GatewayOptions.builder().apiKey("k").traceparent(() -> "00-a-b-01"))) {
			for (int i = 0; i < 5; i++) assertEquals(1, gw.execute("Orders", Map.of("n", i), null).size());
			assertEquals(1, connections.get());
			synchronized (requests) {
				String request = requests.get(4);
				assertTrue(request.startsWith("POST /lab/execute HTTP/1.1\r\nHost: 127.0.0.1:" + server.getLocalPort() + "\r\n"), request);
				assertTrue(request.contains("X-Api-Key: k\r\n") && request.contains("traceparent: 00-a-b-01\r\n"), request);
				assertTrue(request.endsWith("{\"query\":\"Orders\",\"data\":{\"n\":4}}"), request);
			}
			closes = true;
			for (int i = 0; i < 4; i++) {
				assertEquals(1, gw.execute("Orders").size());
				Thread.sleep(50);
			}
			assertEquals(4, connections.get());
			// a header that can't be sent, and a body that is large
			assertEquals(1, gw.execute("Orders", Map.of("n", "x".repeat(100_000)), null).size());
		}
	}

	@Test
	void aThreadThatIsInterruptedLeavesItsRequest() throws Exception {
		try (ServerSocket silent = new ServerSocket(0, 1, InetAddress.getLoopbackAddress());
			GatewayClient gw = GatewayClient.connect("http://127.0.0.1:" + silent.getLocalPort() + "/lab",
				GatewayOptions.builder().env(name -> null).timeout(Duration.ofSeconds(20)).build())) {
			GatewayException[] error = { null };
			boolean[] interrupted = { false };
			Thread thread = new Thread(() -> {
				error[0] = assertThrows(GatewayException.class, () -> gw.execute("Orders"));
				interrupted[0] = Thread.currentThread().isInterrupted();
			});
			thread.start();
			Thread.sleep(200);
			thread.interrupt();
			thread.join(5000);
			assertTrue(error[0].is(ErrorCode.TRANSPORT) && error[0].getMessage().contains("interrupted"), String.valueOf(error[0]));
			assertTrue(interrupted[0]);
		}
	}

	record Named(int orderId, LocalDate orderDate) {
	}

	@Test
	void theMapperOfTheApplicationAndTheDatesOfJson() {
		type = "application/json";
		answer = "[{\"order_id\":3,\"order_date\":\"1996-03-13T00:00:00.000Z\"}]".getBytes(StandardCharsets.UTF_8);
		ObjectMapper mapper = new ObjectMapper().setPropertyNamingStrategy(PropertyNamingStrategies.SNAKE_CASE).registerModule(new JavaTime());
		try (GatewayClient gw = connect(GatewayOptions.builder().objectMapper(mapper))) {
			assertEquals(new Named(3, LocalDate.of(1996, 3, 13)), gw.execute("Orders", new Named(1, LocalDate.of(2020, 1, 2)), null, Named[].class)[0]);
			synchronized (requests) {
				assertTrue(requests.get(0).endsWith("\"data\":{\"order_id\":1,\"order_date\":\"2020-01-02\"}}"), requests.get(0));
			}
		}
	}

	@Test
	void theTextsOfTheDates() {
		for (String text : List.of("1996-03-13T10:15:54.123Z", "1969-12-31T23:59:59.999Z", "0001-01-01T00:00:00.000Z", "9999-12-31T23:59:59.000Z")) {
			assertEquals(text, JavaTime.instant(Instant.parse(text).toEpochMilli()));
		}
		assertEquals("0987-02-03", JavaTime.day(LocalDate.of(987, 2, 3).toEpochDay()));
	}
}
