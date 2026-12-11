package io.github.lambdaorm.gateway.jpa.adapter.criteria;

import jakarta.persistence.criteria.CriteriaDelete;
import jakarta.persistence.criteria.CriteriaUpdate;
import jakarta.persistence.criteria.Expression;
import jakarta.persistence.criteria.Path;
import jakarta.persistence.criteria.Predicate;
import jakarta.persistence.criteria.Root;
import jakarta.persistence.criteria.Subquery;
import jakarta.persistence.metamodel.EntityType;
import jakarta.persistence.metamodel.Metamodel;
import jakarta.persistence.metamodel.SingularAttribute;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * An UPDATE or a DELETE of Criteria, written as JPQL.
 *
 * @param <T> the class of the entity
 */
public final class WriteNode<T> implements CriteriaUpdate<T>, CriteriaDelete<T> {
	private final Metamodel metamodel;
	private final boolean update;
	private RootNode<T> root;
	private final Map<Path<?>, Object> sets = new LinkedHashMap<>();
	private Predicate where;

	WriteNode(Metamodel metamodel, Class<T> entity, boolean update) {
		this.metamodel = metamodel;
		this.update = update;
		this.root = new RootNode<>(metamodel, entity);
	}

	/** @return the statement as JPQL */
	public QueryNode.Written jpql() {
		Render r = new Render();
		StringBuilder q = new StringBuilder();
		String variable = r.variable(root);
		if (update) {
			q.append("UPDATE ").append(root.entity()).append(' ').append(variable).append(" SET ");
			List<String> parts = new ArrayList<>();
			for (Map.Entry<Path<?>, Object> e : sets.entrySet()) {
				Object v = e.getValue();
				parts.add(Node.jpql((Expression<?>) e.getKey(), r) + " = " + (v instanceof Expression<?> x ? Node.jpql(x, r) : v == null ? "NULL" : r.value(v)));
			}
			q.append(String.join(", ", parts));
		} else {
			q.append("DELETE FROM ").append(root.entity()).append(' ').append(variable);
		}
		if (where != null) q.append(" WHERE ").append(Node.jpql(where, r));
		return new QueryNode.Written(q.toString(), r.values());
	}

	/** @return an update (not a delete) */
	public boolean isUpdate() {
		return update;
	}

	@Override
	public Root<T> from(Class<T> entityClass) {
		root = new RootNode<>(metamodel, entityClass);
		return root;
	}

	@Override
	public Root<T> from(EntityType<T> entity) {
		return from(entity.getJavaType());
	}

	@Override
	public Root<T> getRoot() {
		return root;
	}

	@Override
	public <Y, X extends Y> CriteriaUpdate<T> set(SingularAttribute<? super T, Y> attribute, X value) {
		sets.put(root.get(attribute.getName()), value);
		return this;
	}

	@Override
	public <Y> CriteriaUpdate<T> set(SingularAttribute<? super T, Y> attribute, Expression<? extends Y> value) {
		sets.put(root.get(attribute.getName()), value);
		return this;
	}

	@Override
	public <Y, X extends Y> CriteriaUpdate<T> set(Path<Y> attribute, X value) {
		sets.put(attribute, value);
		return this;
	}

	@Override
	public <Y> CriteriaUpdate<T> set(Path<Y> attribute, Expression<? extends Y> value) {
		sets.put(attribute, value);
		return this;
	}

	@Override
	public CriteriaUpdate<T> set(String attributeName, Object value) {
		sets.put(root.get(attributeName), value);
		return this;
	}

	@Override
	public WriteNode<T> where(Expression<Boolean> restriction) {
		this.where = restriction == null ? null : Pred.of(restriction);
		return this;
	}

	@Override
	public WriteNode<T> where(Predicate... restrictions) {
		this.where = restrictions.length == 0 ? null : Pred.of(Predicate.BooleanOperator.AND, List.of(restrictions));
		return this;
	}

	@Override
	public <U> Subquery<U> subquery(Class<U> type) {
		throw new UnsupportedOperationException("subqueries are not there yet: λORM has none (L1 of the analysis)");
	}

	@Override
	public Predicate getRestriction() {
		return where;
	}

	/**
	 * @param <U> the class
	 * @param type an entity type (3.2)
	 * @return never
	 */
	public <U> Subquery<U> subquery(EntityType<U> type) {
		return subquery(type.getJavaType());
	}

	/** @return the parameter expressions of the statement (3.2) */
	@SuppressWarnings({ "unchecked", "rawtypes" })
	public java.util.Set<jakarta.persistence.criteria.ParameterExpression<?>> getParameters() {
		Render r = new Render();
		if (where != null) Node.jpql(where, r);
		return new java.util.LinkedHashSet(r.parameters());
	}
}
