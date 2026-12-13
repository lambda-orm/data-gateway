"""The MCP server of a schema as a transport: each operation is the tool with its name (orm_execute, schema_entities,
…), and its answer what REST answers. The channel (Streamable HTTP, the legacy HTTP+SSE or a WebSocket) is what each
transport adds."""

from __future__ import annotations

import itertools
import json
import queue
import threading
from typing import Any, Optional
from urllib.parse import urljoin

from . import _http
from .connection import Target
from .errors import ErrorCode, GatewayError, gateway_error, timeout_error, transport_error, unsupported
from .operations import MCP, Args
from .rest import TransportBase
from .rpcsocket import CLOSED_CODE, RpcSocket, closed_message
from .websocket import open_socket

PROTOCOL_VERSION = "2025-03-26"


def _initialize_params() -> dict[str, Any]:
    from . import __version__

    return {
        "protocolVersion": PROTOCOL_VERSION,
        "capabilities": {},
        "clientInfo": {"name": "lambdaorm-data-gateway-client (python)", "version": __version__},
    }


class McpBase(TransportBase):
    """What the three MCP transports share: the tools, their results and their errors."""

    target: Target

    def request(self, method: str, params: Any) -> dict:  # pragma: no cover - each channel has its own
        raise NotImplementedError

    def _request(self, operation: str, method: str, params: Any) -> dict:
        try:
            return self.request(method, params)
        except GatewayError:
            raise
        except TimeoutError:
            raise timeout_error(self.name.value, operation, self.target.timeout) from None
        except Exception as error:  # noqa: BLE001
            raise transport_error(self.name.value, f"{method}: {error}", operation) from error

    def initialize(self) -> None:
        message = self._request("initialize", "initialize", _initialize_params())
        if message.get("error") is not None:
            raise self.rpc_error(message["error"])

    def call(self, operation: str, a: Args) -> Any:
        # MCP's own ping: the server answers {}, so the result is the pong of the other transports
        if operation == "ping":
            message = self._request(operation, "ping", {})
            if message.get("error") is not None:
                raise self.rpc_error(message["error"])
            return {"message": "pong"}
        route = MCP.get(operation)
        if route is None:
            raise unsupported(self.name.value, operation)
        to = route(a)
        message = self._request(operation, "tools/call", {"name": to.method, "arguments": to.params})
        if message.get("error") is not None:
            raise self.rpc_error(message["error"])
        return self.tool_result(message.get("result"))

    def rpc_error(self, error: Any) -> GatewayError:
        """A JSON-RPC error of the MCP server: not authenticated (-32001), an unknown tool, invalid arguments."""
        error = error if isinstance(error, dict) else {}
        message = error.get("message") if isinstance(error.get("message"), str) else ""
        if error.get("code") == CLOSED_CODE and "closed" in message:
            return transport_error(self.name.value, message)
        status = 401 if error.get("code") == -32001 else 400
        return gateway_error(self.name.value, status, name="McpError", message=message)

    def tool_result(self, result: Any) -> Any:
        """The JSON of the text, or the error of an isError result with the name, status and code of its
        structuredContent."""
        if not isinstance(result, dict):
            raise transport_error(self.name.value, "the answer of tools/call is not a result of a tool")
        text: Optional[str] = None
        for content in result.get("content") or []:
            if isinstance(content, dict) and content.get("type") == "text" and isinstance(content.get("text"), str):
                text = content["text"]
                break
        if result.get("isError"):
            name, message, status, db_code, suggestions, fault, details = "", "error", 0, None, None, {}, None
            if text is not None:
                message = text
                if text.find(":") > 0:
                    name = text[: text.index(":")]
            structured = result.get("structuredContent")
            if isinstance(structured, dict):
                status = structured.get("status") if isinstance(structured.get("status"), int) else 0
                db_code, suggestions, fault = structured.get("code"), structured.get("suggestions"), structured
                details = structured.get("details")
                if isinstance(structured.get("error"), str) and structured["error"]:
                    name = structured["error"]
                if isinstance(structured.get("message"), str) and structured["message"]:
                    message = structured["message"]
            raise gateway_error(
                self.name.value, status, name=name, db_code=db_code, message=message, suggestions=suggestions, fault=fault, details=details
            )
        if not text:
            return None
        try:
            value = json.loads(text)
        except ValueError:
            raise transport_error(self.name.value, "the text of the result of the tool is not JSON") from None
        if not self.target.truncated_rows and isinstance(value, dict) and value.get("truncated") is True and isinstance(value.get("rows"), list):
            hint = value.get("hint") or "ask for less with page()"
            raise GatewayError(
                ErrorCode.TRUNCATED,
                f"{value.get('returned')} of {value.get('total')} rows (mcp.maxRows of the gateway): {hint}",
                transport=self.name.value,
            )
        return value


# ---------------------------------------------------------------------------------------------- Streamable HTTP


class McpHttpTransport(McpBase):
    """MCP Streamable HTTP: every request a POST to {schema}/mcp (the answer as JSON, or as one event of a stream)."""

    def __init__(self, target: Target) -> None:
        self.target = target
        self._lock = threading.Lock()
        self._ids = itertools.count(1)
        self._session = ""

    @property
    def endpoint(self) -> str:
        return self.target.url + "/mcp"

    def _headers(self) -> dict[str, str]:
        headers = self.target.headers_of()
        with self._lock:
            if self._session:
                headers["Mcp-Session-Id"] = self._session
        return headers

    def _post(self, body: dict[str, Any], operation: str) -> Optional[dict]:
        headers = self._headers()
        headers["Content-Type"] = "application/json"
        headers["Accept"] = "application/json, text/event-stream"
        response = _http.request(
            "POST", self.endpoint, headers, _http.dumps(body).encode(), self.target.timeout,
            transport=self.name.value, operation=operation,
        )
        session = response.header("Mcp-Session-Id")
        if session:
            with self._lock:
                self._session = session
        if "id" not in body:
            return None
        payload = response.body
        if "text/event-stream" in response.header("Content-Type"):
            # the last data of the stream is the answer
            last = ""
            for line in payload.decode("utf-8", "replace").replace("\r\n", "\n").split("\n"):
                if line.startswith("data:"):
                    data = line[5:].strip()
                    if data:
                        last = data
            payload = last.encode()
        if not payload.strip():
            raise gateway_error(
                self.name.value, response.status, name="McpError",
                message=f"POST {self.endpoint} answered {response.status} without a body",
            )
        message = _http.try_loads(payload)
        if not isinstance(message, dict):
            if response.status >= 400:
                raise gateway_error(self.name.value, response.status, name="McpError", message=payload.decode("utf-8", "replace").strip())
            raise transport_error(self.name.value, f"POST {self.endpoint} answered something that is not JSON-RPC", operation)
        return message

    def request(self, method: str, params: Any) -> dict:
        with self._lock:
            id_ = next(self._ids)
        message = self._post({"jsonrpc": "2.0", "id": id_, "method": method, "params": params}, method)
        assert message is not None
        return message

    def open(self) -> None:
        self.initialize()
        self._post({"jsonrpc": "2.0", "method": "notifications/initialized"}, "initialize")

    def close(self) -> None:
        """Ends the session of a stateful server."""
        with self._lock:
            session = self._session
        if not session:
            return
        try:
            _http.request("DELETE", self.endpoint, self._headers(), None, self.target.timeout, transport=self.name.value, operation="close")
        except Exception:  # noqa: BLE001
            pass


# ---------------------------------------------------------------------------------------------- HTTP+SSE (legacy)


class McpSseTransport(McpBase):
    """MCP HTTP+SSE (legacy): GET {schema}/sse opens the stream; its first event says where to POST the requests, and
    the answers come by the stream."""

    def __init__(self, target: Target) -> None:
        self.target = target
        self._lock = threading.Lock()
        self._ids = itertools.count(1)
        self._pending: dict[int, "queue.Queue[dict]"] = {}
        self._closed = False
        self._messages = ""
        self._response: Any = None
        self._reader: Optional[threading.Thread] = None

    def open(self) -> None:
        sse = self.target.url + "/sse"
        headers = self.target.headers_of()
        headers["Accept"] = "text/event-stream"
        response = _http.request("GET", sse, headers, None, self.target.timeout, transport=self.name.value, operation="connect", stream=True)
        if response.status != 200 or response.raw is None:
            raise gateway_error(self.name.value, response.status, name="McpError", message=f"GET {sse} answered {response.status}")
        self._response = response.raw
        endpoint: "queue.Queue[Optional[str]]" = queue.Queue()
        self._reader = threading.Thread(target=self._read, args=(response.raw, endpoint), name="lambdaorm-gateway-sse", daemon=True)
        self._reader.start()
        try:
            path = endpoint.get(timeout=self.target.timeout)
        except queue.Empty:
            self.close()
            raise transport_error(self.name.value, f"{sse} sent no endpoint event", "connect") from None
        if path is None:
            self.close()
            raise transport_error(self.name.value, f"{sse} closed before its endpoint event", "connect")
        _http.without_timeout(response.raw)
        self._messages = urljoin(sse, path)
        self.initialize()
        self._post({"jsonrpc": "2.0", "method": "notifications/initialized"}, "initialize")

    def _read(self, body: Any, endpoint: "queue.Queue[Optional[str]]") -> None:
        event, data, sent = "message", [], False
        try:
            while True:
                raw = body.readline()
                if not raw:
                    break
                line = raw.decode("utf-8", "replace").rstrip("\r\n")
                if line == "":
                    if data or event == "endpoint":
                        text = "\n".join(data)
                        if event == "endpoint" and not sent:
                            sent = True
                            endpoint.put(text)
                        elif event == "message":
                            self._receive(text)
                    event, data = "message", []
                elif line.startswith("event:"):
                    event = line[6:].strip()
                elif line.startswith("data:"):
                    value = line[5:]
                    data.append(value[1:] if value.startswith(" ") else value)
        except Exception:  # noqa: BLE001 - the end of the stream
            pass
        finally:
            if not sent:
                endpoint.put(None)
            with self._lock:
                self._closed = True
                pending, self._pending = self._pending, {}
            for waiting in pending.values():
                waiting.put(closed_message("the SSE stream was closed"))

    def _receive(self, text: str) -> None:
        message = _http.try_loads(text)
        if not isinstance(message, dict) or not isinstance(message.get("id"), int):
            return
        with self._lock:
            waiting = self._pending.pop(message["id"], None)
        if waiting is not None:
            waiting.put(message)

    def _post(self, body: dict[str, Any], operation: str) -> None:
        headers = self.target.headers_of()
        headers["Content-Type"] = "application/json"
        response = _http.request(
            "POST", self._messages, headers, _http.dumps(body).encode(), self.target.timeout,
            transport=self.name.value, operation=operation,
        )
        if response.status >= 400:
            raise gateway_error(self.name.value, response.status, name="McpError", message=f"POST {self._messages} answered {response.status}")

    def request(self, method: str, params: Any) -> dict:
        waiting: "queue.Queue[dict]" = queue.Queue()
        with self._lock:
            if self._closed:
                return closed_message("the SSE stream is closed")
            id_ = next(self._ids)
            self._pending[id_] = waiting
        try:
            self._post({"jsonrpc": "2.0", "id": id_, "method": method, "params": params}, method)
            return waiting.get(timeout=self.target.timeout)
        except queue.Empty:
            raise TimeoutError(method) from None
        finally:
            with self._lock:
                self._pending.pop(id_, None)

    def close(self) -> None:
        if self._response is not None:
            _http.abort(self._response)
        if self._reader is not None:
            self._reader.join(timeout=5)


# ---------------------------------------------------------------------------------------------- WebSocket


class McpWebSocketTransport(McpBase):
    """MCP over WebSocket (not standard): the same JSON-RPC messages on a socket at {schema}/mcp."""

    def __init__(self, target: Target) -> None:
        self.target = target
        self.socket = RpcSocket(target.url + "/mcp", target.traceparent_of)

    def request(self, method: str, params: Any) -> dict:
        return self.socket.request(method, params, self.target.timeout)

    def open(self) -> None:
        open_socket(self.target, self.socket)
        self.initialize()
        try:
            self.socket.notify("notifications/initialized")
        except Exception as error:  # noqa: BLE001
            raise transport_error(self.name.value, f"notifications/initialized: {error}", "initialize") from error

    def close(self) -> None:
        self.socket.close()
