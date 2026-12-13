package io.github.lambdaorm.gateway.jpa;

import static io.github.lambdaorm.gateway.jpa.adapter.JakartaErrors.call;

import io.github.lambdaorm.gateway.GatewayClient;
import io.github.lambdaorm.gateway.jpa.adapter.Bootstrap;
import io.github.lambdaorm.gateway.jpa.adapter.GatewayMetamodel;
import io.github.lambdaorm.gateway.jpa.adapter.criteria.Builder;
import io.github.lambdaorm.gateway.jpa.adapter.GatewayQuery;
import io.github.lambdaorm.gateway.jpa.adapter.GraphNode;
import io.github.lambdaorm.gateway.jpa.adapter.NamedQueryRegistry;
import io.github.lambdaorm.gateway.jpa.adapter.Unsupported;
import io.github.lambdaorm.gateway.jpa.core.application.SessionFactory;
import jakarta.persistence.Cache;
import jakarta.persistence.EntityGraph;
import jakarta.persistence.EntityManager;
import jakarta.persistence.EntityManagerFactory;
import jakarta.persistence.PersistenceException;
import jakarta.persistence.PersistenceUnitUtil;
import jakarta.persistence.LockModeType;
import jakarta.persistence.Query;
import jakarta.persistence.SynchronizationType;
import jakarta.persistence.criteria.CriteriaBuilder;
import jakarta.persistence.metamodel.Metamodel;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * The EntityManagerFactory of the gateway for Jakarta Persistence 3.1: the adapter of a {@link SessionFactory} of the
 * core, on a connection to the gateway.
 */
public final class GatewayEntityManagerFactory implements EntityManagerFactory {
	private final Bootstrap.Unit unit;
	private final GatewayMetamodel metamodel;
	private final CriteriaBuilder builder;

	GatewayEntityManagerFactory(Bootstrap.Unit unit) {
		this.unit = unit;
		this.metamodel = unit.metamodel(GatewayMetamodel::new);
		this.builder = new Builder(metamodel);
	}

	Bootstrap.Unit unit() {
		return unit;
	}

	/** @return the connection to the gateway */
	public GatewayClient client() {
		return unit.client();
	}

	/** @return the factory of sessions of the core it adapts */
	public SessionFactory sessions() {
		return unit.sessions();
	}

	private void check() {
		if (!isOpen()) throw new IllegalStateException("the EntityManagerFactory is closed");
	}

	@Override
	public EntityManager createEntityManager() {
		return createEntityManager(Map.of());
	}

	@Override
	public EntityManager createEntityManager(@SuppressWarnings("rawtypes") Map map) {
		check();
		Map<String, Object> properties = new LinkedHashMap<>();
		Bootstrap.putAll(properties, map);
		return call(() -> new GatewayEntityManager(this, unit.sessions().open(unit.scope(properties)), properties));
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
		check();
		return builder;
	}

	@Override
	public Metamodel getMetamodel() {
		check();
		return metamodel;
	}

	@Override
	public boolean isOpen() {
		return unit.sessions().isOpen();
	}

	@Override
	public void close() {
		check();
		unit.close();
	}

	@Override
	public Map<String, Object> getProperties() {
		check();
		return Collections.unmodifiableMap(unit.properties());
	}

	@Override
	public Cache getCache() {
		check();
		return new NoCache();
	}

	@Override
	public PersistenceUnitUtil getPersistenceUnitUtil() {
		check();
		return new PersistenceUnitUtil() {
			@Override
			public boolean isLoaded(Object entity, String attributeName) {
				return unit.sessions().isLoaded(entity, attributeName);
			}

			@Override
			public boolean isLoaded(Object entity) {
				return unit.sessions().isLoaded(entity, null);
			}

			@Override
			public Object getIdentifier(Object entity) {
				return call(() -> unit.sessions().entityModel().require(entity.getClass()).idOf(entity));
			}
		};
	}

	@Override
	public void addNamedQuery(String name, Query query) {
		check();
		GatewayQuery<?> q = query.unwrap(GatewayQuery.class);
		LockModeType lock = null;
		try {
			lock = q.getLockMode() == LockModeType.NONE ? null : q.getLockMode();
		} catch (IllegalStateException e) {
			// a query of values: no lock mode
		}
		unit.named().add(new NamedQueryRegistry.Named(name, q.text(), Map.copyOf(q.getHints()), lock, null,
			java.util.Collections.unmodifiableMap(q.literals())));
	}

	@Override
	public <T> T unwrap(Class<T> cls) {
		if (cls.isInstance(this)) return cls.cast(this);
		if (cls.isInstance(unit.sessions())) return cls.cast(unit.sessions());
		if (cls.isInstance(unit.client())) return cls.cast(unit.client());
		throw new PersistenceException("the EntityManagerFactory is not a " + cls.getName());
	}

	@Override
	public <T> void addNamedEntityGraph(String graphName, EntityGraph<T> entityGraph) {
		check();
		if (!(entityGraph instanceof GraphNode<?> g)) throw new IllegalArgumentException("an entity graph of another provider");
		unit.named().addGraph(graphName, g);
	}

	/** There is no second level cache */
	static final class NoCache implements Cache {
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
	}
}
