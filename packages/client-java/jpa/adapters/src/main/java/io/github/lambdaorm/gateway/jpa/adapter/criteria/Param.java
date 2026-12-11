package io.github.lambdaorm.gateway.jpa.adapter.criteria;

import jakarta.persistence.criteria.ParameterExpression;

/**
 * A parameter of a query of Criteria: by its name, or one the builder gives ({@code param0}…).
 *
 * @param <T> the class of its value
 */
final class Param<T> extends Node<T> implements ParameterExpression<T> {
	private final String name;
	private final Class<T> parameterType;

	Param(Class<T> type, String name) {
		super(type);
		this.parameterType = type;
		this.name = name;
	}

	@Override
	String jpql(Render r) {
		return r.parameter(this);
	}

	@Override
	public String getName() {
		return name;
	}

	@Override
	public Integer getPosition() {
		return null;
	}

	@Override
	public Class<T> getParameterType() {
		return parameterType;
	}
}
