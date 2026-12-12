package io.github.lambdaorm.gateway.jpa.core.domain;

import java.util.List;
import java.util.Locale;

/**
 * How an entity class is mapped to the source ({@code @Table}, {@code @SecondaryTable}, {@code @PrimaryKeyJoinColumn}
 * of a subclass of {@code JOINED}).
 *
 * @param table the name of its table, or null (the name of the entity)
 * @param uniqueConstraints the columns of each of its {@code @UniqueConstraint}
 * @param primaryKeyJoinColumns the columns of the key of the table of a subclass of {@code JOINED}, or empty
 * @param secondaryTables its secondary tables ({@code @SecondaryTable}), or empty
 */
public record TableMapping(String table, List<List<String>> uniqueConstraints, List<String> primaryKeyJoinColumns, List<Secondary> secondaryTables) {
	/** an entity with the defaults of JPA */
	public static final TableMapping DEFAULT = new TableMapping(null, List.of(), List.of(), List.of());

	/**
	 * A secondary table: some basic fields of the class ({@code @Column(table)}) are in another table, a row per entity
	 * by its key.
	 *
	 * @param table its name
	 * @param primaryKeyJoinColumns the columns of its key ({@code pkJoinColumns}; empty: those of the primary table)
	 * @param entity the entity of λORM that maps it, or null (the one of its name)
	 */
	public record Secondary(String table, List<String> primaryKeyJoinColumns, String entity) {
		/** @return the entity of λORM of the table */
		public String entityName() {
			return entity != null ? entity : table;
		}
	}

	/**
	 * @param name a table ({@code @Column(table)})
	 * @return its secondary table, or null
	 */
	public Secondary secondary(String name) {
		for (Secondary s : secondaryTables) {
			if (s.table().toLowerCase(Locale.ROOT).equals(name.toLowerCase(Locale.ROOT))) return s;
		}
		return null;
	}

	/**
	 * @param secondaryTables the secondary tables, their entities resolved
	 * @return this mapping with them
	 */
	public TableMapping withSecondaryTables(List<Secondary> secondaryTables) {
		return new TableMapping(table, uniqueConstraints, primaryKeyJoinColumns, List.copyOf(secondaryTables));
	}
}
