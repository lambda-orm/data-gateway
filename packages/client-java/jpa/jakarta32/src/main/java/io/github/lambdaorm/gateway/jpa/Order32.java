package io.github.lambdaorm.gateway.jpa;

import io.github.lambdaorm.gateway.jpa.adapter.criteria.OrderNode;
import jakarta.persistence.criteria.Expression;
import jakarta.persistence.criteria.Nulls;

/** An order of 3.2: its nulls are where the source puts them (NONE) */
final class Order32 extends OrderNode {
	Order32(Expression<?> expression, boolean ascending) {
		super(expression, ascending);
	}

	@Override
	protected OrderNode reversed() {
		return new Order32(getExpression(), !isAscending());
	}

	@Override
	public Nulls getNullPrecedence() {
		return Nulls.NONE;
	}
}
