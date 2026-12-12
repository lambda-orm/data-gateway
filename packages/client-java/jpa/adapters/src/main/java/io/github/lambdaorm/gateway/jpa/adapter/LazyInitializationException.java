package io.github.lambdaorm.gateway.jpa.adapter;

import jakarta.persistence.PersistenceException;

/**
 * A collection not read yet (LAZY) used when it can't be read any more: its EntityManager is closed, or its entity is
 * detached. Read it while the EntityManager is open (a JOIN FETCH, an entity graph, or using it before).
 */
public class LazyInitializationException extends PersistenceException {
	private static final long serialVersionUID = 1L;

	/**
	 * @param message what happened
	 * @param cause the error of the core
	 */
	public LazyInitializationException(String message, Throwable cause) {
		super(message, cause);
	}
}
