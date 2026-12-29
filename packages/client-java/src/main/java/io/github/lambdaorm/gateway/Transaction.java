package io.github.lambdaorm.gateway;

import com.fasterxml.jackson.databind.JsonNode;
import java.util.function.Consumer;

/**
 * An interactive transaction of the gateway (G1, gateway ≥ 9.6, with {@code transactions.enabled} and the action
 * {@code transaction}): what runs in it sees what it wrote, and is confirmed or undone together at {@link #commit} or
 * {@link #rollback}. Its stage and view are those of its begin; one statement at a time; idle or too old, the gateway
 * rolls it back. Over HTTP each request carries its id (a gateway of several replicas needs affinity by it); over a
 * WebSocket, one connection; over MCP (a gateway ≥ 9.6) the tools transaction_begin, transaction_commit and
 * transaction_rollback, and its id in orm_execute.
 *
 * <pre>{@code
 * try (Transaction tx = client.begin(null)) {
 *     tx.execute("Orders.insert()", order);
 *     tx.execute("Orders.filter(p => p.id == id)", Map.of("id", 1));
 *     tx.commit();
 * }
 * }</pre>
 */
public final class Transaction implements AutoCloseable {
	private final GatewayClient client;
	private final String id;
	private final String stage;
	private final String view;
	private volatile boolean ended;

	Transaction(GatewayClient client, JsonNode begun) {
		this.client = client;
		this.id = begun.path("id").asText();
		this.stage = begun.hasNonNull("stage") ? begun.get("stage").asText() : null;
		this.view = begun.hasNonNull("view") ? begun.get("view").asText() : null;
	}

	/** @return its id */
	public String id() {
		return id;
	}

	/** @return its stage, as the gateway chose it */
	public String stage() {
		return stage;
	}

	/** @return its view, as the gateway chose it */
	public String view() {
		return view;
	}

	/** @return whether it ended (committed or rolled back) */
	public boolean ended() {
		return ended;
	}

	private void open() {
		if (ended) throw new GatewayException(ErrorCode.INVALID, "the transaction " + id + " already ended");
	}

	/**
	 * Runs a query in the transaction.
	 *
	 * @param query the expression of λORM
	 * @param data its variables, or null
	 * @return its result as JSON
	 */
	public JsonNode execute(String query, Object data) {
		open();
		return client.call("execute", GatewayClient.args("query", query, "data", client.data(data), "transaction", id));
	}

	/**
	 * Runs a query in the transaction and gives its rows one at a time, as {@link GatewayClient#forEachRow}.
	 *
	 * @param query the expression of λORM
	 * @param data its variables, or null
	 * @param each what to do with each row
	 * @return null when the result was a list; else the result
	 */
	public JsonNode forEachRow(String query, Object data, Consumer<JsonNode> each) {
		open();
		return client.rows(GatewayClient.args("query", query, "data", client.data(data), "transaction", id), each);
	}

	/**
	 * Runs a script in the transaction (the gateway needs scripts.enabled and the action script).
	 *
	 * @param script the script
	 * @param data its variables, or null
	 * @return the value of its last statement
	 */
	public JsonNode executeScript(String script, Object data) {
		open();
		return client.call("executeScript", GatewayClient.args("script", script, "data", client.data(data), "transaction", id));
	}

	/**
	 * Runs a query in the transaction and gives its rows one at a time while the others arrive ({@link GatewayClient#readRows}).
	 *
	 * @param query the expression of λORM
	 * @param data its variables, or null
	 * @param each what to do with each row
	 * @return null when the result was a list; else the result
	 */
	public JsonNode readRows(String query, Object data, Consumer<JsonNode> each) {
		open();
		return client.arriving(GatewayClient.args("query", query, "data", client.data(data), "transaction", id), each);
	}

	/** Confirms what was done; it ends (also when the commit fails: then it is rolled back) */
	public void commit() {
		open();
		ended = true;
		client.call("transactionCommit", GatewayClient.args("id", id));
	}

	/** Undoes what was done; it ends */
	public void rollback() {
		if (ended) return;
		ended = true;
		client.call("transactionRollback", GatewayClient.args("id", id));
	}

	/** Rolls back when it didn't end */
	@Override
	public void close() {
		if (!ended) rollback();
	}
}
