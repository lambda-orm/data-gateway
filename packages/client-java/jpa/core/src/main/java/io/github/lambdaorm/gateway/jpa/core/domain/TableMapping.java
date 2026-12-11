package io.github.lambdaorm.gateway.jpa.core.domain;

import java.util.List;

/**
 * How an entity class is mapped to the source ({@code @Table}, {@code @SecondaryTable} not included,
 * {@code @PrimaryKeyJoinColumn} of a subclass of {@code JOINED}).
 *
 * @param table the name of its table, or null (the name of the entity)
 * @param uniqueConstraints the columns of each of its {@code @UniqueConstraint}
 * @param primaryKeyJoinColumns the columns of the key of the table of a subclass of {@code JOINED}, or empty
 */
public record TableMapping(String table, List<List<String>> uniqueConstraints, List<String> primaryKeyJoinColumns) {
	/** an entity with the defaults of JPA */
	public static final TableMapping DEFAULT = new TableMapping(null, List.of(), List.of());
}
