package io.github.lambdaorm.gateway.jpa.adapter;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import io.github.lambdaorm.gateway.jpa.core.domain.PersistenceError;
import jakarta.persistence.EntityExistsException;
import jakarta.persistence.OptimisticLockException;
import jakarta.persistence.PersistenceException;
import jakarta.persistence.QueryTimeoutException;
import jakarta.persistence.RollbackException;
import org.junit.jupiter.api.Test;

/** The errors of §9 of the analysis: their class, and their exception of JPA */
class ErrorsTest {
	@Test
	void theClassOfAnErrorByItsTextWhenTheGatewayDoesNotGiveIt() {
		assertEquals("unique", SourceErrors.classify("internal", "ERROR: duplicate key value violates unique constraint \"orderlines_pk\""));
		assertEquals("unique", SourceErrors.classify(null, "Duplicate entry '7' for key 'PRIMARY'"));
		assertEquals("unique", SourceErrors.classify("internal", "ORA-00001: unique constraint (X.COUNTRIES_PK) violated"));
		assertEquals("unique", SourceErrors.classify("internal", "E11000 duplicate key error collection: lab.Countries index: _id_ dup key"));
		assertEquals("foreign_key", SourceErrors.classify("internal", "violates foreign key constraint \"x_fk\""));
		assertEquals("foreign_key", SourceErrors.classify("conflict", "The INSERT statement conflicted with the FOREIGN KEY constraint \"FK_x\""));
		assertEquals("not_null", SourceErrors.classify("internal", "null value in column \"name\" violates not-null constraint"));
		assertEquals("check", SourceErrors.classify("internal", "new row violates check constraint \"c\""));
		assertEquals("forbidden", SourceErrors.classify("forbidden", "duplicate key value violates unique constraint"), "the code given wins");
		assertEquals("internal", SourceErrors.classify("internal", "something else"));
		assertTrue(SourceErrors.primaryKey("duplicate key value violates unique constraint \"orderlines_pk\""));
		assertTrue(SourceErrors.primaryKey("Duplicate entry '7' for key 'PRIMARY'".replace("PRIMARY", "PRIMARY KEY")));
		assertFalse(SourceErrors.primaryKey("duplicate key value violates unique constraint \"countries_name_uk\""));
	}

	@Test
	void theExceptionsOfJpa() {
		PersistenceError duplicate = new PersistenceError(PersistenceError.Kind.GATEWAY, "duplicate key value violates unique constraint \"x_pk\"", 500, null)
			.code("unique");
		assertTrue(JakartaErrors.of(duplicate) instanceof EntityExistsException);
		PersistenceError other = new PersistenceError(PersistenceError.Kind.GATEWAY, "duplicate key value violates unique constraint \"x_uk\"", 500, null)
			.code("unique");
		assertEquals(PersistenceException.class, JakartaErrors.of(other).getClass(), "a unique key that is not the primary one");
		assertTrue(JakartaErrors.of(new PersistenceError(PersistenceError.Kind.GATEWAY, "late", 504, null).code("timeout")) instanceof QueryTimeoutException);
		RuntimeException commit = JakartaErrors.of(new PersistenceError(PersistenceError.Kind.ROLLBACK, "the commit failed", 500, duplicate));
		assertTrue(commit instanceof RollbackException && commit.getCause() instanceof EntityExistsException, "the cause of the rollback, translated");
		Object entity = new Object();
		RuntimeException lock = JakartaErrors.of(new PersistenceError(PersistenceError.Kind.OPTIMISTIC_LOCK, "changed", 409, null).entity(entity));
		assertTrue(lock instanceof OptimisticLockException o && o.getEntity() == entity);
	}

	@Test
	void theCategoriesOfTheGateway() {
		java.util.function.Function<String, RuntimeException> of = category -> JakartaErrors
			.of(new PersistenceError(PersistenceError.Kind.GATEWAY, category, 409, null).code(category));
		assertTrue(of.apply("lock_timeout") instanceof jakarta.persistence.LockTimeoutException);
		assertTrue(of.apply("deadlock") instanceof jakarta.persistence.PessimisticLockException);
		assertTrue(of.apply("serialization") instanceof jakarta.persistence.PessimisticLockException);
		assertTrue(of.apply("query_timeout") instanceof QueryTimeoutException);
		assertEquals(PersistenceException.class, of.apply("not_null").getClass());
		PersistenceError pkey = new PersistenceError(PersistenceError.Kind.GATEWAY, "duplicate key value violates unique constraint \"address_pkey\"", 409,
			null).code("unique");
		assertTrue(JakartaErrors.of(pkey) instanceof EntityExistsException, "the default name of a primary key of PostgreSQL");
	}
}
