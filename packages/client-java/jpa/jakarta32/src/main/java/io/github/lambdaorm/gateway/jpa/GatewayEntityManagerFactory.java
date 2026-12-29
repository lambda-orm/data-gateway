package io.github.lambdaorm.gateway.jpa;

import static io.github.lambdaorm.gateway.jpa.adapter.JakartaErrors.call;
import static io.github.lambdaorm.gateway.jpa.adapter.JakartaErrors.run;

import io.github.lambdaorm.gateway.GatewayClient;
import io.github.lambdaorm.gateway.jpa.adapter.Bootstrap;
import io.github.lambdaorm.gateway.jpa.adapter.GatewayMetamodel;
import io.github.lambdaorm.gateway.jpa.adapter.GatewayQuery;
import io.github.lambdaorm.gateway.jpa.adapter.GraphNode;
import io.github.lambdaorm.gateway.jpa.adapter.NamedQueryRegistry;
import io.github.lambdaorm.gateway.jpa.adapter.Unsupported;
import io.github.lambdaorm.gateway.jpa.core.application.SessionFactory;
import jakarta.persistence.Cache;
import jakarta.persistence.EntityGraph;
import jakarta.persistence.EntityManager;
import jakarta.persistence.EntityManagerFactory;
import jakarta.persistence.EntityTransaction;
import jakarta.persistence.PersistenceException;
import jakarta.persistence.PersistenceUnitTransactionType;
import jakarta.persistence.PersistenceUnitUtil;
import jakarta.persistence.LockModeType;
import jakarta.persistence.Query;
import jakarta.persistence.SchemaManager;
import jakarta.persistence.SynchronizationType;
import jakarta.persistence.TypedQueryReference;
import jakarta.persistence.criteria.CriteriaBuilder;
import jakarta.persistence.metamodel.Attribute;
import jakarta.persistence.metamodel.Metamodel;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.function.Consumer;
import java.util.function.Function;

/**
 * The EntityManagerFactory of the gateway for Jakarta Persistence 3.2: the adapter of a {@link SessionFactory} of the
 * core, on a connection to the gateway.
 */
public final class GatewayEntityManagerFactory implements EntityManagerFactory {
	private final String name;
	private final Bootstrap.Unit unit;
	private final GatewayMetamodel metamodel;
	private final CriteriaBuilder builder;

	GatewayEntityManagerFactory(String name, Bootstrap.Unit unit) {
		this.name = name;
		this.unit = unit;
		this.metamodel = unit.metamodel(GatewayMetamodel32::new);
		this.builder = new Builder32(metamodel);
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
	public EntityManager createEntityManager(Map<?, ?> map) {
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
	public EntityManager createEntityManager(SynchronizationType synchronizationType, Map<?, ?> map) {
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
	public String getName() {
		return name;
	}

	@Override
	public PersistenceUnitTransactionType getTransactionType() {
		return PersistenceUnitTransactionType.RESOURCE_LOCAL;
	}

	/** The schema of the sources is the one of the lambdaORM.yaml of the gateway: dgw push, drop and fetch */
	@Override
	public SchemaManager getSchemaManager() {
		throw new UnsupportedOperationException("the schema is the one of the lambdaORM.yaml of the gateway: dgw push, dgw drop, dgw fetch");
	}

	@Override
	public <R> Map<String, TypedQueryReference<R>> getNamedQueries(Class<R> resultType) {
		Map<String, TypedQueryReference<R>> refs = new java.util.LinkedHashMap<>();
		for (NamedQueryRegistry.Named n : unit.named().all()) {
			Class<?> type = n.resultClass() != null ? n.resultClass() : Object.class;
			if (!resultType.isAssignableFrom(type) && resultType != Object.class) continue;
			refs.put(n.name(), new Reference<>(n.name(), resultType, n.hints()));
		}
		return refs;
	}

	/** A reference of a named query (3.2) */
	private record Reference<R>(String name, Class<R> type, Map<String, Object> hints) implements TypedQueryReference<R> {
		@Override
		public String getName() {
			return name;
		}

		@Override
		public Class<? extends R> getResultType() {
			return type;
		}

		@Override
		public Map<String, Object> getHints() {
			return hints;
		}
	}

	@Override
	public <E> Map<String, EntityGraph<? extends E>> getNamedEntityGraphs(Class<E> entityType) {
		Map<String, EntityGraph<? extends E>> map = new java.util.LinkedHashMap<>();
		for (GraphNode<?> g : unit.named().allGraphs()) {
			if (!entityType.isAssignableFrom(g.getClassType())) continue;
			@SuppressWarnings("unchecked")
			EntityGraph<? extends E> e = (EntityGraph<? extends E>) g;
			map.put(g.getName(), e);
		}
		return map;
	}

	@Override
	public void runInTransaction(Consumer<EntityManager> work) {
		callInTransaction(em -> {
			work.accept(em);
			return null;
		});
	}

	/** A new EntityManager in a transaction: committed when the function ends, rolled back when it throws; then closed */
	@Override
	public <R> R callInTransaction(Function<EntityManager, R> work) {
		EntityManager em = createEntityManager();
		try {
			EntityTransaction transaction = em.getTransaction();
			transaction.begin();
			try {
				R result = work.apply(em);
				transaction.commit();
				return result;
			} catch (RuntimeException e) {
				if (transaction.isActive()) transaction.rollback();
				throw e;
			}
		} finally {
			if (em.isOpen()) em.close();
		}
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
			public <E> boolean isLoaded(E entity, Attribute<? super E, ?> attribute) {
				return isLoaded(entity, attribute.getName());
			}

			/** Only one of getReference waits */
			@Override
			public void load(Object entity) {
				run(() -> io.github.lambdaorm.gateway.jpa.core.domain.Reference.read(entity));
			}

			@Override
			public void load(Object entity, String attributeName) {
				if (!isLoaded(entity, attributeName)) run(() -> unit.sessions().load(entity, attributeName));
			}

			@Override
			public <E> void load(E entity, Attribute<? super E, ?> attribute) {
				load(entity, attribute.getName());
			}

			@Override
			public boolean isInstance(Object entity, Class<?> entityClass) {
				return entityClass.isInstance(entity);
			}

			@Override
			public <T> Class<? extends T> getClass(T entity) {
				@SuppressWarnings("unchecked")
				Class<? extends T> type = (Class<? extends T>) call(() -> unit.sessions().entityModel().require(entity.getClass()).type());
				return type;
			}

			@Override
			public Object getVersion(Object entity) {
				return call(() -> {
					io.github.lambdaorm.gateway.jpa.core.domain.Reference.read(entity);
					io.github.lambdaorm.gateway.jpa.core.domain.Attribute v = unit.sessions().entityModel().require(entity.getClass()).version();
					return v == null ? null : v.get(entity);
				});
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
