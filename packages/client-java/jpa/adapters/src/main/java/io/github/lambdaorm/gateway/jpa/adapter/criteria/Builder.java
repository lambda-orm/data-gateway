package io.github.lambdaorm.gateway.jpa.adapter.criteria;

import jakarta.persistence.Tuple;
import jakarta.persistence.criteria.CollectionJoin;
import jakarta.persistence.criteria.CompoundSelection;
import jakarta.persistence.criteria.CriteriaBuilder;
import jakarta.persistence.criteria.CriteriaDelete;
import jakarta.persistence.criteria.CriteriaQuery;
import jakarta.persistence.criteria.CriteriaUpdate;
import jakarta.persistence.criteria.Expression;
import jakarta.persistence.criteria.Join;
import jakarta.persistence.criteria.ListJoin;
import jakarta.persistence.criteria.MapJoin;
import jakarta.persistence.criteria.Order;
import jakarta.persistence.criteria.ParameterExpression;
import jakarta.persistence.criteria.Path;
import jakarta.persistence.criteria.Predicate;
import jakarta.persistence.criteria.Root;
import jakarta.persistence.criteria.Selection;
import jakarta.persistence.criteria.SetJoin;
import jakarta.persistence.criteria.Subquery;
import jakarta.persistence.metamodel.Metamodel;
import java.math.BigDecimal;
import java.math.BigInteger;
import java.sql.Date;
import java.sql.Time;
import java.sql.Timestamp;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.util.ArrayList;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * The CriteriaBuilder of the provider (P21 of the analysis): its queries are written as JPQL and planned as JPQL is
 * (the same plans, the same translation to λORM). What λORM can't do yet (subqueries, CASE, SQRT…) is written as JPQL
 * too, and the planner says what it needs; what has no JPQL here (TREAT, a join of a Map) is an
 * UnsupportedOperationException. Compiled against Jakarta Persistence 3.1; the provider of 3.2 extends it.
 */
public class Builder implements CriteriaBuilder {
	private final Metamodel metamodel;
	private final AtomicInteger parameters = new AtomicInteger();

	/** @param metamodel the Metamodel of the unit */
	public Builder(Metamodel metamodel) {
		this.metamodel = metamodel;
	}

	// ---- helpers

	static String val(Object v, Render r) {
		if (v instanceof Expression<?> e) return Node.jpql(e, r);
		return v == null ? "NULL" : r.value(v);
	}

	static <T> Node<T> fn(Class<? extends T> type, String name, Object... args) {
		List<Object> list = List.of(args);
		return new Text<>(type, r -> {
			List<String> parts = new ArrayList<>();
			for (Object a : list) parts.add(val(a, r));
			return name + "(" + String.join(", ", parts) + ")";
		});
	}

	static <T> Node<T> op(Class<? extends T> type, Object left, String op, Object right) {
		return new Text<>(type, r -> "(" + val(left, r) + " " + op + " " + val(right, r) + ")");
	}

	static Pred cmp(Object left, String op, Object right) {
		return Pred.of(r -> val(left, r) + " " + op + " " + val(right, r));
	}

	@SuppressWarnings("unchecked")
	static <T> Class<T> typeOf(Object e) {
		if (e instanceof Expression<?> x && x.getJavaType() != null) return (Class<T>) x.getJavaType();
		return e == null ? (Class<T>) Object.class : (Class<T>) e.getClass();
	}

	/**
	 * @param x the expression
	 * @param ascending ascending
	 * @return a new order (3.2 makes one that has its nulls)
	 */
	protected Order order(Expression<?> x, boolean ascending) {
		return new OrderNode(x, ascending);
	}

	// ---- queries

	@Override
	public CriteriaQuery<Object> createQuery() {
		return new QueryNode<>(metamodel, Object.class);
	}

	@Override
	public <T> CriteriaQuery<T> createQuery(Class<T> resultClass) {
		return new QueryNode<>(metamodel, resultClass);
	}

	@Override
	public CriteriaQuery<Tuple> createTupleQuery() {
		return new QueryNode<>(metamodel, Tuple.class);
	}

	@Override
	public <T> CriteriaUpdate<T> createCriteriaUpdate(Class<T> targetEntity) {
		return new WriteNode<>(metamodel, targetEntity, true);
	}

	@Override
	public <T> CriteriaDelete<T> createCriteriaDelete(Class<T> targetEntity) {
		return new WriteNode<>(metamodel, targetEntity, false);
	}

	@Override
	public <Y> CompoundSelection<Y> construct(Class<Y> resultClass, Selection<?>... selections) {
		return new Compound<>(resultClass, List.of(selections), resultClass.getName());
	}

	@Override
	public CompoundSelection<Tuple> tuple(Selection<?>... selections) {
		return new Compound<>(Tuple.class, List.of(selections), null);
	}

	@Override
	public CompoundSelection<Object[]> array(Selection<?>... selections) {
		return new Compound<>(Object[].class, List.of(selections), null);
	}

	/**
	 * @param selections the selections (3.2)
	 * @return a tuple
	 */
	public CompoundSelection<Tuple> tuple(List<Selection<?>> selections) {
		return new Compound<>(Tuple.class, selections, null);
	}

	/**
	 * @param selections the selections (3.2)
	 * @return an array
	 */
	public CompoundSelection<Object[]> array(List<Selection<?>> selections) {
		return new Compound<>(Object[].class, selections, null);
	}

	@Override
	public Order asc(Expression<?> x) {
		return order(x, true);
	}

	@Override
	public Order desc(Expression<?> x) {
		return order(x, false);
	}

	// ---- aggregates

	@Override
	public <N extends Number> Expression<Double> avg(Expression<N> x) {
		return fn(Double.class, "AVG", x);
	}

	@Override
	public <N extends Number> Expression<N> sum(Expression<N> x) {
		return fn(typeOf(x), "SUM", x);
	}

	@Override
	public Expression<Long> sumAsLong(Expression<Integer> x) {
		return fn(Long.class, "SUM", x);
	}

	@Override
	public Expression<Double> sumAsDouble(Expression<Float> x) {
		return fn(Double.class, "SUM", x);
	}

	@Override
	public <N extends Number> Expression<N> max(Expression<N> x) {
		return fn(typeOf(x), "MAX", x);
	}

	@Override
	public <N extends Number> Expression<N> min(Expression<N> x) {
		return fn(typeOf(x), "MIN", x);
	}

	@Override
	public <X extends Comparable<? super X>> Expression<X> greatest(Expression<X> x) {
		return fn(typeOf(x), "MAX", x);
	}

	@Override
	public <X extends Comparable<? super X>> Expression<X> least(Expression<X> x) {
		return fn(typeOf(x), "MIN", x);
	}

	@Override
	public Expression<Long> count(Expression<?> x) {
		return fn(Long.class, "COUNT", x);
	}

	@Override
	public Expression<Long> countDistinct(Expression<?> x) {
		return new Text<>(Long.class, r -> "COUNT(DISTINCT " + val(x, r) + ")");
	}

	/**
	 * EXTRACT(field FROM temporal) of JPQL (3.2: {@code extract(TemporalField, …)})
	 *
	 * @param <N> the class of its value
	 * @param field the field: YEAR, MONTH, DAY, HOUR, MINUTE, SECOND…
	 * @param type the class of its value
	 * @param temporal a date, a time or a timestamp
	 * @return the expression
	 */
	public <N> Expression<N> extract(String field, Class<N> type, Expression<?> temporal) {
		return new Text<>(type, r -> "EXTRACT(" + field + " FROM " + val(temporal, r) + ")");
	}

	// ---- subqueries (L1 of the analysis: those of λORM)

	@Override
	public Predicate exists(Subquery<?> subquery) {
		return Pred.of(r -> "EXISTS " + Node.jpql(subquery, r));
	}

	@Override
	public <Y> Expression<Y> all(Subquery<Y> subquery) {
		return quantified("ALL", subquery);
	}

	@Override
	public <Y> Expression<Y> some(Subquery<Y> subquery) {
		return quantified("SOME", subquery);
	}

	@Override
	public <Y> Expression<Y> any(Subquery<Y> subquery) {
		return quantified("ANY", subquery);
	}

	private static <Y> Expression<Y> quantified(String quantifier, Subquery<Y> subquery) {
		return new Text<>(subquery.getJavaType(), r -> quantifier + " " + Node.jpql(subquery, r));
	}

	// ---- predicates

	@Override
	public Predicate and(Expression<Boolean> x, Expression<Boolean> y) {
		return Pred.of(Predicate.BooleanOperator.AND, List.of(x, y));
	}

	@Override
	public Predicate and(Predicate... restrictions) {
		return Pred.of(Predicate.BooleanOperator.AND, List.of(restrictions));
	}

	/**
	 * @param restrictions the predicates (3.2)
	 * @return their conjunction
	 */
	public Predicate and(List<Predicate> restrictions) {
		return Pred.of(Predicate.BooleanOperator.AND, restrictions);
	}

	@Override
	public Predicate or(Expression<Boolean> x, Expression<Boolean> y) {
		return Pred.of(Predicate.BooleanOperator.OR, List.of(x, y));
	}

	@Override
	public Predicate or(Predicate... restrictions) {
		return Pred.of(Predicate.BooleanOperator.OR, List.of(restrictions));
	}

	/**
	 * @param restrictions the predicates (3.2)
	 * @return their disjunction
	 */
	public Predicate or(List<Predicate> restrictions) {
		return Pred.of(Predicate.BooleanOperator.OR, restrictions);
	}

	@Override
	public Predicate not(Expression<Boolean> restriction) {
		return Pred.of(restriction).not();
	}

	@Override
	public Predicate conjunction() {
		return Pred.of(Predicate.BooleanOperator.AND, List.of());
	}

	@Override
	public Predicate disjunction() {
		return Pred.of(Predicate.BooleanOperator.OR, List.of());
	}

	@Override
	public Predicate isTrue(Expression<Boolean> x) {
		return Pred.of(x);
	}

	@Override
	public Predicate isFalse(Expression<Boolean> x) {
		// a condition: its negation (a condition compared with false is not SQL); a boolean value: compared
		if (x instanceof Predicate p) return p.not();
		return cmp(x, "=", Boolean.FALSE);
	}

	@Override
	public Predicate isNull(Expression<?> x) {
		return Pred.of(r -> val(x, r) + " IS NULL");
	}

	@Override
	public Predicate isNotNull(Expression<?> x) {
		return Pred.of(r -> val(x, r) + " IS NOT NULL");
	}

	@Override
	public Predicate equal(Expression<?> x, Expression<?> y) {
		return cmp(x, "=", y);
	}

	@Override
	public Predicate equal(Expression<?> x, Object y) {
		return y == null ? isNull(x) : cmp(x, "=", y);
	}

	@Override
	public Predicate notEqual(Expression<?> x, Expression<?> y) {
		return cmp(x, "<>", y);
	}

	@Override
	public Predicate notEqual(Expression<?> x, Object y) {
		return y == null ? isNotNull(x) : cmp(x, "<>", y);
	}

	@Override
	public <Y extends Comparable<? super Y>> Predicate greaterThan(Expression<? extends Y> x, Expression<? extends Y> y) {
		return cmp(x, ">", y);
	}

	@Override
	public <Y extends Comparable<? super Y>> Predicate greaterThan(Expression<? extends Y> x, Y y) {
		return cmp(x, ">", y);
	}

	@Override
	public <Y extends Comparable<? super Y>> Predicate greaterThanOrEqualTo(Expression<? extends Y> x, Expression<? extends Y> y) {
		return cmp(x, ">=", y);
	}

	@Override
	public <Y extends Comparable<? super Y>> Predicate greaterThanOrEqualTo(Expression<? extends Y> x, Y y) {
		return cmp(x, ">=", y);
	}

	@Override
	public <Y extends Comparable<? super Y>> Predicate lessThan(Expression<? extends Y> x, Expression<? extends Y> y) {
		return cmp(x, "<", y);
	}

	@Override
	public <Y extends Comparable<? super Y>> Predicate lessThan(Expression<? extends Y> x, Y y) {
		return cmp(x, "<", y);
	}

	@Override
	public <Y extends Comparable<? super Y>> Predicate lessThanOrEqualTo(Expression<? extends Y> x, Expression<? extends Y> y) {
		return cmp(x, "<=", y);
	}

	@Override
	public <Y extends Comparable<? super Y>> Predicate lessThanOrEqualTo(Expression<? extends Y> x, Y y) {
		return cmp(x, "<=", y);
	}

	@Override
	public <Y extends Comparable<? super Y>> Predicate between(Expression<? extends Y> v, Expression<? extends Y> x, Expression<? extends Y> y) {
		return Pred.of(r -> val(v, r) + " BETWEEN " + val(x, r) + " AND " + val(y, r));
	}

	@Override
	public <Y extends Comparable<? super Y>> Predicate between(Expression<? extends Y> v, Y x, Y y) {
		return Pred.of(r -> val(v, r) + " BETWEEN " + val(x, r) + " AND " + val(y, r));
	}

	@Override
	public Predicate gt(Expression<? extends Number> x, Expression<? extends Number> y) {
		return cmp(x, ">", y);
	}

	@Override
	public Predicate gt(Expression<? extends Number> x, Number y) {
		return cmp(x, ">", y);
	}

	@Override
	public Predicate ge(Expression<? extends Number> x, Expression<? extends Number> y) {
		return cmp(x, ">=", y);
	}

	@Override
	public Predicate ge(Expression<? extends Number> x, Number y) {
		return cmp(x, ">=", y);
	}

	@Override
	public Predicate lt(Expression<? extends Number> x, Expression<? extends Number> y) {
		return cmp(x, "<", y);
	}

	@Override
	public Predicate lt(Expression<? extends Number> x, Number y) {
		return cmp(x, "<", y);
	}

	@Override
	public Predicate le(Expression<? extends Number> x, Expression<? extends Number> y) {
		return cmp(x, "<=", y);
	}

	@Override
	public Predicate le(Expression<? extends Number> x, Number y) {
		return cmp(x, "<=", y);
	}

	// ---- arithmetic

	@Override
	public Expression<Integer> sign(Expression<? extends Number> x) {
		return fn(Integer.class, "SIGN", x);
	}

	@Override
	public <N extends Number> Expression<N> neg(Expression<N> x) {
		return new Text<>(typeOf(x), r -> "-" + val(x, r));
	}

	@Override
	public <N extends Number> Expression<N> abs(Expression<N> x) {
		return fn(typeOf(x), "ABS", x);
	}

	@Override
	public <N extends Number> Expression<N> ceiling(Expression<N> x) {
		return fn(typeOf(x), "CEILING", x);
	}

	@Override
	public <N extends Number> Expression<N> floor(Expression<N> x) {
		return fn(typeOf(x), "FLOOR", x);
	}

	@Override
	public <N extends Number> Expression<N> sum(Expression<? extends N> x, Expression<? extends N> y) {
		return op(typeOf(x), x, "+", y);
	}

	@Override
	public <N extends Number> Expression<N> sum(Expression<? extends N> x, N y) {
		return op(typeOf(x), x, "+", y);
	}

	@Override
	public <N extends Number> Expression<N> sum(N x, Expression<? extends N> y) {
		return op(typeOf(y), x, "+", y);
	}

	@Override
	public <N extends Number> Expression<N> prod(Expression<? extends N> x, Expression<? extends N> y) {
		return op(typeOf(x), x, "*", y);
	}

	@Override
	public <N extends Number> Expression<N> prod(Expression<? extends N> x, N y) {
		return op(typeOf(x), x, "*", y);
	}

	@Override
	public <N extends Number> Expression<N> prod(N x, Expression<? extends N> y) {
		return op(typeOf(y), x, "*", y);
	}

	@Override
	public <N extends Number> Expression<N> diff(Expression<? extends N> x, Expression<? extends N> y) {
		return op(typeOf(x), x, "-", y);
	}

	@Override
	public <N extends Number> Expression<N> diff(Expression<? extends N> x, N y) {
		return op(typeOf(x), x, "-", y);
	}

	@Override
	public <N extends Number> Expression<N> diff(N x, Expression<? extends N> y) {
		return op(typeOf(y), x, "-", y);
	}

	@Override
	public Expression<Number> quot(Expression<? extends Number> x, Expression<? extends Number> y) {
		return op(Number.class, x, "/", y);
	}

	@Override
	public Expression<Number> quot(Expression<? extends Number> x, Number y) {
		return op(Number.class, x, "/", y);
	}

	@Override
	public Expression<Number> quot(Number x, Expression<? extends Number> y) {
		return op(Number.class, x, "/", y);
	}

	@Override
	public Expression<Integer> mod(Expression<Integer> x, Expression<Integer> y) {
		return fn(Integer.class, "MOD", x, y);
	}

	@Override
	public Expression<Integer> mod(Expression<Integer> x, Integer y) {
		return fn(Integer.class, "MOD", x, y);
	}

	@Override
	public Expression<Integer> mod(Integer x, Expression<Integer> y) {
		return fn(Integer.class, "MOD", x, y);
	}

	@Override
	public Expression<Double> sqrt(Expression<? extends Number> x) {
		return fn(Double.class, "SQRT", x);
	}

	@Override
	public Expression<Double> exp(Expression<? extends Number> x) {
		return fn(Double.class, "EXP", x);
	}

	@Override
	public Expression<Double> ln(Expression<? extends Number> x) {
		return fn(Double.class, "LN", x);
	}

	@Override
	public Expression<Double> power(Expression<? extends Number> x, Expression<? extends Number> y) {
		return fn(Double.class, "POWER", x, y);
	}

	@Override
	public Expression<Double> power(Expression<? extends Number> x, Number y) {
		return fn(Double.class, "POWER", x, y);
	}

	@Override
	public <T extends Number> Expression<T> round(Expression<T> x, Integer n) {
		return fn(typeOf(x), "ROUND", x, n);
	}

	// ---- conversions: the same value for λORM, of another class

	@Override
	public Expression<Long> toLong(Expression<? extends Number> number) {
		return number.as(Long.class);
	}

	@Override
	public Expression<Integer> toInteger(Expression<? extends Number> number) {
		return number.as(Integer.class);
	}

	@Override
	public Expression<Float> toFloat(Expression<? extends Number> number) {
		return number.as(Float.class);
	}

	@Override
	public Expression<Double> toDouble(Expression<? extends Number> number) {
		return number.as(Double.class);
	}

	@Override
	public Expression<BigDecimal> toBigDecimal(Expression<? extends Number> number) {
		return number.as(BigDecimal.class);
	}

	@Override
	public Expression<BigInteger> toBigInteger(Expression<? extends Number> number) {
		return number.as(BigInteger.class);
	}

	@Override
	public Expression<String> toString(Expression<Character> character) {
		return character.as(String.class);
	}

	// ---- literals and parameters

	@Override
	public <T> Expression<T> literal(T value) {
		if (value == null) throw new IllegalArgumentException("a literal is not null: nullLiteral");
		return new Text<>(typeOf(value), r -> r.value(value));
	}

	@Override
	public <T> Expression<T> nullLiteral(Class<T> resultClass) {
		return new Text<>(resultClass, r -> "NULL");
	}

	@Override
	public <T> ParameterExpression<T> parameter(Class<T> paramClass) {
		return new Param<>(paramClass, "param" + parameters.getAndIncrement());
	}

	@Override
	public <T> ParameterExpression<T> parameter(Class<T> paramClass, String name) {
		return new Param<>(paramClass, name);
	}

	// ---- collections: λORM needs subqueries for them (the planner says it)

	@Override
	public <C extends Collection<?>> Predicate isEmpty(Expression<C> collection) {
		return Pred.of(r -> val(collection, r) + " IS EMPTY");
	}

	@Override
	public <C extends Collection<?>> Predicate isNotEmpty(Expression<C> collection) {
		return Pred.of(r -> val(collection, r) + " IS NOT EMPTY");
	}

	@Override
	public <C extends Collection<?>> Expression<Integer> size(Expression<C> collection) {
		return fn(Integer.class, "SIZE", collection);
	}

	@Override
	public <C extends Collection<?>> Expression<Integer> size(C collection) {
		return literal(collection.size());
	}

	@Override
	public <E, C extends Collection<E>> Predicate isMember(Expression<E> elem, Expression<C> collection) {
		return Pred.of(r -> val(elem, r) + " MEMBER OF " + val(collection, r));
	}

	@Override
	public <E, C extends Collection<E>> Predicate isMember(E elem, Expression<C> collection) {
		return Pred.of(r -> val(elem, r) + " MEMBER OF " + val(collection, r));
	}

	@Override
	public <E, C extends Collection<E>> Predicate isNotMember(Expression<E> elem, Expression<C> collection) {
		return isMember(elem, collection).not();
	}

	@Override
	public <E, C extends Collection<E>> Predicate isNotMember(E elem, Expression<C> collection) {
		return isMember(elem, collection).not();
	}

	@Override
	public <V, M extends Map<?, V>> Expression<Collection<V>> values(M map) {
		throw new UnsupportedOperationException("values of a Map are not supported");
	}

	@Override
	public <K, M extends Map<K, ?>> Expression<Set<K>> keys(M map) {
		throw new UnsupportedOperationException("keys of a Map are not supported");
	}

	// ---- strings

	private static String escape(char c) {
		return "'" + (c == '\'' ? "''" : String.valueOf(c)) + "'";
	}

	@Override
	public Predicate like(Expression<String> x, Expression<String> pattern) {
		return cmp(x, "LIKE", pattern);
	}

	@Override
	public Predicate like(Expression<String> x, String pattern) {
		return cmp(x, "LIKE", pattern);
	}

	@Override
	public Predicate like(Expression<String> x, Expression<String> pattern, Expression<Character> escapeChar) {
		return Pred.of(r -> val(x, r) + " LIKE " + val(pattern, r) + " ESCAPE " + val(escapeChar, r));
	}

	@Override
	public Predicate like(Expression<String> x, Expression<String> pattern, char escapeChar) {
		return Pred.of(r -> val(x, r) + " LIKE " + val(pattern, r) + " ESCAPE " + escape(escapeChar));
	}

	@Override
	public Predicate like(Expression<String> x, String pattern, Expression<Character> escapeChar) {
		return Pred.of(r -> val(x, r) + " LIKE " + val(pattern, r) + " ESCAPE " + val(escapeChar, r));
	}

	@Override
	public Predicate like(Expression<String> x, String pattern, char escapeChar) {
		return Pred.of(r -> val(x, r) + " LIKE " + val(pattern, r) + " ESCAPE " + escape(escapeChar));
	}

	@Override
	public Predicate notLike(Expression<String> x, Expression<String> pattern) {
		return cmp(x, "NOT LIKE", pattern);
	}

	@Override
	public Predicate notLike(Expression<String> x, String pattern) {
		return cmp(x, "NOT LIKE", pattern);
	}

	@Override
	public Predicate notLike(Expression<String> x, Expression<String> pattern, Expression<Character> escapeChar) {
		return like(x, pattern, escapeChar).not();
	}

	@Override
	public Predicate notLike(Expression<String> x, Expression<String> pattern, char escapeChar) {
		return like(x, pattern, escapeChar).not();
	}

	@Override
	public Predicate notLike(Expression<String> x, String pattern, Expression<Character> escapeChar) {
		return like(x, pattern, escapeChar).not();
	}

	@Override
	public Predicate notLike(Expression<String> x, String pattern, char escapeChar) {
		return like(x, pattern, escapeChar).not();
	}

	@Override
	public Expression<String> concat(Expression<String> x, Expression<String> y) {
		return fn(String.class, "CONCAT", x, y);
	}

	@Override
	public Expression<String> concat(Expression<String> x, String y) {
		return fn(String.class, "CONCAT", x, y);
	}

	@Override
	public Expression<String> concat(String x, Expression<String> y) {
		return fn(String.class, "CONCAT", x, y);
	}

	/**
	 * @param expressions the texts (3.2)
	 * @return their concatenation
	 */
	public Expression<String> concat(List<Expression<String>> expressions) {
		return fn(String.class, "CONCAT", expressions.toArray());
	}

	@Override
	public Expression<String> substring(Expression<String> x, Expression<Integer> from) {
		return fn(String.class, "SUBSTRING", x, from);
	}

	@Override
	public Expression<String> substring(Expression<String> x, int from) {
		return fn(String.class, "SUBSTRING", x, from);
	}

	@Override
	public Expression<String> substring(Expression<String> x, Expression<Integer> from, Expression<Integer> len) {
		return fn(String.class, "SUBSTRING", x, from, len);
	}

	@Override
	public Expression<String> substring(Expression<String> x, int from, int len) {
		return fn(String.class, "SUBSTRING", x, from, len);
	}

	@Override
	public Expression<String> trim(Expression<String> x) {
		return fn(String.class, "TRIM", x);
	}

	@Override
	public Expression<String> trim(Trimspec ts, Expression<String> x) {
		if (ts != Trimspec.BOTH) return new Text<>(String.class, r -> "TRIM(" + ts + " FROM " + val(x, r) + ")");
		return trim(x);
	}

	@Override
	public Expression<String> trim(Expression<Character> t, Expression<String> x) {
		return new Text<>(String.class, r -> "TRIM(" + val(t, r) + " FROM " + val(x, r) + ")");
	}

	@Override
	public Expression<String> trim(Trimspec ts, Expression<Character> t, Expression<String> x) {
		return new Text<>(String.class, r -> "TRIM(" + ts + " " + val(t, r) + " FROM " + val(x, r) + ")");
	}

	@Override
	public Expression<String> trim(char t, Expression<String> x) {
		return new Text<>(String.class, r -> "TRIM(" + escape(t) + " FROM " + val(x, r) + ")");
	}

	@Override
	public Expression<String> trim(Trimspec ts, char t, Expression<String> x) {
		return new Text<>(String.class, r -> "TRIM(" + ts + " " + escape(t) + " FROM " + val(x, r) + ")");
	}

	@Override
	public Expression<String> lower(Expression<String> x) {
		return fn(String.class, "LOWER", x);
	}

	@Override
	public Expression<String> upper(Expression<String> x) {
		return fn(String.class, "UPPER", x);
	}

	@Override
	public Expression<Integer> length(Expression<String> x) {
		return fn(Integer.class, "LENGTH", x);
	}

	/**
	 * @param x a text
	 * @param len how many characters (3.2)
	 * @return its first characters
	 */
	public Expression<String> left(Expression<String> x, int len) {
		return fn(String.class, "LEFT", x, len);
	}

	/**
	 * @param x a text
	 * @param len how many characters (3.2)
	 * @return its first characters
	 */
	public Expression<String> left(Expression<String> x, Expression<Integer> len) {
		return fn(String.class, "LEFT", x, len);
	}

	/**
	 * @param x a text
	 * @param len how many characters (3.2)
	 * @return its last characters
	 */
	public Expression<String> right(Expression<String> x, int len) {
		return fn(String.class, "RIGHT", x, len);
	}

	/**
	 * @param x a text
	 * @param len how many characters (3.2)
	 * @return its last characters
	 */
	public Expression<String> right(Expression<String> x, Expression<Integer> len) {
		return fn(String.class, "RIGHT", x, len);
	}

	/**
	 * @param x a text
	 * @param substring what to replace (3.2)
	 * @param replacement what to put
	 * @return the text replaced
	 */
	public Expression<String> replace(Expression<String> x, Expression<String> substring, Expression<String> replacement) {
		return fn(String.class, "REPLACE", x, substring, replacement);
	}

	/**
	 * @param x a text
	 * @param substring what to replace (3.2)
	 * @param replacement what to put
	 * @return the text replaced
	 */
	public Expression<String> replace(Expression<String> x, String substring, Expression<String> replacement) {
		return fn(String.class, "REPLACE", x, substring, replacement);
	}

	/**
	 * @param x a text
	 * @param substring what to replace (3.2)
	 * @param replacement what to put
	 * @return the text replaced
	 */
	public Expression<String> replace(Expression<String> x, Expression<String> substring, String replacement) {
		return fn(String.class, "REPLACE", x, substring, replacement);
	}

	/**
	 * @param x a text
	 * @param substring what to replace (3.2)
	 * @param replacement what to put
	 * @return the text replaced
	 */
	public Expression<String> replace(Expression<String> x, String substring, String replacement) {
		return fn(String.class, "REPLACE", x, substring, replacement);
	}

	@Override
	public Expression<Integer> locate(Expression<String> x, Expression<String> pattern) {
		return fn(Integer.class, "LOCATE", pattern, x);
	}

	@Override
	public Expression<Integer> locate(Expression<String> x, String pattern) {
		return fn(Integer.class, "LOCATE", pattern, x);
	}

	@Override
	public Expression<Integer> locate(Expression<String> x, Expression<String> pattern, Expression<Integer> from) {
		return fn(Integer.class, "LOCATE", pattern, x, from);
	}

	@Override
	public Expression<Integer> locate(Expression<String> x, String pattern, int from) {
		return fn(Integer.class, "LOCATE", pattern, x, from);
	}

	// ---- dates

	@Override
	public Expression<Date> currentDate() {
		return new Text<>(Date.class, r -> "CURRENT_DATE");
	}

	@Override
	public Expression<Timestamp> currentTimestamp() {
		return new Text<>(Timestamp.class, r -> "CURRENT_TIMESTAMP");
	}

	@Override
	public Expression<Time> currentTime() {
		return new Text<>(Time.class, r -> "CURRENT_TIME");
	}

	@Override
	public Expression<LocalDate> localDate() {
		return new Text<>(LocalDate.class, r -> "LOCAL DATE");
	}

	@Override
	public Expression<LocalDateTime> localDateTime() {
		return new Text<>(LocalDateTime.class, r -> "LOCAL DATETIME");
	}

	@Override
	public Expression<LocalTime> localTime() {
		return new Text<>(LocalTime.class, r -> "LOCAL TIME");
	}

	// ---- in, coalesce, nullif, case, function

	@Override
	public <T> In<T> in(Expression<? extends T> expression) {
		return new InNode<>(expression);
	}

	/** x IN (values) */
	static final class InNode<T> extends Node<Boolean> implements In<T> {
		private final Expression<? extends T> expression;
		private final List<Object> values = new ArrayList<>();
		private final boolean negated;

		InNode(Expression<? extends T> expression) {
			this(expression, false);
		}

		private InNode(Expression<? extends T> expression, boolean negated) {
			super(Boolean.class);
			this.expression = expression;
			this.negated = negated;
		}

		@Override
		String jpql(Render r) {
			List<String> parts = new ArrayList<>();
			for (Object v : values) parts.add(val(v, r));
			String in = val(expression, r) + (negated ? " NOT IN (" : " IN (") + String.join(", ", parts) + ")";
			return values.isEmpty() ? (negated ? "1 = 1" : "1 = 0") : in;
		}

		@Override
		@SuppressWarnings("unchecked")
		public Expression<T> getExpression() {
			return (Expression<T>) expression;
		}

		@Override
		public In<T> value(T value) {
			values.add(value);
			return this;
		}

		@Override
		public In<T> value(Expression<? extends T> value) {
			values.add(value);
			return this;
		}

		@Override
		public BooleanOperator getOperator() {
			return BooleanOperator.AND;
		}

		@Override
		public boolean isNegated() {
			return negated;
		}

		@Override
		public List<Expression<Boolean>> getExpressions() {
			return List.of();
		}

		@Override
		public Predicate not() {
			InNode<T> n = new InNode<>(expression, !negated);
			n.values.addAll(values);
			return n;
		}
	}

	@Override
	public <Y> Expression<Y> coalesce(Expression<? extends Y> x, Expression<? extends Y> y) {
		return fn(typeOf(x), "COALESCE", x, y);
	}

	@Override
	public <Y> Expression<Y> coalesce(Expression<? extends Y> x, Y y) {
		return fn(typeOf(x), "COALESCE", x, y);
	}

	@Override
	public <Y> Expression<Y> nullif(Expression<Y> x, Expression<?> y) {
		return fn(typeOf(x), "NULLIF", x, y);
	}

	@Override
	public <Y> Expression<Y> nullif(Expression<Y> x, Y y) {
		return fn(typeOf(x), "NULLIF", x, y);
	}

	@Override
	public <T> Coalesce<T> coalesce() {
		return new CoalesceNode<>();
	}

	/** COALESCE(values) */
	static final class CoalesceNode<T> extends Node<T> implements Coalesce<T> {
		private final List<Object> values = new ArrayList<>();

		@SuppressWarnings("unchecked")
		CoalesceNode() {
			super((Class<T>) Object.class);
		}

		@Override
		String jpql(Render r) {
			List<String> parts = new ArrayList<>();
			for (Object v : values) parts.add(val(v, r));
			return "COALESCE(" + String.join(", ", parts) + ")";
		}

		@Override
		public Coalesce<T> value(T value) {
			values.add(value);
			return this;
		}

		@Override
		public Coalesce<T> value(Expression<? extends T> value) {
			values.add(value);
			return this;
		}
	}

	@Override
	public <C, R> SimpleCase<C, R> selectCase(Expression<? extends C> expression) {
		return new SimpleCaseNode<>(expression);
	}

	/** CASE x WHEN … THEN … ELSE … END (λORM has none: the planner says it) */
	static final class SimpleCaseNode<C, R> extends Node<R> implements SimpleCase<C, R> {
		private final Expression<? extends C> expression;
		private final List<Object[]> whens = new ArrayList<>();
		private Object otherwise;

		@SuppressWarnings("unchecked")
		SimpleCaseNode(Expression<? extends C> expression) {
			super((Class<R>) Object.class);
			this.expression = expression;
		}

		@Override
		String jpql(Render r) {
			StringBuilder b = new StringBuilder("CASE ").append(val(expression, r));
			for (Object[] w : whens) b.append(" WHEN ").append(val(w[0], r)).append(" THEN ").append(val(w[1], r));
			return b.append(" ELSE ").append(val(otherwise, r)).append(" END").toString();
		}

		@Override
		@SuppressWarnings("unchecked")
		public Expression<C> getExpression() {
			return (Expression<C>) expression;
		}

		@Override
		public SimpleCase<C, R> when(C condition, R result) {
			whens.add(new Object[] { condition, result });
			return this;
		}

		@Override
		public SimpleCase<C, R> when(C condition, Expression<? extends R> result) {
			whens.add(new Object[] { condition, result });
			return this;
		}

		@Override
		public SimpleCase<C, R> when(Expression<? extends C> condition, R result) {
			whens.add(new Object[] { condition, result });
			return this;
		}

		@Override
		public SimpleCase<C, R> when(Expression<? extends C> condition, Expression<? extends R> result) {
			whens.add(new Object[] { condition, result });
			return this;
		}

		@Override
		public Expression<R> otherwise(R result) {
			this.otherwise = result;
			return this;
		}

		@Override
		public Expression<R> otherwise(Expression<? extends R> result) {
			this.otherwise = result;
			return this;
		}
	}

	@Override
	public <R> Case<R> selectCase() {
		return new CaseNode<>();
	}

	/** CASE WHEN … THEN … ELSE … END (λORM has none: the planner says it) */
	static final class CaseNode<R> extends Node<R> implements Case<R> {
		private final List<Object[]> whens = new ArrayList<>();
		private Object otherwise;

		@SuppressWarnings("unchecked")
		CaseNode() {
			super((Class<R>) Object.class);
		}

		@Override
		String jpql(Render r) {
			StringBuilder b = new StringBuilder("CASE");
			for (Object[] w : whens) b.append(" WHEN ").append(val(w[0], r)).append(" THEN ").append(val(w[1], r));
			return b.append(" ELSE ").append(val(otherwise, r)).append(" END").toString();
		}

		@Override
		public Case<R> when(Expression<Boolean> condition, R result) {
			whens.add(new Object[] { condition, result });
			return this;
		}

		@Override
		public Case<R> when(Expression<Boolean> condition, Expression<? extends R> result) {
			whens.add(new Object[] { condition, result });
			return this;
		}

		@Override
		public Expression<R> otherwise(R result) {
			this.otherwise = result;
			return this;
		}

		@Override
		public Expression<R> otherwise(Expression<? extends R> result) {
			this.otherwise = result;
			return this;
		}
	}

	@Override
	public <T> Expression<T> function(String name, Class<T> type, Expression<?>... args) {
		List<Expression<?>> list = List.of(args);
		return new Text<>(type, r -> {
			List<String> parts = new ArrayList<>();
			parts.add("'" + name.replace("'", "''") + "'");
			for (Expression<?> a : list) parts.add(val(a, r));
			return "FUNCTION(" + String.join(", ", parts) + ")";
		});
	}

	// ---- treat: not there

	@Override
	public <X, T, V extends T> Join<X, V> treat(Join<X, T> join, Class<V> type) {
		throw new UnsupportedOperationException("TREAT is not supported");
	}

	@Override
	public <X, T, E extends T> CollectionJoin<X, E> treat(CollectionJoin<X, T> join, Class<E> type) {
		throw new UnsupportedOperationException("TREAT is not supported");
	}

	@Override
	public <X, T, E extends T> SetJoin<X, E> treat(SetJoin<X, T> join, Class<E> type) {
		throw new UnsupportedOperationException("TREAT is not supported");
	}

	@Override
	public <X, T, E extends T> ListJoin<X, E> treat(ListJoin<X, T> join, Class<E> type) {
		throw new UnsupportedOperationException("TREAT is not supported");
	}

	@Override
	public <X, K, T, V extends T> MapJoin<X, K, V> treat(MapJoin<X, K, T> join, Class<V> type) {
		throw new UnsupportedOperationException("TREAT is not supported");
	}

	@Override
	public <X, T extends X> Path<T> treat(Path<X> path, Class<T> type) {
		throw new UnsupportedOperationException("TREAT is not supported");
	}

	@Override
	public <X, T extends X> Root<T> treat(Root<X> root, Class<T> type) {
		throw new UnsupportedOperationException("TREAT is not supported");
	}
}
