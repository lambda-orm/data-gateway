import threading
import time
import unittest

from lambdaorm_gateway import ErrorCode, GatewayError, QueryOptions, connect
from tests.fake import NO_ENV, FakeSocketServer, send


def wait(condition, seconds=3.0):
    end = time.monotonic() + seconds
    while not condition() and time.monotonic() < end:
        time.sleep(0.01)
    return condition()


class WebSocketTest(unittest.TestCase):
    def serve(self, handler, reject=0):
        server = FakeSocketServer(handler, reject)
        self.addCleanup(server.close)
        return server

    def client(self, server, **options):
        c = connect(server.url + "/northwind", env=NO_ENV, **options)
        self.addCleanup(c.close)
        return c

    def test_requests_and_errors(self):
        def handler(socket, m):
            if m["method"] == "query.execute":
                send(socket, {"jsonrpc": "2.0", "id": m["id"], "result": [{"name": "Chai"}]})
            elif m["method"] == "schema.entity":
                send(socket, {"jsonrpc": "2.0", "id": m["id"], "error": {"code": -32000, "message": "nope", "data": {"status": 404, "name": "NotFoundError"}}})
            elif m["method"] == "query.script":
                send(socket, {"jsonrpc": "2.0", "id": m["id"], "error": {"code": -32000, "message": "dup", "data": {"status": 409, "name": "ExecutionError", "code": 1062}}})
            else:
                send(socket, {"jsonrpc": "2.0", "id": m["id"], "error": {"code": -32601, "message": "unknown method"}})

        server = self.serve(handler)
        c = self.client(server, api_key="k", traceparent=lambda: "00-t-s-01")
        self.assertEqual(c.execute("Products.map(p => p.name)", options=QueryOptions(view="v")), [{"name": "Chai"}])
        first = server.messages[0]
        self.assertEqual(first["method"], "query.execute")
        self.assertEqual(first["params"], {"query": "Products.map(p => p.name)", "data": {}, "options": {"view": "v"}, "_meta": {"traceparent": "00-t-s-01"}})
        self.assertEqual(server.handshakes[0]["x-api-key"], "k")
        self.assertEqual(server.handshakes[0]["traceparent"], "00-t-s-01")
        for call, code in ((lambda: c.schema.entity("Nope"), ErrorCode.NOT_FOUND), (lambda: c.execute_script("x"), ErrorCode.UNIQUE), (lambda: c.schema.enums(), ErrorCode.NOT_FOUND)):
            with self.assertRaises(GatewayError) as raised:
                call()
            self.assertIs(raised.exception.code, code)
            self.assertEqual(raised.exception.transport, "ws")

    def test_handshake_rejected(self):
        server = self.serve(lambda socket, m: None, reject=401)
        with self.assertRaises(GatewayError) as raised:
            connect(server.url + "/northwind", env=NO_ENV)
        self.assertEqual((raised.exception.code, raised.exception.status, raised.exception.transport), (ErrorCode.UNAUTHORIZED, 401, "ws"))

    def test_timeout_and_closed(self):
        server = self.serve(lambda socket, m: socket.close() if m["method"] == "general.health" else None)
        c = self.client(server, timeout=0.2)
        with self.assertRaises(GatewayError) as raised:
            c.general.version()
        self.assertIs(raised.exception.code, ErrorCode.TIMEOUT)
        with self.assertRaises(GatewayError) as raised:
            c.general.health()
        self.assertIs(raised.exception.code, ErrorCode.TRANSPORT)
        with self.assertRaises(GatewayError) as raised:
            c.general.ping()
        self.assertIs(raised.exception.code, ErrorCode.TRANSPORT)

    def test_notifications_and_subscriptions(self):
        def handler(socket, m):
            if m["method"] == "subscribe.entity":
                # an event right before the answer that says its id: it is not lost
                send(socket, {"jsonrpc": "2.0", "method": "data.changed", "params": {"subscription": "s1", "action": "insert", "count": 1}})
                send(socket, {"jsonrpc": "2.0", "id": m["id"], "result": {"subscription": "s1"}})
                send(socket, {"jsonrpc": "2.0", "method": "data.changed", "params": {"subscription": "other", "action": "insert"}})
                send(socket, {"jsonrpc": "2.0", "method": "data.changed", "params": {"subscription": "s1", "action": "delete"}})
            elif m["method"] == "subscribe.query":
                send(socket, {"jsonrpc": "2.0", "id": m["id"], "result": {"subscription": "s2", "result": []}})
            else:
                send(socket, {"jsonrpc": "2.0", "id": m["id"], "result": None})
                send(socket, {"jsonrpc": "2.0", "method": "queue.completed", "params": {"topic": "t"}})

        server = self.serve(handler)
        c = self.client(server)
        events, notified = [], []
        lock = threading.Lock()
        off = c.on("queue.completed", lambda params: notified.append(params))
        c.execute_queued("Products", "t", chunk=10)
        self.assertTrue(wait(lambda: notified == [{"topic": "t"}]))
        off()
        self.assertEqual(server.messages[0]["params"], {"topic": "t", "query": "Products", "data": {}, "chunk": 10, "notify": True})

        def listener(event):
            with lock:
                events.append((event.type, event.subscription, event.params.get("action")))

        subscription = c.subscribe(entity="Categories", listener=listener)
        self.assertEqual(subscription.id, "s1")
        self.assertTrue(wait(lambda: len(events) == 2))
        self.assertEqual(events, [("data.changed", "s1", "insert"), ("data.changed", "s1", "delete")])
        query = c.subscribe(query="Categories.filter(p => p.name == name)", data={"name": "x"}, listener=listener)
        self.assertEqual((query.id, query.result), ("s2", []))
        self.assertEqual(server.messages[-1]["params"], {"query": "Categories.filter(p => p.name == name)", "data": {"name": "x"}})
        subscription.unsubscribe()
        self.assertEqual(server.messages[-1], {"jsonrpc": "2.0", "id": server.messages[-1]["id"], "method": "unsubscribe", "params": {"subscription": "s1"}})

    def test_stream(self):
        def handler(socket, m):
            if m["method"] == "query.stream":
                for rows in ([{"id": 1}, {"id": 2}], [{"id": 3}]):
                    send(socket, {"jsonrpc": "2.0", "method": "query.rows", "params": {"id": m["id"], "rows": rows}})
                if m["params"]["query"] == "Products.cut":
                    return
                if m["params"]["query"] == "Products.fail":
                    send(socket, {"jsonrpc": "2.0", "id": m["id"], "error": {"code": -32000, "message": "too many", "data": {"status": 400, "name": "TooManyRowsError"}}})
                    return
                send(socket, {"jsonrpc": "2.0", "id": m["id"], "result": {"rows": 3}})

        server = self.serve(handler)
        c = self.client(server)
        with c.stream("Products.map(p => p.id)", options=QueryOptions(batch_size=2)) as stream:
            self.assertEqual(list(stream), [[{"id": 1}, {"id": 2}], [{"id": 3}]])
        stream = c.stream("Products.fail")
        with self.assertRaises(GatewayError) as raised:
            list(stream.rows())
        self.assertEqual((raised.exception.code, raised.exception.name, raised.exception.operation), (ErrorCode.INVALID, "TooManyRowsError", "stream"))
        # closed before its end: query.cancel
        stream = c.stream("Products.cut")
        self.assertEqual(next(stream), [{"id": 1}, {"id": 2}])
        stream.close()
        self.assertTrue(wait(lambda: server.messages[-1].get("method") == "query.cancel"))
        self.assertEqual(server.messages[-1]["params"], {"id": server.messages[-2]["id"]})


class McpWebSocketTest(unittest.TestCase):
    def test_tools(self):
        def handler(socket, m):
            if "id" not in m:
                return
            if m["method"] == "initialize":
                send(socket, {"jsonrpc": "2.0", "id": m["id"], "result": {}})
            else:
                send(socket, {"jsonrpc": "2.0", "id": m["id"], "result": {"content": [{"type": "text", "text": '[{"name":"default"}]'}]}})

        server = FakeSocketServer(handler)
        self.addCleanup(server.close)
        c = connect(server.url.replace("ws://", "mcp+ws://") + "/northwind", env=NO_ENV)
        self.addCleanup(c.close)
        self.assertEqual(c.schema.stages(), [{"name": "default"}])
        self.assertEqual(server.path, "/northwind/mcp")
        self.assertEqual([m["method"] for m in server.messages], ["initialize", "notifications/initialized", "tools/call"])
        self.assertEqual(server.messages[2]["params"], {"name": "schema_stages", "arguments": {}})


if __name__ == "__main__":
    unittest.main()
