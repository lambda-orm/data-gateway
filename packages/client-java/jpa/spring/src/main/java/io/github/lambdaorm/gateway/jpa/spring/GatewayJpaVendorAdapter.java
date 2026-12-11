package io.github.lambdaorm.gateway.jpa.spring;

import io.github.lambdaorm.gateway.jpa.GatewayPersistenceProvider;
import jakarta.persistence.spi.PersistenceProvider;
import org.springframework.orm.jpa.JpaDialect;
import org.springframework.orm.jpa.vendor.AbstractJpaVendorAdapter;

/** The JpaVendorAdapter of the provider of JPA on the λORM Data Gateway: its provider and the default dialect of Spring */
public class GatewayJpaVendorAdapter extends AbstractJpaVendorAdapter {
	private final GatewayJpaDialect dialect = new GatewayJpaDialect();

	@Override
	public PersistenceProvider getPersistenceProvider() {
		return new GatewayPersistenceProvider();
	}

	@Override
	public JpaDialect getJpaDialect() {
		return dialect;
	}
}
