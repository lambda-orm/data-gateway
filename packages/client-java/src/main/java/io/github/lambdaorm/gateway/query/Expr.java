package io.github.lambdaorm.gateway.query;

import java.util.Collection;
import java.util.function.Function;

/**
 * An expression of λORM, written by a {@link Renderer}: a property ({@code p.name}), a value (a variable of the
 * query), a function ({@code upper(p.name)}), an operation. It only writes what λORM has.
 */
public abstract class Expr {
	private final Function<Renderer, String> text;

	protected Expr(Function<Renderer, String> text) {
		this.text = text;
	}

	/**
	 * @param renderer where its values go
	 * @return its text of λORM
	 */
	public String render(Renderer renderer) {
		return text.apply(renderer);
	}

	/** @return the text of a value: a variable of the query, or the expression it is */
	static Function<Renderer, String> of(Object value) {
		if (value instanceof Expr e) return e::render;
		return r -> r.bind(value);
	}

	static Function<Renderer, String> path(String path) {
		return r -> path;
	}

	static Function<Renderer, String> call(String function, Object... arguments) {
		return r -> {
			StringBuilder out = new StringBuilder(function).append('(');
			for (int i = 0; i < arguments.length; i++) {
				if (i > 0) out.append(", ");
				out.append(of(arguments[i]).apply(r));
			}
			return out.append(')').toString();
		};
	}

	static Function<Renderer, String> binary(Expr left, String operator, Object right) {
		return r -> left.render(r) + " " + operator + " " + of(right).apply(r);
	}

	/**
	 * @param value a value or another expression
	 * @return {@code a == b}
	 */
	public Condition eq(Object value) {
		return value == null ? isNull() : new Condition(binary(this, "==", value), Condition.COMPARISON);
	}

	/**
	 * @param value a value or another expression
	 * @return {@code a != b}
	 */
	public Condition ne(Object value) {
		return value == null ? isNotNull() : new Condition(binary(this, "!=", value), Condition.COMPARISON);
	}

	/** @return {@code isNull(a)} */
	public Condition isNull() {
		return new Condition(call("isNull", this), Condition.ATOM);
	}

	/** @return {@code isNotNull(a)} */
	public Condition isNotNull() {
		return new Condition(call("isNotNull", this), Condition.ATOM);
	}

	/**
	 * @param values the values (a list of the query)
	 * @return {@code in(a, values)}
	 */
	public Condition in(Collection<?> values) {
		return new Condition(call("in", this, values), Condition.ATOM);
	}

	/**
	 * @param variable a list of the data of the query
	 * @return {@code in(a, variable)}
	 */
	public Condition in(Var variable) {
		return new Condition(call("in", this, variable), Condition.ATOM);
	}

	/** @return {@code count(a)} */
	public NumberExpr<Long> count() {
		return new NumberExpr<>(call("count", this));
	}

	/** @return {@code nvl(a, other)} */
	public Expr nvl(Object other) {
		return new Expr(call("nvl", this, other)) {
		};
	}

	/** @return this expression in ascending order (a clause sort) */
	public Order asc() {
		return new Order(this::render);
	}

	/** @return {@code desc(a)} (a clause sort) */
	public Order desc() {
		return new Order(call("desc", this));
	}
}
