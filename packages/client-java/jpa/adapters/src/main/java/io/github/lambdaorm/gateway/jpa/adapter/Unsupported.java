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
	 * The optimistic lock modes are there (checked in the script of the commit); the pessimistic ones need the
	 * interactive transactions of the gateway.
	 *
	 * @param lockMode a lock mode, or null
	 * @return whether it is a pessimistic one (PESSIMISTIC_READ, PESSIMISTIC_WRITE, PESSIMISTIC_FORCE_INCREMENT)
	 */
	public static boolean isPessimistic(LockModeType lockMode) {
		return lockMode == LockModeType.PESSIMISTIC_READ || lockMode == LockModeType.PESSIMISTIC_WRITE || lockMode == LockModeType.PESSIMISTIC_FORCE_INCREMENT;
	}

	/**
	 * The optimistic lock modes are there (checked in the script of the commit); the pessimistic ones need the
	 * interactive transactions of the gateway.
	 *
	 * @param lockMode a lock mode, or null
	 * @return null for none (NONE, null), false for OPTIMISTIC (READ), true for OPTIMISTIC_FORCE_INCREMENT (WRITE)
	 */
	public static Boolean lock(LockModeType lockMode) {
		if (lockMode == null || lockMode == LockModeType.NONE) return null;
		if (lockMode == LockModeType.OPTIMISTIC || lockMode == LockModeType.READ) return false;
		if (lockMode == LockModeType.OPTIMISTIC_FORCE_INCREMENT || lockMode == LockModeType.WRITE) return true;
		throw new UnsupportedOperationException("pessimistic locks need the interactive transactions of the gateway, not there yet (" + lockMode + ")");
	}
}
