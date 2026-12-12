package io.github.lambdaorm.gateway.jpa.adapter;

import io.github.lambdaorm.gateway.jpa.core.application.Session;
import io.github.lambdaorm.gateway.jpa.core.domain.PersistenceError;
import jakarta.persistence.EntityExistsException;
import jakarta.persistence.EntityNotFoundException;
import jakarta.persistence.LockTimeoutException;
import jakarta.persistence.NoResultException;
import jakarta.persistence.NonUniqueResultException;
import jakarta.persistence.OptimisticLockException;
import jakarta.persistence.PessimisticLockException;
import jakarta.persistence.PersistenceException;
import jakarta.persistence.QueryTimeoutException;
import jakarta.persistence.RollbackException;
import jakarta.persistence.TransactionRequiredException;
import java.util.function.Supplier;

/** The errors of the core as the exceptions of Jakarta Persistence (the same in 3.1 and 3.2) */
public final class JakartaErrors {
	private JakartaErrors() {
	}

	/**
	 * @param error an error of the core
	 * @return its exception of Jakarta Persistence (or IllegalArgument, IllegalState, UnsupportedOperation)
	 */
	public static RuntimeException of(PersistenceError error) {
		String message = error.getMessage();
		if (error.kind() == PersistenceError.Kind.ROLLBACK && error.getCause() instanceof PersistenceError cause) {
			// the commit failed: a RollbackException, its cause the exception of what failed (an OptimisticLockException…)
			return new RollbackException(message, of(cause));
		}
		if (error.kind() == PersistenceError.Kind.ROLLBACK && error.getCause() instanceof RuntimeException cause) {
			// a callback failed (a ConstraintViolationException of a validation…): the cause as it is
			return new RollbackException(message, cause);
		}
		if (error.kind() == PersistenceError.Kind.OPTIMISTIC_LOCK) return new OptimisticLockException(message, error, error.entity());
		if (error.kind() == PersistenceError.Kind.LAZY) return new LazyInitializationException(message, error);
		if (error.kind() == PersistenceError.Kind.GATEWAY) {
			// §9 of the analysis: a duplicate of the primary key, a timeout; the others, a PersistenceException
			if ("unique".equals(error.code()) && SourceErrors.primaryKey(message)) return new EntityExistsException(message, error);
			if ("timeout".equals(error.code()) || "query_timeout".equals(error.code())) return new QueryTimeoutException(message, error, null);
			// the category of the gateway (G2): a lock not obtained in time leaves the transaction; a deadlock or a
			// failure of serialization ends it
			if ("lock_timeout".equals(error.code())) return new LockTimeoutException(message, error, null);
			if ("deadlock".equals(error.code()) || "serialization".equals(error.code())) return new PessimisticLockException(message, error, null);
			return new PersistenceException(message, error);
		}
		RuntimeException e = switch (error.kind()) {
			case ARGUMENT -> new IllegalArgumentException(message);
			case STATE -> new IllegalStateException(message);
			case NOT_FOUND -> new EntityNotFoundException(message);
			case EXISTS -> new EntityExistsException(message);
			case TRANSACTION_REQUIRED -> new TransactionRequiredException(message);
			case ROLLBACK -> new RollbackException(message);
			case UNSUPPORTED -> new UnsupportedOperationException(message);
			case MODEL, GATEWAY -> new PersistenceException(message);
			case OPTIMISTIC_LOCK -> new OptimisticLockException(message);
			case LAZY -> new LazyInitializationException(message, null);
		};
		e.initCause(error);
		return e;
	}

	/**
	 * Runs an operation of an EntityManager or of a query, its errors as exceptions of Jakarta Persistence; a runtime
	 * exception marks the active transaction for rollback (§3.1.1, §3.11): any but a LockTimeoutException of an
	 * EntityManager, any but a NoResult, NonUniqueResult, QueryTimeout or LockTimeout one of a query.
	 *
	 * @param <T> what it gives
	 * @param session the session of the EntityManager
	 * @param query an operation of a query (not of the EntityManager)
	 * @param operation the operation
	 * @return what it gives
	 */
	public static <T> T call(Session session, boolean query, Supplier<T> operation) {
		try {
			return operation.get();
		} catch (PersistenceError e) {
			throw marked(session, query, of(e));
		} catch (RuntimeException e) {
			throw marked(session, query, e);
		}
	}

	/**
	 * Runs an operation of an EntityManager or of a query, as {@link #call(Session, boolean, Supplier)}.
	 *
	 * @param session the session of the EntityManager
	 * @param query an operation of a query (not of the EntityManager)
	 * @param operation the operation
	 */
	public static void run(Session session, boolean query, Runnable operation) {
		call(session, query, () -> {
			operation.run();
			return null;
		});
	}

	/**
	 * @param session the session of the EntityManager
	 * @param query an exception of a query (not of the EntityManager)
	 * @param e the exception
	 * @return the exception; when it marks it (§3.1.1, §3.11), the active transaction marked for rollback
	 */
	public static RuntimeException marked(Session session, boolean query, RuntimeException e) {
		boolean exempt = e instanceof LockTimeoutException
			|| query && (e instanceof NoResultException || e instanceof NonUniqueResultException || e instanceof QueryTimeoutException);
		if (!exempt && session != null && session.active()) session.setRollbackOnly();
		return e;
	}

	/**
	 * Runs an operation of the core, its errors as exceptions of Jakarta Persistence.
	 *
	 * @param <T> what it gives
	 * @param operation the operation
	 * @return what it gives
	 */
	public static <T> T call(Supplier<T> operation) {
		try {
			return operation.get();
		} catch (PersistenceError e) {
			throw of(e);
		}
	}

	/**
	 * Runs an operation of the core, its errors as exceptions of Jakarta Persistence.
	 *
	 * @param operation the operation
	 */
	public static void run(Runnable operation) {
		try {
			operation.run();
		} catch (PersistenceError e) {
			throw of(e);
		}
	}
}
