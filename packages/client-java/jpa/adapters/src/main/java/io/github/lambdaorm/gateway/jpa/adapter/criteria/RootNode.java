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
	private final String name;

	RootNode(Metamodel metamodel, Class<X> type) {
		super(metamodel, null, null, null, type);
		EntityType<X> found;
		try {
			found = metamodel.entity(type);
		} catch (IllegalArgumentException e) {
			// an entity class the unit left out (lambdaorm.gateway.validation lenient): the query fails when it is planned, with why
			jakarta.persistence.Entity entity = type == null ? null : type.getAnnotation(jakarta.persistence.Entity.class);
			if (entity == null) throw e;
			found = null;
		}
		this.model = found;
		jakarta.persistence.Entity entity = type == null ? null : type.getAnnotation(jakarta.persistence.Entity.class);
		this.name = found != null ? found.getName() : entity.name().isEmpty() ? type.getSimpleName() : entity.name();
	}

	/** @return the name of its entity in JPQL */
	String entity() {
		return name;
	}

	@Override
	public EntityType<X> getModel() {
		if (model == null) throw new IllegalStateException(name + " is not associated with the domain of the gateway");
		return model;
	}

	@Override
	public jakarta.persistence.criteria.Path<?> getParentPath() {
		return null;
	}
}
