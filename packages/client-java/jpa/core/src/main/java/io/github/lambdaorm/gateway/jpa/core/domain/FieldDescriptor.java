package io.github.lambdaorm.gateway.jpa.core.domain;

import java.lang.reflect.Field;
import java.util.Set;

/**
 * A persistent field of an entity class as an adapter of metadata reads it (from the annotations of Jakarta
 * Persistence, for instance): what the core needs, without the annotations.
 *
 * @param field the field
 * @param name its name in the domain of λORM: a property or a relation
 * @param kind the id, a basic value, a relation to one entity or to a list of them
 * @param generation for the id: null (the application gives it), "IDENTITY" or "AUTO" (the source generates it), or
 *     another strategy (not supported)
 * @param ordinal for an enum: written by its ordinal, not by its name
 * @param target for a relation: the entity class of the other side
 * @param oneToOne for a relation to one: one to one (not many to one)
 * @param eager for a relation: read with the entity
 * @param cascade for a relation: the operations it cascades
 * @param orphanRemoval for a relation: an entity taken out of it is deleted
 */
public record FieldDescriptor(Field field, String name, FieldKind kind, String generation, boolean ordinal, Class<?> target,
	boolean oneToOne, boolean eager, Set<Cascade> cascade, boolean orphanRemoval) {

	/** What a field is */
	public enum FieldKind {
		ID,
		BASIC,
		/** a relation to one entity: @ManyToOne, @OneToOne */
		ONE,
		/** a relation to a list of entities: @OneToMany */
		MANY
	}

	/**
	 * A basic field.
	 *
	 * @param field the field
	 * @param name its name in the domain
	 * @param ordinal an enum written by its ordinal
	 * @return the descriptor
	 */
	public static FieldDescriptor basic(Field field, String name, boolean ordinal) {
		return new FieldDescriptor(field, name, FieldKind.BASIC, null, ordinal, null, false, false, Set.of(), false);
	}
}
