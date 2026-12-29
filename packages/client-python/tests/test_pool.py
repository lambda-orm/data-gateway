from __future__ import annotations

import json
import os
import socket
import threading
import unittest
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from unittest import mock

import lambdaorm_gateway as gateway
from lambdaorm_gateway import _http


class KeepAlive:
    """A gateway of HTTP/1.1, that counts the connections it gets. ``drop``: it closes each one after its answer, without
    saying it."""

    def __init__(self, drop: bool = False, cut: bool = False) -> None:
        self.connections = 0
        self.requests: list[str] = []
        fake = self

        class _Handler(BaseHTTPRequestHandler):
            protocol_version = "HTTP/1.1"

            def setup(self) -> None:
                fake.connections += 1
                super().setup()

            def log_message(self, *args: object) -> None:
                return

            def _answer(self) -> None:
                self.rfile.read(int(self.headers.get("Content-Length") or 0))
                fake.requests.append(self.path)
                if cut and len(fake.requests) > 1:
                    # the request arrived, and the connection ends without an answer
                    self.close_connection = True
                    self.connection.shutdown(socket.SHUT_RDWR)
                    return
                body = json.dumps([{"id": len(fake.requests)}]).encode()
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
                if drop:
                    self.close_connection = True

            do_GET = do_POST = _answer

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), _Handler)
        self.server.daemon_threads = True
        self.url = f"http://127.0.0.1:{self.server.server_address[1]}/northwind"
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def close(self) -> None:
        self.server.shutdown()
        self.server.server_close()


class PoolTest(unittest.TestCase):
    def setUp(self) -> None:
        _http._pool.clear()
        self.addCleanup(_http._pool.clear)

    def fake(self, **kind: bool) -> KeepAlive:
        fake = KeepAlive(**kind)
        self.addCleanup(fake.close)
        return fake

    def test_the_requests_share_their_connection(self) -> None:
        fake = self.fake()
        for _ in range(3):
            with gateway.connect(fake.url) as client:
                for _ in range(5):
                    client.execute("Products")
        self.assertEqual((fake.connections, len(fake.requests)), (1, 15))

    def test_each_thread_has_its_own(self) -> None:
        fake = self.fake()
        client = gateway.connect(fake.url)
        seen: list[int] = []

        def work() -> None:
            for _ in range(20):
                seen.append(client.execute("Products")[0]["id"])

        threads = [threading.Thread(target=work) for _ in range(8)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join()
        self.assertEqual(len(seen), 160)
        self.assertLessEqual(fake.connections, 8)

    def test_one_that_the_server_closed_is_not_used(self) -> None:
        fake = self.fake(drop=True)
        client = gateway.connect(fake.url)
        for _ in range(5):
            client.execute("Products")
            idle = next(iter(_http._pool._idle.values()))[0][0]
            self.assertIsNotNone(idle.sock)
            deadline = threading.Event()
            for _ in range(200):
                if not _http._quiet(idle.sock):
                    break
                deadline.wait(0.01)
        self.assertEqual((fake.connections, len(fake.requests)), (5, 5))

    def test_a_write_is_never_sent_twice(self) -> None:
        fake = self.fake(cut=True)
        client = gateway.connect(fake.url)
        client.execute("Products")
        with self.assertRaises(gateway.GatewayError) as caught:
            client.execute("Products.insert()", {"id": 1})
        self.assertEqual(caught.exception.code, gateway.ErrorCode.TRANSPORT)
        self.assertEqual(len(fake.requests), 2)

    def test_an_old_one_is_not_used(self) -> None:
        fake = self.fake()
        client = gateway.connect(fake.url)
        with mock.patch.object(_http, "IDLE_SECONDS", 0.0):
            client.execute("Products")
            client.execute("Products")
        self.assertEqual(fake.connections, 2)

    def test_a_proxy_of_the_environment_goes_by_urllib(self) -> None:
        fake = self.fake()
        proxy = fake.url.rsplit("/", 1)[0]
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({"http": proxy}))
        with mock.patch.object(_http, "_PROXIES", {"http": proxy}), mock.patch.object(_http, "_opener", opener):
            gateway.connect("http://gateway.invalid/northwind").execute("Products")
        self.assertEqual(fake.requests, ["http://gateway.invalid/northwind/execute"])

    @unittest.skipUnless(hasattr(os, "fork"), "without fork")
    def test_the_child_of_a_fork_opens_its_own(self) -> None:
        fake = self.fake()
        client = gateway.connect(fake.url)
        client.execute("Products")
        child = os.fork()
        if child == 0:
            code = 1
            try:
                code = 0 if not _http._pool._idle and client.execute("Products") else 1
            finally:
                os._exit(code)
        self.assertEqual(os.waitpid(child, 0)[1], 0)
        client.execute("Products")
        self.assertEqual((fake.connections, len(fake.requests)), (2, 3))


if __name__ == "__main__":
    unittest.main()
