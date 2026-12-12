package io.github.lambdaorm.gateway.jpa;

import io.github.lambdaorm.gateway.jpa.adapter.criteria.Builder;
import jakarta.persistence.criteria.CriteriaSelect;
import jakarta.persistence.criteria.Expression;
import jakarta.persistence.criteria.Nulls;
import jakarta.persistence.criteria.Order;
import jakarta.persistence.criteria.TemporalField;
import jakarta.persistence.metamodel.Metamodel;
import java.time.temporal.Temporal;

/**
 * The CriteriaBuilder of Jakarta Persistence 3.2: the one of 3.1, the orders with their nulls (λORM orders them as
 * its source: NONE), and what λORM has not (the set operations, EXTRACT).
 */
final class Builder32 extends Builder {
	Builder32(Metamodel metamodel) {
		super(metamodel);
	}

	@Override
	protected Order order(Expression<?> x, boolean ascending) {
		return new Order32(x, ascending);
	}

	@Override
	public Order asc(Expression<?> expression, Nulls nullPrecedence) {
		return asc(expression);
	}

	@Override
	public Order desc(Expression<?> expression, Nulls nullPrecedence) {
		return desc(expression);
	}

	private static UnsupportedOperationException sets() {
		return new UnsupportedOperationException("UNION, INTERSECT and EXCEPT are not there: λORM has no set operations (L2 of the analysis)");
	}

	@Override
	public <T> CriteriaSelect<T> union(CriteriaSelect<? extends T> left, CriteriaSelect<? extends T> right) {
		throw sets();
	}

	@Override
	public <T> CriteriaSelect<T> unionAll(CriteriaSelect<? extends T> left, CriteriaSelect<? extends T> right) {
		throw sets();
	}

	@Override
	public <T> CriteriaSelect<T> intersect(CriteriaSelect<? super T> left, CriteriaSelect<? super T> right) {
		throw sets();
	}

	@Override
	public <T> CriteriaSelect<T> intersectAll(CriteriaSelect<? super T> left, CriteriaSelect<? super T> right) {
		throw sets();
	}

	@Override
	public <T> CriteriaSelect<T> except(CriteriaSelect<T> left, CriteriaSelect<?> right) {
		throw sets();
	}

	@Override
	public <T> CriteriaSelect<T> exceptAll(CriteriaSelect<T> left, CriteriaSelect<?> right) {
		throw sets();
	}

	@Override
	public <N, T extends Temporal> Expression<N> extract(TemporalField<N, T> field, Expression<T> temporal) {
		// EXTRACT(field FROM x) of JPQL: the planner reads it as the function of its field
		@SuppressWarnings("unchecked")
		Class<N> type = (Class<N>) (Class<?>) Integer.class;
		return extract(field.toString().toUpperCase(java.util.Locale.ROOT), type, temporal);
	}
}
