"""JSON-RPC 2.0 over a WebSocket (websockets' sync client): requests matched to their answers by id, and the
notifications of the server to their listeners, on a thread that reads the socket."""

from __future__ import annotations

import inspect
import itertools
import json
import queue
import threading
from typing import Any, Callable, Optional

from . import _http
from .errors import GatewayError, gateway_error

#: the code of the error a request gets when the connection closes before its answer
CLOSED_CODE = -32603
#: the largest message a socket reads (the export of a stage can be large)
MAX_MESSAGE = 1 << 30


def closed_message(message: str) -> dict[str, Any]:
    return {"error": {"code": CLOSED_CODE, "message": message}}


def with_traceparent(params: Any, trace: str) -> Any:
    """params (an object or absent) with _meta.traceparent; params as they are when they are another thing. A copy,
    never the caller's value."""
    if params is None:
        out: dict[str, Any] = {}
    elif isinstance(params, dict):
        out = dict(params)
    else:
        return params
    meta = out.get("_meta")
    meta = dict(meta) if isinstance(meta, dict) else {}
    meta["traceparent"] = trace
    out["_meta"] = meta
    return out


class RpcSocket:
    def __init__(self, url: str, trace: Optional[Callable[[], str]] = None) -> None:
        self.url = url
        self._trace = trace
        self._conn: Any = None
        self._lock = threading.Lock()
        self._send_lock = threading.Lock()
        self._ids = itertools.count(1)
        self._pending: dict[int, "queue.Queue[dict]"] = {}
        self._listeners: dict[str, dict[int, Callable[[Any], None]]] = {}
        self._keys = itertools.count(1)
        self._closed = False
        self._reader: Optional[threading.Thread] = None

    def open(self, headers: dict[str, str], timeout: float) -> None:
        """Opens the socket with the headers (the credential) in its handshake. A handshake rejected is a GatewayError
        with its status; anything else is raised as it is."""
        from websockets.sync.client import connect

        options: dict[str, Any] = {}
        # websockets ≥ 16: the socket of connect() used directly (not in a with) is the "legacy" behaviour, kept
        if "legacy" in inspect.signature(connect).parameters:
            options["legacy"] = True
        try:
            self._conn = connect(
                self.url,
                additional_headers=headers,
                open_timeout=timeout,
                max_size=MAX_MESSAGE,
                close_timeout=5,
                **options,
            )
        except Exception as error:  # noqa: BLE001
            status = _status_of(error)
            if status and status >= 400:
                raise gateway_error(
                    "",
                    status,
                    name="HandshakeError",
                    message=f"the handshake of {self.url} was rejected: {status}",
                ) from error
            raise
        self._reader = threading.Thread(target=self._read, name="lambdaorm-gateway-socket", daemon=True)
        self._reader.start()

    def _read(self) -> None:
        conn = self._conn
        try:
            while True:
                try:
                    data = conn.recv()
                except Exception:  # noqa: BLE001 - closed, or failed: the end of the socket
                    break
                try:
                    message = json.loads(data)
                except ValueError:
                    continue
                if not isinstance(message, dict):
                    continue
                id_ = message.get("id")
                if id_ is not None:
                    if not isinstance(id_, int):
                        continue
                    with self._lock:
                        waiting = self._pending.pop(id_, None)
                    if waiting is not None:
                        waiting.put(message)
                    continue
                method = message.get("method")
                if isinstance(method, str) and method:
                    with self._lock:
                        listeners = list(self._listeners.get(method, {}).values())
                    for listener in listeners:
                        try:
                            listener(message.get("params"))
                        except Exception:  # noqa: BLE001 - a listener never stops the socket
                            pass
        finally:
            with self._lock:
                self._closed = True
                pending, self._pending = self._pending, {}
            for waiting in pending.values():
                waiting.put(closed_message("the connection was closed"))

    def _traced(self, params: Any) -> Any:
        if self._trace is None:
            return params
        try:
            trace = self._trace()
        except Exception:  # noqa: BLE001
            return params
        return with_traceparent(params, trace) if trace else params

    def next_id(self) -> int:
        with self._lock:
            return next(self._ids)

    def start(self, method: str, params: Any, id_: Optional[int] = None, waiting: Optional["queue.Queue[dict]"] = None):
        """Sends a request without waiting for its answer: its id and the queue its answer will come to. When the
        connection is closed, the queue already has the answer that says it."""
        waiting = waiting if waiting is not None else queue.Queue()
        with self._lock:
            if id_ is None:
                id_ = next(self._ids)
            if self._closed or self._conn is None:
                waiting.put(closed_message("the connection is closed"))
                return id_, waiting
            self._pending[id_] = waiting
        text = _http.dumps({"jsonrpc": "2.0", "id": id_, "method": method, "params": self._traced(params)})
        try:
            with self._send_lock:
                self._conn.send(text)
        except Exception as error:  # noqa: BLE001
            self.forget(id_)
            waiting.put(closed_message(f"the connection was closed: {error}"))
        return id_, waiting

    def request(self, method: str, params: Any, timeout: float) -> dict:
        """Sends a request and waits for its answer: TimeoutError past ``timeout`` seconds."""
        id_, waiting = self.start(method, params)
        try:
            return waiting.get(timeout=timeout)
        except queue.Empty:
            self.forget(id_)
            raise TimeoutError(method) from None

    def notify(self, method: str, params: Any = None) -> None:
        message: dict[str, Any] = {"jsonrpc": "2.0", "method": method}
        if params is not None:
            message["params"] = self._traced(params)
        with self._send_lock:
            self._conn.send(_http.dumps(message))

    def forget(self, id_: int) -> None:
        with self._lock:
            self._pending.pop(id_, None)

    def on(self, method: str, listener: Callable[[Any], None]) -> Callable[[], None]:
        with self._lock:
            key = next(self._keys)
            self._listeners.setdefault(method, {})[key] = listener

        def off() -> None:
            with self._lock:
                self._listeners.get(method, {}).pop(key, None)

        return off

    def close(self) -> None:
        if self._conn is None:
            return
        try:
            self._conn.close()
        except Exception:  # noqa: BLE001
            pass
        if self._reader is not None and self._reader is not threading.current_thread():
            self._reader.join(timeout=10)


def _status_of(error: BaseException) -> int:
    response = getattr(error, "response", None)
    status = getattr(response, "status_code", None)
    if isinstance(status, int):
        return status
    status = getattr(error, "status_code", None)
    return status if isinstance(status, int) else 0


def rpc_failure(transport: str, message: dict) -> GatewayError:
    """The GatewayError of an answer of JSON-RPC with an error."""
    error = message.get("error") or {}
    data = error.get("data") if isinstance(error.get("data"), dict) else {}
    code = error.get("code")
    text = error.get("message") if isinstance(error.get("message"), str) else ""
    status = data.get("status") if isinstance(data.get("status"), int) else 0
    if code == CLOSED_CODE and not status:
        from .errors import transport_error

        return transport_error(transport, text)
    # a JSON-RPC error of its own (an unknown method, invalid params) has no status: the gateway's codes say which
    if not status:
        status = {-32601: 404, -32602: 400}.get(code, 500)
    return gateway_error(
        transport,
        status,
        name=data.get("name", ""),
        db_code=data.get("code"),
        message=text,
        suggestions=data.get("suggestions"),
        fault=data,
    )
