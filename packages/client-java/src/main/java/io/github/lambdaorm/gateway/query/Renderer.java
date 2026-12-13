package io.github.lambdaorm.gateway.query;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.function.Function;

/**
 * Writes the expressions of a query as text of λORM: the values it meets go to the data of the query as variables
 * ({@code _v1}, {@code _v2}…), never into the text; each lambda gets its own variable.
 */
public final class Renderer {
	private final Map<String, Object> values = new LinkedHashMap<>();
	private int lambdas;

	/**
	 * A value as a variable of the query.
	 *
	 * @param value the value (a number, a text, a date, a list…)
	 * @return the name of its variable
	 */
	public String bind(Object value) {
		String name = "_v" + (values.size() + 1);
		values.put(name, value);
		return name;
	}

	/** @return the values bound so far, by the names of their variables */
	public Map<String, Object> values() {
		return values;
	}

	/**
	 * A lambda of λORM over an entity: {@code q1 => …}, its body written by body.
	 *
	 * @param meta the metamodel of the entity, built with the variable of the lambda
	 * @param body what the lambda answers
	 * @param <M> the metamodel
	 * @return the text of the lambda
	 */
	public <M> String lambda(Function<String, M> meta, Function<M, ? extends Expr> body) {
		String variable = "q" + (++lambdas);
		return variable + " => " + body.apply(meta.apply(variable)).render(this);
	}

	/**
	 * The root lambda of a clause: {@code p => …}.
	 *
	 * @param meta the metamodel of the entity
	 * @param body what the lambda answers
	 * @param <M> the metamodel
	 * @return the text of the lambda
	 */
	public <M> String root(Function<String, M> meta, Function<M, ? extends Expr> body) {
		return "p => " + body.apply(meta.apply("p")).render(this);
	}
}
