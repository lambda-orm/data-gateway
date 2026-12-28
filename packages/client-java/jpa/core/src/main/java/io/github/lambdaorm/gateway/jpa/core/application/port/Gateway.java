package io.github.lambdaorm.gateway.jpa.core.application.port;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import io.github.lambdaorm.gateway.jpa.core.domain.DomainEntity;
import io.github.lambdaorm.gateway.jpa.core.domain.Scope;
import java.util.List;
import java.util.Map;
import java.util.function.Consumer;

/**
 * The port of the core to the gateway: its domain, and the queries and scripts of λORM it runs. An adapter gives it on
 * a connection (the Java client); a test, on memory. Its errors are {@code PersistenceError} of kind GATEWAY.
 */
public interface Gateway {
	/** @return the entities of the domain of the schema */
	List<DomainEntity> entities();

	/**
	 * @param view a view (a {@code view.role})
	 * @return the entities of the domain of the view: those it has, with the properties it shows; by default, those of
	 *     the connection
	 */
	default List<DomainEntity> entities(String view) {
		return entities();
	}

	/**
	 * The mapping of the entities of a stage (P1a): the table and columns of each one, by the mapping of the sources of
	 * the stage. Empty when the gateway does not say it.
	 *
	 * @param stage a stage, or null: the default one
	 * @return the mapping of each entity, by its name
	 */
	default Map<String, io.github.lambdaorm.gateway.jpa.core.domain.EntityMapping> mappings(String stage) {
		return Map.of();
	}

	/**
	 * What the source of each entity can do (G5), for the stage of the connection. Empty when the gateway does not say
	 * it (before 9.6).
	 *
	 * @return the capabilities of the source of each entity, by its name
	 */
	default Map<String, io.github.lambdaorm.gateway.jpa.core.domain.SourceCapabilities> capabilities() {
		return Map.of();
	}

	/**
	 * What the credential of the connection may do with each entity (P10, level 3). Empty when the gateway does not
	 * say it (a transport other than HTTP, or a gateway before 9.0).
	 *
	 * @return its access to each entity, by its name; {@code *} for every entity
	 */
	default Map<String, io.github.lambdaorm.gateway.jpa.core.domain.EntityAccess> access() {
		return Map.of();
	}

	/**
	 * An interactive transaction of the gateway (G1): what runs in it sees what it wrote, until its commit or rollback.
	 */
	interface Transaction {
		/**
		 * @param query a query of λORM
		 * @param data its variables
		 * @return its result
		 */
		JsonNode query(String query, Map<String, ?> data);

		/**
		 * A query whose rows are given one at a time, so that a large result is not in memory at once as JSON.
		 *
		 * @param query a query of λORM
		 * @param data its variables
		 * @param each what to do with each row, while the others arrive: a connection that is cut is an error after some of them
		 * @return null when its result was a list; else its result
		 */
		default JsonNode rows(String query, Map<String, ?> data, Consumer<JsonNode> each) {
			return each(query(query, data), each);
		}

		/**
		 * @param script a script of λORM
		 * @param data its variables
		 * @return the value of its last statement
		 */
		JsonNode script(String script, ObjectNode data);

		/** Confirms what was done */
		void commit();

		/** Undoes what was done */
		void rollback();
	}

	/**
	 * Begins an interactive transaction (G1, gateway ≥ 9.6, with transactions.enabled and the action transaction).
	 *
	 * @param scope its stage and view
	 * @return the transaction
	 * @throws io.github.lambdaorm.gateway.jpa.core.domain.PersistenceError of kind UNSUPPORTED when this port has none
	 */
	default Transaction begin(Scope scope) {
		throw new io.github.lambdaorm.gateway.jpa.core.domain.PersistenceError(io.github.lambdaorm.gateway.jpa.core.domain.PersistenceError.Kind.UNSUPPORTED,
			"this gateway has no interactive transactions");
	}

	/**
	 * @param query a query of λORM
	 * @param data its variables
	 * @param scope its stage and view
	 * @return its result
	 */
	JsonNode query(String query, Map<String, ?> data, Scope scope);

	/**
	 * A query whose rows are given one at a time, so that a large result is not in memory at once as JSON.
	 *
	 * @param query a query of λORM
	 * @param data its variables
	 * @param scope its stage and view
	 * @param each what to do with each row, while the others arrive: a connection that is cut is an error after some of them
	 * @return null when its result was a list; else its result
	 */
	default JsonNode rows(String query, Map<String, ?> data, Scope scope, Consumer<JsonNode> each) {
		return each(query(query, data, scope), each);
	}

	/** The rows of a read in streaming */
	interface Rows extends AutoCloseable {
		/** @return the next batch (a list), or null at the end */
		JsonNode next();

		@Override
		void close();
	}

	/**
	 * A read whose rows are given while the gateway reads them, a batch at a time.
	 *
	 * @param query a query of λORM
	 * @param data its variables
	 * @param scope its stage and view
	 * @return its rows, or null when this port, or the source of the query, can't give them so
	 */
	default Rows stream(String query, Map<String, ?> data, Scope scope) {
		return null;
	}

	/** The rows of a result already read, each one let go once it is given */
	private static JsonNode each(JsonNode result, Consumer<JsonNode> each) {
		if (!(result instanceof ArrayNode rows)) return result;
		for (int i = 0; i < rows.size(); i++) each.accept(rows.set(i, (JsonNode) null));
		return null;
	}

	/**
	 * @param script a script of λORM: the gateway runs it in one transaction
	 * @param data its variables
	 * @param scope its stage and view
	 * @param timeout ms: when they pass, the gateway rolls the transaction back and the script fails; null: its default
	 * @return the value of its last statement
	 */
	JsonNode script(String script, ObjectNode data, Scope scope, Integer timeout);

	/**
	 * Calls a procedure or a function of a database the schema declares (G3, L10).
	 *
	 * @param name its name in the domain
	 * @param parameters its parameters by their names (an object), or a list in the order the schema declares them
	 * @param scope its stage and view
	 * @return {@code { out: {…}, outList: […], rows: […], value }}
	 */
	default JsonNode call(String name, JsonNode parameters, Scope scope) {
		throw new io.github.lambdaorm.gateway.jpa.core.domain.PersistenceError(io.github.lambdaorm.gateway.jpa.core.domain.PersistenceError.Kind.UNSUPPORTED,
			"this gateway calls no procedures");
	}
}
