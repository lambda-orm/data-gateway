package io.github.lambdaorm.gateway.query;

/** The functions of λORM that are not of a value: {@code count(1)}, {@code today()}, {@code now()}. */
public final class Fn {
	private Fn() {
	}

	/** @return {@code count(1)}: the rows of each group */
	public static NumberExpr<Long> count() {
		return new NumberExpr<>(r -> "count(1)");
	}

	/** @return {@code today()} */
	public static DateExpr today() {
		return new DateExpr(r -> "today()");
	}

	/** @return {@code now()} */
	public static DateExpr now() {
		return new DateExpr(r -> "now()");
	}

	/**
	 * @param value a value of the query
	 * @return it as an expression (a variable of the query)
	 */
	public static ComparableExpr value(Object value) {
		return new ComparableExpr(Expr.of(value));
	}
}
