package io.github.lambdaorm.gateway;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.JavaType;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import io.github.lambdaorm.gateway.Models.Approval;
import io.github.lambdaorm.gateway.Models.ApprovalPending;
import io.github.lambdaorm.gateway.Models.GatewayEvent;
import io.github.lambdaorm.gateway.Models.NamedQuery;
import io.github.lambdaorm.gateway.Models.Whoami;
import java.net.http.HttpClient;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.locks.ReentrantLock;
import java.util.function.Consumer;

/**
 * A connection to one schema of a Data Gateway, by the transport its connection string names. The same API on the
 * five transports ({@code docs/DATA_GATEWAY_CLIENTS_PLAN.md} §3); an operation that fails throws a
 * {@link GatewayException}. It is safe to use from several threads.
 *
 * <pre>{@code
 * try (GatewayClient gw = GatewayClient.connect("http://localhost:8080/northwind", GatewayOptions.builder().apiKey("reader-demo-key").build())) {
 *     List<Product> products = gw.execute("Products.filter(p => p.price > minPrice).map(p => ({ name: p.name, price: p.price }))",
 *         Map.of("minPrice", 50), null, new TypeReference<List<Product>>() {});
 * }
 * }</pre>
 */
public final class GatewayClient implements AutoCloseable {
	/** The version of this client. */
	public static final String VERSION = "0.11.0";

	/** The notification of an ExecuteQueued of this connection that ended. */
	public static final String QUEUE_COMPLETED = "queue.completed";
	/** The notification of an ExecuteQueued of this connection that failed. */
	public static final String QUEUE_FAILED = "queue.failed";
	/** The notification of a change of the status of the schema. */
	public static final String SCHEMA_STATUS_CHANGED = "schema.statusChanged";
	/** The notification of a write of a subscribed entity. */
	public static final String DATA_CHANGED = "data.changed";
	/** The notification of a new result of a subscribed query. */
	public static final String QUERY_CHANGED = "query.changed";
	/** The notification of a subscription that can't go on. */
	public static final String SUBSCRIPTION_FAILED = "subscription.failed";

	private final Channel channel;
	private final Target target;
	private final SchemaOperations schema = new SchemaOperations(this);
	private final StageOperations stage = new StageOperations(this);
	private final GeneralOperations general = new GeneralOperations(this);
	private final FileOperations files = new FileOperations(this);

	private GatewayClient(Channel channel, Target target) {
		this.channel = channel;
		this.target = target;
	}

	/**
	 * Connects to a schema of a Data Gateway. The scheme of the URL chooses the transport: {@code http(s)://} REST,
	 * {@code ws(s)://} JSON-RPC over WebSocket, {@code mcp+http(s)://} MCP Streamable HTTP, {@code mcp+sse(s)://} MCP
	 * HTTP+SSE (legacy), {@code mcp+ws(s)://} MCP over WebSocket. A null or empty URL is {@code DATA_GATEWAY_URL}.
	 *
	 * @param connection the connection string
	 * @param options the credential, the timeout, the stage (null: those of the environment)
	 * @return the connection, open
	 */
	public static GatewayClient connect(String connection, GatewayOptions options) {
		GatewayOptions o = options == null ? GatewayOptions.defaults() : options;
		Target target = Target.parse(connection, o);
		Channel channel = target.transport == Transport.HTTP ? new RestChannel(target, new Http(target, o.httpClient)) : overHttpClient(target, o);
		try {
			channel.open();
		} catch (RuntimeException e) {
			channel.close();
			throw e;
		}
		return new GatewayClient(channel, target);
	}

	private static Channel overHttpClient(Target target, GatewayOptions options) {
		HttpClient http = options.httpClient != null ? options.httpClient : HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1).build();
		return target.transport == Transport.WEBSOCKET ? new WebSocketChannel(target, http) : McpChannel.of(target, http);
	}

	/**
	 * Connects with the credential of the environment ({@code DATA_GATEWAY_API_KEY}, {@code DATA_GATEWAY_TOKEN}).
	 *
	 * @param connection the connection string
	 * @return the connection, open
	 */
	public static GatewayClient connect(String connection) {
		return connect(connection, null);
	}

	/** @return the transport of the connection */
	public Transport transport() {
		return target.transport;
	}

	/** @return the schema as the gateway loaded it */
	public SchemaOperations schema() {
		return schema;
	}

	/** @return the data of a stage */
	public StageOperations stage() {
		return stage;
	}

	/** @return the gateway */
	public GeneralOperations general() {
		return general;
	}

	/** @return the files of some properties (REST and WebSocket) */
	public FileOperations files() {
		return files;
	}

	/** Closes the connection (the socket, the MCP session). */
	@Override
	public void close() {
		channel.close();
	}

	static ObjectNode args(Object... pairs) {
		ObjectNode args = Json.object();
		for (int i = 0; i + 1 < pairs.length; i += 2) {
			JsonNode value = Json.of(pairs[i + 1], "the " + pairs[i]);
			if (value != null) args.set((String) pairs[i], value);
		}
		return args;
	}

	/** One operation of the common API on the transport: its result as JSON */
	JsonNode call(String operation, ObjectNode args) {
		try {
			return channel.call(operation, args);
		} catch (GatewayException e) {
			throw e.at(target.transport, operation);
		}
	}

	<T> T call(String operation, ObjectNode args, JavaType type) {
		if (type.getRawClass() == JsonNode.class) {
			@SuppressWarnings("unchecked")
			T node = (T) call(operation, args);
			return node;
		}
		try {
			return channel.call(operation, args, type, target.mapper);
		} catch (GatewayException e) {
			throw e.at(target.transport, operation);
		} catch (IllegalArgumentException e) {
			throw new GatewayException(ErrorCode.INTERNAL, "the result of " + operation + " doesn't decode: " + e.getMessage(), null, 0, null, null,
				target.transport, e).at(target.transport, operation);
		}
	}

	/** The rows of a query, each one read into a class */
	<T> List<T> list(String query, Object data, QueryOptions options, Class<T> row) {
		return call("execute", args("query", query, "data", data(data), "options", withStage(options)),
			target.mapper.getTypeFactory().constructCollectionType(List.class, row));
	}

	/** The variables of a query, by the mapper of the connection */
	JsonNode data(Object data) {
		return Json.of(target.mapper, data, "the data");
	}

	<T> T call(String operation, ObjectNode args, Class<T> type) {
		return call(operation, args, target.mapper.constructType(type));
	}

	<T> T call(String operation, ObjectNode args, TypeReference<T> type) {
		return call(operation, args, target.mapper.constructType(type));
	}

	private QueryOptions withStage(QueryOptions options) {
		if (target.stage == null || (options != null && options.stage() != null && !options.stage().isEmpty())) return options;
		return (options == null ? new QueryOptions() : options.copy()).stage(target.stage);
	}

	/**
	 * Runs a query, the text of a λORM expression with its variables in data: its rows, or what an insert, update or
	 * delete answers, as JSON.
	 *
	 * @param query the expression of λORM
	 * @param data its variables (a map, a record, a POJO), or null
	 * @param options the options of the query, or null
	 * @return its result as JSON
	 */
	public JsonNode execute(String query, Object data, QueryOptions options) {
		return execute(query, data, options, JsonNode.class);
	}

	/**
	 * Runs a query without variables.
	 *
	 * @param query the expression of λORM
	 * @return its result as JSON
	 */
	public JsonNode execute(String query) {
		return execute(query, null, null);
	}

	/**
	 * Runs a query and gives its rows one at a time, in the thread that calls: a large result is not in memory at once as
	 * JSON (over http(s)://; on the other transports, each row is let go once it is given). The answer is complete before
	 * the first row, so an error of the gateway or of the connection comes before any of them. To have the rows while the
	 * gateway still reads them, {@link #stream}.
	 *
	 * @param query the expression of λORM
	 * @param data its variables, or null
	 * @param options the options of the query, or null
	 * @param each what to do with each row
	 * @return null when the result was a list; else the result (what an update answers)
	 */
	public JsonNode forEachRow(String query, Object data, QueryOptions options, Consumer<JsonNode> each) {
		return rows(args("query", query, "data", data(data), "options", withStage(options)), each);
	}

	JsonNode rows(ObjectNode args, Consumer<JsonNode> each) {
		try {
			return channel.rows("execute", args, each);
		} catch (GatewayException e) {
			throw e.at(target.transport, "execute");
		}
	}

	/**
	 * Runs a query and gives its rows one at a time while the others arrive: what {@link #forEachRow} gives, before (over
	 * http(s)://; on the other transports it is the same). An error of the query comes before any row, but one of the
	 * connection may come after some of them. The timeout is of what is waited for, without what is done with the rows.
	 *
	 * @param query the expression of λORM
	 * @param data its variables, or null
	 * @param options the options of the query, or null
	 * @param each what to do with each row
	 * @return null when the result was a list; else the result (what an update answers)
	 */
	public JsonNode readRows(String query, Object data, QueryOptions options, Consumer<JsonNode> each) {
		return arriving(args("query", query, "data", data(data), "options", withStage(options)), each);
	}

	JsonNode arriving(ObjectNode args, Consumer<JsonNode> each) {
		try {
			return channel.arriving("execute", args, each);
		} catch (GatewayException e) {
			throw e.at(target.transport, "execute");
		}
	}

	/**
	 * A read in streaming (the gateway ≥ 8.2): its rows in batches of {@link QueryOptions#batchSize(int)} as the gateway
	 * reads them. Only reads (a write is {@link ErrorCode#INVALID}, StreamNotSupportedError), over http(s):// (NDJSON)
	 * and ws(s):// (query.stream); on MCP, {@link ErrorCode#UNSUPPORTED}. Close it (try-with-resources) before its end
	 * to stop the read in the gateway.
	 *
	 * @param query the expression of λORM
	 * @param data its variables, or null
	 * @param options the options of the query, or null
	 * @return the stream of its batches
	 */
	public RowStream stream(String query, Object data, QueryOptions options) {
		if (!(channel instanceof Channel.Streamer streamer)) throw GatewayException.unsupported(target.transport, "stream");
		try {
			return new RowStream(streamer.stream(args("query", query, "data", data == null ? Json.object() : data(data), "options", withStage(options))),
				target.transport, target.mapper);
		} catch (GatewayException e) {
			throw e.at(target.transport, "stream");
		}
	}

	/**
	 * Runs a query and decodes its result into a type.
	 *
	 * @param <T> the type
	 * @param query the expression of λORM
	 * @param data its variables, or null
	 * @param options the options of the query, or null
	 * @param type the class of the result
	 * @return its result
	 */
	public <T> T execute(String query, Object data, QueryOptions options, Class<T> type) {
		return call("execute", args("query", query, "data", data(data), "options", withStage(options)), type);
	}

	/**
	 * Runs a query and decodes its result into a generic type ({@code new TypeReference<List<Product>>() {}}).
	 *
	 * @param <T> the type
	 * @param query the expression of λORM
	 * @param data its variables, or null
	 * @param options the options of the query, or null
	 * @param type the type of the result
	 * @return its result
	 */
	public <T> T execute(String query, Object data, QueryOptions options, TypeReference<T> type) {
		return call("execute", args("query", query, "data", data(data), "options", withStage(options)), type);
	}

	/**
	 * Calls a procedure or a function of a database the schema declares (domain.procedures; the role needs the action
	 * call): {@code { out: {…}, rows: […], value }}, its out parameters, its rows and the value of a function. Over MCP
	 * (the tool orm_call) with a gateway ≥ 9.6.
	 *
	 * @param name its name in the domain
	 * @param parameters its parameters by their names, or null
	 * @param options the stage and the view, or null
	 * @return what it answered
	 */
	public JsonNode callProcedure(String name, Object parameters, QueryOptions options) {
		return call("callProcedure", args("name", name, "parameters", parameters == null ? Json.object() : parameters, "options", withStage(options)),
			JsonNode.class);
	}

	/**
	 * Runs a script of λORM in one transaction (the gateway needs scripts.enabled): the value of its last statement.
	 *
	 * @param script the script
	 * @param data its variables, or null
	 * @param options the options of the script, or null
	 * @return its result as JSON
	 */
	public JsonNode executeScript(String script, Object data, ScriptOptions options) {
		return executeScript(script, data, options, JsonNode.class);
	}

	/**
	 * Runs a script and decodes its result into a type.
	 *
	 * @param <T> the type
	 * @param script the script
	 * @param data its variables, or null
	 * @param options the options of the script, or null
	 * @param type the class of the result
	 * @return its result
	 */
	public <T> T executeScript(String script, Object data, ScriptOptions options, Class<T> type) {
		return call("executeScript", args("script", script, "data", data(data), "options", withStage(options)), type);
	}

	/**
	 * Begins an interactive transaction (G1, gateway ≥ 9.6): see {@link Transaction}.
	 *
	 * @param options its stage and view, or null for those of the connection
	 * @return the transaction
	 */
	public Transaction begin(QueryOptions options) {
		QueryOptions o = withStage(options);
		JsonNode begun = call("transactionBegin", args("stage", o == null ? null : o.stage(), "view", o == null ? null : o.view));
		return new Transaction(this, begun);
	}

	/**
	 * Queues a query to the topic: the gateway runs it in the background (on ws, the notifications queue.completed and
	 * queue.failed tell when).
	 *
	 * @param query the expression of λORM
	 * @param topic the topic
	 * @param data its variables, or null
	 * @param chunk the rows of each part, or null for the default of the gateway
	 * @param options the options of the query, or null
	 * @return what the gateway answers
	 */
	public JsonNode executeQueued(String query, String topic, Object data, Integer chunk, QueryOptions options) {
		return call("executeQueued", args("query", query, "topic", topic, "data", data(data), "chunk", chunk, "options", withStage(options)));
	}

	/**
	 * @param query the expression of λORM
	 * @param options the options of the query, or null
	 * @return the sentences a query would run, on which source and dialect, without running it
	 */
	public ObjectNode plan(String query, QueryOptions options) {
		return call("plan", args("query", query, "options", withStage(options)), ObjectNode.class);
	}

	/**
	 * @param query the expression of λORM
	 * @return what a query reads and returns
	 */
	public ObjectNode metadata(String query) {
		return call("metadata", args("query", query), ObjectNode.class);
	}

	/**
	 * @param query the expression of λORM
	 * @return the properties a query returns, with their types
	 */
	public List<ObjectNode> model(String query) {
		return call("model", args("query", query), new TypeReference<List<ObjectNode>>() {
		});
	}

	/**
	 * @param query the expression of λORM
	 * @return the variables a query needs, with their types
	 */
	public List<ObjectNode> parameters(String query) {
		return call("parameters", args("query", query), new TypeReference<List<ObjectNode>>() {
		});
	}

	/**
	 * @param query the expression of λORM
	 * @return the constraints a write checks
	 */
	public ObjectNode constraints(String query) {
		return call("constraints", args("query", query), ObjectNode.class);
	}

	/** @return the queries of the projects of the application ({@code [<namespace>.]<query>}) of the schema that this credential can use (REST and WebSocket; on MCP they are the tools query_&lt;name&gt;) */
	public List<NamedQuery> queries() {
		return call("queries", args(), new TypeReference<List<NamedQuery>>() {
		});
	}

	/**
	 * Runs a query of the projects of the application ({@code [<namespace>.]<query>}) by its name, with its parameters: every transport.
	 *
	 * @param name its name
	 * @param data its parameters, or null
	 * @param options the options of the query, or null
	 * @return its result as JSON
	 */
	public JsonNode query(String name, Object data, QueryOptions options) {
		return query(name, data, options, JsonNode.class);
	}

	/**
	 * Runs a named query and decodes its result into a type.
	 *
	 * @param <T> the type
	 * @param name its name
	 * @param data its parameters, or null
	 * @param options the options of the query, or null
	 * @param type the class of the result
	 * @return its result
	 */
	public <T> T query(String name, Object data, QueryOptions options, Class<T> type) {
		return call("query", args("name", name, "data", data(data), "options", withStage(options)), type);
	}

	/**
	 * @param id the id of the approval
	 * @return the state now of a write that waits for a person to approve it (see {@link #isApprovalPending})
	 */
	public Approval approval(String id) {
		return call("approval", args("id", id), Approval.class);
	}

	/** @return who the credential is and what it can do (REST; WebSocket and MCP with a gateway ≥ 9.6) */
	public Whoami whoami() {
		return call("whoami", args(), Whoami.class);
	}

	/**
	 * @param result the result of execute, query or executeScript
	 * @return the write that waits for approval, or null when it is not one
	 */
	public static ApprovalPending isApprovalPending(JsonNode result) {
		if (!(result instanceof ObjectNode o)) return null;
		String id = Json.text(o, "approval");
		if (id == null || id.isEmpty() || !"pending".equals(Json.text(o, "status"))) return null;
		return new ApprovalPending(id, "pending", Json.text(o, "expiresAt"), Json.text(o, "message"));
	}

	/**
	 * Listens to a notification of the gateway (ws only): queue.completed / queue.failed when an executeQueued of
	 * this connection ends, schema.statusChanged. The listener runs on the thread that reads the socket: it must not
	 * block.
	 *
	 * @param event the notification
	 * @param listener what gets its params
	 * @return what stops listening
	 */
	public AutoCloseable on(String event, Consumer<JsonNode> listener) {
		if (!(channel instanceof Channel.Notifier notifier)) {
			throw new GatewayException(ErrorCode.UNSUPPORTED, "notifications are not available on " + target.transport.text() + ": use a ws:// connection",
				null, 0, null, null, target.transport, null).at(target.transport, "on");
		}
		return notifier.on(event, listener);
	}

	/**
	 * Follows the writes of the schema (ws only, {@code docs/SUBSCRIPTIONS.md}): those of an entity (each write: the
	 * action, the keys its view sees, the count) or the result of a query, a named one too (its result now, and again
	 * when it changes). The listener gets the events of this subscription only, on the thread that reads the socket.
	 *
	 * @param to an entity, a query or a named query
	 * @param listener what gets its events
	 * @return the subscription
	 */
	public Subscription subscribe(SubscribeTarget to, Consumer<GatewayEvent> listener) {
		if (!(channel instanceof Channel.Notifier notifier)) throw GatewayException.unsupported(target.transport, "subscribeEntity");
		// the listeners go first: an event may arrive right behind the answer that says the id of the subscription
		// locks, not synchronized: a listener may block, and a virtual thread waiting on one does not pin (Java 21)
		ReentrantLock gate = new ReentrantLock();
		// keeps the order: the early events before the later ones (a listener takes gate, then deliver; never both)
		ReentrantLock deliver = new ReentrantLock();
		String[] known = { null };
		List<GatewayEvent> early = new ArrayList<>();
		List<AutoCloseable> offs = new ArrayList<>();
		for (String kind : List.of(DATA_CHANGED, QUERY_CHANGED, SUBSCRIPTION_FAILED)) {
			offs.add(notifier.on(kind, raw -> {
				if (!(raw instanceof ObjectNode params)) return;
				String id = Json.text(params, "subscription");
				GatewayEvent e = new GatewayEvent(kind, id == null ? "" : id, params);
				boolean mine;
				gate.lock();
				try {
					if (known[0] == null) {
						early.add(e);
						return;
					}
					mine = known[0].equals(e.subscription());
				} finally {
					gate.unlock();
				}
				if (mine) {
					deliver.lock();
					try {
						listener.accept(e);
					} finally {
						deliver.unlock();
					}
				}
			}));
		}
		ObjectNode started;
		try {
			started = switch (to.kind()) {
				case ENTITY -> call("subscribeEntity", args("entity", to.name()), ObjectNode.class);
				case NAME -> call("subscribeQuery", args("name", to.name(), "data", to.data()), ObjectNode.class);
				case QUERY -> call("subscribeQuery", args("query", to.name(), "data", to.data()), ObjectNode.class);
			};
		} catch (RuntimeException e) {
			Subscription.off(offs);
			throw e;
		}
		String id = Json.text(started, "subscription");
		deliver.lock();
		try {
			List<GatewayEvent> pending;
			gate.lock();
			try {
				known[0] = id == null ? "" : id;
				pending = new ArrayList<>(early);
				early.clear();
			} finally {
				gate.unlock();
			}
			for (GatewayEvent e : pending) {
				if (e.subscription().equals(known[0])) listener.accept(e);
			}
		} finally {
			deliver.unlock();
		}
		return new Subscription(this, known[0], started == null ? null : started.get("result"), offs);
	}
}
