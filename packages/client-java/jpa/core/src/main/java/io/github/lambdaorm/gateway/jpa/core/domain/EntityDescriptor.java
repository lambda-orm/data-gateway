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
 * @param inheritance the strategy of its hierarchy ({@code SINGLE_TABLE}, {@code JOINED}, {@code TABLE_PER_CLASS}), from
 *     its {@code @Inheritance} or the one of an entity above it; null when none says it
 * @param discriminatorColumn the property of the discriminator ({@code @DiscriminatorColumn(name)}), or null
 * @param discriminatorValue its value for this class ({@code @DiscriminatorValue}), or null (its entity name)
 * @param table how it is mapped to the source (its table)
 */
public record EntityDescriptor(Class<?> type, String name, Constructor<?> constructor, Class<?> idClass, List<FieldDescriptor> fields,
	List<String> problems, String inheritance, String discriminatorColumn, String discriminatorValue, TableMapping table) {
	/**
	 * An entity class without a hierarchy of its own.
	 *
	 * @param type the class
	 * @param name its entity, or null
	 * @param constructor its constructor without arguments, or null
	 * @param idClass the class of its id, or null
	 * @param fields its persistent fields
	 * @param problems what the adapter found that the core can't do
	 */
	public EntityDescriptor(Class<?> type, String name, Constructor<?> constructor, Class<?> idClass, List<FieldDescriptor> fields, List<String> problems) {
		this(type, name, constructor, idClass, fields, problems, null, null, null, TableMapping.DEFAULT);
	}

	/**
	 * @param type the class
	 * @param name the name of its entity, or null when it is not one
	 * @param constructor its constructor without arguments, or null
	 * @param idClass the class of its {@code @IdClass}, or null
	 * @param fields its persistent fields
	 * @param problems what is wrong in its annotations
	 * @param inheritance the strategy of its hierarchy, or null
	 * @param discriminatorColumn the column of the discriminator, or null
	 * @param discriminatorValue its value of the discriminator, or null
	 */
	public EntityDescriptor(Class<?> type, String name, Constructor<?> constructor, Class<?> idClass, List<FieldDescriptor> fields, List<String> problems,
		String inheritance, String discriminatorColumn, String discriminatorValue) {
		this(type, name, constructor, idClass, fields, problems, inheritance, discriminatorColumn, discriminatorValue, TableMapping.DEFAULT);
	}

	/**
	 * @param name the name of its entity in the domain of λORM
	 * @param fields its fields, by the names of the domain
	 * @param discriminatorColumn the property of its discriminator, or null
	 * @return this class, associated by those names
	 */
	public EntityDescriptor associated(String name, List<FieldDescriptor> fields, String discriminatorColumn) {
		// the value of its discriminator stays the one of JPA (its entity name), the one the application wrote
		return new EntityDescriptor(type, name, constructor, idClass, List.copyOf(fields), problems, inheritance, discriminatorColumn,
			discriminatorValue != null ? discriminatorValue : this.name, table);
	}

	/**
	 * @param table how it is mapped, its secondary tables associated with their entities
	 * @return this class with it
	 */
	public EntityDescriptor withTable(TableMapping table) {
		return new EntityDescriptor(type, name, constructor, idClass, fields, problems, inheritance, discriminatorColumn, discriminatorValue, table);
	}
}
