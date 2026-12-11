package io.github.lambdaorm.gateway;

/**
 * Where the queries of a repository run: the stage and the view of the schema (none: the connection's, the first).
 *
 * @param stage the stage, or null
 * @param view the view (a view.role), or null
 */
public record RepositoryOptions(String stage, String view) {
	/**
	 * The options of the connection.
	 *
	 * @return no stage and no view
	 */
	public static RepositoryOptions none() {
		return new RepositoryOptions(null, null);
	}

	/**
	 * A view of the schema.
	 *
	 * @param view the view.role
	 * @return the options with that view
	 */
	public static RepositoryOptions view(String view) {
		return new RepositoryOptions(null, view);
	}

	QueryOptions queryOptions() {
		if (stage == null && view == null) return null;
		QueryOptions options = new QueryOptions();
		if (stage != null) options.stage(stage);
		if (view != null) options.view(view);
		return options;
	}
}
