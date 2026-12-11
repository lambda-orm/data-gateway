package io.github.lambdaorm.gateway.jpa;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import io.github.lambdaorm.gateway.GatewayClient;
import io.github.lambdaorm.gateway.GatewayException;
import io.github.lambdaorm.gateway.QueryOptions;
import io.github.lambdaorm.gateway.ScriptOptions;
import io.github.lambdaorm.gateway.jpa.PersistenceContext.Managed;
import io.github.lambdaorm.gateway.jpa.PersistenceContext.State;
import jakarta.persistence.CascadeType;
import jakarta.persistence.EntityExistsException;
import jakarta.persistence.EntityGraph;
import jakarta.persistence.EntityManager;
import jakarta.persistence.EntityManagerFactory;
import jakarta.persistence.EntityNotFoundException;
import jakarta.persistence.EntityTransaction;
import jakarta.persistence.FlushModeType;
import jakarta.persistence.LockModeType;
import jakarta.persistence.PersistenceException;
import jakarta.persistence.Query;
import jakarta.persistence.StoredProcedureQuery;
import jakarta.persistence.TransactionRequiredException;
import jakarta.persistence.TypedQuery;
import jakarta.persistence.criteria.CriteriaBuilder;
import jakarta.persistence.criteria.CriteriaDelete;
import jakarta.persistence.criteria.CriteriaQuery;
import jakarta.persistence.criteria.CriteriaUpdate;
import jakarta.persistence.metamodel.Metamodel;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.IdentityHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * The EntityManager of the gateway: each operation is a query of λORM that the gateway runs, and the writes of a
 * transaction go at its commit in <b>one script of λORM</b>, which the gateway runs in one transaction of the source: all
 * of them are written, or none.
 *
 * <p>What is different from a provider on JDBC:
 * <ul>
 * <li>{@link #flush()} checks the unit of work (the cascades, the entities not managed) but writes nothing: the writes go
 * at the commit, so a rollback leaves nothing written. The ids an IDENTITY generates are in the entities after the
 * commit.</li>
 * <li>The queries read what is committed: what the transaction persisted is in the context ({@link #find}), not in the
 * results of a query until the commit.</li>
 * <li>A relation LAZY that was not read is null (a collection too): read it with an EAGER relation or with
 * {@link #query}.</li>
 * <li>JPQL and Criteria are not there yet: the queries of λORM are, with {@link #query}.</li>
 * </ul>
 */
public final class GatewayEntityManager implements EntityManager {
	private final GatewayEntityManagerFactory factory;
	private final Model model;
	private final GatewayClient client;
	private final PersistenceContext context = new PersistenceContext();
	private final GatewayTransaction transaction = new GatewayTransaction(this);
	private final Map<String, Object> properties;
	private FlushModeType flushMode = FlushModeType.AUTO;
	private boolean open = true;

	GatewayEntityManager(GatewayEntityManagerFactory factory, Map<String, Object> properties) {
		this.factory = factory;
		this.model = factory.model();
		this.client = factory.client();
		this.properties = new HashMap<>(factory.getProperties());
		if (properties != null) this.properties.putAll(properties);
	}

	/** @return the connection to the gateway */
	public GatewayClient client() {
		return client;
	}

	private void check() {
		if (!open) throw new IllegalStateException("the EntityManager is closed");
	}

	private String stage() {
		Object stage = properties.get(GatewayPersistence.STAGE);
		return stage == null ? null : stage.toString();
	}

	private String view() {
		Object view = properties.get(GatewayPersistence.VIEW);
		return view == null ? null : view.toString();
	}

	private QueryOptions queryOptions() {
		if (stage() == null && view() == null) return null;
		QueryOptions options = new QueryOptions();
		if (stage() != null) options.stage(stage());
		if (view() != null) options.view(view());
		return options;
	}

	private ScriptOptions scriptOptions() {
		ScriptOptions options = new ScriptOptions();
		if (stage() != null) options.stage(stage());
		if (view() != null) options.view(view());
		return options;
	}

	// ---- reading

	/**
	 * The entities of a query of λORM, managed: {@code em.query(Country.class, "Countries.filter(p => p.region ==
	 * region).include(p => p.states)", Map.of("region", "Europe"))}. The relations in its {@code include} are read; an
	 * entity that is already in the context is that one, as it is.
	 *
	 * @param <T> the class of the entity
	 * @param type the entity class, of the entity the query reads
	 * @param query the query of λORM
	 * @param data its variables, or null
	 * @return the entities
	 */
	public <T> List<T> query(Class<T> type, String query, Map<String, ?> data) {
		check();
		EntityInfo info = model.require(type);
		JsonNode result = run(query, data);
		List<T> list = new ArrayList<>();
		if (result == null || !result.isArray()) return list;
		for (JsonNode row : result) list.add(type.cast(load(info, row, false)));
		return list;
	}

	private JsonNode run(String query, Map<String, ?> data) {
		try {
			return client.execute(query, data, queryOptions());
		} catch (GatewayException e) {
			throw new PersistenceException(e.getMessage(), e);
		}
	}

	/** The query of λORM that reads an entity by its id, with its relations EAGER */
	static String findQuery(EntityInfo info) {
		String include = include(info, new LinkedHashSet<>(List.of(info)), 0);
		return info.name + ".filter(p => p." + info.id.name() + " == key)" + (include.isEmpty() ? "" : ".include(p => " + include + ")");
	}

	/** The include of the relations EAGER of an entity, and theirs, without going back to an entity of the path */
	static String include(EntityInfo info, Set<EntityInfo> path, int depth) {
		String v = depth == 0 ? "p" : "p" + depth;
		List<String> items = new ArrayList<>();
		for (RelationInfo r : info.relations) {
			if (!r.eager || r.target == null || path.contains(r.target)) continue;
			Set<EntityInfo> next = new LinkedHashSet<>(path);
			next.add(r.target);
			String inner = include(r.target, next, depth + 1);
			items.add(v + "." + r.name + (inner.isEmpty() ? "" : ".include(p" + (depth + 1) + " => " + inner + ")"));
		}
		if (items.isEmpty()) return "";
		return items.size() == 1 ? items.get(0) : "[" + String.join(", ", items) + "]";
	}

	/** An entity of a row: the one of the context when it is there, else a new one, managed, with the relations of the row */
	private Object load(EntityInfo info, JsonNode row, boolean overwrite) {
		Object id = Values.fromJson(row.get(info.id.name()), info.id.field().getType());
		Managed m = context.find(info, id);
		if (m != null && (m.state == State.REMOVED || !overwrite)) return m.entity;
		Object entity = m != null ? m.entity : info.newInstance();
		if (m == null) m = context.add(info, entity, State.MANAGED);
		for (EntityInfo.Attribute a : info.attributes) {
			if (row.has(a.name())) Values.set(a.field(), entity, Values.fromJson(row.get(a.name()), a.field().getType()));
		}
		for (RelationInfo r : info.relations) {
			if (!row.has(r.name)) continue;
			JsonNode value = row.get(r.name);
			if (r.many) {
				List<Object> items = new ArrayList<>();
				if (value != null && value.isArray()) {
					for (JsonNode item : value) items.add(load(r.target, item, false));
				}
				Values.set(r.field, entity, r.collection(items));
			} else {
				Values.set(r.field, entity, value == null || value.isNull() ? null : load(r.target, value, false));
			}
			m.loaded.add(r.name);
		}
		ObjectNode properties = Values.object();
		row.fields().forEachRemaining(e -> {
			if (info.properties.contains(e.getKey())) properties.set(e.getKey(), e.getValue());
		});
		m.row = properties;
		context.settle(m, Map.of());
		return entity;
	}

	@Override
	public <T> T find(Class<T> entityClass, Object primaryKey) {
		check();
		EntityInfo info = model.require(entityClass);
		if (primaryKey == null) throw new IllegalArgumentException("the id is null");
		Object id = Values.fromJson(Values.toJson(primaryKey, null), info.id.field().getType());
		Managed m = context.find(info, id);
		if (m != null) return m.state == State.REMOVED ? null : entityClass.cast(m.entity);
		JsonNode result = run(findQuery(info), Map.of("key", Values.toJson(id, info.id.field())));
		if (result == null || !result.isArray() || result.isEmpty()) return null;
		return entityClass.cast(load(info, result.get(0), false));
	}

	@Override
	public <T> T find(Class<T> entityClass, Object primaryKey, Map<String, Object> properties) {
		return find(entityClass, primaryKey);
	}

	@Override
	public <T> T find(Class<T> entityClass, Object primaryKey, LockModeType lockMode) {
		lockable(lockMode);
		return find(entityClass, primaryKey);
	}

	@Override
	public <T> T find(Class<T> entityClass, Object primaryKey, LockModeType lockMode, Map<String, Object> properties) {
		lockable(lockMode);
		return find(entityClass, primaryKey);
	}

	@Override
	public <T> T getReference(Class<T> entityClass, Object primaryKey) {
		T entity = find(entityClass, primaryKey);
		if (entity == null) throw new EntityNotFoundException(entityClass.getSimpleName() + " " + primaryKey + " is not there");
		return entity;
	}

	@Override
	public void refresh(Object entity) {
		check();
		Managed m = managed(entity);
		if (m.state == State.NEW) throw new IllegalArgumentException("the entity is new: there is nothing to read it from");
		JsonNode result = run(findQuery(m.info), Map.of("key", Values.toJson(m.id(), m.info.id.field())));
		if (result == null || !result.isArray() || result.isEmpty()) {
			context.evict(m);
			throw new EntityNotFoundException(m.info.name + " " + m.id() + " is not there any more");
		}
		load(m.info, result.get(0), true);
		cascade(m, CascadeType.REFRESH, this::refresh);
	}

	@Override
	public void refresh(Object entity, Map<String, Object> properties) {
		refresh(entity);
	}

	@Override
	public void refresh(Object entity, LockModeType lockMode) {
		lockable(lockMode);
		refresh(entity);
	}

	@Override
	public void refresh(Object entity, LockModeType lockMode, Map<String, Object> properties) {
		lockable(lockMode);
		refresh(entity);
	}

	// ---- writing

	private Managed managed(Object entity) {
		check();
		if (entity == null) throw new IllegalArgumentException("the entity is null");
		model.require(entity.getClass());
		Managed m = context.of(entity);
		if (m == null) throw new IllegalArgumentException("the entity is not managed by this EntityManager: " + entity);
		return m;
	}

	private void cascade(Managed m, CascadeType type, java.util.function.Consumer<Object> action) {
		for (RelationInfo r : m.info.relations) {
			if (!r.cascades(type)) continue;
			for (Object target : r.targets(m.entity)) action.accept(target);
		}
	}

	@Override
	public void persist(Object entity) {
		check();
		if (entity == null) throw new IllegalArgumentException("the entity is null");
		EntityInfo info = model.require(entity.getClass());
		Managed m = context.of(entity);
		if (m != null) {
			if (m.state == State.REMOVED) m.state = m.row == null ? State.NEW : State.MANAGED;
		} else {
			Object id = info.idOf(entity);
			Managed other = context.find(info, id);
			if (other != null && other.state != State.REMOVED) {
				throw new EntityExistsException(info.name + " " + id + " is already in the context, as another object");
			}
			m = context.add(info, entity, State.NEW);
		}
		cascade(m, CascadeType.PERSIST, target -> {
			Managed t = context.of(target);
			if (t == null || t.state == State.REMOVED) persist(target);
		});
	}

	@Override
	public <T> T merge(T entity) {
		check();
		if (entity == null) throw new IllegalArgumentException("the entity is null");
		return merge(entity, new IdentityHashMap<>());
	}

	@SuppressWarnings("unchecked")
	private <T> T merge(T entity, Map<Object, Object> merged) {
		Object done = merged.get(entity);
		if (done != null) return (T) done;
		EntityInfo info = model.require(entity.getClass());
		Managed m = context.of(entity);
		if (m != null) {
			if (m.state == State.REMOVED) throw new IllegalArgumentException("the entity was removed");
			merged.put(entity, entity);
			cascadeMerge(m, entity, merged);
			return entity;
		}
		Object id = info.idOf(entity);
		Object target = null;
		if (id != null) {
			Managed known = context.find(info, id);
			target = known != null ? known.entity : find(info.type, id);
		}
		boolean isNew = target == null;
		if (isNew) target = info.newInstance();
		merged.put(entity, target);
		for (EntityInfo.Attribute a : info.attributes) Values.set(a.field(), target, a.get(entity));
		if (isNew) persistOnly(info, target);
		Managed t = context.of(target);
		for (RelationInfo r : info.relations) {
			Object value = r.get(entity);
			if (value == null) {
				if (!r.many) Values.set(r.field, target, null);
				continue;
			}
			if (r.many) {
				List<Object> items = new ArrayList<>();
				for (Object item : (Collection<?>) value) items.add(r.cascades(CascadeType.MERGE) ? merge(item, merged) : known(item));
				Values.set(r.field, target, r.collection(items));
			} else {
				Values.set(r.field, target, r.cascades(CascadeType.MERGE) ? merge(value, merged) : known(value));
			}
			t.loaded.add(r.name);
		}
		return (T) target;
	}

	private void cascadeMerge(Managed m, Object entity, Map<Object, Object> merged) {
		for (RelationInfo r : m.info.relations) {
			if (!r.cascades(CascadeType.MERGE)) continue;
			for (Object target : r.targets(entity)) merge(target, merged);
		}
	}

	/** An entity of a relation that is not merged: the managed one with its id */
	private Object known(Object entity) {
		Managed m = context.of(entity);
		if (m != null) return entity;
		EntityInfo info = model.require(entity.getClass());
		Object id = info.idOf(entity);
		Object found = id == null ? null : find(info.type, id);
		if (found == null) throw new IllegalStateException(info.name + " " + id + " is not managed and is not there (cascade = MERGE?)");
		return found;
	}

	private void persistOnly(EntityInfo info, Object entity) {
		context.add(info, entity, State.NEW);
	}

	@Override
	public void remove(Object entity) {
		Managed m = managed(entity);
		if (m.state == State.REMOVED) return;
		if (m.state == State.NEW) {
			context.evict(m);
		} else {
			m.state = State.REMOVED;
		}
		cascade(m, CascadeType.REMOVE, target -> {
			Managed t = context.of(target);
			if (t != null && t.state != State.REMOVED) remove(target);
		});
	}

	@Override
	public boolean contains(Object entity) {
		check();
		if (entity == null) throw new IllegalArgumentException("the entity is null");
		model.require(entity.getClass());
		Managed m = context.of(entity);
		return m != null && m.state != State.REMOVED;
	}

	@Override
	public void detach(Object entity) {
		check();
		Managed m = context.of(entity);
		if (m == null) return;
		context.evict(m);
		cascade(m, CascadeType.DETACH, this::detach);
	}

	@Override
	public void clear() {
		check();
		context.clear();
	}

	/**
	 * Checks the unit of work (the cascades of PERSIST, the orphans, the entities not managed) without writing: the
	 * writes go at the commit, in one script.
	 */
	@Override
	public void flush() {
		check();
		if (!transaction.isActive()) throw new TransactionRequiredException("flush needs a transaction (getTransaction().begin())");
		prepare();
	}

	private void prepare() {
		context.cascadePersist(this::persist);
		for (Managed orphan : context.orphans()) remove(orphan.entity);
	}

	/** The unit of work in one script of λORM, run by the gateway in one transaction; the entities, written */
	void write() {
		prepare();
		Map<Managed, Map<String, Object>> parents = context.parents();
		List<Managed> inserts = new ArrayList<>();
		List<Managed> updates = new ArrayList<>();
		List<Managed> deletes = new ArrayList<>();
		for (Managed m : context.all()) {
			switch (m.state) {
				case NEW -> inserts.add(m);
				case REMOVED -> deletes.add(m);
				case MANAGED -> {
					PersistenceContext.Written w = context.written(m, parents);
					if (!w.references().isEmpty() || !PersistenceContext.same(w.data(), m.snapshot)) updates.add(m);
				}
			}
		}
		List<Managed> deleteOrder = context.sorted(deletes);
		java.util.Collections.reverse(deleteOrder);
		List<Managed> ops = new ArrayList<>(context.sorted(inserts));
		ops.addAll(updates);
		ops.addAll(deleteOrder);
		if (ops.isEmpty()) return;

		Map<Managed, Integer> index = new IdentityHashMap<>();
		ObjectNode data = Values.object();
		StringBuilder script = new StringBuilder();
		List<String> results = new ArrayList<>();
		for (int i = 0; i < ops.size(); i++) {
			Managed m = ops.get(i);
			String action = m.state == State.NEW ? "insert" : m.state == State.REMOVED ? "delete" : "update";
			PersistenceContext.Written w = context.written(m, parents);
			ObjectNode row = w.data();
			if (m.state == State.NEW) {
				List<String> nulls = new ArrayList<>();
				row.fields().forEachRemaining(e -> {
					if (e.getValue().isNull()) nulls.add(e.getKey());
				});
				nulls.forEach(row::remove);
			}
			data.set("w" + i, row);
			for (Map.Entry<String, Managed> reference : w.references().entrySet()) {
				Integer k = index.get(reference.getValue());
				if (k == null) throw new IllegalStateException(m.info + "." + reference.getKey() + " takes the id of an entity that is not written before");
				// the insert gives the row written, with the id the source generated
				Managed target = reference.getValue();
				script.append("w").append(i).append('.').append(reference.getKey()).append(" = r").append(k).append('.')
					.append(target.info.id.name()).append(";\n");
			}
			script.append("r").append(i).append(" = orm.execute(\"").append(m.info.name).append('.').append(action).append("()\", w").append(i).append(");\n");
			results.add("r" + i);
			index.put(m, i);
		}
		script.append('[').append(String.join(", ", results)).append(']');
		JsonNode result;
		try {
			result = client.executeScript(script.toString(), data, scriptOptions());
		} catch (GatewayException e) {
			throw new PersistenceException(e.getMessage(), e);
		}
		for (int i = 0; i < ops.size(); i++) {
			Managed m = ops.get(i);
			if (m.state == State.NEW && m.info.identity && m.id() == null) {
				JsonNode id = result instanceof ArrayNode list && i < list.size() ? list.get(i) : null;
				if (id != null && id.isObject()) id = id.get(m.info.id.name());
				Object value = Values.fromJson(id, m.info.id.field().getType());
				if (value == null) throw new PersistenceException("the insert of " + m.info.name + " gave no id");
				Values.set(m.info.id.field(), m.entity, value);
			}
		}
		Map<Managed, Map<String, Object>> written = context.parents();
		for (Managed m : ops) {
			if (m.state == State.REMOVED) {
				context.evict(m);
			} else {
				context.settle(m, written);
			}
		}
	}

	// ---- the rest of the EntityManager

	@Override
	public EntityTransaction getTransaction() {
		check();
		return transaction;
	}

	@Override
	public void joinTransaction() {
		throw new TransactionRequiredException("the gateway has no JTA: use getTransaction()");
	}

	@Override
	public boolean isJoinedToTransaction() {
		return transaction.isActive();
	}

	@Override
	public void setFlushMode(FlushModeType flushMode) {
		this.flushMode = flushMode;
	}

	@Override
	public FlushModeType getFlushMode() {
		return flushMode;
	}

	private static void lockable(LockModeType lockMode) {
		if (lockMode != null && lockMode != LockModeType.NONE) {
			throw new UnsupportedOperationException("locks need the interactive transactions of the gateway, not there yet (" + lockMode + ")");
		}
	}

	@Override
	public void lock(Object entity, LockModeType lockMode) {
		managed(entity);
		lockable(lockMode);
	}

	@Override
	public void lock(Object entity, LockModeType lockMode, Map<String, Object> properties) {
		lock(entity, lockMode);
	}

	@Override
	public LockModeType getLockMode(Object entity) {
		managed(entity);
		return LockModeType.NONE;
	}

	@Override
	public void setProperty(String propertyName, Object value) {
		properties.put(propertyName, value);
	}

	@Override
	public Map<String, Object> getProperties() {
		return properties;
	}

	private static UnsupportedOperationException notYet(String what) {
		return new UnsupportedOperationException(what + " is not there yet: use GatewayEntityManager.query with a query of λORM");
	}

	@Override
	public Query createQuery(String qlString) {
		throw notYet("JPQL");
	}

	@Override
	public <T> TypedQuery<T> createQuery(CriteriaQuery<T> criteriaQuery) {
		throw notYet("the Criteria API");
	}

	@Override
	public Query createQuery(@SuppressWarnings("rawtypes") CriteriaUpdate updateQuery) {
		throw notYet("the Criteria API");
	}

	@Override
	public Query createQuery(@SuppressWarnings("rawtypes") CriteriaDelete deleteQuery) {
		throw notYet("the Criteria API");
	}

	@Override
	public <T> TypedQuery<T> createQuery(String qlString, Class<T> resultClass) {
		throw notYet("JPQL");
	}

	@Override
	public Query createNamedQuery(String name) {
		throw notYet("@NamedQuery");
	}

	@Override
	public <T> TypedQuery<T> createNamedQuery(String name, Class<T> resultClass) {
		throw notYet("@NamedQuery");
	}

	@Override
	public Query createNativeQuery(String sqlString) {
		throw new UnsupportedOperationException("the gateway runs no SQL: use GatewayEntityManager.query with a query of λORM");
	}

	@Override
	public Query createNativeQuery(String sqlString, @SuppressWarnings("rawtypes") Class resultClass) {
		throw new UnsupportedOperationException("the gateway runs no SQL: use GatewayEntityManager.query with a query of λORM");
	}

	@Override
	public Query createNativeQuery(String sqlString, String resultSetMapping) {
		throw new UnsupportedOperationException("the gateway runs no SQL: use GatewayEntityManager.query with a query of λORM");
	}

	@Override
	public StoredProcedureQuery createNamedStoredProcedureQuery(String name) {
		throw new UnsupportedOperationException("the gateway has no stored procedures");
	}

	@Override
	public StoredProcedureQuery createStoredProcedureQuery(String procedureName) {
		throw new UnsupportedOperationException("the gateway has no stored procedures");
	}

	@Override
	public StoredProcedureQuery createStoredProcedureQuery(String procedureName, @SuppressWarnings("rawtypes") Class... resultClasses) {
		throw new UnsupportedOperationException("the gateway has no stored procedures");
	}

	@Override
	public StoredProcedureQuery createStoredProcedureQuery(String procedureName, String... resultSetMappings) {
		throw new UnsupportedOperationException("the gateway has no stored procedures");
	}

	@Override
	public <T> T unwrap(Class<T> cls) {
		if (cls.isInstance(this)) return cls.cast(this);
		if (cls.isInstance(client)) return cls.cast(client);
		throw new PersistenceException("the EntityManager is not a " + cls.getName());
	}

	@Override
	public Object getDelegate() {
		return this;
	}

	@Override
	public void close() {
		check();
		open = false;
	}

	@Override
	public boolean isOpen() {
		return open;
	}

	@Override
	public EntityManagerFactory getEntityManagerFactory() {
		return factory;
	}

	@Override
	public CriteriaBuilder getCriteriaBuilder() {
		throw notYet("the Criteria API");
	}

	@Override
	public Metamodel getMetamodel() {
		throw notYet("the Metamodel");
	}

	@Override
	public <T> EntityGraph<T> createEntityGraph(Class<T> rootType) {
		throw notYet("EntityGraph");
	}

	@Override
	public EntityGraph<?> createEntityGraph(String graphName) {
		throw notYet("EntityGraph");
	}

	@Override
	public EntityGraph<?> getEntityGraph(String graphName) {
		throw notYet("EntityGraph");
	}

	@Override
	public <T> List<EntityGraph<? super T>> getEntityGraphs(Class<T> entityClass) {
		throw notYet("EntityGraph");
	}

	/** After a rollback, or a commit that failed: nothing is managed */
	void discard() {
		context.clear();
	}

	boolean isLoaded(Object entity, String attribute) {
		Managed m = context.of(entity);
		if (m == null) return false;
		if (attribute == null) return true;
		RelationInfo r = m.info.relation(attribute);
		return r == null || m.loaded.contains(attribute);
	}

	boolean manages(Object entity) {
		return context.of(entity) != null;
	}
}
