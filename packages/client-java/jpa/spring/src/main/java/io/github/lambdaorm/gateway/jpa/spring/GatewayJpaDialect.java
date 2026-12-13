package io.github.lambdaorm.gateway.jpa.spring;

import io.github.lambdaorm.gateway.jpa.core.domain.PersistenceError;
import org.springframework.dao.DataAccessException;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.orm.jpa.DefaultJpaDialect;

/**
 * The JpaDialect of the provider: the default one (a transaction is the script of the commit; no JDBC connection, no
 * isolation levels). Its exceptions are those of JPA: Spring translates them (an OptimisticLockException is an
 * ObjectOptimisticLockingFailureException…); a constraint of the database the gateway names (a unique key, a foreign
 * key, a not null, a check) is a DataIntegrityViolationException, a duplicated key a DuplicateKeyException, as Spring
 * gives them on JDBC.
 */
public class GatewayJpaDialect extends DefaultJpaDialect {
	private static final long serialVersionUID = 1L;

	@Override
	public DataAccessException translateExceptionIfPossible(RuntimeException ex) {
		for (Throwable t = ex; t != null; t = t.getCause() == t ? null : t.getCause()) {
			if (t instanceof PersistenceError e && e.kind() == PersistenceError.Kind.GATEWAY && e.code() != null) {
				switch (e.code()) {
					case "unique" -> {
						return new DuplicateKeyException(ex.getMessage(), ex);
					}
					case "foreign_key", "not_null", "check" -> {
						return new DataIntegrityViolationException(ex.getMessage(), ex);
					}
					default -> {
						// the others: as JPA's
					}
				}
			}
		}
		return super.translateExceptionIfPossible(ex);
	}
}
