"""Reads in streaming (the gateway ≥ 8.2, over http(s):// and ws(s)://): the rows a batch at a time as the gateway
reads them, without the whole result in memory on either side."""

from __future__ import annotations

import json
import queue
import threading
from typing import Any, Callable, Iterator, Optional

from . import _http
from .connection import Transport
from .errors import GatewayError, gateway_error, transport_error
from .operations import Args, data_of, obj
from .rest import error_of_body
from .rpcsocket import RpcSocket, rpc_failure


class _Batches:
    """The source of a Stream: its next batch (None when it ended well), and how to stop it."""

    def next(self) -> Optional[list[Any]]:  # pragma: no cover
        raise NotImplementedError

    def stop(self) -> None:  # pragma: no cover
        raise NotImplementedError


class Stream:
    """A read in streaming: iterate it for its batches (each a list of rows), or ``rows()`` for its rows one by one.

    ::

        with client.stream("Orders.include(p => p.details)", options=QueryOptions(batch_size=500)) as stream:
            for batch in stream:
                ...

    ``close()`` (or leaving the ``with``) before its end stops the read in the gateway. An error after the first rows
    (the gateway's, with the same code as execute's) is raised by the iteration; a stream cut before its end is the
    code transport.
    """

    def __init__(self, source: _Batches, label: Callable[[BaseException], BaseException]) -> None:
        self._source = source
        self._label = label
        self._done = False

    def __iter__(self) -> Iterator[list[Any]]:
        return self

    def __next__(self) -> list[Any]:
        if self._done:
            raise StopIteration
        try:
            batch = self._source.next()
        except BaseException as error:
            self._done = True
            self._source.stop()
            raise self._label(error) from None
        if batch is None:
            self._done = True
            self._source.stop()
            raise StopIteration
        return batch

    def rows(self) -> Iterator[Any]:
        """Its rows one by one, across its batches."""
        for batch in self:
            yield from batch

    def close(self) -> None:
        """Stops the stream: before its end, the read in the gateway stops too."""
        if not self._done:
            self._done = True
            self._source.stop()

    def __enter__(self) -> "Stream":
        return self

    def __exit__(self, *exc: Any) -> None:
        self.close()


# ------------------------------------------------------------------------------------------------- REST: NDJSON


class NdjsonBatches(_Batches):
    """The answer of POST /execute with Accept: application/x-ndjson: a row per line, the last one {"@end":…} or
    {"@error":…}. A batch is what arrived in one read."""

    def __init__(self, response: Any, transport: str) -> None:
        self._response = response
        self._transport = transport
        self._buffer = b""
        self._ended = False
        self._pending: Optional[BaseException] = None
        self._finished = False

    def _line(self, line: bytes, rows: list[Any]) -> None:
        line = line.strip()
        if not line:
            return
        if line.startswith(b'{"@end"'):
            self._ended = True
            return
        if line.startswith(b'{"@error"'):
            payload = _http.try_loads(line)
            error = payload.get("@error") if isinstance(payload, dict) else None
            error = error if isinstance(error, dict) else {}
            status = error.get("status") if isinstance(error.get("status"), int) and error.get("status") else 500
            message = error.get("message") if isinstance(error.get("message"), str) else ""
            self._pending = gateway_error(
                self._transport, status, name=error.get("error", ""), db_code=error.get("code"), message=message, fault=error
            )
            return
        rows.append(json.loads(line))

    def next(self) -> Optional[list[Any]]:
        if self._finished:
            if self._pending is not None:
                raise self._pending
            return None
        rows: list[Any] = []
        while True:
            try:
                chunk = self._response.read1(65536)
            except Exception as error:  # noqa: BLE001
                chunk = b""
                if not self._ended and self._pending is None:
                    self._pending = transport_error(self._transport, f"the stream was cut before its end: {error}")
            if not chunk:
                if self._buffer:
                    self._line(self._buffer, rows)
                    self._buffer = b""
                self._finished = True
                if self._pending is None and not self._ended:
                    self._pending = transport_error(self._transport, "the stream was cut before its end")
                if rows:
                    return rows
                if self._pending is not None:
                    raise self._pending
                return None
            self._buffer += chunk
            *lines, self._buffer = self._buffer.split(b"\n")
            for line in lines:
                if self._pending is not None:
                    break
                self._line(line, rows)
            if self._pending is not None:
                self._finished = True
                if rows:
                    return rows
                raise self._pending
            # what arrived so far is a batch
            if rows:
                return rows

    def stop(self) -> None:
        _http.abort(self._response)


def rest_stream(target: Any, a: Args) -> NdjsonBatches:
    transport = Transport.HTTP.value
    try:
        body = _http.dumps(obj("query", a.get("query"), "data", data_of(a), "options", a.get("options"))).encode()
    except (TypeError, ValueError) as error:
        raise _http.invalid_arguments(transport, "stream", error) from error
    url = target.url + "/execute"
    headers = target.headers_of()
    headers["Content-Type"] = "application/json"
    headers["Accept"] = "application/x-ndjson"
    # the timeout of the connection is for its headers: the rows take what they take
    response = _http.request("POST", url, headers, body, target.timeout, transport=transport, operation="stream", stream=True)
    if response.raw is None:
        raise error_of_body(transport, response.status, response.body)
    if "ndjson" not in response.header("Content-Type"):
        try:
            text = response.raw.read()
        finally:
            response.raw.close()
        if 200 <= response.status < 300:
            raise transport_error(transport, "POST /execute did not answer NDJSON: a gateway older than 8.2")
        raise error_of_body(transport, response.status, text)
    _http.without_timeout(response.raw)
    return NdjsonBatches(response.raw, transport)


# ------------------------------------------------------------------------------------------ WebSocket: query.stream


class _Answer:
    """Where the answer of query.stream goes: behind its rows, in the same queue."""

    def __init__(self, into: "queue.Queue[tuple[str, Any]]") -> None:
        self._into = into

    def put(self, message: dict) -> None:
        self._into.put(("answer", message))


class RpcBatches(_Batches):
    """query.stream: its rows in query.rows notifications with the id of its request, then its answer."""

    def __init__(self, socket: RpcSocket, a: Args) -> None:
        self._socket = socket
        # the rows and the answer in one queue: the reader thread puts them in the order they came
        self._queue: "queue.Queue[tuple[str, Any]]" = queue.Queue()
        self._id = socket.next_id()
        self._result: Optional[dict] = None
        self._stopped = False
        self._lock = threading.Lock()
        id_ = self._id

        def rows(params: Any) -> None:
            if isinstance(params, dict) and params.get("id") == id_:
                batch = params.get("rows")
                self._queue.put(("rows", batch if isinstance(batch, list) else []))

        # the listener before the request: its first rows may come before start returns
        self._off = socket.on("query.rows", rows)

        params = obj("query", a.get("query"), "data", data_of(a), "options", a.get("options"))
        socket.start("query.stream", params, id_, _Answer(self._queue))  # type: ignore[arg-type]

    def next(self) -> Optional[list[Any]]:
        while True:
            if self._result is not None:
                if self._result.get("error") is not None:
                    raise rpc_failure(Transport.WEBSOCKET.value, self._result)
                return None
            kind, value = self._queue.get()
            if kind == "rows":
                return value
            # every query.rows came before its answer, on the same socket
            self._result = value

    def stop(self) -> None:
        with self._lock:
            if self._stopped:
                return
            self._stopped = True
        self._off()
        if self._result is None:
            self._socket.forget(self._id)
            try:
                self._socket.notify("query.cancel", {"id": self._id})
            except Exception:  # noqa: BLE001
                pass


def label_stream(error: BaseException) -> BaseException:
    if isinstance(error, GatewayError) and not error.operation:
        error.operation = "stream"
    return error
