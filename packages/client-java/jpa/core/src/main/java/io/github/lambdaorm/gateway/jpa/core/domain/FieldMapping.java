package io.github.lambdaorm.gateway.jpa.core.domain;

import java.util.List;

/**
 * How a field is mapped to the source, as its annotations say ({@code @Column}, {@code @JoinColumn},
 * {@code @JoinTable}, {@code @CollectionTable}, {@code @SequenceGenerator}): what the generation of the schema (P1b)
 * and the association by the mapping (P1a) read. Empty names are the defaults of JPA, which the reader resolves.
 *
 * @param column the name of its column ({@code @Column}), or null
 * @param length the length of a text ({@code @Column(length)}, 255 by default)
 * @param precision the precision of a decimal, or 0
 * @param scale the scale of a decimal, or 0
 * @param nullable its column takes nulls ({@code @Column(nullable)}, {@code optional} of its relation)
 * @param unique its column is unique ({@code @Column(unique)}), or the key of a relation to one is (the owner of a
 *     {@code @OneToOne}, {@code @JoinColumn(unique)}): a one-to-one
 * @param joinColumns the columns of the key of a relation, of a {@code @JoinTable} or of a {@code @CollectionTable}
 *     (their names, or empty: the default)
 * @param referenced the columns of the other side each join column takes ({@code referencedColumnName}), or empty
 * @param table the table of a {@code @JoinTable} or a {@code @CollectionTable}, or null
 * @param inverseColumns the columns of the target in a {@code @JoinTable}
 * @param mappedBy the field of the other side that owns the relation ({@code mappedBy}), or null
 * @param sequence the sequence of a generated id ({@code @SequenceGenerator(sequenceName)}), or null
 * @param insertable its column (or the key of its relation) is written when the entity is inserted
 *     ({@code @Column(insertable)}, {@code @JoinColumn(insertable)})
 * @param updatable its column (or the key of its relation) is written when the entity is updated
 *     ({@code @Column(updatable)}, {@code @JoinColumn(updatable)})
 */
public record FieldMapping(String column, int length, int precision, int scale, boolean nullable, boolean unique, List<String> joinColumns,
	List<String> referenced, String table, List<String> inverseColumns, String mappedBy, String sequence, boolean insertable, boolean updatable) {
	/** a field with the defaults of JPA */
	public static final FieldMapping DEFAULT = new FieldMapping(null, 255, 0, 0, true, false, List.of(), List.of(), null, List.of(), null, null, true, true);
}
