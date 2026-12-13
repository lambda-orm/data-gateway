package io.github.lambdaorm.gateway;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.BooleanNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;

/**
 * The operations of the common API ({@code docs/DATA_GATEWAY_CLIENTS_PLAN.md} §3) and how each transport calls them:
 * the route of the REST API, the method of the JSON-RPC API and the tool of the MCP server of the schema.
 */
final class Operations {
	private Operations() {
	}

	record RestRoute(String method, String path, JsonNode body) {
	}

	record RpcRoute(String method, ObjectNode params) {
	}

	/** An object of JSON without the values not given (null), as JSON.stringify drops undefined */
	private static ObjectNode obj(Object... pairs) {
		ObjectNode o = Json.object();
		for (int i = 0; i + 1 < pairs.length; i += 2) {
			JsonNode value = (JsonNode) pairs[i + 1];
			if (!Json.isNull(value)) o.set((String) pairs[i], value.deepCopy());
		}
		return o;
	}

	/** The data of a query: an empty object when none is given */
	private static JsonNode data(ObjectNode a) {
		JsonNode d = a.get("data");
		return Json.isNull(d) ? Json.object() : d;
	}

	private static String s(ObjectNode a, String key) {
		String text = Json.text(a, key);
		return text == null ? "" : text;
	}

	/** The query of the view of the domain to read ({@code ?view=…}), or nothing */
	private static String view(ObjectNode a) {
		String view = Json.text(a, "view");
		return view == null ? "" : "?view=" + enc(view);
	}

	/** A segment of a path, or a value of a query: everything but the unreserved characters escaped */
	private static String enc(String text) {
		return URLEncoder.encode(text, StandardCharsets.UTF_8).replace("+", "%20");
	}

	private static String queryValue(String text) {
		return URLEncoder.encode(text, StandardCharsets.UTF_8);
	}

	private static RestRoute get(String path) {
		return new RestRoute("GET", path, null);
	}

	private static RestRoute post(String path, JsonNode body) {
		return new RestRoute("POST", path, body);
	}

	/** The request of the REST API of an operation, or null when it has none */
	static RestRoute rest(String operation, ObjectNode a) {
		return switch (operation) {
			case "execute" -> post("/execute", obj("query", a.get("query"), "data", data(a), "options", a.get("options")));
			case "executeScript" -> post("/script", obj("script", a.get("script"), "data", data(a), "options", a.get("options")));
			case "callProcedure" -> post("/call/" + enc(a.path("name").asText()), obj("parameters", a.get("parameters"), "options", a.get("options")));
			case "executeQueued" -> post("/execute-queued",
				obj("topic", a.get("topic"), "query", a.get("query"), "data", data(a), "chunk", a.get("chunk"), "options", a.get("options")));
			case "plan" -> post("/plan", obj("query", a.get("query"), "options", a.get("options")));
			case "metadata", "model", "parameters", "constraints" -> post("/" + operation, obj("query", a.get("query")));
			case "schema" -> get("/schema");
			case "schemaVersion" -> get("/schema/version");
			case "domain" -> get("/domain");
			case "entities" -> get("/entities" + view(a));
			case "entity" -> get("/entities/" + enc(s(a, "entity")) + view(a));
			case "search" -> get("/search?q=" + queryValue(s(a, "text")));
			case "describe" -> {
				List<String> names = new ArrayList<>();
				JsonNode entities = a.get("entities");
				if (entities != null) entities.forEach(e -> names.add(queryValue(e.asText())));
				yield get("/describe?entities=" + String.join(",", names));
			}
			case "enums" -> get("/enums");
			case "enum" -> get("/enums/" + enc(s(a, "enum")));
			case "sources" -> get("/sources");
			case "source" -> get("/sources/" + enc(s(a, "source")));
			case "mappings" -> get("/mappings");
			case "mapping" -> get("/mappings/" + enc(s(a, "mapping")));
			case "entityMapping" -> get("/mappings/" + enc(s(a, "mapping")) + "/" + enc(s(a, "entity")));
			case "stages" -> get("/stages");
			case "stage" -> get("/stages/" + enc(s(a, "stage")));
			case "views" -> get("/views");
			case "stageExists" -> get("/stages/" + enc(s(a, "stage")) + "/exists");
			case "stageExport" -> get("/stages/" + enc(s(a, "stage")) + "/export");
			case "stageImport" -> post("/stages/" + enc(s(a, "stage")) + "/import", a.get("data"));
			case "version" -> get("/version");
			case "health" -> get("/health");
			case "whoami" -> get("/whoami");
			case "queries" -> get("/queries");
			case "query" -> post("/queries/" + enc(s(a, "name")), obj("data", data(a), "options", a.get("options")));
			case "approval" -> get("/approvals/" + enc(s(a, "id")));
			case "ping" -> get("/ping");
			// the interactive transactions (G1); execute and executeScript in one go with its header (RestChannel)
			case "transactionBegin" -> post("/transactions", obj("stage", a.get("stage"), "view", a.get("view")));
			case "transactionCommit" -> post("/transactions/" + enc(s(a, "id")) + "/commit", null);
			case "transactionRollback" -> post("/transactions/" + enc(s(a, "id")) + "/rollback", null);
			// text/plain: the declarations of TypeScript of the domain
			case "typings" -> get("/typings");
			// of the gateway: on a connection to its root (a URL without a schema)
			case "schemas" -> get("/schemas");
			case "files" -> get("/files");
			case "fileUpload" -> post("/files/" + enc(s(a, "entity")) + "/" + enc(s(a, "property")) + "/upload",
				obj("name", a.get("name"), "type", a.get("type"), "size", a.get("size")));
			case "fileUrl" -> get("/files/" + enc(s(a, "entity")) + "/" + enc(s(a, "property")) + "/url?key=" + queryValue(s(a, "key")));
			default -> null;
		};
	}

	private static RpcRoute with(String method, ObjectNode a, String... keys) {
		ObjectNode params = Json.object();
		for (String key : keys) {
			JsonNode value = a.get(key);
			if (!Json.isNull(value)) params.set(key, value.deepCopy());
		}
		return new RpcRoute(method, params);
	}

	private static RpcRoute fixed(String method) {
		return new RpcRoute(method, Json.object());
	}

	/** The method of the JSON-RPC API (WebSocket) of an operation */
	static RpcRoute rpc(String operation, ObjectNode a) {
		return switch (operation) {
			case "execute" -> new RpcRoute("query.execute",
				obj("query", a.get("query"), "data", data(a), "options", a.get("options"), "transaction", a.get("transaction")));
			case "executeScript" -> new RpcRoute("query.script",
				obj("script", a.get("script"), "data", data(a), "options", a.get("options"), "transaction", a.get("transaction")));
			case "callProcedure" -> with("procedure.call", a, "name", "parameters", "options");
			case "transactionBegin" -> with("transaction.begin", a, "stage", "view");
			case "transactionCommit" -> with("transaction.commit", a, "id");
			case "transactionRollback" -> with("transaction.rollback", a, "id");
			case "executeQueued" -> new RpcRoute("query.executeQueued", obj("topic", a.get("topic"), "query", a.get("query"), "data", data(a),
				"chunk", a.get("chunk"), "options", a.get("options"), "notify", BooleanNode.TRUE));
			case "plan" -> with("query.plan", a, "query", "options");
			case "metadata" -> with("query.metadata", a, "query");
			case "model" -> with("query.model", a, "query");
			case "parameters" -> with("query.parameters", a, "query");
			case "constraints" -> with("query.constraints", a, "query");
			case "schema" -> fixed("schema.schema");
			case "schemaVersion" -> fixed("schema.version");
			case "domain" -> fixed("schema.domain");
			case "entities" -> with("schema.entities", a, "view");
			case "entity" -> with("schema.entity", a, "entity", "view");
			case "search" -> with("schema.search", a, "text");
			case "describe" -> with("schema.describe", a, "entities");
			case "enums" -> fixed("schema.enums");
			case "enum" -> with("schema.enum", a, "enum");
			case "sources" -> fixed("schema.sources");
			case "source" -> with("schema.source", a, "source");
			case "mappings" -> fixed("schema.mappings");
			case "mapping" -> with("schema.mapping", a, "mapping");
			case "entityMapping" -> with("schema.entityMapping", a, "mapping", "entity");
			case "stages" -> fixed("schema.stages");
			case "stage" -> with("schema.stage", a, "stage");
			case "views" -> fixed("schema.views");
			case "stageExists" -> with("stage.exists", a, "stage");
			case "stageExport" -> with("stage.export", a, "stage");
			case "stageImport" -> with("stage.import", a, "stage", "data");
			case "version" -> fixed("general.version");
			case "health" -> fixed("general.health");
			case "queries" -> fixed("queries.list");
			case "query" -> new RpcRoute("queries.execute", obj("name", a.get("name"), "data", data(a), "options", a.get("options")));
			case "approval" -> with("approvals.status", a, "id");
			case "ping" -> fixed("general.ping");
			case "typings" -> fixed("schema.typings");
			case "whoami" -> fixed("general.whoami");
			case "schemas" -> fixed("gateway.schemas");
			case "files" -> fixed("files.list");
			case "fileUpload" -> with("files.upload", a, "entity", "property", "name", "type", "size");
			case "fileUrl" -> with("files.url", a, "entity", "property", "key");
			case "subscribeEntity" -> with("subscribe.entity", a, "entity");
			case "subscribeQuery" -> s(a, "name").isEmpty()
				? new RpcRoute("subscribe.query", obj("query", a.get("query"), "data", data(a)))
				: new RpcRoute("subscribe.query", obj("name", a.get("name"), "data", data(a)));
			case "unsubscribe" -> with("unsubscribe", a, "subscription");
			default -> null;
		};
	}

	/** The tool of the MCP server of an operation */
	static RpcRoute mcp(String operation, ObjectNode a) {
		return switch (operation) {
			case "execute" -> new RpcRoute("orm_execute", obj("query", a.get("query"), "data", data(a), "options", a.get("options"), "transaction", a.get("transaction")));
			case "executeScript" -> new RpcRoute("orm_execute_script", obj("script", a.get("script"), "data", data(a), "options", a.get("options"), "transaction", a.get("transaction")));
			// the gateway ≥ 9.6: every operation of a schema is a tool
			case "callProcedure" -> with("orm_call", a, "name", "parameters", "options");
			case "transactionBegin" -> with("transaction_begin", a, "stage", "view");
			case "transactionCommit" -> with("transaction_commit", a, "id");
			case "transactionRollback" -> with("transaction_rollback", a, "id");
			case "whoami" -> fixed("gateway_whoami");
			case "typings" -> fixed("schema_typings");
			case "queries" -> fixed("queries_list");
			case "executeQueued" -> new RpcRoute("orm_execute_queued", obj("topic", a.get("topic"), "query", a.get("query"), "data", data(a),
				"chunk", a.get("chunk"), "options", a.get("options")));
			case "plan" -> with("orm_plan", a, "query", "options");
			case "metadata" -> with("orm_metadata", a, "query");
			case "model" -> with("orm_model", a, "query");
			case "parameters" -> with("orm_parameters", a, "query");
			case "constraints" -> with("orm_constraints", a, "query");
			case "schema" -> fixed("schema_get");
			case "schemaVersion" -> fixed("schema_version");
			case "domain" -> fixed("schema_domain");
			case "entities" -> fixed("schema_entities");
			case "entity" -> with("schema_entities", a, "entity");
			case "search" -> with("schema_search", a, "text");
			case "describe" -> with("schema_describe", a, "entities");
			case "enums" -> fixed("schema_enums");
			case "enum" -> with("schema_enums", a, "enum");
			case "sources" -> fixed("schema_sources");
			case "source" -> with("schema_sources", a, "source");
			case "mappings" -> fixed("schema_mappings");
			case "mapping" -> with("schema_mappings", a, "mapping");
			case "entityMapping" -> with("schema_mappings", a, "mapping", "entity");
			case "stages" -> fixed("schema_stages");
			case "stage" -> with("schema_stages", a, "stage");
			case "views" -> fixed("schema_views");
			case "stageExists" -> with("stage_exists", a, "stage");
			case "stageExport" -> with("stage_export", a, "stage");
			case "stageImport" -> with("stage_import", a, "stage", "data");
			case "version" -> fixed("gateway_version");
			case "health" -> fixed("gateway_health");
			// a named query is the tool query_<name>, its parameters as its arguments
			// the tool query_[<namespace>__]<query>: a tool name has no dot
			case "query" -> new RpcRoute("query_" + s(a, "name").replace(".", "__"), data(a) instanceof ObjectNode d ? d.deepCopy() : Json.object());
			case "approval" -> with("approval_status", a, "id");
			default -> null;
		};
	}
}
