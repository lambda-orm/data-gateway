package io.github.lambdaorm.gateway.query;

import java.util.function.Function;

/** Several expressions in one clause: {@code [p.customer, p.details]}, {@code [p.region, desc(p.name)]}. */
public final class Many extends Expr {
	private Many(Function<Renderer, String> text) {
		super(text);
	}

	/**
	 * @param items the relations of an include, or the orders of a sort
	 * @return {@code [a, b, …]}
	 */
	public static Many of(Expr... items) {
		return new Many(r -> {
			StringBuilder out = new StringBuilder("[");
			for (int i = 0; i < items.length; i++) {
				if (i > 0) out.append(", ");
				out.append(items[i].render(r));
			}
			return out.append(']').toString();
		});
	}
}
