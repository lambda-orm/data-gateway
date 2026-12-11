package io.github.lambdaorm.gateway.jpa.adapter.criteria;

import jakarta.persistence.criteria.Root;
import jakarta.persistence.metamodel.EntityType;
import jakarta.persistence.metamodel.Metamodel;

/**
 * The root of a query: an entity of FROM.
 *
 * @param <X> the class of its entities
 */
final class RootNode<X> extends FromNode<X, X> implements Root<X> {
	private final EntityType<X> model;

	RootNode(Metamodel metamodel, Class<X> type) {
		super(metamodel, null, null, null, type);
		this.model = metamodel.entity(type);
	}

	/** @return the name of its entity in JPQL */
	String entity() {
		return model.getName();
	}

	@Override
	public EntityType<X> getModel() {
		return model;
	}

	@Override
	public jakarta.persistence.criteria.Path<?> getParentPath() {
		return null;
	}
}
