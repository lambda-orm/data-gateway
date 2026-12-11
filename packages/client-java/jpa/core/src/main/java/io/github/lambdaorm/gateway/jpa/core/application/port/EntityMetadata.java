package io.github.lambdaorm.gateway.jpa.core.application.port;

import io.github.lambdaorm.gateway.jpa.core.domain.EntityDescriptor;

/** The port of the core to the metadata of the entity classes: an adapter reads them (from the annotations of JPA) */
public interface EntityMetadata {
	/**
	 * @param type an entity class
	 * @return what the core needs of it
	 */
	EntityDescriptor describe(Class<?> type);
}
