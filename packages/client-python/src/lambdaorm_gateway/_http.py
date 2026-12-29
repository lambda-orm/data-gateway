"""JSON and HTTP with the standard library: what every transport over HTTP (REST, MCP, the management) shares."""

from __future__ import annotations

import atexit
import base64
import dataclasses
import datetime
import decimal
import enum
import json
import os
import selectors
import socket
import sys
import threading
import time
import urllib.error
import urllib.request
import uuid
from http.client import HTTPConnection, HTTPResponse, HTTPSConnection
from typing import Any, Mapping, Optional
from urllib.parse import urlsplit

from .errors import ErrorCode, GatewayError, timeout_error, transport_error


def _default(value: Any) -> Any:
    if dataclasses.is_dataclass(value) and not isinstance(value, type):
        to_json = getattr(value, "to_json", None)
        if callable(to_json):
            return to_json()
        return dataclasses.asdict(value)
    if isinstance(value, enum.Enum):
        return value.value
    if isinstance(value, (datetime.datetime, datetime.date, datetime.time)):
        return value.isoformat()
    if isinstance(value, decimal.Decimal):
        return int(value) if value == value.to_integral_value() else float(value)
    if isinstance(value, uuid.UUID):
        return str(value)
    if isinstance(value, (set, frozenset, tuple)):
        return list(value)
    if isinstance(value, (bytes, bytearray)):
        return base64.b64encode(value).decode()
    to_json = getattr(value, "to_json", None)
    if callable(to_json):
        return to_json()
    raise TypeError(f"{type(value).__name__} is not JSON")


def dumps(value: Any) -> str:
    """A value as JSON: dataclasses (by their to_json, or their fields), enums, dates, decimals, UUIDs and sets too."""
    return json.dumps(value, default=_default, ensure_ascii=False, separators=(",", ":"))


def to_plain(value: Any) -> Any:
    """A value as JSON sees it (a dataclass as its object)."""
    return json.loads(dumps(value))


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):  # noqa: ANN001
        return None


_opener = urllib.request.build_opener(_NoRedirect())
#: the proxies of the environment, read when _opener reads them
_PROXIES = urllib.request.getproxies()


#: a connection without a request for longer than this is not used again: what is between may have forgotten it
IDLE_SECONDS = 30.0
#: how many connections without a request are kept for each host
IDLE_PER_HOST = 64

_Host = tuple[str, str, Optional[int]]


class _Pool:
    """The connections without a request, of all the clients of the process. One that is in use is of its thread only."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._idle: dict[_Host, list[tuple[HTTPConnection, float]]] = {}

    def take(self, host: _Host) -> Optional[HTTPConnection]:
        """The last one used, that the server has not closed; None when there is none."""
        while True:
            with self._lock:
                idle = self._idle.get(host)
                if not idle:
                    return None
                connection, since = idle.pop()
            if time.monotonic() - since < IDLE_SECONDS and _quiet(connection.sock):
                return connection
            connection.close()

    def give(self, host: _Host, connection: HTTPConnection) -> None:
        now = time.monotonic()
        with self._lock:
            idle = self._idle.setdefault(host, [])
            # the oldest are at the start
            old = 0
            while old < len(idle) and (now - idle[old][1] >= IDLE_SECONDS or len(idle) - old >= IDLE_PER_HOST):
                old += 1
            closing = idle[:old]
            del idle[:old]
            idle.append((connection, now))
        for other, _ in closing:
            other.close()

    def clear(self) -> None:
        with self._lock:
            idle, self._idle = self._idle, {}
        for connections in idle.values():
            for connection, _ in connections:
                connection.close()

    def forked(self) -> None:
        """In the child of a fork: the connections are of its parent, that goes on using them."""
        self._lock = threading.Lock()
        self.clear()


def _quiet(sock: Optional[socket.socket]) -> bool:
    """Whether an idle connection is still open: something to read in it is its end."""
    if sock is None:
        return False
    try:
        with selectors.DefaultSelector() as selector:
            selector.register(sock, selectors.EVENT_READ)
            return not selector.select(0)
    except (OSError, ValueError):
        return False


_pool = _Pool()
atexit.register(_pool.clear)
if hasattr(os, "register_at_fork"):
    os.register_at_fork(after_in_child=_pool.forked)

_USER_AGENT = f"Python-urllib/{sys.version_info[0]}.{sys.version_info[1]}"


def _by_proxy(scheme: str, host: str) -> bool:
    return scheme in _PROXIES and not urllib.request.proxy_bypass(host)


def _pooled(method: str, url: str, headers: Mapping[str, str], body: Optional[bytes], timeout: float) -> Optional["Response"]:
    """The answer by a connection of the pool, or a new one that stays in it. None: this URL goes by urllib (a proxy)."""
    to = urlsplit(url)
    if to.scheme not in ("http", "https") or not to.hostname or _by_proxy(to.scheme, to.netloc.rpartition("@")[2]):
        return None
    host = (to.scheme, to.hostname, to.port)
    path = (to.path or "/") + (f"?{to.query}" if to.query else "")
    sent = {"User-Agent": _USER_AGENT, **headers}
    while True:
        connection = _pool.take(host)
        reused = connection is not None
        if connection is None:
            connection = (HTTPSConnection if to.scheme == "https" else HTTPConnection)(to.hostname, to.port, timeout=timeout)
        elif connection.sock is not None:
            connection.sock.settimeout(timeout)
        try:
            connection.request(method, path, body, sent)
            response = connection.getresponse()
        except BaseException as error:
            connection.close()
            # the server closed it at that moment. Only a read is sent again: a write may have been done
            if reused and method == "GET" and isinstance(error, ConnectionError):
                continue
            raise
        try:
            text = response.read()
        except BaseException as error:
            connection.close()
            if response.status >= 300 and isinstance(error, Exception):
                text = b""
            else:
                raise
        else:
            if response.will_close:
                connection.close()
            else:
                _pool.give(host, connection)
        return Response(response.status, response.headers, text)


class Response:
    """An answer of HTTP: its status, its headers and its body (read whole), or the open response to stream it."""

    def __init__(self, status: int, headers: Any, body: bytes = b"", raw: Optional[HTTPResponse] = None) -> None:
        self.status = status
        self.headers = headers
        self.body = body
        self.raw = raw

    def header(self, name: str) -> str:
        value = self.headers.get(name) if self.headers is not None else None
        return value or ""


def _timed_out(error: BaseException) -> bool:
    if isinstance(error, (socket.timeout, TimeoutError)):
        return True
    reason = getattr(error, "reason", None)
    return isinstance(reason, (socket.timeout, TimeoutError))


def request(
    method: str,
    url: str,
    headers: Mapping[str, str],
    body: Optional[bytes],
    timeout: float,
    *,
    transport: str,
    operation: str,
    stream: bool = False,
) -> Response:
    """Sends a request: its answer, whatever its status (an error status is an answer too). A connection that fails is
    a GatewayError transport; one that takes longer than ``timeout``, timeout. ``stream`` leaves the body of a 2xx to
    read (Response.raw); close it. The others go by the connections that are kept open."""
    if not stream:
        try:
            answer = _pooled(method, url, headers, body, timeout)
        except Exception as error:  # noqa: BLE001
            if _timed_out(error):
                raise timeout_error(transport, operation, timeout) from error
            raise transport_error(transport, f"{method} {url}: {error}", operation) from error
        if answer is not None:
            return answer
    req = urllib.request.Request(url, data=body, method=method)
    for name, value in headers.items():
        req.add_header(name, value)
    try:
        response = _opener.open(req, timeout=timeout)
    except urllib.error.HTTPError as error:
        try:
            text = error.read()
        except Exception:  # noqa: BLE001
            text = b""
        finally:
            error.close()
        return Response(error.code, error.headers, text)
    except Exception as error:  # noqa: BLE001
        if _timed_out(error):
            raise timeout_error(transport, operation, timeout) from error
        reason = getattr(error, "reason", error)
        raise transport_error(transport, f"{method} {url}: {reason}", operation) from error
    if stream:
        return Response(response.status, response.headers, raw=response)
    try:
        text = response.read()
    except Exception as error:  # noqa: BLE001
        if _timed_out(error):
            raise timeout_error(transport, operation, timeout) from error
        raise transport_error(transport, f"{method} {url}: {error}", operation) from error
    finally:
        response.close()
    return Response(response.status, response.headers, text)


def loads(text: bytes | str) -> Any:
    return json.loads(text)


def try_loads(text: bytes | str) -> Any:
    """The JSON of a text, or None when it is not JSON."""
    try:
        return json.loads(text)
    except (ValueError, TypeError):
        return None


def invalid_arguments(transport: str, operation: str, error: Exception) -> GatewayError:
    return GatewayError(ErrorCode.INVALID, f"the arguments are not JSON: {error}", transport=transport, operation=operation)


STATUS_TEXT = {
    400: "Bad Request",
    401: "Unauthorized",
    403: "Forbidden",
    404: "Not Found",
    408: "Request Timeout",
    409: "Conflict",
    412: "Precondition Failed",
    413: "Payload Too Large",
    415: "Unsupported Media Type",
    422: "Unprocessable Entity",
    429: "Too Many Requests",
    500: "Internal Server Error",
    501: "Not Implemented",
    502: "Bad Gateway",
    503: "Service Unavailable",
    504: "Gateway Timeout",
}


def socket_of(response: Any) -> Optional[socket.socket]:
    """The socket under an open response of http.client, when it can be reached (to change its timeout, or to shut it
    down from another thread)."""
    try:
        return response.fp.raw._sock  # type: ignore[attr-defined]
    except AttributeError:
        return None


def without_timeout(response: Any) -> None:
    """The reads of an open response wait as long as they take (a stream: its rows, its events)."""
    sock = socket_of(response)
    if sock is not None:
        try:
            sock.settimeout(None)
        except OSError:
            pass


def abort(response: Any) -> None:
    """Closes an open response, also when another thread is reading it."""
    sock = socket_of(response)
    if sock is not None:
        try:
            sock.shutdown(socket.SHUT_RDWR)
        except OSError:
            pass
    try:
        response.close()
    except Exception:  # noqa: BLE001
        pass
