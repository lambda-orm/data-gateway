package io.github.lambdaorm.gateway.query;

import java.util.ArrayList;
import java.util.List;
import java.util.function.Function;

/**
 * What each row answers (a clause map): {@code Projection.of("name", p.name).and("total", p.price.sum())} writes
 * {@code { name: p.name, total: sum(p.price) }}; aggregates group by the other fields.
 */
public final class Projection extends Expr {
	private final List<String> names;
	private final List<Expr> values;

	private Projection(List<String> names, List<Expr> values) {
		super(text(names, values));
		this.names = names;
		this.values = values;
	}

	private static Function<Renderer, String> text(List<String> names, List<Expr> values) {
		return r -> {
			StringBuilder out = new StringBuilder("{ ");
			for (int i = 0; i < names.size(); i++) {
				if (i > 0) out.append(", ");
				out.append(names.get(i)).append(": ").append(values.get(i).render(r));
			}
			return out.append(" }").toString();
		};
	}

	/**
	 * @param name the name of a field of the result
	 * @param value its expression
	 * @return a projection of that field
	 */
	public static Projection of(String name, Expr value) {
		return new Projection(List.of(), List.of()).and(name, value);
	}

	/**
	 * @param name the name of another field of the result
	 * @param value its expression
	 * @return the projection with that field too
	 */
	public Projection and(String name, Expr value) {
		if (!name.matches("[A-Za-z_][A-Za-z0-9_]*")) throw new IllegalArgumentException("a field is a name: " + name);
		List<String> n = new ArrayList<>(names);
		List<Expr> v = new ArrayList<>(values);
		n.add(name);
		v.add(value);
		return new Projection(n, v);
	}
}
