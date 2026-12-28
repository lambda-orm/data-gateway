package io.github.lambdaorm.gateway;

import com.fasterxml.jackson.databind.JsonNode;
import java.util.ArrayList;
import java.util.List;

/**
 * A query of an entity, built by its clauses (in the order of λORM: filter, include, having, map, sort, page) as texts
 * of λORM: {@code p => p.iso3 == iso3}. It runs with an action: execute, list, first, deleteAll, updateAll…
 *
 * @param <T> the class of the entity
 */
public final class Query<T> {
	private final Repository<T> repository;
	private final List<String> clauses = new ArrayList<>();

	Query(Repository<T> repository) {
		this.repository = repository;
	}

	private Query<T> clause(String name, String predicate) {
		if (predicate != null && !predicate.isEmpty()) clauses.add("." + name + "(" + predicate + ")");
		return this;
	}

	/**
	 * Keeps the rows of a predicate.
	 *
	 * @param predicate {@code p => p.region == region}
	 * @return this query
	 */
	public Query<T> filter(String predicate) {
		return clause("filter", predicate);
	}

	/**
	 * Brings the relations.
	 *
	 * @param predicate {@code p => p.states}, {@code p => [p.states, p.region]}
	 * @return this query
	 */
	public Query<T> include(String predicate) {
		return clause("include", predicate);
	}

	/**
	 * Filters the groups of a map with aggregates.
	 *
	 * @param predicate {@code p => count(1) > 1}
	 * @return this query
	 */
	public Query<T> having(String predicate) {
		return clause("having", predicate);
	}

	/**
	 * What each row answers.
	 *
	 * @param predicate {@code p => { name: p.name, count: count(1) }}
	 * @return this query
	 */
	public Query<T> map(String predicate) {
		return clause("map", predicate);
	}

	/**
	 * Orders the rows.
	 *
	 * @param predicate {@code p => p.name}, {@code p => [p.region, desc(p.name)]}
	 * @return this query
	 */
	public Query<T> sort(String predicate) {
		return clause("sort", predicate);
	}

	/**
	 * A page of the rows.
	 *
	 * @param page its number, from 1
	 * @param records its size
	 * @return this query
	 */
	public Query<T> page(int page, int records) {
		clauses.add(".page(" + page + ", " + records + ")");
		return this;
	}

	/**
	 * The query of λORM the gateway runs.
	 *
	 * @return {@code Countries.filter(p => p.iso3 == iso3).include(p => p.states)}
	 */
	public String text() {
		return repository.name() + String.join("", clauses);
	}

	/**
	 * The query of an action of λORM with the clauses of this one.
	 *
	 * @param action {@code insert()}, {@code deleteAll()}…
	 * @return {@code Countries.deleteAll().filter(p => p.iso3 == iso3)}
	 */
	public String actionText(String action) {
		return repository.name() + "." + action + String.join("", clauses);
	}

	JsonNode action(String action, Object data) {
		return repository.run(actionText(action), data);
	}

	/**
	 * Runs the query: its result as it comes (a map answers other shapes than T).
	 *
	 * @param data its variables, or null
	 * @return its result as JSON
	 */
	public JsonNode execute(Object data) {
		return repository.run(text(), data);
	}

	/**
	 * Runs the query and reads its result into a class (the shape of its map).
	 *
	 * @param <R> the class
	 * @param data its variables, or null
	 * @param type the class
	 * @return its result
	 */
	public <R> R execute(Object data, Class<R> type) {
		return repository.client().execute(text(), data, repository.queryOptions(), type);
	}

	/**
	 * Runs the query and reads its rows into T.
	 *
	 * @param data its variables, or null
	 * @return the rows
	 */
	public List<T> list(Object data) {
		return repository.list(text(), data, repository.type());
	}

	/**
	 * The first row of the query.
	 *
	 * @param data its variables, or null
	 * @return the row, or null when there is none
	 */
	public T first(Object data) {
		List<T> rows = repository.list(actionText("first()"), data, repository.type());
		return rows == null || rows.isEmpty() ? null : rows.get(0);
	}

	/**
	 * Deletes the rows of the query (its filter).
	 *
	 * @param data its variables, or null
	 * @return the number of rows
	 */
	public long deleteAll(Object data) {
		return count(action("deleteAll()", data));
	}

	/**
	 * Sets what set says in the rows of the query (its filter).
	 *
	 * @param set {@code p => { name: concat(p.name, '!') }}
	 * @param data its variables, or null
	 * @return the number of rows
	 */
	public long updateAll(String set, Object data) {
		return count(action("updateAll(" + set + ")", data));
	}

	/**
	 * Inserts an entity with the relations of the query's include.
	 *
	 * @param entity the entity
	 * @return what λORM answers
	 */
	public JsonNode insert(T entity) {
		return action("insert()", entity);
	}

	/**
	 * Inserts several entities with the relations of the query's include.
	 *
	 * @param entities the entities
	 * @return what λORM answers
	 */
	public JsonNode bulkInsert(List<T> entities) {
		return action("bulkInsert()", entities);
	}

	/** A result of λORM that is a number of rows: a number, or a list of them. */
	static long count(JsonNode result) {
		if (result == null) return 0;
		if (result.isNumber()) return result.asLong();
		if (result.isArray()) {
			long total = 0;
			for (JsonNode item : result) total += count(item);
			return total;
		}
		return 0;
	}
}
