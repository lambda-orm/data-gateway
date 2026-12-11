package io.github.lambdaorm.gateway.jpa;

import jakarta.persistence.EntityManagerFactory;
import jakarta.persistence.PersistenceException;
import jakarta.persistence.spi.LoadState;
import jakarta.persistence.spi.PersistenceProvider;
import jakarta.persistence.spi.PersistenceUnitInfo;
import jakarta.persistence.spi.ProviderUtil;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * The provider of JPA of the λORM Data Gateway: {@code <provider>io.github.lambdaorm.gateway.jpa.GatewayPersistenceProvider</provider>}
 * in a persistence unit of META-INF/persistence.xml, with its {@code <class>} and the properties of
 * {@link GatewayPersistence} ({@code lambdaorm.gateway.url}, {@code lambdaorm.gateway.apiKey}…).
 * {@code Persistence.createEntityManagerFactory("unit")} finds it by the ServiceLoader.
 */
public final class GatewayPersistenceProvider implements PersistenceProvider {
	/** A provider; the JPA bootstrap creates it by the ServiceLoader */
	public GatewayPersistenceProvider() {
	}

	@Override
	public EntityManagerFactory createEntityManagerFactory(String emName, @SuppressWarnings("rawtypes") Map map) {
		ClassLoader loader = Thread.currentThread().getContextClassLoader();
		if (loader == null) loader = GatewayPersistenceProvider.class.getClassLoader();
		PersistenceXml.Unit unit = PersistenceXml.find(emName, loader);
		if (unit == null) return null;
		Map<String, Object> properties = new LinkedHashMap<>(unit.properties());
		putAll(properties, map);
		Object provider = properties.getOrDefault("jakarta.persistence.provider", unit.provider());
		if (provider != null && !provider.toString().isBlank()) {
			if (!GatewayPersistenceProvider.class.getName().equals(provider.toString())) return null;
		} else if (!properties.containsKey(GatewayPersistence.URL) && !properties.containsKey(GatewayPersistence.CLIENT)) {
			return null;
		}
		return GatewayPersistence.create(properties, load(unit.classes(), loader));
	}

	@Override
	public EntityManagerFactory createContainerEntityManagerFactory(PersistenceUnitInfo info, @SuppressWarnings("rawtypes") Map map) {
		Map<String, Object> properties = new LinkedHashMap<>();
		info.getProperties().forEach((key, value) -> properties.put(key.toString(), value));
		putAll(properties, map);
		ClassLoader loader = info.getClassLoader() != null ? info.getClassLoader() : Thread.currentThread().getContextClassLoader();
		return GatewayPersistence.create(properties, load(info.getManagedClassNames(), loader));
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

	private static void putAll(Map<String, Object> properties, Map<?, ?> map) {
		if (map == null) return;
		map.forEach((key, value) -> properties.put(String.valueOf(key), value));
	}

	private static List<Class<?>> load(List<String> names, ClassLoader loader) {
		List<Class<?>> classes = new ArrayList<>();
		for (String name : names) {
			try {
				classes.add(Class.forName(name, true, loader));
			} catch (ClassNotFoundException e) {
				throw new PersistenceException("the class " + name + " of the persistence unit is not there", e);
			}
		}
		return classes;
	}
}
