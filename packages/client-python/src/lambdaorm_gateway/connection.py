"""The connection string, its options and the environment (DATA_GATEWAY_*)."""

from __future__ import annotations

import base64
import os
from dataclasses import dataclass, field
from enum import Enum
from typing import Any, Callable, Mapping, Optional
from urllib.parse import parse_qs, urlsplit

from .errors import transport_error

#: How long an operation can take, in seconds, when neither the options nor the URL say it.
DEFAULT_TIMEOUT = 30.0


class Transport(str, Enum):
    """The transport of a connection: the scheme of its URL."""

    #: the REST API: http://, https://
    HTTP = "http"
    #: JSON-RPC 2.0 over WebSocket, with notifications: ws://, wss://
    WEBSOCKET = "ws"
    #: MCP Streamable HTTP: mcp+http://, mcp+https://
    MCP_HTTP = "mcp+http"
    #: MCP HTTP+SSE, the legacy one: mcp+sse://, mcp+sses://
    MCP_SSE = "mcp+sse"
    #: MCP over WebSocket (not standard): mcp+ws://, mcp+wss://
    MCP_WEBSOCKET = "mcp+ws"

    def __str__(self) -> str:
        return self.value


#: gives the token when it is needed (on every request of REST and MCP over HTTP, on opening a WebSocket)
TokenFn = Callable[[], str]
#: gives the traceparent (W3C Trace Context) of the moment, "00-<trace id>-<span id>-<flags>", or "" for none
TraceparentFn = Callable[[], str]

_otel: Any = None


def active_traceparent() -> str:
    """The traceparent of the active span of OpenTelemetry (W3C Trace Context), or "" when there is no valid one or
    ``opentelemetry-api`` is not installed (the extra ``opentelemetry``): what is sent when no traceparent function is
    given."""
    global _otel
    if _otel is None:
        try:
            from opentelemetry import trace as otel_trace
        except ImportError:
            otel_trace = False
        _otel = otel_trace
    if not _otel:
        return ""
    try:
        span = _otel.get_current_span().get_span_context()
    except Exception:  # noqa: BLE001 - a trace never fails a request
        return ""
    if not span.is_valid:
        return ""
    return f"00-{span.trace_id:032x}-{span.span_id:016x}-{int(span.trace_flags):02x}"

_SCHEMES = {
    "http": (Transport.HTTP, "http"),
    "https": (Transport.HTTP, "https"),
    "ws": (Transport.WEBSOCKET, "ws"),
    "wss": (Transport.WEBSOCKET, "wss"),
    "mcp+http": (Transport.MCP_HTTP, "http"),
    "mcp+https": (Transport.MCP_HTTP, "https"),
    "mcp+sse": (Transport.MCP_SSE, "http"),
    "mcp+sses": (Transport.MCP_SSE, "https"),
    "mcp+ws": (Transport.MCP_WEBSOCKET, "ws"),
    "mcp+wss": (Transport.MCP_WEBSOCKET, "wss"),
}

_CREDENTIAL_PARAMS = {"apikey", "api_key", "api-key", "key", "token", "access_token", "password", "secret"}

_CREDENTIAL_HINT = (
    "pass it with api_key=, token= or basic=, or by DATA_GATEWAY_API_KEY / DATA_GATEWAY_TOKEN / DATA_GATEWAY_USER"
)

_UNSET = object()


@dataclass
class Target:
    """A connection string resolved with its options."""

    transport: Transport
    #: the URL of the schema for the transport: http(s)://… or ws(s)://…, without a trailing slash
    url: str
    headers: dict[str, str] = field(default_factory=dict)
    token_fn: Optional[TokenFn] = None
    traceparent: Optional[TraceparentFn] = None
    timeout: float = DEFAULT_TIMEOUT
    truncated_rows: bool = False
    stage: str = ""

    def traceparent_of(self) -> str:
        """The traceparent of the moment, or "": none, or its function failed (a trace never fails a request). Without
        a function, the active span of OpenTelemetry (``active_traceparent``)."""
        if self.traceparent is None:
            return active_traceparent()
        try:
            trace = self.traceparent()
        except Exception:  # noqa: BLE001 - a trace never fails a request
            return ""
        return trace if isinstance(trace, str) else ""

    def headers_of(self) -> dict[str, str]:
        """The headers of a request: the fixed ones, the token of the moment when a token function gives it, and the
        traceparent of the moment."""
        headers = dict(self.headers)
        if self.token_fn is not None:
            try:
                token = self.token_fn()
            except Exception as error:  # noqa: BLE001
                raise transport_error(self.transport.value, f"the token: {error}") from error
            if token:
                headers["Authorization"] = "Bearer " + token
        trace = self.traceparent_of()
        if trace:
            headers["traceparent"] = trace
        return headers


def parse(
    connection: str = "",
    *,
    api_key: object = _UNSET,
    api_key_header: str = "",
    token: object = _UNSET,
    token_fn: Optional[TokenFn] = None,
    basic: object = _UNSET,
    headers: Optional[Mapping[str, str]] = None,
    timeout: Optional[float] = None,
    stage: str = "",
    truncated_rows: bool = False,
    traceparent: Optional[TraceparentFn] = None,
    env: Optional[Callable[[str], Optional[str]]] = None,
) -> Target:
    """Resolves a connection string: ``<scheme>://host[:port][/basePath]/<schema>[?timeout=<ms>&stage=<stage>]``.

    A credential in the URL is an error (ValueError). ``api_key``, ``token`` and ``basic`` (a tuple ``(user,
    password)``) default to DATA_GATEWAY_API_KEY, DATA_GATEWAY_TOKEN, DATA_GATEWAY_USER and DATA_GATEWAY_PASSWORD.
    """
    getenv: Callable[[str], Optional[str]] = env if env is not None else os.environ.get

    def environment(name: str) -> str:
        return getenv(name) or ""

    text = connection or environment("DATA_GATEWAY_URL")
    if not text:
        raise ValueError("no connection string: pass one (http://host/schema, ws://…, mcp+http://…) or set DATA_GATEWAY_URL")
    try:
        parts = urlsplit(text)
        host = parts.netloc
    except ValueError as error:
        raise ValueError(f"invalid connection string: {text}") from error
    if not parts.scheme or not host:
        raise ValueError(f"invalid connection string: {text}")
    scheme = _SCHEMES.get(parts.scheme.lower())
    if scheme is None:
        raise ValueError(
            f"unknown transport {parts.scheme} (http, https, ws, wss, mcp+http, mcp+https, mcp+sse, mcp+sses, mcp+ws, mcp+wss)"
        )
    if "@" in host:
        raise ValueError(f"the connection string has a credential (user:password@): {_CREDENTIAL_HINT}")
    query = parse_qs(parts.query, keep_blank_values=True)
    for name in query:
        if name.lower() in _CREDENTIAL_PARAMS:
            raise ValueError(f"the connection string has a credential ({name}=): {_CREDENTIAL_HINT}")
        if name not in ("timeout", "stage"):
            raise ValueError(f"unknown option of the connection string: {name} (timeout, stage)")
    transport, protocol = scheme
    target = Target(
        transport=transport,
        url=f"{protocol}://{host}{parts.path.rstrip('/')}",
        token_fn=token_fn,
        traceparent=traceparent,
        truncated_rows=truncated_rows,
    )
    if timeout is not None and timeout > 0:
        target.timeout = float(timeout)
    else:
        target.timeout = DEFAULT_TIMEOUT
        try:
            ms = int(query.get("timeout", [""])[0])
            if ms > 0:
                target.timeout = ms / 1000
        except ValueError:
            pass
    target.stage = stage or query.get("stage", [""])[0]

    key = environment("DATA_GATEWAY_API_KEY") if api_key is _UNSET else (api_key or "")
    if key:
        target.headers[api_key_header or "X-Api-Key"] = str(key)
    bearer = environment("DATA_GATEWAY_TOKEN") if token is _UNSET else (token or "")
    if basic is _UNSET:
        user, password = environment("DATA_GATEWAY_USER"), environment("DATA_GATEWAY_PASSWORD")
    elif basic is None:
        user, password = "", ""
    else:
        user, password = basic  # type: ignore[misc]
    if user and not bearer and token_fn is None:
        if ":" in user:
            raise ValueError("the user of Authorization: Basic has no colon")
        target.headers["Authorization"] = "Basic " + base64.b64encode(f"{user}:{password}".encode()).decode()
    if bearer and token_fn is None:
        target.headers["Authorization"] = "Bearer " + str(bearer)
    for name, value in (headers or {}).items():
        target.headers[name] = value
    return target
