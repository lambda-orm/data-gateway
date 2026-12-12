package io.github.lambdaorm.gateway.jpa.core.domain;

/**
 * What the engine of the source of an entity can do (G5), as the gateway says it: the provider checks it before an
 * operation the source can't do, with a clear message instead of the opaque error of the source.
 *
 * @param source the name of the source
 * @param dialect its dialect: PostgreSQL, MongoDB, Http, …
 * @param transactions the writes of a script commit or roll back together
 * @param locks rows can be locked for update
 * @param joins an include or a navigation is solved by the database in one query
 * @param sequences the database has sequences
 */
public record SourceCapabilities(String source, String dialect, boolean transactions, boolean locks, boolean joins, boolean sequences) {
	/** @return where the entity is, for a message: {@code the source main (MongoDB)} */
	public String where() {
		return "the source " + source + " (" + dialect + ")";
	}
}
