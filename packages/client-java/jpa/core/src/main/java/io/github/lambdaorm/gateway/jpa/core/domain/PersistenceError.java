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
		UNSUPPORTED,
		/** another transaction changed or deleted an entity since it was read (its version, or its row) */
		OPTIMISTIC_LOCK,
		/** a collection not read yet, of an entity the session doesn't manage any more (or a closed session) */
		LAZY
	}

	private final Kind kind;
	private final int status;
	private String name;
	private String code;
	private transient Object entity;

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

	/** @return for GATEWAY: the name of the error the gateway answered ({@code OptimisticLockError}…), or null */
	public String name() {
		return name;
	}

	/**
	 * @param name the name of the error the gateway answered
	 * @return this error
	 */
	public PersistenceError name(String name) {
		this.name = name;
		return this;
	}

	/**
	 * @return for GATEWAY: the class of the error ({@code unique}, {@code foreign_key}, {@code not_null}, {@code check},
	 *     {@code timeout}, {@code forbidden}…), or null
	 */
	public String code() {
		return code;
	}

	/**
	 * @param code the class of the error
	 * @return this error
	 */
	public PersistenceError code(String code) {
		this.code = code;
		return this;
	}

	/** @return for OPTIMISTIC_LOCK: the entity, or null */
	public Object entity() {
		return entity;
	}

	/**
	 * @param entity the entity of the error
	 * @return this error
	 */
	public PersistenceError entity(Object entity) {
		this.entity = entity;
		return this;
	}
}
