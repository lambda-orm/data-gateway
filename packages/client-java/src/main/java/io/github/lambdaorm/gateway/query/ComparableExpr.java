package io.github.lambdaorm.gateway.query;

import java.util.function.Function;

/** An expression with an order: numbers, texts, dates. */
public class ComparableExpr extends Expr {
	protected ComparableExpr(Function<Renderer, String> text) {
		super(text);
	}

	/** @return {@code a > b} */
	public Condition gt(Object value) {
		return new Condition(binary(this, ">", value), Condition.COMPARISON);
	}

	/** @return {@code a >= b} */
	public Condition ge(Object value) {
		return new Condition(binary(this, ">=", value), Condition.COMPARISON);
	}

	/** @return {@code a < b} */
	public Condition lt(Object value) {
		return new Condition(binary(this, "<", value), Condition.COMPARISON);
	}

	/** @return {@code a <= b} */
	public Condition le(Object value) {
		return new Condition(binary(this, "<=", value), Condition.COMPARISON);
	}

	/** @return {@code between(a, from, to)} */
	public Condition between(Object from, Object to) {
		return new Condition(call("between", this, from, to), Condition.ATOM);
	}

	/** @return {@code max(a)} */
	public Expr max() {
		return new ComparableExpr(call("max", this));
	}

	/** @return {@code min(a)} */
	public Expr min() {
		return new ComparableExpr(call("min", this));
	}
}
