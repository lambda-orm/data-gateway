package io.github.lambdaorm.gateway.jpa.core.domain;

/**
 * An error of the core: its kind says which one, the adapter of the API (Jakarta Persistence) gives it as its exception.
 */
public final class PersistenceError extends RuntimeException {
	private static final long serialVersionUID = 1L;

	/** The kinds of errors */
	public enum Kind {
		/** the entity classes are not the domain of the gateway */
		MODEL,
		/** an argument that is not valid: an entity not managed, a class that is not an entity */
		ARGUMENT,
		/** an operation that can't be done now: a closed session, an entity not managed in a relation */
		STATE,
		/** an entity that is not there */
		NOT_FOUND,
		/** an entity that is already there */
		EXISTS,
		/** an operation that needs a transaction */
		TRANSACTION_REQUIRED,
		/** a commit that failed: nothing was written */
		ROLLBACK,
		/** what the gateway answered: an error of the query, of the source… */
		GATEWAY,
		/** what is not there (yet) */
		UNSUPPORTED
	}

	private final Kind kind;
	private final int status;

	/**
	 * @param kind the kind
	 * @param message what happened
	 */
	public PersistenceError(Kind kind, String message) {
		this(kind, message, 0, null);
	}

	/**
	 * @param kind the kind
	 * @param message what happened
	 * @param status for GATEWAY: the status of the answer of the gateway (409: a duplicate…)
	 * @param cause the cause, or null
	 */
	public PersistenceError(Kind kind, String message, int status, Throwable cause) {
		super(message, cause);
		this.kind = kind;
		this.status = status;
	}

	/** @return the kind */
	public Kind kind() {
		return kind;
	}

	/** @return for GATEWAY, the status of the answer of the gateway; else 0 */
	public int status() {
		return status;
	}
}
