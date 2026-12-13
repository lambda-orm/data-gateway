package io.github.lambdaorm.gateway.query;

import java.util.function.Function;

/**
 * A number: a property, an operation, an aggregate.
 *
 * @param <N> its type in Java
 */
public class NumberExpr<N extends Number> extends ComparableExpr {
	NumberExpr(Function<Renderer, String> text) {
		super(text);
	}

	/** A property of type number: {@code p.price} */
	protected NumberExpr(String path) {
		super(path(path));
	}

	private NumberExpr<N> op(String operator, Object value) {
		return new NumberExpr<>(r -> "(" + render(r) + " " + operator + " " + of(value).apply(r) + ")");
	}

	/** @return {@code a + b} */
	public NumberExpr<N> plus(Object value) {
		return op("+", value);
	}

	/** @return {@code a - b} */
	public NumberExpr<N> minus(Object value) {
		return op("-", value);
	}

	/** @return {@code a * b} */
	public NumberExpr<N> times(Object value) {
		return op("*", value);
	}

	/** @return {@code a / b} */
	public NumberExpr<Double> div(Object value) {
		return new NumberExpr<>(r -> "(" + render(r) + " / " + of(value).apply(r) + ")");
	}

	/** @return {@code sum(a)} */
	public NumberExpr<N> sum() {
		return new NumberExpr<>(call("sum", this));
	}

	/** @return {@code avg(a)} */
	public NumberExpr<Double> avg() {
		return new NumberExpr<>(call("avg", this));
	}

	@Override
	public NumberExpr<N> max() {
		return new NumberExpr<>(call("max", this));
	}

	@Override
	public NumberExpr<N> min() {
		return new NumberExpr<>(call("min", this));
	}

	/** @return {@code round(a, decimals)} */
	public NumberExpr<N> round(int decimals) {
		return new NumberExpr<>(call("round", this, decimals));
	}

	/** @return {@code abs(a)} */
	public NumberExpr<N> abs() {
		return new NumberExpr<>(call("abs", this));
	}

	/** @return {@code ceil(a)} */
	public NumberExpr<N> ceil() {
		return new NumberExpr<>(call("ceil", this));
	}

	/** @return {@code floor(a)} */
	public NumberExpr<N> floor() {
		return new NumberExpr<>(call("floor", this));
	}
}
