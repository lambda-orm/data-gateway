package io.github.lambdaorm.gateway.query;

import java.util.function.Function;

/** A condition of λORM: a comparison, a function that answers true or false, and their {@code && || !}. */
public class Condition extends Expr {
	static final int ATOM = 3;
	static final int COMPARISON = 2;
	static final int AND = 1;
	static final int OR = 0;

	private final int precedence;

	Condition(Function<Renderer, String> text, int precedence) {
		super(text);
		this.precedence = precedence;
	}

	/** A property of type boolean: {@code p.discontinued} */
	protected Condition(String path) {
		this(path(path), ATOM);
	}

	private static Function<Renderer, String> operand(Condition c, int over) {
		return r -> c.precedence < over ? "(" + c.render(r) + ")" : c.render(r);
	}

	/**
	 * @param other another condition
	 * @return {@code a && b}
	 */
	public Condition and(Condition other) {
		return new Condition(r -> operand(this, AND).apply(r) + " && " + operand(other, AND).apply(r), AND);
	}

	/**
	 * @param other another condition
	 * @return {@code a || b}
	 */
	public Condition or(Condition other) {
		return new Condition(r -> operand(this, OR).apply(r) + " || " + operand(other, OR).apply(r), OR);
	}

	/** @return {@code !a} */
	public Condition not() {
		return new Condition(r -> "!" + operand(this, ATOM).apply(r), ATOM);
	}

	/**
	 * @param conditions the conditions
	 * @return all of them ({@code &&})
	 */
	public static Condition all(Condition... conditions) {
		Condition out = conditions[0];
		for (int i = 1; i < conditions.length; i++) out = out.and(conditions[i]);
		return out;
	}

	/**
	 * @param conditions the conditions
	 * @return any of them ({@code ||})
	 */
	public static Condition any(Condition... conditions) {
		Condition out = conditions[0];
		for (int i = 1; i < conditions.length; i++) out = out.or(conditions[i]);
		return out;
	}
}
