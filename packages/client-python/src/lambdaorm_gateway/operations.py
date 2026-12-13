"""The operations of the common API and how each transport calls them: the route of the REST API, the method of the
JSON-RPC API and the tool of the MCP server of the schema."""

from __future__ import annotations

from typing import Any, Callable, NamedTuple, Optional
from urllib.parse import quote, quote_plus

from ._http import to_plain

Args = dict[str, Any]

#: the header of REST that runs an execute or a script in an interactive transaction
TRANSACTION_HEADER = "X-Data-Gateway-Transaction"


def obj(*pairs: Any) -> dict[str, Any]:
    """An object of JSON without the values not given (None), as JSON.stringify drops undefined."""
    out: dict[str, Any] = {}
    for i in range(0, len(pairs) - 1, 2):
        if pairs[i + 1] is not None:
            out[pairs[i]] = pairs[i + 1]
    return out


def data_of(a: Args) -> Any:
    """The data of a query: an empty object when none is given."""
    data = a.get("data")
    return {} if data is None else data


def _str(a: Args, key: str) -> str:
    value = a.get(key)
    return value if isinstance(value, str) else ""


def enc(value: str) -> str:
    return quote(value, safe="")


class RestRoute(NamedTuple):
    method: str
    path: str
    body: Any = None


class RpcRoute(NamedTuple):
    """The method (JSON-RPC) or the tool (MCP), and its params."""

    method: str
    params: dict[str, Any]


def _get(path: str) -> Callable[[Args], RestRoute]:
    return lambda a: RestRoute("GET", path)


def _describe(a: Args) -> RestRoute:
    names = a.get("entities") or []
    return RestRoute("GET", "/describe?entities=" + ",".join(quote_plus(str(name)) for name in names))


REST: dict[str, Callable[[Args], RestRoute]] = {
    "execute": lambda a: RestRoute("POST", "/execute", obj("query", a.get("query"), "data", data_of(a), "options", a.get("options"))),
    "executeScript": lambda a: RestRoute("POST", "/script", obj("script", a.get("script"), "data", data_of(a), "options", a.get("options"))),
    "executeQueued": lambda a: RestRoute(
        "POST",
        "/execute-queued",
        obj("topic", a.get("topic"), "query", a.get("query"), "data", data_of(a), "chunk", a.get("chunk"), "options", a.get("options")),
    ),
    "plan": lambda a: RestRoute("POST", "/plan", obj("query", a.get("query"), "options", a.get("options"))),
    "metadata": lambda a: RestRoute("POST", "/metadata", obj("query", a.get("query"))),
    "model": lambda a: RestRoute("POST", "/model", obj("query", a.get("query"))),
    "parameters": lambda a: RestRoute("POST", "/parameters", obj("query", a.get("query"))),
    "constraints": lambda a: RestRoute("POST", "/constraints", obj("query", a.get("query"))),
    "callProcedure": lambda a: RestRoute(
        "POST", "/call/" + enc(_str(a, "name")), obj("parameters", a.get("parameters"), "options", a.get("options"))
    ),
    "schema": _get("/schema"),
    "schemaVersion": _get("/schema/version"),
    "domain": _get("/domain"),
    "entities": _get("/entities"),
    "entity": lambda a: RestRoute("GET", "/entities/" + enc(_str(a, "entity"))),
    "search": lambda a: RestRoute("GET", "/search?q=" + quote_plus(_str(a, "text"))),
    "describe": _describe,
    "enums": _get("/enums"),
    "enum": lambda a: RestRoute("GET", "/enums/" + enc(_str(a, "enum"))),
    "sources": _get("/sources"),
    "source": lambda a: RestRoute("GET", "/sources/" + enc(_str(a, "source"))),
    "mappings": _get("/mappings"),
    "mapping": lambda a: RestRoute("GET", "/mappings/" + enc(_str(a, "mapping"))),
    "entityMapping": lambda a: RestRoute("GET", "/mappings/" + enc(_str(a, "mapping")) + "/" + enc(_str(a, "entity"))),
    "stages": _get("/stages"),
    "stage": lambda a: RestRoute("GET", "/stages/" + enc(_str(a, "stage"))),
    "views": _get("/views"),
    "stageExists": lambda a: RestRoute("GET", "/stages/" + enc(_str(a, "stage")) + "/exists"),
    "stageExport": lambda a: RestRoute("GET", "/stages/" + enc(_str(a, "stage")) + "/export"),
    "stageImport": lambda a: RestRoute("POST", "/stages/" + enc(_str(a, "stage")) + "/import", a.get("data")),
    "version": _get("/version"),
    "health": _get("/health"),
    "whoami": _get("/whoami"),
    "queries": _get("/queries"),
    "query": lambda a: RestRoute("POST", "/queries/" + enc(_str(a, "name")), obj("data", data_of(a), "options", a.get("options"))),
    "approval": lambda a: RestRoute("GET", "/approvals/" + enc(_str(a, "id"))),
    "ping": _get("/ping"),
    # text/plain: the declarations of TypeScript of the domain
    "typings": _get("/typings"),
    # of the gateway: on a connection to its root (a URL without a schema)
    "schemas": _get("/schemas"),
    "files": _get("/files"),
    "fileUpload": lambda a: RestRoute(
        "POST",
        "/files/" + enc(_str(a, "entity")) + "/" + enc(_str(a, "property")) + "/upload",
        obj("name", a.get("name"), "type", a.get("type"), "size", a.get("size")),
    ),
    "fileUrl": lambda a: RestRoute(
        "GET", "/files/" + enc(_str(a, "entity")) + "/" + enc(_str(a, "property")) + "/url?key=" + quote_plus(_str(a, "key"))
    ),
    # the interactive transactions: an execute or a script in one has its header (TRANSACTION_HEADER)
    "transactionBegin": lambda a: RestRoute("POST", "/transactions", obj("stage", a.get("stage"), "view", a.get("view"))),
    "transactionCommit": lambda a: RestRoute("POST", "/transactions/" + enc(_str(a, "id")) + "/commit"),
    "transactionRollback": lambda a: RestRoute("POST", "/transactions/" + enc(_str(a, "id")) + "/rollback"),
}


def _fixed(method: str) -> Callable[[Args], RpcRoute]:
    return lambda a: RpcRoute(method, {})


def _with(method: str, *keys: str) -> Callable[[Args], RpcRoute]:
    def route(a: Args) -> RpcRoute:
        return RpcRoute(method, {key: a[key] for key in keys if a.get(key) is not None})

    return route


def _subscribe_query(a: Args) -> RpcRoute:
    if _str(a, "name"):
        return RpcRoute("subscribe.query", obj("name", a.get("name"), "data", data_of(a)))
    return RpcRoute("subscribe.query", obj("query", a.get("query"), "data", data_of(a)))


RPC: dict[str, Callable[[Args], RpcRoute]] = {
    "execute": lambda a: RpcRoute(
        "query.execute", obj("query", a.get("query"), "data", data_of(a), "options", a.get("options"), "transaction", a.get("transaction"))
    ),
    "executeScript": lambda a: RpcRoute(
        "query.script", obj("script", a.get("script"), "data", data_of(a), "options", a.get("options"), "transaction", a.get("transaction"))
    ),
    "transactionBegin": _with("transaction.begin", "stage", "view"),
    "transactionCommit": _with("transaction.commit", "id"),
    "transactionRollback": _with("transaction.rollback", "id"),
    "executeQueued": lambda a: RpcRoute(
        "query.executeQueued",
        obj(
            "topic", a.get("topic"), "query", a.get("query"), "data", data_of(a), "chunk", a.get("chunk"),
            "options", a.get("options"), "notify", True,
        ),
    ),
    "plan": _with("query.plan", "query", "options"),
    "metadata": _with("query.metadata", "query"),
    "model": _with("query.model", "query"),
    "parameters": _with("query.parameters", "query"),
    "constraints": _with("query.constraints", "query"),
    "callProcedure": _with("procedure.call", "name", "parameters", "options"),
    "schema": _fixed("schema.schema"),
    "schemaVersion": _fixed("schema.version"),
    "domain": _fixed("schema.domain"),
    "entities": _fixed("schema.entities"),
    "entity": _with("schema.entity", "entity"),
    "search": _with("schema.search", "text"),
    "describe": _with("schema.describe", "entities"),
    "enums": _fixed("schema.enums"),
    "enum": _with("schema.enum", "enum"),
    "sources": _fixed("schema.sources"),
    "source": _with("schema.source", "source"),
    "mappings": _fixed("schema.mappings"),
    "mapping": _with("schema.mapping", "mapping"),
    "entityMapping": _with("schema.entityMapping", "mapping", "entity"),
    "stages": _fixed("schema.stages"),
    "stage": _with("schema.stage", "stage"),
    "views": _fixed("schema.views"),
    "stageExists": _with("stage.exists", "stage"),
    "stageExport": _with("stage.export", "stage"),
    "stageImport": _with("stage.import", "stage", "data"),
    "version": _fixed("general.version"),
    "health": _fixed("general.health"),
    "queries": _fixed("queries.list"),
    "query": lambda a: RpcRoute("queries.execute", obj("name", a.get("name"), "data", data_of(a), "options", a.get("options"))),
    "approval": _with("approvals.status", "id"),
    "ping": _fixed("general.ping"),
    "typings": _fixed("schema.typings"),
    "whoami": _fixed("general.whoami"),
    "schemas": _fixed("gateway.schemas"),
    "files": _fixed("files.list"),
    "fileUpload": _with("files.upload", "entity", "property", "name", "type", "size"),
    "fileUrl": _with("files.url", "entity", "property", "key"),
    "subscribeEntity": _with("subscribe.entity", "entity"),
    "subscribeQuery": _subscribe_query,
    "unsubscribe": _with("unsubscribe", "subscription"),
}


def _named_tool(a: Args) -> RpcRoute:
    # the tool query_[<namespace>__]<query>: a tool name has no dot
    data = data_of(a)
    if not isinstance(data, dict):
        data = to_plain(data)
    return RpcRoute("query_" + _str(a, "name").replace(".", "__"), data if isinstance(data, dict) else {})


MCP: dict[str, Callable[[Args], RpcRoute]] = {
    "execute": lambda a: RpcRoute(
        "orm_execute", obj("query", a.get("query"), "data", data_of(a), "options", a.get("options"), "transaction", a.get("transaction"))
    ),
    "executeScript": lambda a: RpcRoute(
        "orm_execute_script",
        obj("script", a.get("script"), "data", data_of(a), "options", a.get("options"), "transaction", a.get("transaction")),
    ),
    # the gateway ≥ 9.6: every operation of a schema is a tool
    "transactionBegin": _with("transaction_begin", "stage", "view"),
    "transactionCommit": _with("transaction_commit", "id"),
    "transactionRollback": _with("transaction_rollback", "id"),
    "whoami": _fixed("gateway_whoami"),
    "typings": _fixed("schema_typings"),
    "queries": _fixed("queries_list"),
    "executeQueued": lambda a: RpcRoute(
        "orm_execute_queued",
        obj("topic", a.get("topic"), "query", a.get("query"), "data", data_of(a), "chunk", a.get("chunk"), "options", a.get("options")),
    ),
    "plan": _with("orm_plan", "query", "options"),
    "metadata": _with("orm_metadata", "query"),
    "model": _with("orm_model", "query"),
    "parameters": _with("orm_parameters", "query"),
    "constraints": _with("orm_constraints", "query"),
    "callProcedure": _with("orm_call", "name", "parameters", "options"),
    "schema": _fixed("schema_get"),
    "schemaVersion": _fixed("schema_version"),
    "domain": _fixed("schema_domain"),
    "entities": _fixed("schema_entities"),
    "entity": _with("schema_entities", "entity"),
    "search": _with("schema_search", "text"),
    "describe": _with("schema_describe", "entities"),
    "enums": _fixed("schema_enums"),
    "enum": _with("schema_enums", "enum"),
    "sources": _fixed("schema_sources"),
    "source": _with("schema_sources", "source"),
    "mappings": _fixed("schema_mappings"),
    "mapping": _with("schema_mappings", "mapping"),
    "entityMapping": _with("schema_mappings", "mapping", "entity"),
    "stages": _fixed("schema_stages"),
    "stage": _with("schema_stages", "stage"),
    "views": _fixed("schema_views"),
    "stageExists": _with("stage_exists", "stage"),
    "stageExport": _with("stage_export", "stage"),
    "stageImport": _with("stage_import", "stage", "data"),
    "version": _fixed("gateway_version"),
    "health": _fixed("gateway_health"),
    # a named query is the tool query_<name>, its parameters as its arguments
    "query": _named_tool,
    "approval": _with("approval_status", "id"),
}


def route_of(table: dict[str, Callable[[Args], Any]], operation: str) -> Optional[Callable[[Args], Any]]:
    return table.get(operation)
