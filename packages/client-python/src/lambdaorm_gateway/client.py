"""The client: a connection to one schema of a Data Gateway, by the transport its connection string names."""

from __future__ import annotations

import threading
from typing import Any, Callable, Mapping, Optional, TypeVar, Union

from .results import Factory, made

from .connection import _UNSET, Target, TokenFn, TraceparentFn, Transport, parse
from .errors import ErrorCode, GatewayError, unsupported
from .mcp import McpHttpTransport, McpSseTransport, McpWebSocketTransport
from .operations import Args
from .options import Event, FileUploadRequest, Options, SubscribeTarget, TransactionOptions, with_stage
from .rest import RestTransport, TransportBase
from .stream import NdjsonBatches, RpcBatches, Stream, label_stream, rest_stream
from .transaction import Transaction
from .websocket import WebSocketTransport

T = TypeVar("T")

#: notification events of the gateway (WebSocket only)
EVENT_QUEUE_COMPLETED = "queue.completed"
EVENT_QUEUE_FAILED = "queue.failed"
EVENT_SCHEMA_STATUS_CHANGED = "schema.statusChanged"
EVENT_DATA_CHANGED = "data.changed"
EVENT_QUERY_CHANGED = "query.changed"
EVENT_SUBSCRIPTION_FAILED = "subscription.failed"

def is_approval_pending(result: Any) -> Optional[dict[str, Any]]:
    """The result of execute, query or execute_script when it is a write that waits for a person to approve it
    ({ approval, status: pending, expiresAt, message }): nothing changed yet, ``client.approval(id)`` tells its state.
    None when it is not one."""
    if not isinstance(result, dict):
        return None
    if isinstance(result.get("approval"), str) and result["approval"] and result.get("status") == "pending":
        return result
    return None


def _transport_of(target: Target) -> TransportBase:
    if target.transport is Transport.HTTP:
        return RestTransport(target)
    if target.transport is Transport.WEBSOCKET:
        return WebSocketTransport(target)
    if target.transport is Transport.MCP_HTTP:
        return McpHttpTransport(target)
    if target.transport is Transport.MCP_SSE:
        return McpSseTransport(target)
    return McpWebSocketTransport(target)


def connect(
    connection: str = "",
    *,
    api_key: Any = _UNSET,
    api_key_header: str = "",
    token: Any = _UNSET,
    token_fn: Optional[TokenFn] = None,
    basic: Any = _UNSET,
    headers: Optional[Mapping[str, str]] = None,
    timeout: Optional[float] = None,
    stage: str = "",
    truncated_rows: bool = False,
    traceparent: Optional[TraceparentFn] = None,
    env: Optional[Callable[[str], Optional[str]]] = None,
) -> "Client":
    """Connects to a schema of a Data Gateway. The scheme of the URL chooses the transport: http(s):// REST, ws(s)://
    JSON-RPC over WebSocket, mcp+http(s):// MCP Streamable HTTP, mcp+sse(s):// MCP HTTP+SSE (legacy), mcp+ws(s):// MCP
    over WebSocket. Without a URL, DATA_GATEWAY_URL.

    - ``api_key``: sent as X-Api-Key (or the header of ``api_key_header``). Default: DATA_GATEWAY_API_KEY.
    - ``token``: sent as Authorization: Bearer. Default: DATA_GATEWAY_TOKEN.
    - ``basic``: ``(user, password)`` of a user of the gateway, sent as Authorization: Basic. Default:
      DATA_GATEWAY_USER and DATA_GATEWAY_PASSWORD. A token goes before them.
    - ``token_fn``: asked for the token on every request (and on opening a WebSocket), instead of a fixed one.
    - ``traceparent``: gives the traceparent (W3C Trace Context) of each request; "" is none. Over HTTP it goes in the
      header traceparent (and the handshake of a WebSocket), over a WebSocket in params._meta.traceparent.
    - ``headers``: any other header of every request.
    - ``timeout``: seconds each operation can take before it fails with the code timeout. Default 30, or
      ``?timeout=<ms>``.
    - ``stage``: the stage of every query, unless its options say another one. Default ``?stage=``.
    - ``truncated_rows``: on MCP, a list cut at the mcp.maxRows of the gateway gives its cut result ({ rows,
      truncated, … }) instead of the error truncated.

    A connection string that is wrong raises ValueError; a connection that fails, GatewayError.
    """
    target = parse(
        connection,
        api_key=api_key,
        api_key_header=api_key_header,
        token=token,
        token_fn=token_fn,
        basic=basic,
        headers=headers,
        timeout=timeout,
        stage=stage,
        truncated_rows=truncated_rows,
        traceparent=traceparent,
        env=env,
    )
    return Client(target)


class Client:
    """A connection to one schema of a Data Gateway: the same API on the five transports; an operation that fails
    raises GatewayError. Safe to use from several threads. Use ``connect()`` to make one; it is a context manager
    that closes the connection."""

    def __init__(self, target: Target) -> None:
        self._target = target
        transport = _transport_of(target)
        try:
            transport.open()
        except BaseException:
            try:
                transport.close()
            except Exception:  # noqa: BLE001
                pass
            raise
        self._transport = transport
        #: the schema as the gateway loaded it
        self.schema = SchemaOperations(self)
        #: the data of a stage
        self.stage = StageOperations(self)
        #: the gateway
        self.general = GeneralOperations(self)
        #: the files of some properties (REST and WebSocket)
        self.files = FileOperations(self)

    @property
    def transport(self) -> Transport:
        """The transport of the connection: http, ws, mcp+http, mcp+sse or mcp+ws."""
        return self._transport.name

    def close(self) -> None:
        """Closes the connection (the socket, the MCP session)."""
        self._transport.close()

    def __enter__(self) -> "Client":
        return self

    def __exit__(self, *exc: Any) -> None:
        self.close()

    def _call(self, operation: str, a: Args) -> Any:
        try:
            return self._transport.call(operation, a)
        except GatewayError as error:
            if not error.operation:
                error.operation = operation
            raise

    def _options(self, options: Options) -> Optional[dict[str, Any]]:
        return with_stage(options, self._target.stage)

    # ------------------------------------------------------------------------------------------------- the queries

    def execute(self, query: str, data: Any = None, options: Options = None, *, factory: Optional[Factory] = None) -> Any:
        """Runs a query, the text of a λORM expression with its variables in ``data`` (never a value in the text): its
        rows, or what an insert, update or delete answers. ``factory`` makes a value of the program of each row (or of a result that is not a list).::

            totals = client.execute("States.map(p => { country: p.country.name, states: count(p.id) })",
                                    factory=lambda row: Total(**row))
        """
        return made(self._call("execute", {"query": query, "data": data, "options": self._options(options)}), factory)

    def execute_script(self, script: str, data: Any = None, options: Options = None, *, factory: Optional[Factory] = None) -> Any:
        """Runs a script of λORM in one transaction (the gateway needs scripts.enabled): the value of its last
        statement. ``factory`` makes a value of the program of each row (or of a result that is not a list)."""
        return made(self._call("executeScript", {"script": script, "data": data, "options": self._options(options)}), factory)

    def execute_queued(self, query: str, topic: str, data: Any = None, chunk: int = 0, options: Options = None) -> Any:
        """Queues a query to the topic: the gateway runs it in the background (on ws, the notifications
        queue.completed and queue.failed tell when). chunk 0 is the default of the gateway."""
        a: Args = {"query": query, "topic": topic, "data": data, "options": self._options(options)}
        if chunk > 0:
            a["chunk"] = chunk
        return self._call("executeQueued", a)

    def plan(self, query: str, options: Options = None) -> dict[str, Any]:
        """The sentences a query would run, on which source and dialect, without running it."""
        return self._call("plan", {"query": query, "options": self._options(options)})

    def metadata(self, query: str) -> dict[str, Any]:
        """What a query reads and returns."""
        return self._call("metadata", {"query": query})

    def model(self, query: str) -> list[dict[str, Any]]:
        """The properties a query returns, with their types."""
        return self._call("model", {"query": query})

    def parameters(self, query: str) -> list[dict[str, Any]]:
        """The variables a query needs, with their types."""
        return self._call("parameters", {"query": query})

    def constraints(self, query: str) -> dict[str, Any]:
        """The constraints a write checks."""
        return self._call("constraints", {"query": query})

    def queries(self) -> list[dict[str, Any]]:
        """The queries of the projects of the application ([<namespace>.]<query>) of the schema that this credential
        can use: their name, description, parameters, model and whether they write; never their text."""
        return self._call("queries", {})

    def query(self, name: str, data: Any = None, options: Options = None, *, factory: Optional[Factory] = None) -> Any:
        """Runs a query of the projects of the application by its name, with its parameters (on MCP, the tool
        query_[<namespace>__]<query>). ``factory`` makes a value of the program of each row (or of a result that is not a list)."""
        return made(self._call("query", {"name": name, "data": data, "options": self._options(options)}), factory)

    def call_procedure(self, name: str, parameters: Any = None, options: Options = None) -> dict[str, Any]:
        """Calls a procedure or a function of a database that the schema declares (domain.procedures; the role needs
        the action call): { out, outList, rows, value }. ``parameters`` by their names (a dict) or in their order (a
        list). Over MCP (the tool orm_call) with a gateway ≥ 9.6."""
        return self._call(
            "callProcedure",
            {"name": name, "parameters": {} if parameters is None else parameters, "options": self._options(options)},
        )

    def approval(self, id: str) -> dict[str, Any]:
        """The state now of a write that waits for a person to approve it (see is_approval_pending): pending,
        approved, done (with its result), failed, rejected (with the reason) or expired."""
        return self._call("approval", {"id": id})

    def whoami(self) -> dict[str, Any]:
        """Who the credential is and what it can do: { name, permissions, schema, scripts } (REST; WebSocket and MCP
        with a gateway ≥ 9.6)."""
        return self._call("whoami", {})

    # ------------------------------------------------------------------------------------------------- streaming

    def stream(self, query: str, data: Any = None, options: Options = None) -> Stream:
        """Reads a query in streaming: its rows in batches of ``options.batch_size`` as the gateway reads them. Only
        reads (a write is the code invalid, StreamNotSupportedError), over http(s):// (NDJSON) and ws(s)://
        (query.stream); on MCP, the code unsupported. An error before the first row may be raised here or by the
        iteration."""
        transport = self._transport
        if not transport.streams:
            raise unsupported(self.transport.value, "stream")
        a: Args = {"query": query, "data": data, "options": self._options(options)}
        try:
            if isinstance(transport, WebSocketTransport):
                source: Union[NdjsonBatches, RpcBatches] = RpcBatches(transport.socket, a)
            else:
                source = rest_stream(self._target, a)
        except GatewayError as error:
            raise label_stream(error) from None
        return Stream(source, label_stream)

    # ------------------------------------------------------------------------------------------------- transactions

    def begin(self, options: Optional[TransactionOptions] = None, *, stage: str = "", view: str = "") -> Transaction:
        """Begins an interactive transaction (gateway ≥ 9.6, with transactions.enabled and the action transaction;
        over http(s), ws(s) and MCP). Use it as a context manager, or end it with commit or rollback."""
        if options is not None:
            stage, view = stage or options.stage, view or options.view
        stage = stage or self._target.stage
        a: Args = {}
        if stage:
            a["stage"] = stage
        if view:
            a["view"] = view
        began = self._call("transactionBegin", a)
        if not isinstance(began, dict) or not isinstance(began.get("id"), str):
            raise GatewayError(
                ErrorCode.INTERNAL, "the answer of transactionBegin has no id", transport=self.transport.value, operation="transactionBegin"
            )
        return Transaction(self, began["id"], began.get("stage") or "", began.get("view") or "", began.get("expiresAt") or "")

    def transaction(self, work: Callable[[Transaction], T], options: Optional[TransactionOptions] = None) -> T:
        """Runs ``work`` in an interactive transaction, as orm.transaction of @lambdaorm/lib: committed when it
        returns (its value is returned), rolled back when it raises (the exception goes on)."""
        with self.begin(options) as tx:
            return work(tx)

    # ------------------------------------------------------------------------------------------------- notifications

    def on(self, event: str, listener: Callable[[Any], None]) -> Callable[[], None]:
        """Listens to a notification of the gateway (ws only): queue.completed / queue.failed when an execute_queued of
        this connection ends, schema.statusChanged. The listener gets its params, on the thread that reads the socket:
        it must not block. Answers how to stop listening."""
        if not self._transport.notifies:
            raise GatewayError(
                ErrorCode.UNSUPPORTED,
                f"notifications are not available on {self.transport.value}: use a ws:// connection",
                transport=self.transport.value,
                operation="on",
            )
        return self._transport.on(event, listener)

    def subscribe(
        self,
        target: Optional[SubscribeTarget] = None,
        listener: Optional[Callable[[Event], None]] = None,
        *,
        entity: str = "",
        query: str = "",
        name: str = "",
        data: Any = None,
    ) -> "Subscription":
        """Follows the writes of the schema (ws only): those of an entity (each write: the action, the keys its view
        sees, the count) or the result of a query, a named one too (its result now, and again when it changes). The
        listener gets the events of this subscription only, on the thread that reads the socket."""
        if target is None:
            target = SubscribeTarget(entity=entity, query=query, name=name, data=data)
        if listener is None:
            raise ValueError("subscribe: a listener")
        if not self._transport.notifies:
            raise unsupported(self.transport.value, "subscribeEntity")
        subscription = Subscription(self)
        # the listeners go first: an event may arrive right behind the answer that says the id of the subscription
        lock, deliver = threading.Lock(), threading.Lock()
        state: dict[str, Any] = {"known": False, "early": []}

        def listen(kind: str) -> Callable[[Any], None]:
            def receive(params: Any) -> None:
                if not isinstance(params, dict):
                    return
                sid = params.get("subscription") if isinstance(params.get("subscription"), str) else ""
                event = Event(type=kind, subscription=sid, params=params)
                with lock:
                    if not state["known"]:
                        state["early"].append(event)
                        return
                    mine = sid == subscription.id
                if mine:
                    with deliver:
                        listener(event)

            return receive

        for kind in (EVENT_DATA_CHANGED, EVENT_QUERY_CHANGED, EVENT_SUBSCRIPTION_FAILED):
            subscription._offs.append(self._transport.on(kind, listen(kind)))
        try:
            if target.entity:
                started = self._call("subscribeEntity", {"entity": target.entity})
            elif target.name:
                started = self._call("subscribeQuery", {"name": target.name, "data": target.data})
            elif target.query:
                started = self._call("subscribeQuery", {"query": target.query, "data": target.data})
            else:
                raise ValueError("subscribe: an entity, a query or a name")
        except BaseException:
            subscription._stop()
            raise
        started = started if isinstance(started, dict) else {}
        with deliver:
            with lock:
                subscription.id = started.get("subscription") or ""
                subscription.result = started.get("result")
                state["known"] = True
                pending, state["early"] = state["early"], []
            for event in pending:
                if event.subscription == subscription.id:
                    listener(event)
        return subscription


class Subscription:
    """A subscription started: its id, and for a query its result now."""

    def __init__(self, client: Client) -> None:
        self.id = ""
        self.result: Any = None
        self._client = client
        self._offs: list[Callable[[], None]] = []

    def _stop(self) -> None:
        for off in self._offs:
            off()
        self._offs = []

    def unsubscribe(self) -> None:
        """Ends the subscription."""
        self._stop()
        self._client._call("unsubscribe", {"subscription": self.id})


class SchemaOperations:
    """The schema as the gateway loaded it. A name that doesn't exist fails with the code not_found."""

    def __init__(self, client: Client) -> None:
        self._c = client

    def get(self) -> dict[str, Any]:
        """The whole schema."""
        return self._c._call("schema", {})

    def version(self) -> dict[str, Any]:
        """The version of the schema: { version }."""
        return self._c._call("schemaVersion", {})

    def domain(self) -> dict[str, Any]:
        """The domain of the schema: its entities and enums."""
        return self._c._call("domain", {})

    def entities(self) -> list[dict[str, Any]]:
        return self._c._call("entities", {})

    def entity(self, entity: str) -> dict[str, Any]:
        return self._c._call("entity", {"entity": entity})

    def search(self, text: str) -> dict[str, Any]:
        """The entities, properties and relations whose name contains the text, as compact lines: { matches, more,
        hint, didYouMean }."""
        return self._c._call("search", {"text": text})

    def describe(self, entities: list[str]) -> dict[str, Any]:
        """Some entities, two lines each; the names that don't exist apart, with the closest ones: { entities,
        notFound }."""
        return self._c._call("describe", {"entities": list(entities)})

    def enums(self) -> list[dict[str, Any]]:
        return self._c._call("enums", {})

    def enum(self, name: str) -> dict[str, Any]:
        return self._c._call("enum", {"enum": name})

    def sources(self) -> list[dict[str, Any]]:
        """The sources of the schema: their name and dialect."""
        return self._c._call("sources", {})

    def source(self, source: str) -> dict[str, Any]:
        return self._c._call("source", {"source": source})

    def mappings(self) -> list[dict[str, Any]]:
        return self._c._call("mappings", {})

    def mapping(self, mapping: str) -> dict[str, Any]:
        return self._c._call("mapping", {"mapping": mapping})

    def entity_mapping(self, mapping: str, entity: str) -> dict[str, Any]:
        return self._c._call("entityMapping", {"mapping": mapping, "entity": entity})

    def stages(self) -> list[dict[str, Any]]:
        return self._c._call("stages", {})

    def stage(self, stage: str) -> dict[str, Any]:
        return self._c._call("stage", {"stage": stage})

    def views(self) -> list[str]:
        """The views of the schema the credential can use."""
        return self._c._call("views", {})

    def typings(self) -> str:
        """The declarations of TypeScript of the domain (REST and WebSocket; MCP with a gateway ≥ 9.6)."""
        return self._c._call("typings", {})


class StageOperations:
    """The data of a stage."""

    def __init__(self, client: Client) -> None:
        self._c = client

    def exists(self, stage: str) -> bool:
        answer = self._c._call("stageExists", {"stage": stage})
        return bool(answer.get("exists")) if isinstance(answer, dict) else False

    def export(self, stage: str) -> dict[str, Any]:
        """The data of the stage (SchemaData of λORM)."""
        return self._c._call("stageExport", {"stage": stage})

    def import_(self, stage: str, data: Any) -> None:
        """Loads data (SchemaData of λORM, as export gives it) into the stage."""
        self._c._call("stageImport", {"stage": stage, "data": data})


class GeneralOperations:
    """The gateway."""

    def __init__(self, client: Client) -> None:
        self._c = client

    def version(self) -> dict[str, Any]:
        return self._c._call("version", {})

    def health(self) -> dict[str, Any]:
        """{ message, time, uptime }."""
        return self._c._call("health", {})

    def ping(self) -> dict[str, Any]:
        """Tells that the gateway answers, without checking the schema (on MCP, MCP's own ping): { message: pong }."""
        return self._c._call("ping", {})

    def schemas(self) -> list[dict[str, Any]]:
        """The schemas of the gateway and their state: on a connection to its root (a URL without a schema), REST and
        WebSocket."""
        return self._c._call("schemas", {})


class FileOperations:
    """The files of some properties (gateway files.properties): the gateway signs short-lived URLs, the bytes go
    between the caller and the storage. REST and WebSocket."""

    def __init__(self, client: Client) -> None:
        self._c = client

    def list(self) -> list[dict[str, Any]]:
        """The properties that keep files that the credential sees: { entity, property, storage, maxBytes, types }."""
        return self._c._call("files", {})

    def upload(self, entity: str, property: str, file: Union[FileUploadRequest, int]) -> dict[str, Any]:
        """A URL to upload a file to the property (write on its entity; its type and size within what its storage
        takes): { key, url, method, headers, expiresAt }. Send the bytes with that method and headers to the URL, then
        keep ``key`` in the property with an update."""
        if isinstance(file, int):
            file = FileUploadRequest(size=file)
        a: Args = {"entity": entity, "property": property, "size": file.size}
        if file.name:
            a["name"] = file.name
        if file.type:
            a["type"] = file.type
        return self._c._call("fileUpload", a)

    def url(self, entity: str, property: str, key: str) -> dict[str, Any]:
        """A URL to read the file of the key that a row of the entity keeps in the property: { url, expiresAt }."""
        return self._c._call("fileUrl", {"entity": entity, "property": property, "key": key})
