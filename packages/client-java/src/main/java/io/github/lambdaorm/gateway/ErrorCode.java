package io.github.lambdaorm.gateway;

import java.util.Set;

/**
 * The code of an error, the same on every transport and in every client of the Data Gateway (the table of the
 * conformance suite: {@code packages/conformance/README.md}, "Errors").
 */
public enum ErrorCode {
	/** 400, 415 or 422: the query, the model or a value is wrong (SchemaError, SintaxisError, ValidationError…) */
	INVALID("invalid"),
	/** 401: no credential, or a wrong one */
	UNAUTHORIZED("unauthorized"),
	/** 403: the credential lacks the permission */
	FORBIDDEN("forbidden"),
	/** 404: a name the schema doesn't have, or a script's {@code throw { status: 404 }} */
	NOT_FOUND("not_found"),
	/** 409 with the database's code of a unique key */
	UNIQUE("unique"),
	/** 409 with the database's code of a foreign key */
	FOREIGN_KEY("foreign_key"),
	/** any other 409 */
	CONFLICT("conflict"),
	/** 408 or 504, or the operation took longer than the timeout of the connection */
	TIMEOUT("timeout"),
	/** 413 */
	TOO_LARGE("too_large"),
	/** 429 */
	RATE_LIMITED("rate_limited"),
	/** 503: the schema is not ready */
	UNAVAILABLE("unavailable"),
	/** any other status */
	INTERNAL("internal"),
	/** MCP only: the list was cut at the {@code mcp.maxRows} of the gateway (see {@link GatewayOptions.Builder#truncatedRows}) */
	TRUNCATED("truncated"),
	/** the operation is not on that transport */
	UNSUPPORTED("unsupported"),
	/** the connection failed (refused, closed, a handshake rejected) */
	TRANSPORT("transport");

	private static final Set<String> UNIQUE_CODES = Set.of("23505", "ER_DUP_ENTRY", "1062", "ORA-00001", "2627", "2601", "11000");
	private static final Set<String> FOREIGN_KEY_CODES =
		Set.of("23503", "ER_NO_REFERENCED_ROW_2", "ER_ROW_IS_REFERENCED_2", "1451", "1452", "ORA-02291", "ORA-02292", "547");

	private final String text;

	ErrorCode(String text) {
		this.text = text;
	}

	/** @return the code as the other clients write it: {@code invalid}, {@code not_found}, {@code foreign_key}, … */
	public String text() {
		return text;
	}

	@Override
	public String toString() {
		return text;
	}

	/**
	 * The code of an error from the status the gateway answers and, for a conflict, the code of the database.
	 *
	 * @param status the HTTP status
	 * @param dbCode the code of the database, or null
	 * @return its code
	 */
	public static ErrorCode of(int status, String dbCode) {
		return of(status, dbCode, null);
	}

	/**
	 * The code of an error from the status the gateway answers and, for a conflict, the category of the failure of the
	 * database (or, from a gateway without it, the code of the database).
	 *
	 * @param status the HTTP status
	 * @param dbCode the code of the database, or null
	 * @param category the category the gateway gives ({@code unique}, {@code foreign_key}…), or null
	 * @return its code
	 */
	public static ErrorCode of(int status, String dbCode, String category) {
		if (status == 409) {
			if ("unique".equals(category)) return UNIQUE;
			if ("foreign_key".equals(category)) return FOREIGN_KEY;
			if (dbCode != null && UNIQUE_CODES.contains(dbCode)) return UNIQUE;
			if (dbCode != null && FOREIGN_KEY_CODES.contains(dbCode)) return FOREIGN_KEY;
			return CONFLICT;
		}
		return switch (status) {
			case 400, 415, 422, 428 -> INVALID;
			case 412 -> CONFLICT;
			case 401 -> UNAUTHORIZED;
			case 403 -> FORBIDDEN;
			case 404 -> NOT_FOUND;
			case 408, 504 -> TIMEOUT;
			case 413 -> TOO_LARGE;
			case 429 -> RATE_LIMITED;
			case 503 -> UNAVAILABLE;
			case 501 -> UNSUPPORTED;
			default -> INTERNAL;
		};
	}
}
