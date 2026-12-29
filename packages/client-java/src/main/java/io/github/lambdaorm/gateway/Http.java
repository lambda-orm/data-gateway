package io.github.lambdaorm.gateway;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.ProxySelector;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.util.Map;
import java.util.zip.GZIPInputStream;

/**
 * The requests of REST. The small ones over http:// go by sockets of its own ({@link HttpSockets}), in the thread that
 * calls: HttpClient passes each request by two or three threads, which costs more than a small read. It is still the one
 * of https://, of a proxy, of a large body, and of who gives theirs.
 */
final class Http implements AutoCloseable {
	/** What is written without waiting for the gateway to read it: a larger one could wait past the timeout */
	private static final int LARGE = 16 * 1024;

	/** An answer: its status, what says how to read it, and its body */
	static final class Answer implements AutoCloseable {
		final int status;
		final String contentType;
		/** how many bytes the body has, or -1 when it isn't known */
		final long length;
		private final InputStream body;

		Answer(int status, String contentType, String encoding, long length, InputStream body) throws IOException {
			this.status = status;
			this.contentType = contentType == null ? "" : contentType;
			boolean packed = "gzip".equalsIgnoreCase(encoding);
			this.length = packed ? -1 : length;
			this.body = packed ? new Gunzip(body) : body;
		}

		/** The body, uncompressed as it is read */
		InputStream body() {
			return body;
		}

		boolean ok() {
			return status >= 200 && status < 300;
		}

		@Override
		public void close() {
			try {
				body.close();
			} catch (IOException e) {
				// it was closed
			}
		}
	}

	/** gzip that is not opened until it is read: an answer without a body is not an error */
	private static final class Gunzip extends InputStream {
		private final InputStream packed;
		private InputStream plain;

		Gunzip(InputStream packed) {
			this.packed = packed;
		}

		private InputStream plain() throws IOException {
			if (plain == null) plain = new GZIPInputStream(packed, 16 * 1024);
			return plain;
		}

		@Override
		public int read() throws IOException {
			return plain().read();
		}

		@Override
		public int read(byte[] bytes, int offset, int length) throws IOException {
			return plain().read(bytes, offset, length);
		}

		@Override
		public void close() throws IOException {
			packed.close();
		}
	}

	private final Target target;
	private final HttpClient given;
	private final HttpSockets sockets;
	private volatile HttpClient jdk;

	Http(Target target, HttpClient given) {
		this.target = target;
		this.given = given;
		URI uri = URI.create(target.url);
		boolean own = given == null && "http".equals(uri.getScheme()) && !proxied(uri) && target.headers.keySet().stream().noneMatch(HttpSockets::isOurs);
		this.sockets = own ? new HttpSockets(target, uri) : null;
	}

	private static boolean proxied(URI uri) {
		ProxySelector selector = ProxySelector.getDefault();
		return selector != null && selector.select(uri).stream().anyMatch(p -> p.type() != java.net.Proxy.Type.DIRECT);
	}

	private HttpClient jdk() {
		if (given != null) return given;
		HttpClient client = jdk;
		if (client == null) {
			synchronized (this) {
				client = jdk;
				if (client == null) jdk = client = HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1).build();
			}
		}
		return client;
	}

	/**
	 * Sends a request and gives its answer. The timeout of the connection is that of the whole answer, or of its
	 * beginning when it is a stream.
	 *
	 * @param path the path under the URL of the connection
	 * @param body its JSON, or null
	 */
	Answer send(String operation, String method, String path, String accept, String transaction, byte[] body, boolean stream) {
		Map<String, String> headers = target.headersNow();
		if (transaction != null) headers.put("X-Data-Gateway-Transaction", transaction);
		if (sockets != null && (body == null || body.length <= LARGE) && HttpSockets.writable(headers)) {
			return sockets.send(operation, method, path, accept, headers, body, stream);
		}
		String url = target.url + path;
		HttpRequest.Builder request = HttpRequest.newBuilder(URI.create(url)).header("Accept", accept);
		if (!stream) request.header("Accept-Encoding", "gzip");
		headers.forEach(request::header);
		if (body != null) request.header("Content-Type", "application/json").method(method, HttpRequest.BodyPublishers.ofByteArray(body));
		else request.method(method, HttpRequest.BodyPublishers.noBody());
		return stream ? answer(operation, method + " " + url, request.build(), HttpResponse.BodyHandlers.ofInputStream())
			: answer(operation, method + " " + url, request.build(), HttpResponse.BodyHandlers.ofByteArray());
	}

	private <B> Answer answer(String operation, String what, HttpRequest request, HttpResponse.BodyHandler<B> handler) {
		HttpResponse<B> response = target.await(operation, jdk().sendAsync(request, handler).exceptionally(e -> {
			throw GatewayException.transport(Transport.HTTP, what + ": " + GatewayException.cause(e), e);
		}));
		InputStream body = response.body() instanceof InputStream in ? in
			: new ByteArrayInputStream(response.body() instanceof byte[] bytes ? bytes : new byte[0]);
		try {
			return new Answer(response.statusCode(), response.headers().firstValue("Content-Type").orElse(""),
				response.headers().firstValue("Content-Encoding").orElse(""), response.headers().firstValueAsLong("Content-Length").orElse(-1), body);
		} catch (IOException e) {
			throw GatewayException.transport(Transport.HTTP, what + ": " + GatewayException.cause(e), e);
		}
	}

	@Override
	public void close() {
		if (sockets != null) sockets.close();
	}
}
