import socket
import time
import unittest

from lambdaorm_gateway import ErrorCode, GatewayError, QueryOptions, connect
from lambdaorm_gateway.operations import TRANSACTION_HEADER
from tests.fake import NO_ENV, FakeServer, Reply


class RestTest(unittest.TestCase):
    def serve(self, handler):
        server = FakeServer(handler)
        self.addCleanup(server.close)
        return server

    def client(self, url, **options):
        c = connect(url, env=NO_ENV, **options)
        self.addCleanup(c.close)
        return c

    def test_execute(self):
        server = self.serve(lambda s: Reply(200, [{"name": "Chai"}]))
        c = self.client(server.url + "/northwind", api_key="k", stage="test")
        rows = c.execute("Products.map(p => p.name)", {"a": 1})
        self.assertEqual(rows, [{"name": "Chai"}])
        r = server.requests[0]
        self.assertEqual((r.method, r.path, r.headers["x-api-key"]), ("POST", "/northwind/execute", "k"))
        self.assertEqual(r.body, {"query": "Products.map(p => p.name)", "data": {"a": 1}, "options": {"stage": "test"}})
        # options say their own stage; nothing given is an empty object of data
        c.execute("Products", None, QueryOptions(stage="prod", batch_size=0, include_null=True))
        self.assertEqual(server.requests[1].body, {"query": "Products", "data": {}, "options": {"stage": "prod", "includeNull": True}})

    def test_routes(self):
        server = self.serve(lambda s: Reply(200, {"exists": True}))
        c = self.client(server.url + "/iot/v1")
        c.schema.entity("A B")
        c.schema.search("Products.categ")
        c.schema.describe(["Categories", "Orders"])
        self.assertTrue(c.stage.exists("default"))
        c.query("Crm.byName", {"name": "x"})
        c.call_procedure("Totals", {"year": 2026})
        c.files.url("Categories", "picture", "a/b.png")
        want = [
            "GET /iot/v1/entities/A%20B",
            "GET /iot/v1/search?q=Products.categ",
            "GET /iot/v1/describe?entities=Categories,Orders",
            "GET /iot/v1/stages/default/exists",
            "POST /iot/v1/queries/Crm.byName",
            "POST /iot/v1/call/Totals",
            "GET /iot/v1/files/Categories/picture/url?key=a%2Fb.png",
        ]
        self.assertEqual([f"{r.method} {r.path}" for r in server.requests], want)
        self.assertEqual(server.requests[5].body, {"parameters": {"year": 2026}})

    def test_errors(self):
        def handler(s):
            if s.path == "/northwind/execute":
                return Reply(409, {"error": "ExecutionError", "code": "23505", "message": "duplicate key"})
            return Reply(400, {"error": "SchemaError", "message": "nme?", "suggestions": [{"name": "nme", "didYouMean": ["name"]}]})

        c = self.client(self.serve(handler).url + "/northwind")
        with self.assertRaises(GatewayError) as raised:
            c.execute("Categories.insert()")
        e = raised.exception
        self.assertEqual(
            (e.code, e.name, e.status, e.db_code, e.message, e.transport, e.operation),
            (ErrorCode.UNIQUE, "ExecutionError", 409, "23505", "duplicate key", "http", "execute"),
        )
        with self.assertRaises(GatewayError) as raised:
            c.plan("Products.map(p => p.nme)")
        e = raised.exception
        self.assertIs(e.code, ErrorCode.INVALID)
        self.assertEqual((e.suggestions[0].name, e.suggestions[0].did_you_mean), ("nme", ["name"]))

    def test_text_plain_and_no_content(self):
        def handler(s):
            if s.path.endswith("/typings"):
                return Reply(200, raw=b"declare namespace X {}", headers={"Content-Type": "text/plain; charset=utf-8"})
            return Reply(204)

        c = self.client(self.serve(handler).url + "/northwind")
        self.assertEqual(c.schema.typings(), "declare namespace X {}")
        self.assertIsNone(c.stage.import_("default", {"entities": []}))

    def test_transaction(self):
        def handler(s):
            if s.path == "/northwind/transactions":
                return Reply(201, {"id": "tx1", "stage": "default", "expiresAt": "later"})
            if s.path.startswith("/northwind/transactions/"):
                return Reply(204)
            return Reply(200, [])

        server = self.serve(handler)
        c = self.client(server.url + "/northwind", stage="default")
        with c.begin(view="shop.backend") as tx:
            self.assertEqual((tx.id, tx.stage, tx.expires_at), ("tx1", "default", "later"))
            tx.execute("Categories.insert()", {"name": "x"})
        self.assertTrue(tx.ended)
        with self.assertRaises(GatewayError) as raised:
            tx.execute("Categories")
        self.assertIs(raised.exception.code, ErrorCode.INVALID)
        def boom(tx):
            tx.execute("Categories.insert()", {"name": "y"})
            raise RuntimeError("boom")

        with self.assertRaises(RuntimeError):
            c.transaction(boom)
        self.assertEqual(c.transaction(lambda tx: tx.execute("Categories")), [])
        seen = [f"{r.method} {r.path}" for r in server.requests]
        self.assertEqual(
            seen,
            [
                "POST /northwind/transactions",
                "POST /northwind/execute",
                "POST /northwind/transactions/tx1/commit",
                "POST /northwind/transactions",
                "POST /northwind/execute",
                "POST /northwind/transactions/tx1/rollback",
                "POST /northwind/transactions",
                "POST /northwind/execute",
                "POST /northwind/transactions/tx1/commit",
            ],
        )
        self.assertEqual(server.requests[0].body, {"stage": "default", "view": "shop.backend"})
        self.assertEqual(server.requests[1].headers[TRANSACTION_HEADER.lower()], "tx1")

    def test_timeout_and_refused(self):
        def slow(s):
            time.sleep(0.5)
            return Reply(200, [])

        c = self.client(self.serve(slow).url + "/northwind", timeout=0.1)
        with self.assertRaises(GatewayError) as raised:
            c.execute("Products")
        self.assertEqual((raised.exception.code, raised.exception.operation), (ErrorCode.TIMEOUT, "execute"))
        with socket.socket() as free:
            free.bind(("127.0.0.1", 0))
            port = free.getsockname()[1]
        c = self.client(f"http://127.0.0.1:{port}/northwind")
        with self.assertRaises(GatewayError) as raised:
            c.general.version()
        self.assertIs(raised.exception.code, ErrorCode.TRANSPORT)

    def test_unsupported_notifications(self):
        c = self.client(self.serve(lambda s: Reply(200, {})).url + "/northwind")
        for call in (lambda: c.on("queue.completed", print), lambda: c.subscribe(entity="Categories", listener=print)):
            with self.assertRaises(GatewayError) as raised:
                call()
            self.assertIs(raised.exception.code, ErrorCode.UNSUPPORTED)

    def test_token_fn_and_traceparent_on_every_request(self):
        server = self.serve(lambda s: Reply(200, {"version": "1"}))
        tokens = iter(["a", "b"])
        c = self.client(server.url + "/n", token_fn=lambda: next(tokens), traceparent=lambda: "00-t-s-01")
        c.general.version()
        c.general.version()
        self.assertEqual([r.headers["authorization"] for r in server.requests], ["Bearer a", "Bearer b"])
        self.assertEqual(server.requests[0].headers["traceparent"], "00-t-s-01")

    def test_without_a_function_the_active_span_of_opentelemetry(self):
        from opentelemetry import trace
        from opentelemetry.trace import NonRecordingSpan, SpanContext, TraceFlags

        server = self.serve(lambda s: Reply(200, {"version": "1"}))
        c = self.client(server.url + "/n")
        span = SpanContext(0x4BF92F3577B34DA6A3CE929D0E0E4736, 0x00F067AA0BA902B7, False, TraceFlags(1))
        with trace.use_span(NonRecordingSpan(span)):
            c.general.version()
        c.general.version()
        self.assertEqual(
            server.requests[0].headers["traceparent"], "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01"
        )
        self.assertNotIn("traceparent", server.requests[1].headers)


if __name__ == "__main__":
    unittest.main()
