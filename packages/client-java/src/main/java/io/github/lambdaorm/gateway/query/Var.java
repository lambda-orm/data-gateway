package io.github.lambdaorm.gateway.query;

/**
 * A variable of the data of the query, by its name: {@code p.price.gt(Var.of("minPrice"))} writes
 * {@code p.price > minPrice}, its value in the data the query runs with.
 */
public final class Var extends ComparableExpr {
	private Var(String name) {
		super(path(name));
	}

	/**
	 * @param name its name in the data
	 * @return the variable
	 */
	public static Var of(String name) {
		if (!name.matches("[A-Za-z][A-Za-z0-9]*")) throw new IllegalArgumentException("a variable is a name: " + name);
		return new Var(name);
	}
}
