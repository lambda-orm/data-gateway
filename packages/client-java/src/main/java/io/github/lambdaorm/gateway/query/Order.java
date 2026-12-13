package io.github.lambdaorm.gateway.query;

import java.util.function.Function;

/** An order of a clause sort: {@code p.name} or {@code desc(p.name)}. */
public final class Order extends Expr {
	Order(Function<Renderer, String> text) {
		super(text);
	}
}
