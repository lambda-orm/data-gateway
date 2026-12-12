package io.github.lambdaorm.gateway.jpa.core.domain;

import java.util.Map;

/**
 * How an entity of λORM is mapped to its source, as the gateway gives it ({@code /mappings/{mapping}/{entity}}): what
 * the classes of {@code @Table} and {@code @Column} are associated by (P1a).
 *
 * @param entity the name of the entity of λORM
 * @param table its table (or collection)
 * @param columns the column of each property, by the name of the property
 */
public record EntityMapping(String entity, String table, Map<String, String> columns) {
}
