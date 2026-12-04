package io.github.lambdaorm.gateway;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.NullNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.fasterxml.jackson.databind.node.TextNode;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;

/** The REST API: each operation a request under the route of the schema */
final class RestChannel implements Channel {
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
		HttpRequest.Builder request = HttpRequest.newBuilder(URI.create(url)).header("Accept", "application/json");
		target.headersNow().forEach(request::header);
		if (route.body() != null) {
			request.header("Content-Type", "application/json").method(route.method(), HttpRequest.BodyPublishers.ofString(route.body().toString()));
		} else {
			request.method(route.method(), HttpRequest.BodyPublishers.noBody());
		}
		String what = route.method() + " " + url;
		HttpResponse<String> response = target.await(operation, http.sendAsync(request.build(), HttpResponse.BodyHandlers.ofString())
			.exceptionally(e -> {
				throw GatewayException.transport(Transport.HTTP, what + ": " + GatewayException.cause(e), e);
			}));
		int status = response.statusCode();
		if (status == 204) return NullNode.getInstance();
		String text = response.body() == null ? "" : response.body().trim();
		if (status >= 200 && status < 300) {
			// typings: the declarations of TypeScript, a text; as a string of JSON, like the other transports
			if (response.headers().firstValue("Content-Type").orElse("").startsWith("text/plain")) {
				return TextNode.valueOf(response.body() == null ? "" : response.body());
			}
			if (text.isEmpty()) return NullNode.getInstance();
			JsonNode value = Json.parse(text);
			if (value == null) throw GatewayException.transport(Transport.HTTP, route.method() + " " + route.path() + " answered something that is not JSON", null);
			return value;
		}
		Rpc.ErrorBody body = Rpc.ErrorBody.of(text.isEmpty() ? null : Json.parse(text));
		String message = body.message() != null && !body.message().isEmpty() ? body.message() : !text.isEmpty() ? text : "HTTP " + status;
		throw GatewayException.gateway(Transport.HTTP, status, body.error(), body.code(), message, body.suggestions());
	}
}
