package io.github.lambdaorm.gateway;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import io.github.lambdaorm.gateway.query.Condition;
import io.github.lambdaorm.gateway.query.Expr;
import io.github.lambdaorm.gateway.query.Projection;
import io.github.lambdaorm.gateway.query.Renderer;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.function.Function;

/**
 * A query of an entity built with its metamodel, checked by the compiler: {@code products.query(QProduct::new)
 * .filter(p -> p.price.gt(min).and(p.category().name.eq("Beverages"))).sort(p -> p.name.desc())}. It writes the
 * same text of λORM a {@link Query} takes ({@code Products.filter(p => p.price > _v1 && p.category.name == _v2)}),
 * the values it meets as variables of the data, never in the text.
 *
 * @param <T> the class of the entity
 * @param <M> its metamodel
 */
public final class TypedQuery<T, M> {
	private final Repository<T> repository;
	private final Function<String, M> meta;
	private final Renderer renderer = new Renderer();
	private final List<String> clauses = new ArrayList<>();

	TypedQuery(Repository<T> repository, Function<String, M> meta) {
		this.repository = repository;
		this.meta = meta;
	}

	private TypedQuery<T, M> clause(String name, Function<M, ? extends Expr> body) {
		clauses.add("." + name + "(" + renderer.root(meta, body) + ")");
		return this;
	}

	/**
	 * Keeps the rows of a condition.
	 *
	 * @param condition {@code p -> p.region.eq(region)}
	 * @return this query
	 */
	public TypedQuery<T, M> filter(Function<M, Condition> condition) {
		return clause("filter", condition);
	}

	/**
	 * Brings relations: one ({@code p -> p.customer()}), several ({@code p -> Many.of(p.customer(), p.details())}),
	 * a list with its own clauses ({@code p -> p.details().include(d -> d.product())}).
	 *
	 * @param relations the relations
	 * @return this query
	 */
	public TypedQuery<T, M> include(Function<M, ? extends Expr> relations) {
		return clause("include", relations);
	}

	/**
	 * Filters the groups of a map with aggregates.
	 *
	 * @param condition {@code p -> Fn.count().gt(1)}
	 * @return this query
	 */
	public TypedQuery<T, M> having(Function<M, Condition> condition) {
		return clause("having", condition);
	}

	/**
	 * What each row answers.
	 *
	 * @param projection {@code p -> Projection.of("name", p.name).and("total", p.price.sum())}
	 * @return this query
	 */
	public TypedQuery<T, M> map(Function<M, Projection> projection) {
		return clause("map", projection);
	}

	/**
	 * Orders the rows.
	 *
	 * @param order {@code p -> p.name}, {@code p -> p.name.desc()}, {@code p -> Many.of(p.region, p.name.desc())}
	 * @return this query
	 */
	public TypedQuery<T, M> sort(Function<M, ? extends Expr> order) {
		return clause("sort", order);
	}

	/**
	 * A page of the rows.
	 *
	 * @param page its number, from 1
	 * @param records its size
	 * @return this query
	 */
	public TypedQuery<T, M> page(int page, int records) {
		clauses.add(".page(" + page + ", " + records + ")");
		return this;
	}

	/** @return the query of λORM the gateway runs */
	public String text() {
		return repository.name() + String.join("", clauses);
	}

	/** @return the values the query met, by the names of their variables */
	public Map<String, Object> values() {
		return renderer.values();
	}

	/**
	 * The data the query runs with: its values and those given.
	 *
	 * @param data other variables (a map, a record, a POJO), or null
	 * @return the data as JSON
	 */
	public ObjectNode data(Object data) {
		JsonNode given = Json.of(data, "the data of the query");
		ObjectNode out = given instanceof ObjectNode object ? object : Json.object();
		if (given != null && !(given instanceof ObjectNode)) {
			throw new GatewayException(ErrorCode.INVALID, "the data of a typed query is an object");
		}
		renderer.values().forEach((name, value) -> out.set(name, Json.of(value, name)));
		return out;
	}

	/** @return its result as JSON (a map answers other shapes than T) */
	public JsonNode execute() {
		return execute(null);
	}

	/**
	 * @param data other variables of the query ({@code Var.of("name")}), or null
	 * @return its result as JSON
	 */
	public JsonNode execute(Object data) {
		return repository.run(text(), data(data));
	}

	/**
	 * @param type the class of each row (one of a map)
	 * @param <R> its class
	 * @return the rows as that class
	 */
	public <R> List<R> list(Class<R> type) {
		JsonNode result = execute();
		return Json.MAPPER.convertValue(result, Json.MAPPER.getTypeFactory().constructCollectionType(List.class, type));
	}

	/** @return the rows */
	public List<T> list() {
		return repository.rows(execute());
	}

	/** @return the first row, or null */
	public T first() {
		List<T> rows = list();
		return rows == null || rows.isEmpty() ? null : rows.get(0);
	}

	private JsonNode action(String action) {
		return repository.run(repository.name() + "." + action + String.join("", clauses), data(null));
	}

	/** @return how many rows it deleted (the rows of its filter) */
	public long deleteAll() {
		return Query.count(action("deleteAll()"));
	}

	/**
	 * @param set {@code p -> Projection.of("price", Fn.value(price))}: what changes
	 * @return how many rows it updated (the rows of its filter)
	 */
	public long updateAll(Function<M, Projection> set) {
		String text = renderer.root(meta, set);
		return Query.count(action("updateAll(" + text + ")"));
	}
}
