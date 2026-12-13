package io.github.lambdaorm.gateway.jpa.adapter.criteria;

import jakarta.persistence.criteria.CriteriaQuery;
import jakarta.persistence.criteria.Expression;
import jakarta.persistence.criteria.Order;
import jakarta.persistence.criteria.ParameterExpression;
import jakarta.persistence.criteria.Predicate;
import jakarta.persistence.criteria.Root;
import jakarta.persistence.criteria.Selection;
import jakarta.persistence.criteria.Subquery;
import jakarta.persistence.metamodel.EntityType;
import jakarta.persistence.metamodel.Metamodel;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * A query of Criteria: written as a statement of JPQL ({@link #jpql()}), its values as parameters.
 *
 * @param <T> the class of its results
 */
public class QueryNode<T> implements CriteriaQuery<T> {
	private final Metamodel metamodel;
	private final Class<T> resultType;
	private final List<RootNode<?>> roots = new ArrayList<>();
	private Selection<? extends T> selection;
	private Predicate where;
	private final List<Expression<?>> groupBy = new ArrayList<>();
	private Predicate having;
	private final List<Order> orderBy = new ArrayList<>();
	private boolean distinct;

	QueryNode(Metamodel metamodel, Class<T> resultType) {
		this.metamodel = metamodel;
		this.resultType = resultType;
	}

	/**
	 * A statement of JPQL and the values of its parameters.
	 *
	 * @param text the statement
	 * @param values the values of the parameters it has for the values of the query
	 */
	public record Written(String text, Map<String, Object> values) {
	}

	/** @return the query as JPQL */
	public Written jpql() {
		Render r = new Render();
		if (roots.size() != 1) throw new IllegalArgumentException("a query of Criteria has one root (from), it has " + roots.size());
		RootNode<?> root = roots.get(0);
		StringBuilder q = new StringBuilder("SELECT ");
		if (distinct) q.append("DISTINCT ");
		if (selection == null) {
			q.append(r.variable(root));
		} else if (selection instanceof Node<?> n) {
			q.append(n.isCompoundSelection() ? n.jpql(r) : n.selection(r));
		} else {
			throw new IllegalArgumentException("a selection of another provider: " + selection);
		}
		q.append(" FROM ").append(root.entity()).append(' ').append(r.variable(root));
		root.joins(r, q);
		if (where != null) q.append(" WHERE ").append(Node.jpql(where, r));
		if (!groupBy.isEmpty()) {
			List<String> g = new ArrayList<>();
			for (Expression<?> e : groupBy) g.add(Node.jpql(e, r));
			q.append(" GROUP BY ").append(String.join(", ", g));
		}
		if (having != null) q.append(" HAVING ").append(Node.jpql(having, r));
		if (!orderBy.isEmpty()) {
			List<String> o = new ArrayList<>();
			for (Order order : orderBy) o.add(((OrderNode) order).jpql(r));
			q.append(" ORDER BY ").append(String.join(", ", o));
		}
		return new Written(q.toString(), r.values());
	}

	@Override
	public CriteriaQuery<T> select(Selection<? extends T> selection) {
		if (selection != null && selection.isCompoundSelection()) aliases(selection.getCompoundSelectionItems());
		this.selection = selection;
		return this;
	}

	/** The items of a selection have different aliases */
	private static void aliases(List<Selection<?>> items) {
		java.util.Set<String> seen = new java.util.HashSet<>();
		for (Selection<?> item : items) {
			String alias = item.getAlias();
			if (alias != null && !seen.add(alias)) throw new IllegalArgumentException("two items of the selection have the alias " + alias);
		}
	}

	@Override
	@SuppressWarnings({ "unchecked", "rawtypes" })
	public CriteriaQuery<T> multiselect(Selection<?>... selections) {
		return multiselect(List.of(selections));
	}

	@Override
	@SuppressWarnings({ "unchecked", "rawtypes" })
	public CriteriaQuery<T> multiselect(List<Selection<?>> selections) {
		aliases(selections);
		if (selections.size() == 1 && resultType != Object[].class && resultType != jakarta.persistence.Tuple.class) {
			this.selection = (Selection<? extends T>) selections.get(0);
		} else {
			String constructor = resultType == Object.class || resultType == Object[].class || resultType == jakarta.persistence.Tuple.class ? null
				: resultType.getName();
			this.selection = new Compound(resultType, selections, constructor);
		}
		return this;
	}

	@Override
	public <X> Root<X> from(Class<X> entityClass) {
		RootNode<X> root = new RootNode<>(metamodel, entityClass);
		roots.add(root);
		return root;
	}

	@Override
	public <X> Root<X> from(EntityType<X> entity) {
		return from(entity.getJavaType());
	}

	@Override
	public CriteriaQuery<T> where(Expression<Boolean> restriction) {
		this.where = restriction == null ? null : Pred.of(restriction);
		return this;
	}

	@Override
	public CriteriaQuery<T> where(Predicate... restrictions) {
		return where(List.of(restrictions));
	}

	/**
	 * @param restrictions the conditions, all of them (3.2)
	 * @return this
	 */
	public CriteriaQuery<T> where(List<Predicate> restrictions) {
		this.where = restrictions.isEmpty() ? null : Pred.of(Predicate.BooleanOperator.AND, restrictions);
		return this;
	}

	@Override
	public CriteriaQuery<T> groupBy(Expression<?>... grouping) {
		return groupBy(List.of(grouping));
	}

	@Override
	public CriteriaQuery<T> groupBy(List<Expression<?>> grouping) {
		groupBy.clear();
		groupBy.addAll(grouping);
		return this;
	}

	@Override
	public CriteriaQuery<T> having(Expression<Boolean> restriction) {
		this.having = restriction == null ? null : Pred.of(restriction);
		return this;
	}

	@Override
	public CriteriaQuery<T> having(Predicate... restrictions) {
		return having(List.of(restrictions));
	}

	/**
	 * @param restrictions the conditions of the groups (3.2)
	 * @return this
	 */
	public CriteriaQuery<T> having(List<Predicate> restrictions) {
		this.having = restrictions.isEmpty() ? null : Pred.of(Predicate.BooleanOperator.AND, restrictions);
		return this;
	}

	@Override
	public CriteriaQuery<T> orderBy(Order... o) {
		return orderBy(List.of(o));
	}

	@Override
	public CriteriaQuery<T> orderBy(List<Order> o) {
		orderBy.clear();
		orderBy.addAll(o);
		return this;
	}

	@Override
	public CriteriaQuery<T> distinct(boolean distinct) {
		this.distinct = distinct;
		return this;
	}

	@Override
	public List<Order> getOrderList() {
		return List.copyOf(orderBy);
	}

	@Override
	@SuppressWarnings({ "unchecked", "rawtypes" })
	public Set<ParameterExpression<?>> getParameters() {
		Render r = new Render();
		try {
			jpqlTo(r);
		} catch (RuntimeException e) {
			// a query not complete yet: the parameters seen
		}
		return new LinkedHashSet(r.parameters());
	}

	private void jpqlTo(Render r) {
		if (where != null) Node.jpql(where, r);
		if (having != null) Node.jpql(having, r);
		if (selection instanceof Node<?> n) n.jpql(r);
	}

	@Override
	@SuppressWarnings({ "unchecked", "rawtypes" })
	public Set<Root<?>> getRoots() {
		return new LinkedHashSet(roots);
	}

	@Override
	@SuppressWarnings("unchecked")
	public Selection<T> getSelection() {
		return (Selection<T>) selection;
	}

	@Override
	public List<Expression<?>> getGroupList() {
		return List.copyOf(groupBy);
	}

	@Override
	public Predicate getGroupRestriction() {
		return having;
	}

	@Override
	public boolean isDistinct() {
		return distinct;
	}

	@Override
	public Class<T> getResultType() {
		return resultType;
	}

	@Override
	public <U> Subquery<U> subquery(Class<U> type) {
		return new SubqueryNode<>(metamodel, type, this);
	}

	/**
	 * @param <U> the class
	 * @param type an entity type (3.2)
	 * @return a subquery of this query
	 */
	public <U> Subquery<U> subquery(EntityType<U> type) {
		return subquery(type.getJavaType());
	}

	@Override
	public Predicate getRestriction() {
		return where;
	}

	@Override
	public String toString() {
		return jpql().text();
	}
}
