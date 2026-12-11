package io.github.lambdaorm.gateway.jpa.adapter.criteria;

import jakarta.persistence.criteria.Expression;
import jakarta.persistence.criteria.Predicate;
import jakarta.persistence.criteria.Selection;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collection;
import java.util.List;

/**
 * An expression of Criteria: it writes itself as JPQL. Its methods of 3.2 whose types are in 3.1 (equalTo,
 * notEqualTo, cast) are here too.
 *
 * @param <T> the class of its value
 */
abstract class Node<T> implements Expression<T> {
	private final Class<? extends T> type;
	private String alias;

	Node(Class<? extends T> type) {
		this.type = type;
	}

	/** @return it as JPQL */
	abstract String jpql(Render r);

	/** @return a selection as JPQL: its expression and its alias */
	String selection(Render r) {
		return alias == null ? jpql(r) : jpql(r) + " AS " + alias;
	}

	static String jpql(Expression<?> e, Render r) {
		if (e == null) return "NULL";
		if (e instanceof Node<?> n) return n.jpql(r);
		throw new IllegalArgumentException("an expression of another provider: " + e);
	}

	@Override
	public Class<? extends T> getJavaType() {
		return type;
	}

	@Override
	public String getAlias() {
		return alias;
	}

	@Override
	public Selection<T> alias(String name) {
		this.alias = name;
		return this;
	}

	@Override
	public boolean isCompoundSelection() {
		return false;
	}

	@Override
	public List<Selection<?>> getCompoundSelectionItems() {
		throw new IllegalStateException("not a compound selection");
	}

	@Override
	public Predicate isNull() {
		return Pred.of(r -> jpql(r) + " IS NULL");
	}

	@Override
	public Predicate isNotNull() {
		return Pred.of(r -> jpql(r) + " IS NOT NULL");
	}

	@Override
	public Predicate in(Object... values) {
		return in(Arrays.asList(values));
	}

	@Override
	public Predicate in(Expression<?>... values) {
		List<Expression<?>> list = List.of(values);
		return Pred.of(r -> {
			List<String> items = new ArrayList<>();
			for (Expression<?> v : list) items.add(jpql(v, r));
			return jpql(r) + " IN (" + String.join(", ", items) + ")";
		});
	}

	@Override
	public Predicate in(Collection<?> values) {
		List<Object> list = new ArrayList<>(values);
		return Pred.of(r -> jpql(r) + " IN " + r.value(list));
	}

	@Override
	public Predicate in(Expression<Collection<?>> values) {
		return Pred.of(r -> jpql(r) + " IN " + jpql(values, r));
	}

	@Override
	@SuppressWarnings("unchecked")
	public <X> Expression<X> as(Class<X> cls) {
		Node<T> self = this;
		return new Node<X>(cls) {
			@Override
			String jpql(Render r) {
				return self.jpql(r);
			}
		};
	}

	/**
	 * @param value a value or an expression
	 * @return a predicate: this equals it (3.2)
	 */
	public Predicate equalTo(Object value) {
		return Pred.of(r -> jpql(r) + " = " + (value instanceof Expression<?> e ? jpql(e, r) : r.value(value)));
	}

	/**
	 * @param value an expression
	 * @return a predicate: this equals it (3.2)
	 */
	public Predicate equalTo(Expression<?> value) {
		return equalTo((Object) value);
	}

	/**
	 * @param value a value or an expression
	 * @return a predicate: this is not it (3.2)
	 */
	public Predicate notEqualTo(Object value) {
		return Pred.of(r -> jpql(r) + " <> " + (value instanceof Expression<?> e ? jpql(e, r) : r.value(value)));
	}

	/**
	 * @param value an expression
	 * @return a predicate: this is not it (3.2)
	 */
	public Predicate notEqualTo(Expression<?> value) {
		return notEqualTo((Object) value);
	}

	/**
	 * @param <X> the class
	 * @param cls the class
	 * @return this, cast (3.2): the same value for λORM
	 */
	public <X> Expression<X> cast(Class<X> cls) {
		return as(cls);
	}

	@Override
	public String toString() {
		return jpql(new Render());
	}
}
