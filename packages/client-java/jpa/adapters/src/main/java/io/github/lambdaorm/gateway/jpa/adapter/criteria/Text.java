package io.github.lambdaorm.gateway.jpa.adapter.criteria;

import java.util.function.Function;

/**
 * An expression written by a function of its writing: a function of JPQL, an operation, a literal…
 *
 * @param <T> the class of its value
 */
final class Text<T> extends Node<T> {
	private final Function<Render, String> writer;

	Text(Class<? extends T> type, Function<Render, String> writer) {
		super(type);
		this.writer = writer;
	}

	@Override
	String jpql(Render r) {
		return writer.apply(r);
	}
}
