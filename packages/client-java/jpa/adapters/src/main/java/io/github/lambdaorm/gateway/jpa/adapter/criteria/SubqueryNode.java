package io.github.lambdaorm.gateway.jpa.adapter.criteria;

import jakarta.persistence.criteria.AbstractQuery;
import jakarta.persistence.criteria.CollectionJoin;
import jakarta.persistence.criteria.CommonAbstractCriteria;
import jakarta.persistence.criteria.Expression;
import jakarta.persistence.criteria.Join;
import jakarta.persistence.criteria.ListJoin;
import jakarta.persistence.criteria.MapJoin;
import jakarta.persistence.criteria.Predicate;
import jakarta.persistence.criteria.Root;
import jakarta.persistence.criteria.SetJoin;
import jakarta.persistence.criteria.Subquery;
import jakarta.persistence.metamodel.EntityType;
import jakarta.persistence.metamodel.Metamodel;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

/**
 * A subquery of Criteria: written as {@code (SELECT … FROM … WHERE …)} with the variables of the query that has it, so a
 * path of a root (or a join) of the enclosing query in it is correlated; the planner writes it as a subquery of λORM
 * (L1 of the analysis).
 *
 * @param <T> the class of its value
 */
final class SubqueryNode<T> extends Node<T> implements Subquery<T> {
	private final Metamodel metamodel;
	private final CommonAbstractCriteria parent;
	private final List<RootNode<?>> roots = new ArrayList<>();
	private Expression<T> selection;
	private Predicate where;
	private final List<Expression<?>> groupBy = new ArrayList<>();
	private Predicate having;
	private boolean distinct;

	SubqueryNode(Metamodel metamodel, Class<T> type, CommonAbstractCriteria parent) {
		super(type);
		this.metamodel = metamodel;
		this.parent = parent;
	}

	@Override
	String jpql(Render r) {
		if (roots.size() != 1) throw new IllegalStateException("a subquery of Criteria has one root (from), it has " + roots.size());
		RootNode<?> root = roots.get(0);
		StringBuilder q = new StringBuilder("(SELECT ");
		if (distinct) q.append("DISTINCT ");
		q.append(selection == null ? r.variable(root) : Node.jpql(selection, r));
		q.append(" FROM ").append(root.entity()).append(' ').append(r.variable(root));
		root.joins(r, q);
		// a correlated root: the same entity as the one of the enclosing query (c2 = c)
		List<String> conditions = new ArrayList<>();
		if (root.isCorrelated()) conditions.add(r.variable(root) + " = " + r.variable(root.getCorrelationParent()));
		if (where != null) conditions.add(Node.jpql(where, r));
		if (!conditions.isEmpty()) q.append(" WHERE ").append(String.join(" AND ", conditions));
		if (!groupBy.isEmpty()) {
			List<String> g = new ArrayList<>();
			for (Expression<?> e : groupBy) g.add(Node.jpql(e, r));
			q.append(" GROUP BY ").append(String.join(", ", g));
		}
		if (having != null) q.append(" HAVING ").append(Node.jpql(having, r));
		return q.append(')').toString();
	}

	@Override
	public Subquery<T> select(Expression<T> expression) {
		this.selection = expression;
		return this;
	}

	@Override
	public Subquery<T> where(Expression<Boolean> restriction) {
		this.where = restriction == null ? null : Pred.of(restriction);
		return this;
	}

	@Override
	public Subquery<T> where(Predicate... restrictions) {
		return where(List.of(restrictions));
	}

	/**
	 * @param restrictions the conditions, all of them (3.2)
	 * @return this
	 */
	public Subquery<T> where(List<Predicate> restrictions) {
		this.where = restrictions.isEmpty() ? null : Pred.of(Predicate.BooleanOperator.AND, restrictions);
		return this;
	}

	@Override
	public Subquery<T> groupBy(Expression<?>... grouping) {
		return groupBy(List.of(grouping));
	}

	@Override
	public Subquery<T> groupBy(List<Expression<?>> grouping) {
		groupBy.clear();
		groupBy.addAll(grouping);
		return this;
	}

	@Override
	public Subquery<T> having(Expression<Boolean> restriction) {
		this.having = restriction == null ? null : Pred.of(restriction);
		return this;
	}

	@Override
	public Subquery<T> having(Predicate... restrictions) {
		return having(List.of(restrictions));
	}

	/**
	 * @param restrictions the conditions of the groups (3.2)
	 * @return this
	 */
	public Subquery<T> having(List<Predicate> restrictions) {
		this.having = restrictions.isEmpty() ? null : Pred.of(Predicate.BooleanOperator.AND, restrictions);
		return this;
	}

	@Override
	public Subquery<T> distinct(boolean distinct) {
		this.distinct = distinct;
		return this;
	}

	// a root of the enclosing query, correlated: a root of the subquery of the same entity, equal to it (JPA 6.3.11);
	// a join of the enclosing query: its paths are written with its variable there

	@Override
	@SuppressWarnings("unchecked")
	public <Y> Root<Y> correlate(Root<Y> parentRoot) {
		RootNode<Y> root = new RootNode<>(metamodel, (Class<Y>) parentRoot.getJavaType());
		root.correlate(parentRoot);
		roots.add(root);
		return root;
	}

	@Override
	public <X, Y> Join<X, Y> correlate(Join<X, Y> parentJoin) {
		return parentJoin;
	}

	@Override
	public <X, Y> CollectionJoin<X, Y> correlate(CollectionJoin<X, Y> parentCollection) {
		return parentCollection;
	}

	@Override
	public <X, Y> SetJoin<X, Y> correlate(SetJoin<X, Y> parentSet) {
		return parentSet;
	}

	@Override
	public <X, Y> ListJoin<X, Y> correlate(ListJoin<X, Y> parentList) {
		return parentList;
	}

	@Override
	public <X, K, V> MapJoin<X, K, V> correlate(MapJoin<X, K, V> parentMap) {
		return parentMap;
	}

	@Override
	public Set<Join<?, ?>> getCorrelatedJoins() {
		return Set.of();
	}

	@Override
	public AbstractQuery<?> getParent() {
		return parent instanceof AbstractQuery<?> q ? q : null;
	}

	@Override
	public CommonAbstractCriteria getContainingQuery() {
		return parent;
	}

	@Override
	public Expression<T> getSelection() {
		return selection;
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
	public Set<Root<?>> getRoots() {
		return new LinkedHashSet<>(roots);
	}

	@Override
	public Predicate getRestriction() {
		return where;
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
	@SuppressWarnings("unchecked")
	public Class<T> getResultType() {
		return (Class<T>) getJavaType();
	}

	@Override
	public <U> Subquery<U> subquery(Class<U> type) {
		return new SubqueryNode<>(metamodel, type, this);
	}

	/**
	 * @param <U> the class
	 * @param type an entity type (3.2)
	 * @return a subquery of this one
	 */
	public <U> Subquery<U> subquery(EntityType<U> type) {
		return subquery(type.getJavaType());
	}
}
