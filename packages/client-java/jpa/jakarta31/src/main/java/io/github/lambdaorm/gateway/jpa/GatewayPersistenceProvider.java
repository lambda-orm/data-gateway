package io.github.lambdaorm.gateway.jpa;

import static io.github.lambdaorm.gateway.jpa.adapter.JakartaErrors.call;

import io.github.lambdaorm.gateway.jpa.adapter.Bootstrap;
import jakarta.persistence.EntityManagerFactory;
import jakarta.persistence.spi.LoadState;
import jakarta.persistence.spi.PersistenceProvider;
import jakarta.persistence.spi.PersistenceUnitInfo;
import jakarta.persistence.spi.ProviderUtil;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * The provider of Jakarta Persistence 3.1 of the λORM Data Gateway:
 * {@code <provider>io.github.lambdaorm.gateway.jpa.GatewayPersistenceProvider</provider>} in a persistence unit, with
 * its {@code <class>} and the properties of {@link GatewayPersistence}. {@code Persistence.createEntityManagerFactory}
 * finds it by the ServiceLoader; Spring, by {@link #createContainerEntityManagerFactory}.
 */
public final class GatewayPersistenceProvider implements PersistenceProvider {
	/** A provider; the bootstrap of Jakarta Persistence creates it by the ServiceLoader */
	public GatewayPersistenceProvider() {
	}

	@Override
	public EntityManagerFactory createEntityManagerFactory(String emName, @SuppressWarnings("rawtypes") Map map) {
		Bootstrap.Unit unit = call(() -> Bootstrap.fromPersistenceXml(emName, map, GatewayPersistenceProvider.class.getName()));
		return unit == null ? null : new GatewayEntityManagerFactory(unit);
	}

	@Override
	public EntityManagerFactory createContainerEntityManagerFactory(PersistenceUnitInfo info, @SuppressWarnings("rawtypes") Map map) {
		Map<String, Object> properties = new LinkedHashMap<>();
		Bootstrap.putAll(properties, info.getProperties());
		Bootstrap.putAll(properties, map);
		// the validation of the container (Spring gives its ValidatorFactory in the map)
		if (info.getValidationMode() != null) properties.putIfAbsent("jakarta.persistence.validation.mode", info.getValidationMode().name());
		ClassLoader loader = info.getClassLoader() != null ? info.getClassLoader() : Thread.currentThread().getContextClassLoader();
		return new GatewayEntityManagerFactory(call(() -> Bootstrap.create(properties, Bootstrap.load(info.getManagedClassNames(), loader))));
	}

	@Override
	public void generateSchema(PersistenceUnitInfo info, @SuppressWarnings("rawtypes") Map map) {
		// the schema of the sources is the one of the lambdaORM.yaml: dgw push creates it
	}

	@Override
	public boolean generateSchema(String persistenceUnitName, @SuppressWarnings("rawtypes") Map map) {
		return false;
	}

	@Override
	public ProviderUtil getProviderUtil() {
		return new ProviderUtil() {
			@Override
			public LoadState isLoadedWithoutReference(Object entity, String attributeName) {
				return LoadState.UNKNOWN;
			}

			@Override
			public LoadState isLoadedWithReference(Object entity, String attributeName) {
				return LoadState.UNKNOWN;
			}

			@Override
			public LoadState isLoaded(Object entity) {
				return LoadState.UNKNOWN;
			}
		};
	}
}
