package io.github.lambdaorm.gateway.jpa.adapter;

import io.github.lambdaorm.gateway.jpa.core.application.QueryPlan;
import io.github.lambdaorm.gateway.jpa.core.application.Session;
import io.github.lambdaorm.gateway.jpa.core.domain.Scope;
import jakarta.persistence.FlushModeType;
import jakarta.persistence.LockModeType;
import jakarta.persistence.NoResultException;
import jakarta.persistence.NonUniqueResultException;
import jakarta.persistence.Parameter;
import jakarta.persistence.TemporalType;
import jakarta.persistence.Tuple;
import jakarta.persistence.TupleElement;
import jakarta.persistence.TypedQuery;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.Collections;
import java.util.Date;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.NoSuchElementException;
import java.util.Set;
import java.util.Spliterator;
import java.util.Spliterators;
import java.util.stream.Stream;
import java.util.stream.StreamSupport;

/**
 * A query of JPQL (§5.5 of the analysis): its plan (from the factory), its parameters by name ({@code :name}) or
 * position ({@code ?1}), its page, its hints (the view and the stage of λORM: {@code lambdaorm.gateway.view},
 * {@code lambdaorm.gateway.stage}), its lock mode (the optimistic ones lock the entities it gives). Compiled against
 * Jakarta Persistence 3.1; the provider of 3.2 extends it.
 *
 * @param <X> the class of its results
 */
public class GatewayQuery<X> implements TypedQuery<X> {
	/** the hint of the view of λORM of a query */
	public static final String VIEW = "lambdaorm.gateway.view";
	/** the hint of the stage of λORM of a query */
	public static final String STAGE = "lambdaorm.gateway.stage";
	/** the hint of a query whose entities are only to read: less memory, and their changes are not written */
	public static final String READ_ONLY = "lambdaorm.gateway.readOnly";

	/**
	 * The parameters of JPQL in a query of λORM (what Spring Data finds to bind): {@code :name} is the variable name,
	 * {@code ?n} the variable pn; out of its strings, and a colon after a name or a value is that of an object
	 * ({@code {n: x}}).
	 */
	static String variables(String text) {
		return variables(text, new LinkedHashSet<>());
	}

	/** @param declared the parameters it finds: their names, or their positions */
	private static String variables(String text, Set<String> declared) {
		StringBuilder out = new StringBuilder();
		char quote = 0;
		for (int i = 0; i < text.length(); i++) {
			char ch = text.charAt(i);
			if (quote != 0) {
				out.append(ch);
				if (ch == '\\' && i + 1 < text.length()) out.append(text.charAt(++i));
				else if (ch == quote) quote = 0;
				continue;
			}
			if (ch == '"' || ch == '\'' || ch == '`') {
				quote = ch;
				out.append(ch);
				continue;
			}
			char before = out.length() == 0 ? ' ' : out.charAt(out.length() - 1);
			boolean free = !Character.isLetterOrDigit(before) && before != '_' && before != ')' && before != ']' && before != '}';
			if (free && ch == ':' && i + 1 < text.length() && Character.isJavaIdentifierStart(text.charAt(i + 1))) {
				int end = i + 1;
				while (end < text.length() && Character.isJavaIdentifierPart(text.charAt(end))) end++;
				declared.add(text.substring(i + 1, end));
				continue;
			}
			if (free && ch == '?' && i + 1 < text.length() && Character.isDigit(text.charAt(i + 1))) {
				int end = i + 1;
				while (end < text.length() && Character.isDigit(text.charAt(end))) end++;
				declared.add(text.substring(i + 1, end));
				out.append('p');
				continue;
			}
			out.append(ch);
		}
		return out.toString();
	}

	/**
	 * A native query: a query of λORM (§5.4 of the analysis); a text of SQL is an UnsupportedOperationException.
	 *
	 * @param <X> the class of its results
	 * @param session the session
	 * @param text the query of λORM
	 * @param resultClass an entity class (its rows, managed entities), Tuple, Map, or null (a value or an Object[] each)
	 * @return the query
	 */
	public static <X> GatewayQuery<X> lambda(Session session, String text, Class<X> resultClass) {
		return new GatewayQuery<>(session, text, resultClass, true);
	}

	private final Session session;
	private final QueryPlan plan;
	/** a text of SQL: what a native query of this gateway is not */
	private static final java.util.regex.Pattern SQL = java.util.regex.Pattern.compile(
		"^\\s*(select|with|insert|update|delete|call|merge|create|drop|alter|truncate)\\b", java.util.regex.Pattern.CASE_INSENSITIVE);
	private final String text;
	private final Class<X> resultClass;
	private final Map<String, Object> values = new LinkedHashMap<>();
	/** the parameters of the literals of Criteria */
	private final Set<String> literals = new LinkedHashSet<>();
	/** the parameters of JPQL of a native query (:name, ?n): its names and positions */
	private final Set<String> declared = new LinkedHashSet<>();
	private final Map<String, Object> hints = new LinkedHashMap<>();
	private int first;
	private int max = Integer.MAX_VALUE;
	private FlushModeType flushMode = FlushModeType.AUTO;
	private LockModeType lockMode;

	/**
	 * @param session the session of the EntityManager
	 * @param text the statement of JPQL
	 * @param resultClass the class of its results, or null (a Query)
	 * @throws IllegalArgumentException when it is not valid JPQL, or its results are not of the class
	 */
	public GatewayQuery(Session session, String text, Class<X> resultClass) {
		this(session, text, resultClass, false);
	}

	/**
	 * @param session the session of the EntityManager
	 * @param text the statement of JPQL, or the query of λORM of a native query
	 * @param resultClass the class of its results, or null
	 * @param lambda a native query: a query of λORM (§5.4 of the analysis), not JPQL
	 */
	protected GatewayQuery(Session session, String text, Class<X> resultClass, boolean lambda) {
		this.session = session;
		this.text = lambda ? variables(text, declared) : text;
		this.resultClass = resultClass;
		if (lambda) {
			if (SQL.matcher(text).find()) {
				throw new UnsupportedOperationException("the gateway runs no SQL: a native query is a query of λORM (Orders.filter(p => p.id == id)): " + text);
			}
			this.plan = null;
			return;
		}
		this.plan = JakartaErrors.call(session, true, () -> session.factory().plan(text));
		if (resultClass != null && plan.kind() == QueryPlan.Kind.ENTITIES && !resultClass.isAssignableFrom(plan.root().type())) {
			throw new IllegalArgumentException("the query gives " + plan.root().type().getSimpleName() + ", not " + resultClass.getSimpleName() + ": " + text);
		}
	}

	/** @return its statement of JPQL */
	public String text() {
		return text;
	}

	// ---- results

	@Override
	@SuppressWarnings("unchecked")
	public List<X> getResultList() {
		open();
		List<Object> rows = run(first, max == Integer.MAX_VALUE ? -1 : max);
		List<X> out = new ArrayList<>(rows.size());
		for (Object row : rows) out.add((X) shape(row));
		return out;
	}

	/**
	 * Its results as the gateway reads them, by batches: not all of them are in memory at once, but the entities are of
	 * the context until {@code clear()} ({@link #READ_ONLY} makes them lighter). Close the stream when it isn't read to its
	 * end: the gateway stops the read. In a transaction that is interactive, with a lock or over MCP, it is the list.
	 */
	@Override
	@SuppressWarnings("unchecked")
	public Stream<X> getResultStream() {
		open();
		if (plan == null || lockMode != null && lockMode != LockModeType.NONE) return getResultList().stream();
		var fetch = GraphNode.fetch(session.factory().entityModel(), hints);
		Session.Results results = JakartaErrors.call(session, true,
			() -> session.stream(plan, values, first, max == Integer.MAX_VALUE ? -1 : max, scope(), fetch, readOnly()));
		if (results == null) return getResultList().stream();
		Iterator<X> rows = new Iterator<>() {
			private List<Object> batch = List.of();
			private int next;
			private boolean ended;

			@Override
			public boolean hasNext() {
				while (next == batch.size() && !ended) {
					next = 0;
					List<Object> read;
					try {
						read = JakartaErrors.call(session, true, results::next);
					} catch (RuntimeException e) {
						results.close();
						throw e;
					}
					ended = read == null;
					batch = ended ? List.of() : read;
				}
				return next < batch.size();
			}

			@Override
			public X next() {
				if (!hasNext()) throw new NoSuchElementException();
				return (X) shape(batch.get(next++));
			}
		};
		return StreamSupport.stream(Spliterators.spliteratorUnknownSize(rows, Spliterator.ORDERED), false).onClose(results::close);
	}

	private Scope scope() {
		return hints.containsKey(VIEW) || hints.containsKey(STAGE) ? new Scope(text(hints.get(STAGE)), text(hints.get(VIEW))) : null;
	}

	private boolean readOnly() {
		return hints.get(READ_ONLY) != null && Boolean.parseBoolean(hints.get(READ_ONLY).toString().trim());
	}

	private List<Object> run(int from, int most) {
		Scope scope = scope();
		boolean readOnly = readOnly();
		var fetch = GraphNode.fetch(session.factory().entityModel(), hints);
		if (plan == null) {
			Class<?> entity = resultClass != null && session.factory().entityModel().get(resultClass) != null ? resultClass : null;
			return JakartaErrors.call(session, true, () -> session.nativeQuery(text, entity, values, from, most, scope, readOnly));
		}
		if (Unsupported.isPessimistic(lockMode)) {
			// its rows locked in the interactive transaction (P6, L6)
			Object timeout = hints.get("jakarta.persistence.lock.timeout");
			boolean nowait = timeout != null && "0".equals(timeout.toString().trim());
			JakartaErrors.run(session, true, () -> session.lockNextSelect(lockMode != LockModeType.PESSIMISTIC_READ, nowait));
			List<Object> rows = JakartaErrors.call(session, true, () -> session.select(plan, values, from, most, scope, fetch, readOnly));
			if (lockMode == LockModeType.PESSIMISTIC_FORCE_INCREMENT) {
				for (Object e : rows) JakartaErrors.run(session, true, () -> session.lock(e, true));
			}
			return rows;
		}
		List<Object> rows = JakartaErrors.call(session, true, () -> session.select(plan, values, from, most, scope, fetch, readOnly));
		Boolean increment = Unsupported.lock(lockMode);
		if (increment != null && plan.kind() == QueryPlan.Kind.ENTITIES) {
			for (Object e : rows) JakartaErrors.run(session, true, () -> session.lock(e, increment));
		}
		return rows;
	}

	private static String text(Object value) {
		return value == null ? null : value.toString();
	}

	/** A number as another class of numbers, when it is one (without losing its value); else null */
	private static Object number(Number n, Class<?> type) {
		try {
			java.math.BigDecimal d = new java.math.BigDecimal(n.toString());
			if (type == Integer.class) return d.intValueExact();
			if (type == Long.class) return d.longValueExact();
			if (type == Short.class) return d.shortValueExact();
			if (type == Double.class) return n.doubleValue();
			if (type == Float.class) return n.floatValue();
			if (type == java.math.BigDecimal.class) return d;
			if (type == java.math.BigInteger.class) return d.toBigIntegerExact();
		} catch (ArithmeticException | NumberFormatException e) {
			return null;
		}
		return null;
	}

	/** A value of java.time as the class of JDBC (or of java.util) asked, or null */
	private static Object temporal(Object value, Class<?> type) {
		if (value instanceof java.time.LocalDate d) {
			if (type == java.sql.Date.class || type == java.util.Date.class) return java.sql.Date.valueOf(d);
		} else if (value instanceof java.time.LocalTime t) {
			if (type == java.sql.Time.class) return java.sql.Time.valueOf(t);
		} else if (value instanceof java.time.LocalDateTime t) {
			if (type == java.sql.Timestamp.class || type == java.util.Date.class) return java.sql.Timestamp.valueOf(t);
		}
		return null;
	}

	/** A row as the class asked: a Tuple, or what it is */
	private Object shape(Object row) {
		if (plan == null && row instanceof Map<?, ?> map) {
			// a row of a native query: a value, an Object[], or a Tuple by its properties
			List<QueryPlan.Column> columns = new ArrayList<>();
			for (Object k : map.keySet()) columns.add(new QueryPlan.Column(k.toString(), null, null, null, k.toString()));
			Object[] values = map.values().toArray();
			if (resultClass == Tuple.class) return new GatewayTuple(values, columns);
			if (resultClass != null && Map.class.isAssignableFrom(resultClass)) return map;
			return values.length == 1 ? values[0] : values;
		}
		if (resultClass == Tuple.class) return new GatewayTuple(row instanceof Object[] a ? a : new Object[] { row }, plan.columns());
		// a number of an aggregate as the class asked (sum of Integer in Criteria: an Integer)
		if (row instanceof Number n && resultClass != null && !resultClass.isInstance(row)) {
			Object converted = number(n, resultClass);
			if (converted != null) return converted;
		}
		// a date or a time of java.time as the one of JDBC asked (CURRENT_DATE in Criteria: a java.sql.Date)
		Object temporal = row == null || resultClass == null ? null : temporal(row, resultClass);
		if (temporal != null) return temporal;
		if (resultClass != null && resultClass != Object.class && resultClass != Object[].class && row != null && !resultClass.isInstance(row)
			&& !(resultClass.isPrimitive())) {
			throw new IllegalArgumentException("a result of the query is a " + row.getClass().getSimpleName() + ", not a " + resultClass.getSimpleName() + ": " + text);
		}
		return row;
	}

	@Override
	@SuppressWarnings("unchecked")
	public X getSingleResult() {
		open();
		List<Object> rows = run(first, max == Integer.MAX_VALUE ? 2 : Math.min(max, 2));
		if (rows.isEmpty()) throw new NoResultException("the query has no result: " + text);
		if (rows.size() > 1) throw new NonUniqueResultException("the query has more than one result: " + text);
		return (X) shape(rows.get(0));
	}

	/**
	 * @return its result, or null when it has none (3.2)
	 * @throws NonUniqueResultException when it has more than one
	 */
	@SuppressWarnings("unchecked")
	public X singleResultOrNull() {
		List<Object> rows = run(first, max == Integer.MAX_VALUE ? 2 : Math.min(max, 2));
		if (rows.size() > 1) throw new NonUniqueResultException("the query has more than one result: " + text);
		return rows.isEmpty() ? null : (X) shape(rows.get(0));
	}

	@Override
	public int executeUpdate() {
		open();
		if (plan == null) {
			if (!session.active()) throw new jakarta.persistence.TransactionRequiredException("executeUpdate needs a transaction");
			List<Object> r = JakartaErrors.call(session, true, () -> session.nativeQuery(text, null, values, 0, -1, null));
			Object v = r.isEmpty() ? null : r.get(0);
			return v instanceof Number n ? n.intValue() : v instanceof List<?> l ? l.size() : v == null ? 0 : 1;
		}
		return JakartaErrors.call(session, true, () -> session.update(plan, values));
	}

	// ---- the page

	@Override
	public TypedQuery<X> setMaxResults(int maxResult) {
		open();
		if (maxResult < 0) throw new IllegalArgumentException("maxResults < 0");
		this.max = maxResult;
		return this;
	}

	@Override
	public int getMaxResults() {
		open();
		return max;
	}

	@Override
	public TypedQuery<X> setFirstResult(int startPosition) {
		open();
		if (startPosition < 0) throw new IllegalArgumentException("firstResult < 0");
		this.first = startPosition;
		return this;
	}

	@Override
	public int getFirstResult() {
		open();
		return first;
	}

	// ---- hints, flush, lock

	@Override
	public TypedQuery<X> setHint(String hintName, Object value) {
		open();
		hints.put(hintName, value);
		return this;
	}

	@Override
	public Map<String, Object> getHints() {
		open();
		return Collections.unmodifiableMap(hints);
	}

	@Override
	public TypedQuery<X> setFlushMode(FlushModeType flushMode) {
		open();
		this.flushMode = flushMode;
		return this;
	}

	@Override
	public FlushModeType getFlushMode() {
		open();
		return flushMode;
	}

	@Override
	public TypedQuery<X> setLockMode(LockModeType lockMode) {
		open();
		if (plan == null || plan.kind() != QueryPlan.Kind.ENTITIES) throw new IllegalStateException("a lock mode is of a query of entities");
		if (!Unsupported.isPessimistic(lockMode)) Unsupported.lock(lockMode);
		this.lockMode = lockMode;
		return this;
	}

	@Override
	public LockModeType getLockMode() {
		open();
		if (plan == null || plan.kind() != QueryPlan.Kind.ENTITIES) throw new IllegalStateException("a lock mode is of a query of entities");
		return lockMode == null ? LockModeType.NONE : lockMode;
	}

	@Override
	public <T> T unwrap(Class<T> cls) {
		open();
		if (cls.isInstance(this)) return cls.cast(this);
		if (cls.isInstance(session)) return cls.cast(session);
		if (plan != null && cls.isInstance(plan)) return cls.cast(plan);
		throw new jakarta.persistence.PersistenceException("the query is not a " + cls.getName());
	}

	// ---- parameters

	private String key(String name) {
		// a native query: the variables of λORM, by their names (a position n is the variable pn)
		if (plan == null) return name.chars().allMatch(Character::isDigit) ? "p" + name : name;
		if (!plan.parameters().contains(name)) {
			throw new IllegalArgumentException("the query has no parameter " + name + " (it has " + plan.parameters() + "): " + text);
		}
		return name;
	}

	/**
	 * A value of a query of Criteria (a literal it writes as a parameter): as given, converted to the type of what it
	 * is compared with when the query runs (Hibernate converts a literal too)
	 *
	 * @param name its parameter
	 * @param value the value
	 */
	public void literal(String name, Object value) {
		open();
		values.put(key(name), value);
		literals.add(key(name));
	}

	/** @return the values of the literals of Criteria (a named query of it keeps them) */
	public Map<String, Object> literals() {
		Map<String, Object> map = new LinkedHashMap<>();
		for (String k : literals) map.put(k, values.get(k));
		return map;
	}

	@Override
	public TypedQuery<X> setParameter(String name, Object value) {
		open();
		String key = key(name);
		if (plan != null && !plan.accepts(key, value)) {
			throw new IllegalArgumentException("the parameter " + key + " is a " + plan.parameterType(key).getName() + ", not a "
				+ value.getClass().getName() + ": " + text);
		}
		values.put(key, value);
		return this;
	}

	@Override
	public TypedQuery<X> setParameter(int position, Object value) {
		open();
		String key = key(String.valueOf(position));
		if (plan != null && !plan.accepts(key, value)) {
			throw new IllegalArgumentException("the parameter " + key + " is a " + plan.parameterType(key).getName() + ", not a "
				+ value.getClass().getName() + ": " + text);
		}
		values.put(key, value);
		return this;
	}

	@Override
	public <T> TypedQuery<X> setParameter(Parameter<T> param, T value) {
		open();
		return param.getName() != null ? setParameter(param.getName(), value) : setParameter(param.getPosition(), value);
	}

	@Override
	public TypedQuery<X> setParameter(Parameter<Calendar> param, Calendar value, TemporalType temporalType) {
		open();
		return setParameter(param, value);
	}

	@Override
	public TypedQuery<X> setParameter(Parameter<Date> param, Date value, TemporalType temporalType) {
		open();
		return setParameter(param, value);
	}

	@Override
	public TypedQuery<X> setParameter(String name, Calendar value, TemporalType temporalType) {
		open();
		return setParameter(name, (Object) value);
	}

	@Override
	public TypedQuery<X> setParameter(String name, Date value, TemporalType temporalType) {
		open();
		return setParameter(name, (Object) value);
	}

	@Override
	public TypedQuery<X> setParameter(int position, Calendar value, TemporalType temporalType) {
		open();
		return setParameter(position, (Object) value);
	}

	@Override
	public TypedQuery<X> setParameter(int position, Date value, TemporalType temporalType) {
		open();
		return setParameter(position, (Object) value);
	}

	/** A parameter of the statement */
	private record Param<T>(String name, Integer position, Class<T> type) implements Parameter<T> {
		@Override
		public String getName() {
			return name;
		}

		@Override
		public Integer getPosition() {
			return position;
		}

		@Override
		public Class<T> getParameterType() {
			return type;
		}
	}

	@SuppressWarnings("unchecked")
	private Param<Object> param(String name) {
		boolean positional = !name.isEmpty() && name.chars().allMatch(Character::isDigit);
		// its type, the one of what the query compares it with
		Class<Object> type = (Class<Object>) (plan == null ? Object.class : plan.parameterType(name));
		return positional ? new Param<>(null, Integer.valueOf(name), type) : new Param<>(name, null, type);
	}

	/** A parameter asked for with a type: the type of the query, when it has one, is of that type */
	private <T> void typed(String name, Class<T> type) {
		Class<?> known = plan == null ? Object.class : plan.parameterType(name);
		if (known != Object.class && type != null && !io.github.lambdaorm.gateway.jpa.core.domain.Values.boxed(type).isAssignableFrom(known)) {
			throw new IllegalArgumentException("the parameter " + name + " is a " + known.getName() + ", not a " + type.getName() + ": " + text);
		}
	}

	@Override
	public Set<Parameter<?>> getParameters() {
		open();
		Set<Parameter<?>> set = new LinkedHashSet<>();
		for (String name : plan == null ? declared : plan.parameters()) set.add(param(name));
		return Collections.unmodifiableSet(set);
	}

	@Override
	public Parameter<?> getParameter(String name) {
		open();
		return param(key(name));
	}

	@Override
	@SuppressWarnings("unchecked")
	public <T> Parameter<T> getParameter(String name, Class<T> type) {
		open();
		typed(key(name), type);
		return new Param<>(name, null, type);
	}

	@Override
	public Parameter<?> getParameter(int position) {
		open();
		return param(key(String.valueOf(position)));
	}

	@Override
	public <T> Parameter<T> getParameter(int position, Class<T> type) {
		open();
		typed(key(String.valueOf(position)), type);
		return new Param<>(null, position, type);
	}

	@Override
	public boolean isBound(Parameter<?> param) {
		open();
		String name = param.getName() != null ? param.getName() : String.valueOf(param.getPosition());
		return values.containsKey(plan == null ? key(name) : name);
	}

	@Override
	@SuppressWarnings("unchecked")
	public <T> T getParameterValue(Parameter<T> param) {
		open();
		String name = param.getName() != null ? param.getName() : String.valueOf(param.getPosition());
		if (!values.containsKey(key(name))) throw new IllegalStateException("the parameter " + name + " has no value");
		return (T) values.get(key(name));
	}

	@Override
	public Object getParameterValue(String name) {
		open();
		if (!values.containsKey(key(name))) throw new IllegalStateException("the parameter " + name + " has no value");
		return values.get(name);
	}

	@Override
	public Object getParameterValue(int position) {
		open();
		return getParameterValue(String.valueOf(position));
	}

	/** A row of a query of a Tuple: its values, by position or by alias */
	private static final class GatewayTuple implements Tuple {
		private final Object[] values;
		private final List<QueryPlan.Column> columns;

		GatewayTuple(Object[] values, List<QueryPlan.Column> columns) {
			this.values = values;
			this.columns = columns;
		}

		private int index(String alias) {
			for (int k = 0; k < columns.size(); k++) {
				if (alias.equals(columns.get(k).alias())) return k;
			}
			throw new IllegalArgumentException("the tuple has no alias " + alias);
		}

		@Override
		public <X> X get(TupleElement<X> tupleElement) {
			return tupleElement.getJavaType().cast(get(tupleElement.getAlias()));
		}

		@Override
		public <X> X get(String alias, Class<X> type) {
			return type.cast(get(alias));
		}

		@Override
		public Object get(String alias) {
			return values[index(alias)];
		}

		@Override
		public <X> X get(int i, Class<X> type) {
			return type.cast(get(i));
		}

		@Override
		public Object get(int i) {
			if (i < 0 || i >= values.length) throw new IllegalArgumentException("the tuple has no element " + i);
			return values[i];
		}

		@Override
		public Object[] toArray() {
			return values.clone();
		}

		@Override
		public List<TupleElement<?>> getElements() {
			List<TupleElement<?>> list = new ArrayList<>();
			for (int k = 0; k < values.length; k++) {
				String alias = k < columns.size() ? columns.get(k).alias() : null;
				Class<?> type = values[k] == null ? Object.class : values[k].getClass();
				list.add(new Element<>(alias, type));
			}
			return list;
		}
	}

	private record Element<X>(String alias, Class<X> type) implements TupleElement<X> {
		@Override
		public Class<? extends X> getJavaType() {
			return type;
		}

		@Override
		public String getAlias() {
			return alias;
		}
	}

	/** A query of a closed EntityManager: an IllegalStateException (§3.11) */
	protected void open() {
		if (!session.isOpen()) throw new IllegalStateException("the EntityManager of the query is closed");
	}
}
