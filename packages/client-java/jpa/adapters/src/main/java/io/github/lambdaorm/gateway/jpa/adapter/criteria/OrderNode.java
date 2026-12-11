package io.github.lambdaorm.gateway.jpa.adapter.criteria;

import jakarta.persistence.criteria.Expression;
import jakarta.persistence.criteria.Order;

/** An order: an expression, ascending or descending */
public class OrderNode implements Order {
	final Expression<?> expression;
	final boolean ascending;

	/**
	 * @param expression the expression
	 * @param ascending ascending
	 */
	public OrderNode(Expression<?> expression, boolean ascending) {
		this.expression = expression;
		this.ascending = ascending;
	}

	String jpql(Render r) {
		return Node.jpql(expression, r) + (ascending ? "" : " DESC");
	}

	@Override
	public Order reverse() {
		return reversed();
	}

	/** @return the order the other way (a subclass gives one of its class) */
	protected OrderNode reversed() {
		return new OrderNode(expression, !ascending);
	}

	@Override
	public boolean isAscending() {
		return ascending;
	}

	@Override
	public Expression<?> getExpression() {
		return expression;
	}
}
