package io.github.lambdaorm.gateway.jpa.spring;

import org.springframework.orm.jpa.DefaultJpaDialect;

/**
 * The JpaDialect of the provider: the default one (a transaction is the script of the commit; no JDBC connection, no
 * isolation levels). Its exceptions are those of JPA: Spring translates them (an OptimisticLockException is an
 * ObjectOptimisticLockingFailureException…).
 */
public class GatewayJpaDialect extends DefaultJpaDialect {
	private static final long serialVersionUID = 1L;
}
