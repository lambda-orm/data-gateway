package io.github.lambdaorm.gateway.query;

import java.util.function.Function;

/** A text: a property, a function of texts. */
public class StringExpr extends ComparableExpr {
	StringExpr(Function<Renderer, String> text) {
		super(text);
	}

	/** A property of type string: {@code p.name} */
	protected StringExpr(String path) {
		super(path(path));
	}

	/** @return {@code like(a, pattern)}: {@code %} any text, {@code _} one character */
	public Condition like(Object pattern) {
		return new Condition(call("like", this, pattern), Condition.ATOM);
	}

	/** @return {@code startsWith(a, prefix)} */
	public Condition startsWith(Object prefix) {
		return new Condition(call("startsWith", this, prefix), Condition.ATOM);
	}

	/** @return {@code a.includes(part)} */
	public Condition includes(Object part) {
		return new Condition(r -> render(r) + ".includes(" + of(part).apply(r) + ")", Condition.ATOM);
	}

	/** @return {@code upper(a)} */
	public StringExpr upper() {
		return new StringExpr(call("upper", this));
	}

	/** @return {@code lower(a)} */
	public StringExpr lower() {
		return new StringExpr(call("lower", this));
	}

	/** @return {@code trim(a)} */
	public StringExpr trim() {
		return new StringExpr(call("trim", this));
	}

	/** @return {@code substr(a, from, length)} */
	public StringExpr substr(int from, int length) {
		return new StringExpr(call("substr", this, from, length));
	}

	/** @return {@code concat(a, others…)} */
	public StringExpr concat(Object... others) {
		Object[] all = new Object[others.length + 1];
		all[0] = this;
		System.arraycopy(others, 0, all, 1, others.length);
		return new StringExpr(call("concat", all));
	}

	@Override
	public StringExpr max() {
		return new StringExpr(call("max", this));
	}

	@Override
	public StringExpr min() {
		return new StringExpr(call("min", this));
	}
}
