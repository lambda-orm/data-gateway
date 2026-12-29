package io.github.lambdaorm.gateway;

import java.io.EOFException;
import java.io.IOException;
import java.io.InputStream;
import java.net.InetSocketAddress;
import java.net.SocketTimeoutException;
import java.net.StandardSocketOptions;
import java.net.URI;
import java.nio.ByteBuffer;
import java.nio.channels.ClosedByInterruptException;
import java.nio.channels.SocketChannel;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentLinkedDeque;
import java.util.concurrent.TimeUnit;

/**
 * HTTP/1.1 over sockets that are kept open between requests, each request in the thread that calls: it is written in one
 * piece and its answer read as it arrives. A thread that is interrupted leaves its request.
 */
final class HttpSockets implements AutoCloseable {
	/** The headers that are written here, or that say how the message is */
	private static final Set<String> OURS = Set.of("host", "content-length", "content-type", "transfer-encoding", "connection", "expect", "upgrade", "accept",
		"accept-encoding", "te", "trailer");
	private static final long IDLE = TimeUnit.SECONDS.toNanos(30);
	private static final int MOST_HEADERS = 256 * 1024;

	private final Target target;
	private final InetSocketAddress unresolved;
	private final String host;
	private final String base;
	private final ConcurrentLinkedDeque<Connection> idle = new ConcurrentLinkedDeque<>();
	private volatile boolean closed;

	HttpSockets(Target target, URI uri) {
		this.target = target;
		String name = uri.getHost();
		if (name.startsWith("[")) name = name.substring(1, name.length() - 1);
		this.unresolved = InetSocketAddress.createUnresolved(name, uri.getPort() < 0 ? 80 : uri.getPort());
		this.host = uri.getRawAuthority();
		this.base = uri.getRawPath() == null ? "" : uri.getRawPath();
	}

	static boolean isOurs(String header) {
		return OURS.contains(header.toLowerCase(Locale.ROOT));
	}

	/** Whether they can be written as they are; if not, HttpClient says what is wrong with them */
	static boolean writable(Map<String, String> headers) {
		for (Map.Entry<String, String> header : headers.entrySet()) {
			String name = header.getKey();
			if (name.isEmpty()) return false;
			for (int i = 0; i < name.length(); i++) {
				char c = name.charAt(i);
				if (c <= ' ' || c >= 127 || "()<>@,;:\\\"/[]?={}".indexOf(c) >= 0) return false;
			}
			String value = header.getValue();
			for (int i = 0; i < value.length(); i++) if (value.charAt(i) < ' ' || value.charAt(i) >= 127) return false;
		}
		return true;
	}

	Http.Answer send(String operation, String method, String path, String accept, Map<String, String> headers, byte[] body, boolean stream) {
		StringBuilder head = new StringBuilder(512);
		head.append(method).append(' ').append(base).append(path).append(" HTTP/1.1\r\nHost: ").append(host).append("\r\nAccept: ").append(accept)
			.append("\r\nUser-Agent: data-gateway-client-java/").append(GatewayClient.VERSION).append("\r\n");
		if (!stream) head.append("Accept-Encoding: gzip\r\n");
		for (Map.Entry<String, String> header : headers.entrySet()) head.append(header.getKey()).append(": ").append(header.getValue()).append("\r\n");
		if (body != null) head.append("Content-Type: application/json\r\nContent-Length: ").append(body.length).append("\r\n");
		else if (!method.equals("GET")) head.append("Content-Length: 0\r\n");
		byte[] start = head.append("\r\n").toString().getBytes(StandardCharsets.ISO_8859_1);
		ByteBuffer request = ByteBuffer.allocate(start.length + (body == null ? 0 : body.length)).put(start);
		if (body != null) request.put(body);
		request.flip();

		long deadline = System.nanoTime() + target.timeout.toNanos();
		Connection connection = null;
		boolean kept = false;
		try {
			while (true) {
				connection = null;
				connection = reuse();
				kept = connection != null;
				if (!kept) connection = new Connection(deadline);
				try {
					return connection.exchange(operation, request.rewind(), deadline, stream);
				} catch (SocketTimeoutException | ClosedByInterruptException e) {
					throw e;
				} catch (IOException e) {
					// the gateway closed it just now: only what can be asked twice is
					if (!kept || connection.answered || !method.equals("GET")) throw e;
					connection.close();
				}
			}
		} catch (IOException e) {
			if (connection != null) connection.close();
			throw failure(operation, method + " " + target.url + path, e);
		}
	}

	private GatewayException failure(String operation, String what, IOException e) {
		if (e instanceof SocketTimeoutException) return GatewayException.timeout(Transport.HTTP, operation, target.timeout);
		if (e instanceof ClosedByInterruptException) return GatewayException.transport(Transport.HTTP, operation + " was interrupted", e);
		return GatewayException.transport(Transport.HTTP, what + ": " + GatewayException.cause(e), e);
	}

	/** The last connection used that is still open */
	private Connection reuse() {
		for (Connection c = idle.pollFirst(); c != null; c = idle.pollFirst()) {
			if (c.alive()) return c;
			c.close();
		}
		return null;
	}

	private void keep(Connection connection) {
		connection.since = System.nanoTime();
		idle.addFirst(connection);
		if (closed) close();
		// the ones that are no longer needed
		for (Connection c = idle.peekLast(); c != null && connection.since - c.since > IDLE; c = idle.peekLast()) {
			if (idle.removeLastOccurrence(c)) c.close();
		}
	}

	@Override
	public void close() {
		closed = true;
		for (Connection c = idle.pollFirst(); c != null; c = idle.pollFirst()) c.close();
	}

	private static int remaining(long deadline) throws SocketTimeoutException {
		long ms = (deadline - System.nanoTime() + 999_999) / 1_000_000;
		if (ms <= 0) throw new SocketTimeoutException("timeout");
		return (int) Math.min(ms, Integer.MAX_VALUE);
	}

	private final class Connection {
		private final SocketChannel channel;
		private final InputStream in;
		private final byte[] buffer = new byte[16 * 1024];
		private int position;
		private int end;
		/** when the answer has to be complete; 0: a stream takes what it takes */
		private long deadline;
		/** when it last gave something: what is done with it until it asks for more is not time of the gateway; 0: nothing yet */
		private long returned;
		/** something of the answer arrived */
		private boolean answered;
		private long since;

		Connection(long deadline) throws IOException {
			channel = SocketChannel.open();
			try {
				channel.setOption(StandardSocketOptions.TCP_NODELAY, true);
				channel.setOption(StandardSocketOptions.SO_KEEPALIVE, true);
				InetSocketAddress address = new InetSocketAddress(unresolved.getHostString(), unresolved.getPort());
				if (address.isUnresolved()) throw new java.net.UnknownHostException("unknown host " + unresolved.getHostString());
				channel.socket().connect(address, remaining(deadline));
				in = channel.socket().getInputStream();
			} catch (IOException | RuntimeException e) {
				channel.close();
				throw e;
			}
		}

		/** Nothing came while it was idle: neither its end nor an answer nobody asked for */
		boolean alive() {
			try {
				channel.configureBlocking(false);
				int read = channel.read(ByteBuffer.wrap(buffer, 0, 1));
				channel.configureBlocking(true);
				return read == 0;
			} catch (IOException e) {
				return false;
			}
		}

		void close() {
			try {
				channel.close();
			} catch (IOException e) {
				// it was closed
			}
		}

		private int receive(byte[] bytes, int offset, int length) throws IOException {
			if (deadline != 0 && returned != 0) deadline += System.nanoTime() - returned;
			channel.socket().setSoTimeout(deadline == 0 ? 0 : remaining(deadline));
			int read = in.read(bytes, offset, length);
			if (read > 0) answered = true;
			returned = System.nanoTime();
			return read;
		}

		/** Up to the length, from what was read or from the socket; -1 at its end */
		int read(byte[] bytes, int offset, int length) throws IOException {
			if (position == end) {
				if (length >= buffer.length) return receive(bytes, offset, length);
				position = end = 0;
				int read = receive(buffer, 0, buffer.length);
				if (read < 0) return -1;
				end = read;
			}
			int n = Math.min(length, end - position);
			System.arraycopy(buffer, position, bytes, offset, n);
			position += n;
			return n;
		}

		private int readByte() throws IOException {
			if (position == end) {
				position = end = 0;
				int read = receive(buffer, 0, buffer.length);
				if (read < 0) throw new EOFException("the connection was closed before the answer");
				end = read;
			}
			return buffer[position++];
		}

		private String line(int most) throws IOException {
			StringBuilder line = new StringBuilder(64);
			for (int b = readByte(); b != '\n'; b = readByte()) {
				if (line.length() >= most) throw new IOException("the headers of the answer are too long");
				line.append((char) (b & 0xff));
			}
			int length = line.length();
			if (length > 0 && line.charAt(length - 1) == '\r') line.setLength(length - 1);
			return line.toString();
		}

		Http.Answer exchange(String operation, ByteBuffer request, long until, boolean stream) throws IOException {
			deadline = until;
			answered = false;
			returned = 0;
			position = end = 0;
			while (request.hasRemaining()) channel.write(request);
			while (true) {
				String status = line(MOST_HEADERS);
				if (!status.startsWith("HTTP/1.") || status.length() < 12) throw new IOException("the answer is not HTTP/1.1: " + status);
				int code;
				try {
					code = Integer.parseInt(status, 9, 12, 10);
				} catch (NumberFormatException e) {
					throw new IOException("the answer is not HTTP/1.1: " + status, e);
				}
				boolean keep = status.charAt(7) == '1';
				boolean chunked = false;
				long length = -1;
				String type = null;
				String encoding = null;
				int left = MOST_HEADERS;
				for (String line = line(left); !line.isEmpty(); line = line(left)) {
					left -= line.length();
					int colon = line.indexOf(':');
					if (colon <= 0) throw new IOException("a header of the answer is not one: " + line);
					String value = line.substring(colon + 1).trim();
					switch (line.substring(0, colon).toLowerCase(Locale.ROOT)) {
						case "content-type" -> type = value;
						case "content-encoding" -> encoding = value;
						case "content-length" -> {
							try {
								length = Long.parseLong(value);
							} catch (NumberFormatException e) {
								throw new IOException("the length of the answer is not a number: " + value, e);
							}
							if (length < 0) throw new IOException("the length of the answer is not a number: " + value);
						}
						case "transfer-encoding" -> {
							if (!value.equalsIgnoreCase("chunked")) throw new IOException("the answer comes in a way this client doesn't know: " + value);
							chunked = true;
						}
						case "connection" -> {
							if (value.toLowerCase(Locale.ROOT).contains("close")) keep = false;
							else if (value.toLowerCase(Locale.ROOT).contains("keep-alive")) keep = true;
						}
						default -> {
						}
					}
				}
				if (code >= 100 && code < 200) continue;
				if (stream && code >= 200 && code < 300) deadline = 0;
				if (code == 204 || code == 304) length = 0;
				boolean bodiless = code == 204 || code == 304;
				Body body = new Body(this, operation, chunked && !bodiless, length, keep);
				return new Http.Answer(code, type, encoding, chunked ? -1 : length, body);
			}
		}
	}

	/** The body of an answer; at its end, its connection is for another request */
	private final class Body extends InputStream {
		private final Connection connection;
		private final String operation;
		private final boolean chunked;
		private final boolean keep;
		/** the bytes left of the body or of its chunk; -1: up to the end of the connection */
		private long left;
		private boolean first = true;
		private boolean over;

		Body(Connection connection, String operation, boolean chunked, long length, boolean keep) {
			this.connection = connection;
			this.operation = operation;
			this.chunked = chunked;
			this.keep = keep;
			this.left = chunked ? 0 : length;
			if (!chunked && length == 0) finish(keep);
		}

		private void finish(boolean reusable) {
			if (over) return;
			over = true;
			if (reusable && connection.position == connection.end) keep(connection);
			else connection.close();
		}

		@Override
		public int read() throws IOException {
			byte[] one = new byte[1];
			return read(one, 0, 1) < 0 ? -1 : one[0] & 0xff;
		}

		@Override
		public int read(byte[] bytes, int offset, int length) throws IOException {
			if (over) return -1;
			if (length == 0) return 0;
			try {
				if (chunked && left == 0 && !nextChunk()) return -1;
				int read = connection.read(bytes, offset, left < 0 ? length : (int) Math.min(left, length));
				if (read < 0) {
					finish(false);
					if (left < 0) return -1;
					throw new EOFException("the answer was cut before its end");
				}
				if (left > 0) {
					left -= read;
					if (left == 0 && !chunked) finish(keep);
				}
				return read;
			} catch (IOException e) {
				finish(false);
				// as an error of the client: who reads the body may wrap an IOException in others
				throw failure(operation, "the answer of " + target.url, e);
			}
		}

		private boolean nextChunk() throws IOException {
			if (!first) connection.line(16);
			first = false;
			String size = connection.line(1024);
			int extension = size.indexOf(';');
			if (extension >= 0) size = size.substring(0, extension);
			try {
				left = Long.parseLong(size.trim(), 16);
			} catch (NumberFormatException e) {
				throw new IOException("the size of a part of the answer is not a number: " + size, e);
			}
			if (left < 0) throw new IOException("the size of a part of the answer is not a number: " + size);
			if (left > 0) return true;
			while (!connection.line(MOST_HEADERS).isEmpty()) {
				// what comes after the body
			}
			finish(keep);
			return false;
		}

		/** Before its end, its connection is closed too: the gateway stops the read */
		@Override
		public void close() {
			finish(false);
		}
	}
}
