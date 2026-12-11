package io.github.lambdaorm.gateway.jpa.core.domain;

/**
 * Where the queries of a session run: the stage and the view of the schema (null: the ones of the connection).
 *
 * @param stage the stage, or null
 * @param view the view (a view.role), or null
 */
public record Scope(String stage, String view) {
	/** @return the stage and the view of the connection */
	public static Scope none() {
		return new Scope(null, null);
	}
}
