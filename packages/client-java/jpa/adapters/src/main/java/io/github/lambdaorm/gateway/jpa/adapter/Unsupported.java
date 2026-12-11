package io.github.lambdaorm.gateway.jpa.adapter;

import jakarta.persistence.LockModeType;

/** What the providers don't do (yet), said the same way */
public final class Unsupported {
	private Unsupported() {
	}

	/**
	 * @param what what is not there yet
	 * @return the exception
	 */
	public static UnsupportedOperationException notYet(String what) {
		return new UnsupportedOperationException(what + " is not there yet: use GatewayEntityManager.query with a query of λORM");
	}

	/** @return the exception of a native query */
	public static UnsupportedOperationException sql() {
		return new UnsupportedOperationException("the gateway runs no SQL: use GatewayEntityManager.query with a query of λORM");
	}

	/** @return the exception of a stored procedure */
	public static UnsupportedOperationException procedures() {
		return new UnsupportedOperationException("the gateway has no stored procedures");
	}

	/**
	 * Locks need the interactive transactions of the gateway: only NONE.
	 *
	 * @param lockMode a lock mode, or null
	 */
	public static void lock(LockModeType lockMode) {
		if (lockMode != null && lockMode != LockModeType.NONE) {
			throw new UnsupportedOperationException("locks need the interactive transactions of the gateway, not there yet (" + lockMode + ")");
		}
	}
}
