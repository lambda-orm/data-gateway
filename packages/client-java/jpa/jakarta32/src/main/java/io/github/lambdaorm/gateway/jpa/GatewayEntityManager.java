package io.github.lambdaorm.gateway.jpa;


import io.github.lambdaorm.gateway.GatewayClient;
import io.github.lambdaorm.gateway.jpa.adapter.GatewayQuery;
import io.github.lambdaorm.gateway.jpa.adapter.GraphNode;
import io.github.lambdaorm.gateway.jpa.adapter.NamedQueryRegistry;
import io.github.lambdaorm.gateway.jpa.adapter.Unsupported;
import io.github.lambdaorm.gateway.jpa.adapter.criteria.QueryNode;
import io.github.lambdaorm.gateway.jpa.adapter.criteria.WriteNode;
import io.github.lambdaorm.gateway.jpa.core.application.Session;
import io.github.lambdaorm.gateway.jpa.core.domain.Reference;
import jakarta.persistence.CacheRetrieveMode;
import jakarta.persistence.CacheStoreMode;
import jakarta.persistence.ConnectionConsumer;
import jakarta.persistence.ConnectionFunction;
import jakarta.persistence.EntityGraph;
import jakarta.persistence.EntityManager;
import jakarta.persistence.EntityManagerFactory;
import jakarta.persistence.EntityNotFoundException;
import jakarta.persistence.EntityTransaction;
import jakarta.persistence.FindOption;
import jakarta.persistence.FlushModeType;
import jakarta.persistence.LockOption;
import jakarta.persistence.LockModeType;
import jakarta.persistence.PersistenceException;
import jakarta.persistence.Query;
import jakarta.persistence.RefreshOption;
import jakarta.persistence.StoredProcedureQuery;
import jakarta.persistence.TransactionRequiredException;
import jakarta.persistence.TypedQuery;
import jakarta.persistence.TypedQueryReference;
import jakarta.persistence.criteria.CriteriaBuilder;
import jakarta.persistence.criteria.CriteriaDelete;
import jakarta.persistence.criteria.CriteriaQuery;
import jakarta.persistence.criteria.CriteriaSelect;
import jakarta.persistence.criteria.CriteriaUpdate;
import jakarta.persistence.metamodel.Metamodel;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * The EntityManager of the gateway for Jakarta Persistence 3.2: the adapter of a {@link Session} of the core. Each read is
 * a query of λORM; the writes of a transaction go at its commit in <b>one script of λORM</b>, which the gateway runs in
 * one transaction of the source.
 *
 * <p>What is different from a provider on JDBC: {@link #flush()} checks the unit of work but writes nothing (the
 * writes go at the commit, a rollback leaves nothing written); the queries read what is committed; a relation LAZY that
 * was not read stays as it was; JPQL, Criteria and locks are not there yet: {@link #query} runs a query of λORM.
 */
public final class GatewayEntityManager implements EntityManager {
	private final GatewayEntityManagerFactory factory;
	private final Session session;
	private final GatewayTransaction transaction;
	private final Map<String, Object> properties;
	private FlushModeType flushMode = FlushModeType.AUTO;
	private CacheRetrieveMode cacheRetrieveMode = CacheRetrieveMode.USE;
	private CacheStoreMode cacheStoreMode = CacheStoreMode.USE;

	GatewayEntityManager(GatewayEntityManagerFactory factory, Session session, Map<String, Object> properties) {
		this.factory = factory;
		this.session = session;
		this.transaction = new GatewayTransaction(session);
		this.properties = new HashMap<>(factory.getProperties());
		this.properties.putAll(properties);
	}

	/** An operation of the session: its errors as exceptions of Jakarta Persistence, which mark the transaction (§3.1.1) */
	private <T> T call(java.util.function.Supplier<T> operation) {
		return io.github.lambdaorm.gateway.jpa.adapter.JakartaErrors.call(session, false, operation);
	}

	private void run(Runnable operation) {
		io.github.lambdaorm.gateway.jpa.adapter.JakartaErrors.run(session, false, operation);
	}

	/** @return the session of the core it adapts */
	public Session session() {
		return session;
	}

	/** @return the connection to the gateway */
	public GatewayClient client() {
		return factory.client();
	}

	/**
	 * The entities of a query of λORM, managed: {@code em.query(Country.class, "Countries.filter(p => p.region ==
	 * region).include(p => p.states)", Map.of("region", "Europe"))}.
	 *
	 * @param <T> the class of the entity
	 * @param type the entity class of the entity the query reads
	 * @param query the query of λORM
	 * @param data its variables, or null
	 * @return the entities
	 */
	public <T> List<T> query(Class<T> type, String query, Map<String, ?> data) {
		return call(() -> session.query(type, query, data));
	}

	@Override
	public <T> T find(Class<T> entityClass, Object primaryKey) {
		return call(() -> session.find(entityClass, primaryKey));
	}

	@Override
	public <T> T find(Class<T> entityClass, Object primaryKey, Map<String, Object> properties) {
		Set<io.github.lambdaorm.gateway.jpa.core.domain.Relation> fetch = GraphNode.fetch(session.factory().entityModel(), properties);
		return call(() -> session.find(entityClass, primaryKey, fetch));
	}

	@Override
	public <T> T find(Class<T> entityClass, Object primaryKey, LockModeType lockMode) {
		pessimistic(entityClass, lockMode);
		T found = find(entityClass, primaryKey);
		optimistic(found, lockMode);
		return found;
	}

	@Override
	public <T> T find(Class<T> entityClass, Object primaryKey, LockModeType lockMode, Map<String, Object> properties) {
		pessimistic(entityClass, lockMode);
		T found = find(entityClass, primaryKey);
		optimistic(found, lockMode);
		return found;
	}

	/** The options of a find: a lock other than NONE is not there; the cache and the timeout don't apply */
	@Override
	public <T> T find(Class<T> entityClass, Object primaryKey, FindOption... options) {
		LockModeType lock = null;
		for (FindOption option : options) {
			if (option instanceof LockModeType lockMode) {
				if (!Unsupported.isPessimistic(lockMode)) Unsupported.lock(lockMode);
				lock = lockMode;
			}
		}
		T found = find(entityClass, primaryKey);
		optimistic(found, lock);
		return found;
	}

	@Override
	public <T> T find(EntityGraph<T> entityGraph, Object primaryKey, FindOption... options) {
		if (!(entityGraph instanceof GraphNode<T> g)) throw new IllegalArgumentException("an entity graph of another provider");
		return find(g.getClassType(), primaryKey, Map.<String, Object>of("jakarta.persistence.fetchgraph", g));
	}

	@Override
	public <T> T getReference(T entity) {
		@SuppressWarnings("unchecked")
		Class<T> type = (Class<T>) (Reference.unread(entity) ? entity.getClass().getSuperclass() : entity.getClass());
		return getReference(type, call(() -> session.idOf(entity)));
	}

	@Override
	public <T> T getReference(Class<T> entityClass, Object primaryKey) {
		T entity = call(() -> session.reference(entityClass, primaryKey));
		if (entity == null) throw new EntityNotFoundException(entityClass.getSimpleName() + " " + primaryKey + " is not there");
		return entity;
	}

	@Override
	public void refresh(Object entity) {
		run(() -> session.refresh(entity));
	}

	@Override
	public void refresh(Object entity, Map<String, Object> properties) {
		refresh(entity);
	}

	@Override
	public void refresh(Object entity, LockModeType lockMode) {
		pessimistic(entity == null ? null : entity.getClass(), lockMode);
		refresh(entity);
		optimistic(entity, lockMode);
	}

	@Override
	public void refresh(Object entity, LockModeType lockMode, Map<String, Object> properties) {
		pessimistic(entity == null ? null : entity.getClass(), lockMode);
		refresh(entity);
		optimistic(entity, lockMode);
	}

	@Override
	public void refresh(Object entity, RefreshOption... options) {
		LockModeType lock = null;
		for (RefreshOption option : options) {
			if (option instanceof LockModeType lockMode) {
				if (!Unsupported.isPessimistic(lockMode)) Unsupported.lock(lockMode);
				lock = lockMode;
			}
		}
		refresh(entity);
		optimistic(entity, lock);
	}

	@Override
	public void persist(Object entity) {
		run(() -> session.persist(entity));
	}

	@Override
	public <T> T merge(T entity) {
		return call(() -> session.merge(entity));
	}

	@Override
	public void remove(Object entity) {
		run(() -> session.remove(entity));
	}

	@Override
	public boolean contains(Object entity) {
		return call(() -> session.contains(entity));
	}

	@Override
	public void detach(Object entity) {
		run(() -> session.detach(entity));
	}

	@Override
	public void clear() {
		run(session::clear);
	}

	/** Checks the unit of work without writing: the writes go at the commit, in one script */
	@Override
	public void flush() {
		run(session::flush);
	}

	@Override
	public EntityTransaction getTransaction() {
		return transaction;
	}

	@Override
	public void joinTransaction() {
		check();
		throw new TransactionRequiredException("the gateway has no JTA: use getTransaction()");
	}

	@Override
	public boolean isJoinedToTransaction() {
		check();
		return session.active();
	}

	@Override
	public void setFlushMode(FlushModeType flushMode) {
		check();
		this.flushMode = flushMode;
	}

	@Override
	public FlushModeType getFlushMode() {
		check();
		return flushMode;
	}

	@Override
	public void lock(Object entity, LockModeType lockMode) {
		contains(entity);
		pessimistic(entity.getClass(), lockMode);
		optimistic(entity, lockMode);
	}

	/**
	 * A lock mode that is there: a pessimistic one on an entity whose source has no locks of rows fails with the reason
	 * (G5); the other pessimistic ones need the interactive transactions of the gateway.
	 */
	private void pessimistic(Class<?> type, LockModeType lockMode) {
		if (lockMode != null && lockMode.name().startsWith("PESSIMISTIC")) {
			String reason = session.lockless(type);
			if (reason != null) throw new UnsupportedOperationException(reason);
			if (!session.active()) throw new jakarta.persistence.TransactionRequiredException("a pessimistic lock needs a transaction");
			return;
		}
		Unsupported.lock(lockMode);
	}

	/** @return ms of jakarta.persistence.lock.timeout of the EntityManager, or null */
	private Integer lockTimeout() {
		Object t = getProperties().get("jakarta.persistence.lock.timeout");
		if (t == null) return null;
		try {
			return Integer.valueOf(t.toString().trim());
		} catch (NumberFormatException e) {
			return null;
		}
	}

	/** An optimistic lock on an entity (null: none): its version checked, or increased, at the commit */
	private void optimistic(Object entity, LockModeType lockMode) {
		if (Unsupported.isPessimistic(lockMode)) {
			// its row locked in the interactive transaction of the gateway (P6)
			if (entity != null) {
				run(() -> session.lockPessimistic(entity, lockMode != LockModeType.PESSIMISTIC_READ, lockMode == LockModeType.PESSIMISTIC_FORCE_INCREMENT,
					lockTimeout()));
			}
			return;
		}
		Boolean increment = Unsupported.lock(lockMode);
		if (entity != null && increment != null) run(() -> session.lock(entity, increment));
	}

	@Override
	public void lock(Object entity, LockModeType lockMode, Map<String, Object> properties) {
		lock(entity, lockMode);
	}

	@Override
	public void lock(Object entity, LockModeType lockMode, LockOption... options) {
		lock(entity, lockMode);
	}

	@Override
	public LockModeType getLockMode(Object entity) {
		contains(entity);
		return switch (call(() -> session.lockOf(entity))) {
			case 1 -> LockModeType.OPTIMISTIC;
			case 2 -> LockModeType.OPTIMISTIC_FORCE_INCREMENT;
			default -> LockModeType.NONE;
		};
	}

	@Override
	public void setProperty(String propertyName, Object value) {
		check();
		properties.put(propertyName, value);
		session.scope(factory.unit().scope(properties));
	}

	@Override
	public Map<String, Object> getProperties() {
		return properties;
	}

	/** Kept: there is no second level cache */
	@Override
	public void setCacheRetrieveMode(CacheRetrieveMode cacheRetrieveMode) {
		this.cacheRetrieveMode = cacheRetrieveMode;
	}

	/** Kept: there is no second level cache */
	@Override
	public void setCacheStoreMode(CacheStoreMode cacheStoreMode) {
		this.cacheStoreMode = cacheStoreMode;
	}

	@Override
	public CacheRetrieveMode getCacheRetrieveMode() {
		return cacheRetrieveMode;
	}

	@Override
	public CacheStoreMode getCacheStoreMode() {
		return cacheStoreMode;
	}

	/**
	 * The connection of this EntityManager is the one to the gateway: C is {@link GatewayClient}.
	 *
	 * @param <C> GatewayClient
	 * @param action what to do with it
	 */
	@Override
	@SuppressWarnings("unchecked")
	public <C> void runWithConnection(ConnectionConsumer<C> action) {
		try {
			action.accept((C) client());
		} catch (RuntimeException e) {
			throw e;
		} catch (Exception e) {
			throw new PersistenceException(e.getMessage(), e);
		}
	}

	/**
	 * The connection of this EntityManager is the one to the gateway: C is {@link GatewayClient}.
	 *
	 * @param <C> GatewayClient
	 * @param <T> what the function gives
	 * @param function what to do with it
	 * @return what the function gives
	 */
	@Override
	@SuppressWarnings("unchecked")
	public <C, T> T callWithConnection(ConnectionFunction<C, T> function) {
		try {
			return function.apply((C) client());
		} catch (RuntimeException e) {
			throw e;
		} catch (Exception e) {
			throw new PersistenceException(e.getMessage(), e);
		}
	}

	@Override
	public Query createQuery(String qlString) {
		return call(() -> {
			check();
			return new GatewayQuery32<Object>(session, qlString, null);
		});
	}

	@Override
	public <T> TypedQuery<T> createQuery(CriteriaQuery<T> criteriaQuery) {
		return call(() -> {
			check();
			QueryNode.Written written = node(criteriaQuery).jpql();
			return values(new GatewayQuery32<>(session, written.text(), criteriaQuery.getResultType()), written);
		});
	}

	@Override
	public Query createQuery(CriteriaUpdate<?> updateQuery) {
		return call(() -> {
			check();
			QueryNode.Written written = ((WriteNode<?>) updateQuery).jpql();
			return values(new GatewayQuery32<Object>(session, written.text(), null), written);
		});
	}

	@Override
	public Query createQuery(CriteriaDelete<?> deleteQuery) {
		return call(() -> {
			check();
			QueryNode.Written written = ((WriteNode<?>) deleteQuery).jpql();
			return values(new GatewayQuery32<Object>(session, written.text(), null), written);
		});
	}

	@Override
	public <T> TypedQuery<T> createQuery(String qlString, Class<T> resultClass) {
		return call(() -> {
			check();
			return new GatewayQuery32<>(session, qlString, resultClass);
		});
	}

	@Override
	public <T> TypedQuery<T> createQuery(CriteriaSelect<T> selectQuery) {
		return call(() -> {
			if (selectQuery instanceof CriteriaQuery<T> q) return createQuery(q);
			throw new UnsupportedOperationException("a set operation of Criteria: λORM has none (L2 of the analysis)");
		});
	}

	@Override
	public <T> TypedQuery<T> createQuery(TypedQueryReference<T> reference) {
		return call(() -> {
			@SuppressWarnings("unchecked")
			Class<T> type = (Class<T>) reference.getResultType();
			return createNamedQuery(reference.getName(), type);
		});
	}

	@Override
	public Query createNamedQuery(String name) {
		return call(() -> {
			check();
			NamedQueryRegistry.Named named = factory.unit().named().get(name);
			return NamedQueryRegistry.apply(new GatewayQuery32<Object>(session, named.query(), null), named);
		});
	}

	@Override
	public <T> TypedQuery<T> createNamedQuery(String name, Class<T> resultClass) {
		return call(() -> {
			check();
			NamedQueryRegistry.Named named = factory.unit().named().get(name);
			return NamedQueryRegistry.apply(new GatewayQuery32<>(session, named.query(), resultClass), named);
		});
	}

	@Override
	public Query createNativeQuery(String sqlString) {
		return call(() -> {
			check();
			return new GatewayQuery32<Object>(session, sqlString, null, true);
		});
	}

	@Override
	public <T> Query createNativeQuery(String sqlString, Class<T> resultClass) {
		return call(() -> {
			check();
			@SuppressWarnings("unchecked")
			Class<Object> type = (Class<Object>) resultClass;
			return new GatewayQuery32<>(session, sqlString, type, true);
		});
	}

	@Override
	public Query createNativeQuery(String sqlString, String resultSetMapping) {
		return call(() -> {
			check();
			throw new UnsupportedOperationException("@SqlResultSetMapping is not supported: a native query (of λORM) gives entities (resultClass), a Tuple, a Map, values");
		});
	}

	@Override
	public StoredProcedureQuery createNamedStoredProcedureQuery(String name) {
		return call(() -> {
			check();
			NamedQueryRegistry.NamedProcedure named = factory.unit().named().procedure(name);
			if (named == null) throw new IllegalArgumentException("no @NamedStoredProcedureQuery " + name);
			return io.github.lambdaorm.gateway.jpa.adapter.GatewayStoredProcedureQuery.apply(new GatewayStoredProcedureQuery32(session, named.procedure(), named.resultClass()), named);
		});
	}

	@Override
	public StoredProcedureQuery createStoredProcedureQuery(String procedureName) {
		return call(() -> {
			check();
			// the name of the procedure in the domain of λORM (domain.procedures)
			return new GatewayStoredProcedureQuery32(session, procedureName, null);
		});
	}

	@Override
	public StoredProcedureQuery createStoredProcedureQuery(String procedureName, Class<?>... resultClasses) {
		return call(() -> {
			check();
			// one result set: the entities of the first class
			return new GatewayStoredProcedureQuery32(session, procedureName, resultClasses.length == 0 ? null : resultClasses[0]);
		});
	}

	@Override
	public StoredProcedureQuery createStoredProcedureQuery(String procedureName, String... resultSetMappings) {
		return call(() -> {
			check();
			throw Unsupported.procedures();
		});
	}

	@Override
	public <T> T unwrap(Class<T> cls) {
		if (cls.isInstance(this)) return cls.cast(this);
		if (cls.isInstance(session)) return cls.cast(session);
		if (cls.isInstance(client())) return cls.cast(client());
		throw new PersistenceException("the EntityManager is not a " + cls.getName());
	}

	@Override
	public Object getDelegate() {
		check();
		return session;
	}

	@Override
	public void close() {
		run(session::close);
	}

	private static QueryNode<?> node(CriteriaQuery<?> query) {
		if (query instanceof QueryNode<?> q) return q;
		throw new IllegalArgumentException("a query of Criteria of another provider: " + query);
	}

	/** A query of Criteria with the values it has as parameters */
	private static <X> TypedQuery<X> values(GatewayQuery<X> query, QueryNode.Written written) {
		written.values().forEach(query::literal);
		return query;
	}

	/** An operation of an EntityManager closed: IllegalStateException */
	private void check() {
		if (!session.isOpen()) {
			// with a transaction active (close waits for it), the exception marks it for rollback (§3.1.1)
			throw io.github.lambdaorm.gateway.jpa.adapter.JakartaErrors.marked(session, false, new IllegalStateException("the EntityManager is closed"));
		}
	}

	@Override
	public boolean isOpen() {
		return session.isOpen();
	}

	@Override
	public EntityManagerFactory getEntityManagerFactory() {
		check();
		return factory;
	}

	@Override
	public CriteriaBuilder getCriteriaBuilder() {
		check();
		return factory.getCriteriaBuilder();
	}

	@Override
	public Metamodel getMetamodel() {
		check();
		return factory.getMetamodel();
	}

	@Override
	public <T> EntityGraph<T> createEntityGraph(Class<T> rootType) {
		check();
		return new GraphNode<>(null, rootType);
	}

	@Override
	public EntityGraph<?> createEntityGraph(String graphName) {
		check();
		GraphNode<?> g = factory.unit().named().graph(graphName);
		return g == null ? null : g.copy();
	}

	@Override
	public EntityGraph<?> getEntityGraph(String graphName) {
		check();
		GraphNode<?> g = factory.unit().named().graph(graphName);
		if (g == null) throw new IllegalArgumentException("the persistence unit has no entity graph " + graphName);
		return g;
	}

	@Override
	public <T> List<EntityGraph<? super T>> getEntityGraphs(Class<T> entityClass) {
		check();
		factory.getMetamodel().entity(entityClass);
		List<EntityGraph<? super T>> list = new java.util.ArrayList<>();
		for (GraphNode<?> g : factory.unit().named().graphs(entityClass)) {
			@SuppressWarnings("unchecked")
			EntityGraph<? super T> e = (EntityGraph<? super T>) g;
			list.add(e);
		}
		return list;
	}
}
