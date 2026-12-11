package io.github.lambdaorm.gateway.jpa;

import io.github.lambdaorm.gateway.GatewayClient;
import jakarta.persistence.Cache;
import jakarta.persistence.EntityGraph;
import jakarta.persistence.EntityManager;
import jakarta.persistence.EntityManagerFactory;
import jakarta.persistence.PersistenceException;
import jakarta.persistence.PersistenceUnitUtil;
import jakarta.persistence.Query;
import jakarta.persistence.SynchronizationType;
import jakarta.persistence.criteria.CriteriaBuilder;
import jakarta.persistence.metamodel.Metamodel;
import java.util.Collections;
import java.util.Map;
import java.util.Set;
import java.util.WeakHashMap;

/**
 * The EntityManagerFactory of the gateway: a connection to it ({@link GatewayClient}) and the entity classes, checked
 * against its domain when it is created.
 */
public final class GatewayEntityManagerFactory implements EntityManagerFactory {
	private final GatewayClient client;
	private final boolean ownsClient;
	private final Model model;
	private final Map<String, Object> properties;
	private final Set<GatewayEntityManager> managers = Collections.newSetFromMap(new WeakHashMap<>());
	private boolean open = true;

	GatewayEntityManagerFactory(GatewayClient client, boolean ownsClient, Model model, Map<String, Object> properties) {
		this.client = client;
		this.ownsClient = ownsClient;
		this.model = model;
		this.properties = Collections.unmodifiableMap(properties);
	}

	Model model() {
		return model;
	}

	/** @return the connection to the gateway */
	public GatewayClient client() {
		return client;
	}

	private void check() {
		if (!open) throw new IllegalStateException("the EntityManagerFactory is closed");
	}

	@Override
	public EntityManager createEntityManager() {
		return createEntityManager(Map.of());
	}

	@Override
	public EntityManager createEntityManager(@SuppressWarnings("rawtypes") Map map) {
		check();
		Map<String, Object> extra = new java.util.HashMap<>();
		if (map != null) {
			for (Object e : map.entrySet()) {
				Map.Entry<?, ?> entry = (Map.Entry<?, ?>) e;
				extra.put(String.valueOf(entry.getKey()), entry.getValue());
			}
		}
		GatewayEntityManager em = new GatewayEntityManager(this, extra);
		synchronized (managers) {
			managers.add(em);
		}
		return em;
	}

	@Override
	public EntityManager createEntityManager(SynchronizationType synchronizationType) {
		throw new IllegalStateException("the gateway has no JTA: createEntityManager()");
	}

	@Override
	public EntityManager createEntityManager(SynchronizationType synchronizationType, @SuppressWarnings("rawtypes") Map map) {
		throw new IllegalStateException("the gateway has no JTA: createEntityManager()");
	}

	@Override
	public CriteriaBuilder getCriteriaBuilder() {
		throw new UnsupportedOperationException("the Criteria API is not there yet");
	}

	@Override
	public Metamodel getMetamodel() {
		throw new UnsupportedOperationException("the Metamodel is not there yet");
	}

	@Override
	public boolean isOpen() {
		return open;
	}

	@Override
	public void close() {
		check();
		open = false;
		if (ownsClient) client.close();
	}

	@Override
	public Map<String, Object> getProperties() {
		return properties;
	}

	@Override
	public Cache getCache() {
		return new Cache() {
			@Override
			public boolean contains(@SuppressWarnings("rawtypes") Class cls, Object primaryKey) {
				return false;
			}

			@Override
			public void evict(@SuppressWarnings("rawtypes") Class cls, Object primaryKey) {
			}

			@Override
			public void evict(@SuppressWarnings("rawtypes") Class cls) {
			}

			@Override
			public void evictAll() {
			}

			@Override
			public <T> T unwrap(Class<T> cls) {
				throw new PersistenceException("there is no second level cache");
			}
		};
	}

	@Override
	public PersistenceUnitUtil getPersistenceUnitUtil() {
		return new PersistenceUnitUtil() {
			@Override
			public boolean isLoaded(Object entity, String attributeName) {
				synchronized (managers) {
					for (GatewayEntityManager em : managers) {
						if (em.isOpen() && em.manages(entity)) return em.isLoaded(entity, attributeName);
					}
				}
				return false;
			}

			@Override
			public boolean isLoaded(Object entity) {
				return isLoaded(entity, null);
			}

			@Override
			public Object getIdentifier(Object entity) {
				return model.require(entity.getClass()).idOf(entity);
			}
		};
	}

	@Override
	public void addNamedQuery(String name, Query query) {
		throw new UnsupportedOperationException("named queries are not there yet");
	}

	@Override
	public <T> T unwrap(Class<T> cls) {
		if (cls.isInstance(this)) return cls.cast(this);
		if (cls.isInstance(client)) return cls.cast(client);
		throw new PersistenceException("the EntityManagerFactory is not a " + cls.getName());
	}

	@Override
	public <T> void addNamedEntityGraph(String graphName, EntityGraph<T> entityGraph) {
		throw new UnsupportedOperationException("EntityGraph is not there yet");
	}
}
