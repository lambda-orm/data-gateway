package io.github.lambdaorm.gateway.jpa;

import io.github.lambdaorm.gateway.jpa.adapter.GatewayMetamodel;
import io.github.lambdaorm.gateway.jpa.core.domain.EntityModel;
import jakarta.persistence.metamodel.EntityType;

/** The Metamodel of Jakarta Persistence 3.2: the one of 3.1 and {@code entity(String)} */
final class GatewayMetamodel32 extends GatewayMetamodel {
	GatewayMetamodel32(EntityModel model) {
		super(model);
	}

	@Override
	public EntityType<?> entity(String entityName) {
		return entityByName(entityName);
	}
}
