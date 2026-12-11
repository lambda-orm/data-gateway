package io.github.lambdaorm.gateway.jpa.core.application.port;

import io.github.lambdaorm.gateway.jpa.core.domain.EntityDescriptor;

/** The port of the core to the metadata of the entity classes: an adapter reads them (from the annotations of JPA) */
public interface EntityMetadata {
	/**
	 * @param type an entity class
	 * @return what the core needs of it
	 */
	EntityDescriptor describe(Class<?> type);

	/**
	 * @param type an entity class
	 * @return what runs on its entities at each event, in order (its listeners, its methods, a validation); none by
	 *     default
	 */
	default java.util.Map<io.github.lambdaorm.gateway.jpa.core.domain.Callback.Event, java.util.List<io.github.lambdaorm.gateway.jpa.core.domain.Callback>> callbacks(
		Class<?> type) {
		return java.util.Map.of();
	}
}
