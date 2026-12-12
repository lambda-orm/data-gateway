package io.github.lambdaorm.gateway;

import com.fasterxml.jackson.databind.JsonNode;
import java.time.Duration;
import java.util.List;

/** What every operation that fails throws, on any transport: branch on {@link #code()}. */
public final class GatewayException extends RuntimeException {
	private static final long serialVersionUID = 1L;

	private final ErrorCode code;
	private final String name;
	private final int status;
	private final String dbCode;
	private final transient List<Suggestion> suggestions;
	private Transport transport;
	private String operation;
	private String category;
	private String entity;
	private String action;

	GatewayException(ErrorCode code, String message, String name, int status, String dbCode, List<Suggestion> suggestions, Transport transport,
		Throwable cause) {
		super(message, cause);
		this.code = code;
		this.name = name == null || name.isEmpty() ? null : name;
		this.status = status;
		this.dbCode = dbCode;
		this.suggestions = suggestions == null ? List.of() : List.copyOf(suggestions);
		this.transport = transport;
	}

	GatewayException(ErrorCode code, String message) {
		this(code, message, null, 0, null, null, null, null);
	}

	/** @return the code of the error, the same on every transport */
	public ErrorCode code() {
		return code;
	}

	/** @return whether the error has that code */
	public boolean is(ErrorCode code) {
		return this.code == code;
	}

	/** @return the name the gateway gave the error: SchemaError, ValidationError, ForbiddenError, NotFoundError, … (or null) */
	public String name() {
		return name;
	}

	/** @return the HTTP status the gateway answers it with (also on WebSocket and MCP); 0 when there is none */
	public int status() {
		return status;
	}

	/** @return the code of the database, for an error of the database (Postgres 23505, MySQL ER_DUP_ENTRY, …), or null */
	public String dbCode() {
		return dbCode;
	}

	/** @return the names of the query that don't exist, with the closest ones */
	/**
	 * @return what kind of failure of the database it is, the same for every dialect: {@code unique}, {@code foreign_key},
	 *         {@code not_null}, {@code check}, {@code lock_timeout}, {@code deadlock}, {@code serialization},
	 *         {@code query_timeout}; null when it is not one (or the gateway doesn't classify it)
	 */
	public String category() {
		return category;
	}

	/** @return the entity of the sentence that failed in the database, or null */
	public String entity() {
		return entity;
	}

	/** @return what the sentence that failed did ({@code insert}, {@code update}, {@code delete}, {@code select}), or null */
	public String action() {
		return action;
	}

	public List<Suggestion> suggestions() {
		return suggestions;
	}

	/** @return the transport the operation went by */
	public Transport transport() {
		return transport;
	}

	/** @return the operation of the common API that failed: execute, entities, … */
	public String operation() {
		return operation;
	}

	GatewayException at(Transport transport, String operation) {
		if (this.transport == null) this.transport = transport;
		if (this.operation == null) this.operation = operation;
		return this;
	}

	@Override
	public String toString() {
		return code.text() + (name == null ? "" : " (" + name + ")") + ": " + getMessage();
	}

	static GatewayException transport(Transport transport, String message, Throwable cause) {
		return new GatewayException(ErrorCode.TRANSPORT, message, null, 0, null, null, transport, cause);
	}

	static GatewayException timeout(Transport transport, String operation, Duration timeout) {
		return new GatewayException(ErrorCode.TIMEOUT, operation + " took longer than " + timeout.toMillis() + " ms", null, 0, null, null,
			transport, null).at(transport, operation);
	}

	static GatewayException unsupported(Transport transport, String operation) {
		String where = switch (operation) {
			case "whoami" -> "use an http(s):// connection";
			case "queries" -> "use an http(s):// or ws(s):// connection (on MCP they are the tools query_[<namespace>__]<query> of tools/list)";
			case "subscribeEntity", "subscribeQuery" -> "use a ws(s):// connection (or the SSE of GET /subscribe)";
			case "unsubscribe", "on" -> "use a ws(s):// connection";
			case "typings", "files", "fileUpload", "fileUrl" -> "use an http(s):// or ws(s):// connection";
			case "schemas" -> "use an http(s):// or ws(s):// connection to the root of the gateway";
			case "stream" -> "reads in streaming need an http(s):// or ws(s):// connection";
			default -> "not on this transport";
		};
		return new GatewayException(ErrorCode.UNSUPPORTED, operation + " is not available on " + transport.text() + ": " + where, null, 0, null,
			null, transport, null).at(transport, operation);
	}

	/** An error as the gateway answered it, on any transport */
	static GatewayException gateway(Transport transport, int status, String name, JsonNode dbCode, String message, List<Suggestion> suggestions) {
		return gateway(transport, status, name, dbCode, message, suggestions, null);
	}

	/** An error as the gateway answered it, on any transport, with the category, entity and action of its body */
	static GatewayException gateway(Transport transport, int status, String name, JsonNode dbCode, String message, List<Suggestion> suggestions,
		Rpc.ErrorBody body) {
		String code = dbCode == null || dbCode.isNull() || dbCode.isMissingNode() ? null : dbCode.isTextual() ? dbCode.asText() : dbCode.toString();
		String category = body == null ? null : body.category();
		GatewayException e = new GatewayException(ErrorCode.of(status, code, category), message, name, status, code, suggestions, transport, null);
		if (body != null) {
			e.category = category;
			e.entity = body.entity();
			e.action = body.action();
		}
		return e;
	}

	/** The innermost message of an exception: what happened, without the repetition of the wrappers */
	static String cause(Throwable e) {
		while (e.getCause() != null && e.getCause() != e) e = e.getCause();
		return e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage();
	}
}
