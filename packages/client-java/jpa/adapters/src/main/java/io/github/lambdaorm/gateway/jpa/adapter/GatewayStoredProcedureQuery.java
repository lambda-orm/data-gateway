package io.github.lambdaorm.gateway.jpa.adapter;

import com.fasterxml.jackson.databind.JsonNode;
import io.github.lambdaorm.gateway.jpa.core.application.Session;
import io.github.lambdaorm.gateway.jpa.core.domain.Values;
import jakarta.persistence.FlushModeType;
import jakarta.persistence.LockModeType;
import jakarta.persistence.NoResultException;
import jakarta.persistence.NonUniqueResultException;
import jakarta.persistence.Parameter;
import jakarta.persistence.ParameterMode;
import jakarta.persistence.PersistenceException;
import jakarta.persistence.StoredProcedureQuery;
import jakarta.persistence.TemporalType;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.Date;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * A procedure or a function of a database the schema of λORM declares (P14, G3 of the gateway): its name is the one of
 * the domain ({@code domain.procedures}); the gateway calls it on the source its stage says, by the names of its
 * mapping. Its parameters by name or by position (the order the schema declares them); its rows, the entities of its
 * result class. One result set: its rows (or none).
 */
public class GatewayStoredProcedureQuery implements StoredProcedureQuery {
	/** A parameter registered: by its name or its position */
	public record Registered(String name, Integer position, Class<?> type, ParameterMode mode) implements Parameter<Object> {
		@Override
		public String getName() {
			return name;
		}

		@Override
		public Integer getPosition() {
			return position;
		}

		@Override
		@SuppressWarnings("unchecked")
		public Class<Object> getParameterType() {
			return (Class<Object>) type;
		}
	}

	protected final Session session;
	private final String procedure;
	private final Class<?> resultClass;
	private final List<Registered> registered = new ArrayList<>();
	private final Map<Object, Object> values = new HashMap<>();
	private final Map<String, Object> hints = new LinkedHashMap<>();
	private FlushModeType flushMode;
	private Session.Called called;
	private boolean resultsTaken;

	/**
	 * @param session the session of the EntityManager
	 * @param procedure its name in the domain of λORM
	 * @param resultClass the class of the entities of its rows, or null
	 */
	public GatewayStoredProcedureQuery(Session session, String procedure, Class<?> resultClass) {
		this.session = session;
		this.procedure = procedure;
		this.resultClass = resultClass;
	}

	/**
	 * A named call ({@code @NamedStoredProcedureQuery}): its parameters registered (by name, or by position when they
	 * have none) and its hints.
	 *
	 * @param <Q> the query
	 * @param query the query
	 * @param named the named call
	 * @return the query
	 */
	public static <Q extends GatewayStoredProcedureQuery> Q apply(Q query, NamedQueryRegistry.NamedProcedure named) {
		if (named.unsupported() != null) {
			throw new io.github.lambdaorm.gateway.jpa.core.domain.PersistenceError(io.github.lambdaorm.gateway.jpa.core.domain.PersistenceError.Kind.UNSUPPORTED,
				named.unsupported());
		}
		int position = 0;
		for (jakarta.persistence.StoredProcedureParameter p : named.parameters()) {
			position++;
			if (p.name().isEmpty()) {
				query.registerStoredProcedureParameter(position, p.type(), p.mode());
			} else {
				query.registerStoredProcedureParameter(p.name(), p.type(), p.mode());
			}
		}
		named.hints().forEach(query::setHint);
		return query;
	}

	/** @return its name in the domain */
	public String procedure() {
		return procedure;
	}

	@Override
	public StoredProcedureQuery registerStoredProcedureParameter(int position, @SuppressWarnings("rawtypes") Class type, ParameterMode mode) {
		if (registered.stream().anyMatch(r -> r.name() != null)) throw new IllegalArgumentException("the parameters of a call are all by name or all by position");
		registered.removeIf(r -> Integer.valueOf(position).equals(r.position()));
		registered.add(new Registered(null, position, type, mode));
		return this;
	}

	@Override
	public StoredProcedureQuery registerStoredProcedureParameter(String name, @SuppressWarnings("rawtypes") Class type, ParameterMode mode) {
		if (registered.stream().anyMatch(r -> r.position() != null)) throw new IllegalArgumentException("the parameters of a call are all by name or all by position");
		registered.removeIf(r -> name.equals(r.name()));
		registered.add(new Registered(name, null, type, mode));
		return this;
	}

	/** @return the parameter at a position is a REF_CURSOR (its rows) */
	private boolean cursor(int position) {
		return registered.stream().anyMatch(r -> Integer.valueOf(position).equals(r.position()) && r.mode() == ParameterMode.REF_CURSOR);
	}

	/** @return the parameter is one of this query (another's, an IllegalArgumentException as JPA says) */
	private Object keyOf(Parameter<?> param) {
		if (param == null || !registered.contains(param)) throw new IllegalArgumentException("the parameter " + param + " is not one of this call of " + procedure);
		return param.getName() != null ? param.getName() : param.getPosition();
	}

	private Registered find(Object key) {
		for (Registered r : registered) {
			if (key instanceof String n && n.equals(r.name()) || key instanceof Integer p && p.equals(r.position())) return r;
		}
		throw new IllegalArgumentException("the parameter " + key + " of " + procedure + " is not registered");
	}

	private StoredProcedureQuery bind(Object key, Object value) {
		Registered r = find(key);
		if (r.mode() == ParameterMode.OUT || r.mode() == ParameterMode.REF_CURSOR) {
			throw new IllegalArgumentException("the parameter " + key + " of " + procedure + " is " + r.mode() + ": it has no value to give");
		}
		if (value != null && r.type() != null && r.type() != void.class && r.type() != Object.class && !compatible(r.type(), value)) {
			throw new IllegalArgumentException("the parameter " + key + " of " + procedure + " is a " + r.type().getSimpleName() + ", not a "
				+ value.getClass().getSimpleName());
		}
		values.put(key, value);
		return this;
	}

	/** a value of the type of a parameter: an instance of it (boxed), or a number for a number */
	private static boolean compatible(Class<?> type, Object value) {
		Class<?> boxed = type.isPrimitive() ? java.lang.invoke.MethodType.methodType(type).wrap().returnType() : type;
		if (boxed.isInstance(value)) return true;
		return Number.class.isAssignableFrom(boxed) && value instanceof Number;
	}

	@Override
	public <T> StoredProcedureQuery setParameter(Parameter<T> param, T value) {
		return bind(keyOf(param), value);
	}

	@Override
	public StoredProcedureQuery setParameter(Parameter<Calendar> param, Calendar value, TemporalType temporalType) {
		return bind(keyOf(param), value);
	}

	@Override
	public StoredProcedureQuery setParameter(Parameter<Date> param, Date value, TemporalType temporalType) {
		return bind(keyOf(param), value);
	}

	@Override
	public StoredProcedureQuery setParameter(String name, Object value) {
		return bind(name, value);
	}

	@Override
	public StoredProcedureQuery setParameter(String name, Calendar value, TemporalType temporalType) {
		return bind(name, value);
	}

	@Override
	public StoredProcedureQuery setParameter(String name, Date value, TemporalType temporalType) {
		return bind(name, value);
	}

	@Override
	public StoredProcedureQuery setParameter(int position, Object value) {
		return bind(position, value);
	}

	@Override
	public StoredProcedureQuery setParameter(int position, Calendar value, TemporalType temporalType) {
		return bind(position, value);
	}

	@Override
	public StoredProcedureQuery setParameter(int position, Date value, TemporalType temporalType) {
		return bind(position, value);
	}

	/** Calls it, once: its parameters by name, or a list by position (the out ones null) */
	private Session.Called called() {
		if (called != null) return called;
		Object parameters;
		if (registered.stream().anyMatch(r -> r.position() != null)) {
			// a REF_CURSOR is no parameter of the schema: its rows are those of the call
			int size = registered.stream().mapToInt(r -> r.position() == null ? 0 : r.position()).max().orElse(0);
			List<Object> list = new ArrayList<>();
			for (int i = 1; i <= size; i++) {
				if (!cursor(i)) list.add(values.get(i));
			}
			parameters = list;
		} else {
			Map<String, Object> map = new LinkedHashMap<>();
			for (Registered r : registered) {
				if (values.containsKey(r.name())) map.put(r.name(), values.get(r.name()));
			}
			parameters = map;
		}
		called = JakartaErrors.call(session, true, () -> session.call(procedure, parameters, resultClass));
		return called;
	}

	@Override
	public boolean execute() {
		return !called().results().isEmpty();
	}

	@Override
	public int executeUpdate() {
		if (!session.active()) throw new jakarta.persistence.TransactionRequiredException("executeUpdate of a call needs a transaction");
		called();
		return 0;
	}

	@Override
	@SuppressWarnings("rawtypes")
	public List getResultList() {
		resultsTaken = true;
		return new ArrayList<>(called().results());
	}

	@Override
	public Object getSingleResult() {
		List<?> list = getResultList();
		if (list.isEmpty()) throw new NoResultException(procedure + " answered no rows");
		if (list.size() > 1) throw new NonUniqueResultException(procedure + " answered " + list.size() + " rows");
		return list.get(0);
	}

	@Override
	public boolean hasMoreResults() {
		return !resultsTaken && !called().results().isEmpty();
	}

	@Override
	public int getUpdateCount() {
		called();
		return -1;
	}

	@Override
	public Object getOutputParameterValue(int position) {
		Registered r = find(position);
		// its index in the parameters of the schema: without the REF_CURSOR before it
		int index = position - 1;
		for (int i = 1; i < position; i++) {
			if (cursor(i)) index--;
		}
		List<JsonNode> list = called().outList();
		JsonNode node = index >= 0 && index < list.size() ? list.get(index) : null;
		return value(node, r);
	}

	@Override
	public Object getOutputParameterValue(String parameterName) {
		Registered r = find(parameterName);
		return value(called().out().get(parameterName), r);
	}

	private Object value(JsonNode node, Registered r) {
		if (r.mode() == ParameterMode.IN) throw new IllegalArgumentException("the parameter " + (r.name() != null ? r.name() : r.position()) + " is IN");
		if (node == null || node.isNull()) return null;
		try {
			return Values.fromJson(node, r.type() == null ? Object.class : r.type());
		} catch (RuntimeException e) {
			throw new PersistenceException("the out parameter " + (r.name() != null ? r.name() : r.position()) + " is not a " + r.type().getName(), e);
		}
	}

	// ---- the rest of a Query

	@Override
	public StoredProcedureQuery setHint(String hintName, Object value) {
		hints.put(hintName, value);
		return this;
	}

	@Override
	public Map<String, Object> getHints() {
		return Map.copyOf(hints);
	}

	@Override
	public StoredProcedureQuery setFlushMode(FlushModeType flushMode) {
		this.flushMode = flushMode;
		return this;
	}

	@Override
	public FlushModeType getFlushMode() {
		return flushMode == null ? FlushModeType.AUTO : flushMode;
	}

	@Override
	public StoredProcedureQuery setMaxResults(int maxResult) {
		throw new IllegalStateException("a call has no maxResults");
	}

	@Override
	public int getMaxResults() {
		return Integer.MAX_VALUE;
	}

	@Override
	public StoredProcedureQuery setFirstResult(int startPosition) {
		throw new IllegalStateException("a call has no firstResult");
	}

	@Override
	public int getFirstResult() {
		return 0;
	}

	@Override
	public Set<Parameter<?>> getParameters() {
		return new LinkedHashSet<>(registered);
	}

	@Override
	public Parameter<?> getParameter(String name) {
		return find(name);
	}

	@Override
	@SuppressWarnings("unchecked")
	public <T> Parameter<T> getParameter(String name, Class<T> type) {
		return (Parameter<T>) find(name);
	}

	@Override
	public Parameter<?> getParameter(int position) {
		return find(position);
	}

	@Override
	@SuppressWarnings("unchecked")
	public <T> Parameter<T> getParameter(int position, Class<T> type) {
		return (Parameter<T>) find(position);
	}

	@Override
	public boolean isBound(Parameter<?> param) {
		return values.containsKey(keyOf(param));
	}

	@Override
	@SuppressWarnings("unchecked")
	public <T> T getParameterValue(Parameter<T> param) {
		Object key = keyOf(param);
		if (!values.containsKey(key)) throw new IllegalStateException("the parameter " + key + " is not bound");
		return (T) values.get(key);
	}

	@Override
	public Object getParameterValue(String name) {
		find(name);
		if (!values.containsKey(name)) throw new IllegalStateException("the parameter " + name + " is not bound");
		return values.get(name);
	}

	@Override
	public Object getParameterValue(int position) {
		find(position);
		if (!values.containsKey(position)) throw new IllegalStateException("the parameter " + position + " is not bound");
		return values.get(position);
	}

	@Override
	public StoredProcedureQuery setLockMode(LockModeType lockMode) {
		throw new IllegalStateException("a call has no lock mode");
	}

	@Override
	public LockModeType getLockMode() {
		throw new IllegalStateException("a call has no lock mode");
	}

	@Override
	public <T> T unwrap(Class<T> cls) {
		if (cls.isInstance(this)) return cls.cast(this);
		if (cls.isInstance(session)) return cls.cast(session);
		throw new PersistenceException("the query is not a " + cls.getName());
	}
}
