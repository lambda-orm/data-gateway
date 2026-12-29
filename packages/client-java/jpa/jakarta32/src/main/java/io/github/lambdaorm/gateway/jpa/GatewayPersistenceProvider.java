package io.github.lambdaorm.gateway.jpa;

import static io.github.lambdaorm.gateway.jpa.adapter.JakartaErrors.call;

import io.github.lambdaorm.gateway.jpa.adapter.Bootstrap;
import io.github.lambdaorm.gateway.jpa.core.domain.Reference;
import jakarta.persistence.EntityManagerFactory;
import jakarta.persistence.PersistenceConfiguration;
import jakarta.persistence.spi.LoadState;
import jakarta.persistence.spi.PersistenceProvider;
import jakarta.persistence.spi.PersistenceUnitInfo;
import jakarta.persistence.spi.ProviderUtil;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * The provider of Jakarta Persistence 3.2 of the λORM Data Gateway:
 * {@code <provider>io.github.lambdaorm.gateway.jpa.GatewayPersistenceProvider</provider>} in a persistence unit, with
 * its {@code <class>} and the properties of {@link GatewayPersistence}. {@code Persistence.createEntityManagerFactory}
 * finds it by the ServiceLoader, {@code new PersistenceConfiguration("unit").provider(…).managedClass(…)} too; Spring, by
 * {@link #createContainerEntityManagerFactory}.
 */
public final class GatewayPersistenceProvider implements PersistenceProvider {
	/** A provider; the bootstrap of Jakarta Persistence creates it by the ServiceLoader */
	public GatewayPersistenceProvider() {
	}

	@Override
	public EntityManagerFactory createEntityManagerFactory(String emName, Map<?, ?> map) {
		Bootstrap.Unit unit = call(() -> Bootstrap.fromPersistenceXml(emName, map, GatewayPersistenceProvider.class.getName()));
		return unit == null ? null : new GatewayEntityManagerFactory(emName, unit);
	}

	@Override
	public EntityManagerFactory createEntityManagerFactory(PersistenceConfiguration configuration) {
		String provider = configuration.provider();
		if (provider != null && !provider.isBlank() && !GatewayPersistenceProvider.class.getName().equals(provider)) return null;
		Map<String, Object> properties = new LinkedHashMap<>(configuration.properties());
		return new GatewayEntityManagerFactory(configuration.name(), call(() -> Bootstrap.create(properties, configuration.managedClasses())));
	}

	@Override
	public EntityManagerFactory createContainerEntityManagerFactory(PersistenceUnitInfo info, Map<?, ?> map) {
		Map<String, Object> properties = new LinkedHashMap<>();
		Bootstrap.putAll(properties, info.getProperties());
		Bootstrap.putAll(properties, map);
		// the validation of the container (Spring gives its ValidatorFactory in the map)
		if (info.getValidationMode() != null) properties.putIfAbsent("jakarta.persistence.validation.mode", info.getValidationMode().name());
		ClassLoader loader = info.getClassLoader() != null ? info.getClassLoader() : Thread.currentThread().getContextClassLoader();
		// its orm.xml (P12): META-INF/orm.xml of its root and its mapping files; the classes they declare
		java.util.List<String> names = new java.util.ArrayList<>(info.getManagedClassNames());
		call(() -> {
			Bootstrap.ormXml(properties, info.getPersistenceUnitRootUrl(), info.getMappingFileNames(), loader, names);
			return null;
		});
		return new GatewayEntityManagerFactory(info.getPersistenceUnitName(),
			call(() -> Bootstrap.create(properties, Bootstrap.load(names, loader))));
	}

	@Override
	public void generateSchema(PersistenceUnitInfo info, Map<?, ?> map) {
		// the schema of the sources is the one of the lambdaORM.yaml (dgw schema push creates it): with
		// lambdaorm.gateway.schemaTarget, its domain and mapping generated from the annotations (P1b)
		java.util.Map<String, Object> all = new java.util.LinkedHashMap<>();
		info.getProperties().forEach((k, v) -> all.put(String.valueOf(k), v));
		io.github.lambdaorm.gateway.jpa.adapter.Bootstrap.putAll(all, map);
		ClassLoader loader = info.getClassLoader() != null ? info.getClassLoader() : Thread.currentThread().getContextClassLoader();
		// the schema generation of JPA through the gateway, when the unit asks for it (P1c, G10)
		if (io.github.lambdaorm.gateway.jpa.adapter.GatewaySchemaGeneration.requested(all)) {
			call(() -> {
				io.github.lambdaorm.gateway.jpa.adapter.GatewaySchemaGeneration.run(all,
					io.github.lambdaorm.gateway.jpa.adapter.Bootstrap.load(info.getManagedClassNames(), loader));
				return null;
			});
		}
		Object target = all.get(io.github.lambdaorm.gateway.jpa.adapter.SchemaGeneration.TARGET);
		if (target == null || target.toString().isBlank()) return;
		var generated = io.github.lambdaorm.gateway.jpa.adapter.SchemaGeneration.generate(
			io.github.lambdaorm.gateway.jpa.adapter.Bootstrap.load(info.getManagedClassNames(), loader),
			String.valueOf(all.getOrDefault(io.github.lambdaorm.gateway.jpa.adapter.SchemaGeneration.MAPPING, "default")));
		try {
			java.nio.file.Files.writeString(java.nio.file.Path.of(target.toString()), generated.yaml());
		} catch (java.io.IOException e) {
			throw new jakarta.persistence.PersistenceException("the schema can't be written to " + target + ": " + e.getMessage(), e);
		}
	}

	@Override
	public boolean generateSchema(String persistenceUnitName, Map<?, ?> map) {
		// with lambdaorm.gateway.schemaTarget: the lambdaORM.yaml of the unit (P1b); the gateway is not touched
		// and the schema generation of JPA through the gateway, when the unit asks for it (P1c, G10)
		boolean target = io.github.lambdaorm.gateway.jpa.adapter.SchemaGeneration.toTarget(persistenceUnitName, map);
		boolean generated = call(() -> io.github.lambdaorm.gateway.jpa.adapter.GatewaySchemaGeneration.forUnit(persistenceUnitName, map));
		return target || generated;
	}

	@Override
	public ProviderUtil getProviderUtil() {
		return new ProviderUtil() {
			@Override
			public LoadState isLoadedWithoutReference(Object entity, String attributeName) {
				return Reference.unread(entity) ? LoadState.NOT_LOADED : LoadState.UNKNOWN;
			}

			@Override
			public LoadState isLoadedWithReference(Object entity, String attributeName) {
				return Reference.unread(entity) ? LoadState.NOT_LOADED : LoadState.UNKNOWN;
			}

			@Override
			public LoadState isLoaded(Object entity) {
				return Reference.unread(entity) ? LoadState.NOT_LOADED : LoadState.UNKNOWN;
			}
		};
	}
}
