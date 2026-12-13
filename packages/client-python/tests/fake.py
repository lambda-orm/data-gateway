"""A fake gateway on 127.0.0.1 for the tests: an HTTP server in a thread that records each request and answers what the
test's handler says (as httptest in the Go client); and a fake WebSocket server (websockets' sync server)."""

from __future__ import annotations

import json
import threading
from dataclasses import dataclass, field
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any, Callable, Optional


@dataclass
class Seen:
    method: str
    path: str
    headers: dict[str, str]
    body: Any = None
    raw: bytes = b""


@dataclass
class Reply:
    status: int = 200
    body: Any = None
    headers: dict[str, str] = field(default_factory=dict)
    #: the body as it is (bytes), instead of body as JSON
    raw: Optional[bytes] = None
    #: chunks written one by one, flushed (a stream); the connection closes after them
    chunks: Optional[list[bytes]] = None


Handler = Callable[[Seen], Reply]


class FakeServer:
    def __init__(self, handler: Handler) -> None:
        self.requests: list[Seen] = []
        self._lock = threading.Lock()
        fake = self

        class _Handler(BaseHTTPRequestHandler):
            protocol_version = "HTTP/1.0"

            def log_message(self, *args: Any) -> None:  # quiet
                return

            def _handle(self) -> None:
                length = int(self.headers.get("Content-Length") or 0)
                raw = self.rfile.read(length) if length else b""
                body = None
                if raw:
                    try:
                        body = json.loads(raw)
                    except ValueError:
                        body = None
                seen = Seen(self.command, self.path, {k.lower(): v for k, v in self.headers.items()}, body, raw)
                with fake._lock:
                    fake.requests.append(seen)
                reply = handler(seen)
                try:
                    self.send_response(reply.status)
                except OSError:
                    return
                headers = dict(reply.headers)
                if reply.chunks is not None:
                    headers.setdefault("Content-Type", "application/x-ndjson")
                    for name, value in headers.items():
                        self.send_header(name, value)
                    self.end_headers()
                    for chunk in reply.chunks:
                        try:
                            self.wfile.write(chunk)
                            self.wfile.flush()
                        except OSError:
                            return
                    return
                if reply.raw is not None:
                    payload = reply.raw
                elif reply.body is not None:
                    payload = json.dumps(reply.body).encode()
                    headers.setdefault("Content-Type", "application/json")
                else:
                    payload = b""
                headers["Content-Length"] = str(len(payload))
                for name, value in headers.items():
                    self.send_header(name, value)
                self.end_headers()
                try:
                    if payload:
                        self.wfile.write(payload)
                except OSError:  # the client went away (a timeout)
                    return

            do_GET = do_POST = do_PUT = do_PATCH = do_DELETE = _handle

        self._server = ThreadingHTTPServer(("127.0.0.1", 0), _Handler)
        self._server.daemon_threads = True
        self._thread = threading.Thread(target=self._server.serve_forever, kwargs={"poll_interval": 0.02}, daemon=True)
        self._thread.start()

    @property
    def url(self) -> str:
        host, port = self._server.server_address[:2]
        return f"http://{host}:{port}"

    def close(self) -> None:
        self._server.shutdown()
        self._server.server_close()


class FakeSocketServer:
    """A WebSocket server: ``handler(socket, message)`` gets each message of JSON and may send what it wants."""

    def __init__(self, handler: Callable[[Any, dict], None], reject: int = 0) -> None:
        from websockets.sync.server import serve

        self.handshakes: list[dict[str, str]] = []
        self.messages: list[dict] = []

        def process_request(connection: Any, request: Any) -> Any:
            self.handshakes.append({k.lower(): v for k, v in request.headers.raw_items()})
            self.path = request.path
            if reject:
                # websockets ≥ 13: connection.respond; 12: connection.protocol.reject
                respond = getattr(connection, "respond", None) or connection.protocol.reject
                return respond(reject, "no\n")
            return None

        def serve_one(socket: Any) -> None:
            try:
                for text in socket:
                    message = json.loads(text)
                    self.messages.append(message)
                    handler(socket, message)
            except Exception:  # noqa: BLE001 - the client went away
                pass

        self._server = serve(serve_one, "127.0.0.1", 0, process_request=process_request)
        self._thread = threading.Thread(target=self._server.serve_forever, daemon=True)
        self._thread.start()

    @property
    def url(self) -> str:
        host, port = self._server.socket.getsockname()[:2]
        return f"ws://{host}:{port}"

    def close(self) -> None:
        self._server.shutdown()


def send(socket: Any, value: Any) -> None:
    socket.send(json.dumps(value))


NO_ENV: Callable[[str], Optional[str]] = lambda name: None  # noqa: E731
