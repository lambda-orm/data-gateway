package io.github.lambdaorm.gateway;

import com.fasterxml.jackson.databind.JavaType;
import com.fasterxml.jackson.databind.JsonNode;
import java.util.List;
import java.util.function.Function;

/**
 * The repository of an entity on a connection to the gateway: the methods of λORM's Repository (insert, update, list,
 * first…, and {@link #query()}), each one a query of λORM the gateway runs with the permissions of the credential. T is
 * the class of the entity, as {@code dgw build -l java} (or {@code kotlin}) generates it: the rows of a query are read
 * into it.
 *
 * <pre>{@code
 * Repository<Country> countries = new Repository<>(client, "Countries", Country.class, RepositoryOptions.none());
 * Country argentina = countries.query().filter("p => p.iso3 == iso3").include("p => p.states").first(Map.of("iso3", "ARG"));
 * }</pre>
 *
 * @param <T> the class of the entity
 */
public class Repository<T> {
	private final GatewayClient client;
	private final String name;
	private final Class<T> type;
	private final RepositoryOptions options;

	/**
	 * The repository of an entity.
	 *
	 * @param client the connection
	 * @param name the name of the entity in the domain
	 * @param type the class its rows are read into
	 * @param options where its queries run
	 */
	public Repository(GatewayClient client, String name, Class<T> type, RepositoryOptions options) {
		this.client = client;
		this.name = name;
		this.type = type;
		this.options = options == null ? RepositoryOptions.none() : options;
	}

	/**
	 * The repository of an entity, on the stage and view of the connection.
	 *
	 * @param client the connection
	 * @param name the name of the entity in the domain
	 * @param type the class its rows are read into
	 */
	public Repository(GatewayClient client, String name, Class<T> type) {
		this(client, name, type, RepositoryOptions.none());
	}

	/** @return the name of the entity */
	public String name() {
		return name;
	}

	/** @return the connection it runs on */
	public GatewayClient client() {
		return client;
	}

	/** @return the class of the entity */
	public Class<T> type() {
		return type;
	}

	QueryOptions queryOptions() {
		return options.queryOptions();
	}

	JsonNode run(String query, Object data) {
		return client.execute(query, data, queryOptions());
	}

	List<T> rows(JsonNode result) {
		JavaType list = Json.MAPPER.getTypeFactory().constructCollectionType(List.class, type);
		return Json.MAPPER.convertValue(result, list);
	}

	/**
	 * A query of the entity built by its clauses: filter, include, having, map, sort, page.
	 *
	 * @return a new query
	 */
	public Query<T> query() {
		return new Query<>(this);
	}

	/**
	 * A query of the entity built with its metamodel, checked by the compiler.
	 *
	 * @param meta the constructor of the metamodel of the entity ({@code QProduct::new})
	 * @param <M> the metamodel
	 * @return a new query
	 */
	public <M> TypedQuery<T, M> query(Function<String, M> meta) {
		return new TypedQuery<>(this, meta);
	}

	/**
	 * Runs a query of the entity given after its name: {@code .filter(p => p.id == id)}.
	 *
	 * @param query the query after the name
	 * @param data its variables, or null
	 * @return its result as JSON
	 */
	public JsonNode execute(String query, Object data) {
		return run(name + query, data);
	}

	/**
	 * Inserts an entity.
	 *
	 * @param entity the entity
	 * @return what λORM answers: its keys
	 */
	public JsonNode insert(T entity) {
		return query().action("insert()", entity);
	}

	/**
	 * Inserts an entity with its relations.
	 *
	 * @param entity the entity
	 * @param include the relations: {@code p => p.states}
	 * @return what λORM answers: its keys
	 */
	public JsonNode insert(T entity, String include) {
		return query().include(include).action("insert()", entity);
	}

	/**
	 * Inserts several entities.
	 *
	 * @param entities the entities
	 * @return what λORM answers
	 */
	public JsonNode bulkInsert(List<T> entities) {
		return query().action("bulkInsert()", entities);
	}

	/**
	 * Inserts several entities with their relations.
	 *
	 * @param entities the entities
	 * @param include the relations
	 * @return what λORM answers
	 */
	public JsonNode bulkInsert(List<T> entities, String include) {
		return query().include(include).action("bulkInsert()", entities);
	}

	/**
	 * Updates an entity by its key.
	 *
	 * @param entity the entity
	 * @return the number of rows
	 */
	public long update(T entity) {
		return Query.count(query().action("update()", entity));
	}

	/**
	 * Updates an entity by its key, with its relations.
	 *
	 * @param entity the entity
	 * @param include the relations
	 * @return the number of rows
	 */
	public long update(T entity, String include) {
		return Query.count(query().include(include).action("update()", entity));
	}

	/**
	 * Updates or inserts an entity.
	 *
	 * @param entity the entity
	 * @return the number of rows
	 */
	public long merge(T entity) {
		return Query.count(query().action("merge()", entity));
	}

	/**
	 * Inserts or updates an entity.
	 *
	 * @param entity the entity
	 * @return the number of rows
	 */
	public long upsert(T entity) {
		return Query.count(query().action("upsert()", entity));
	}

	/**
	 * Deletes an entity by its key.
	 *
	 * @param entity the entity
	 * @return the number of rows
	 */
	public long delete(T entity) {
		return Query.count(query().action("delete()", entity));
	}

	/**
	 * Deletes an entity by its key, with its relations.
	 *
	 * @param entity the entity
	 * @param include the relations
	 * @return the number of rows
	 */
	public long delete(T entity, String include) {
		return Query.count(query().include(include).action("delete()", entity));
	}

	/**
	 * Deletes several entities by their keys.
	 *
	 * @param entities the entities
	 * @return the number of rows
	 */
	public long bulkDelete(List<T> entities) {
		return Query.count(query().action("bulkDelete()", entities));
	}

	/**
	 * Deletes several entities by their keys, with their relations.
	 *
	 * @param entities the entities
	 * @param include the relations
	 * @return the number of rows
	 */
	public long bulkDelete(List<T> entities, String include) {
		return Query.count(query().include(include).action("bulkDelete()", entities));
	}

	/**
	 * Updates or inserts several entities.
	 *
	 * @param entities the entities
	 * @return what λORM answers
	 */
	public JsonNode bulkMerge(List<T> entities) {
		return query().action("bulkMerge()", entities);
	}

	/**
	 * Every entity.
	 *
	 * @return the rows
	 */
	public List<T> list() {
		return query().list(null);
	}
}
