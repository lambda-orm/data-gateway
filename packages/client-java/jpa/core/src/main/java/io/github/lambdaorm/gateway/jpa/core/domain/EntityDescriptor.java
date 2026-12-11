package io.github.lambdaorm.gateway.jpa.core.domain;

import java.lang.reflect.Constructor;
import java.util.List;

/**
 * An entity class as an adapter of metadata reads it.
 *
 * @param type the class
 * @param name the name of its entity in the domain of λORM, or null when the class is not an entity
 * @param constructor its constructor without arguments, or null when it has none
 * @param idClass the class of its id when it has several {@code @Id} fields ({@code @IdClass}), or null
 * @param fields its persistent fields
 * @param problems what the adapter found that the core can't do
 */
public record EntityDescriptor(Class<?> type, String name, Constructor<?> constructor, Class<?> idClass, List<FieldDescriptor> fields,
	List<String> problems) {
}
