package io.github.lambdaorm.gateway.jpa.adapter.criteria;

import jakarta.persistence.criteria.Expression;
import jakarta.persistence.criteria.Predicate;
import java.util.ArrayList;
import java.util.List;
import java.util.function.Function;

/**
 * A predicate: a simple one (written by a function), or a conjunction or disjunction of others; negated or not. An
 * empty conjunction is true ({@code 1 = 1}), an empty disjunction false ({@code 1 = 0}).
 */
final class Pred extends Node<Boolean> implements Predicate {
	private final Function<Render, String> writer;
	private final BooleanOperator operator;
	private final List<Expression<Boolean>> expressions;
	private final boolean negated;

	private Pred(Function<Render, String> writer, BooleanOperator operator, List<Expression<Boolean>> expressions, boolean negated) {
		super(Boolean.class);
		this.writer = writer;
		this.operator = operator;
		this.expressions = expressions;
		this.negated = negated;
	}

	static Pred of(Function<Render, String> writer) {
		return new Pred(writer, BooleanOperator.AND, List.of(), false);
	}

	static Pred of(BooleanOperator operator, List<? extends Expression<Boolean>> expressions) {
		return new Pred(null, operator, List.copyOf(expressions), false);
	}

	/** An expression of Boolean as a predicate */
	static Pred of(Expression<Boolean> e) {
		if (e instanceof Pred p) return p;
		// a predicate of its own (x IN (…)): as it writes itself; another boolean expression, compared with TRUE
		if (e instanceof Predicate && e instanceof Node<?>) return of(r -> jpql(e, r));
		return of(r -> jpql(e, r) + " = TRUE");
	}

	@Override
	String jpql(Render r) {
		String text;
		if (writer != null) {
			text = writer.apply(r);
		} else if (expressions.isEmpty()) {
			text = operator == BooleanOperator.AND ? "1 = 1" : "1 = 0";
		} else {
			List<String> parts = new ArrayList<>();
			for (Expression<Boolean> e : expressions) parts.add(of(e).jpql(r));
			text = String.join(operator == BooleanOperator.AND ? " AND " : " OR ", parts);
		}
		return negated ? "NOT (" + text + ")" : "(" + text + ")";
	}

	@Override
	public BooleanOperator getOperator() {
		return operator;
	}

	@Override
	public boolean isNegated() {
		return negated;
	}

	@Override
	public List<Expression<Boolean>> getExpressions() {
		return expressions;
	}

	@Override
	public Predicate not() {
		return new Pred(writer, operator, expressions, !negated);
	}
}
