import json
import unittest

from lambdaorm_gateway import ErrorCode, GatewayError, connect
from tests.fake import NO_ENV, FakeServer, Reply


def tool(text, is_error=False, structured=None):
    result = {"content": [{"type": "text", "text": text}]}
    if is_error:
        result["isError"] = True
    if structured is not None:
        result["structuredContent"] = structured
    return result


class McpHttpTest(unittest.TestCase):
    def client(self, tools, **options):
        """A fake MCP server: initialize opens a session; tools/call answers what tools(name, arguments) says."""

        def handler(s):
            if s.method == "DELETE":
                return Reply(204)
            body = s.body
            if "id" not in body:
                return Reply(202)
            if body["method"] == "initialize":
                return Reply(200, {"jsonrpc": "2.0", "id": body["id"], "result": {"protocolVersion": "2025-03-26"}}, headers={"Mcp-Session-Id": "sess-1"})
            if body["method"] == "ping":
                return Reply(200, {"jsonrpc": "2.0", "id": body["id"], "result": {}})
            answer = tools(body["params"]["name"], body["params"]["arguments"])
            if isinstance(answer, Reply):
                return answer
            if "error" in answer:
                return Reply(200, {"jsonrpc": "2.0", "id": body["id"], "error": answer["error"]})
            return Reply(200, {"jsonrpc": "2.0", "id": body["id"], "result": answer})

        server = FakeServer(handler)
        self.addCleanup(server.close)
        c = connect("mcp+" + server.url + "/northwind", env=NO_ENV, api_key="k", **options)
        self.addCleanup(c.close)
        return c, server

    def test_tools_and_session(self):
        c, server = self.client(lambda name, args: tool(json.dumps([{"name": "Chai"}])))
        self.assertEqual(c.execute("Products.map(p => p.name)", {"a": 1}), [{"name": "Chai"}])
        self.assertEqual(c.general.ping(), {"message": "pong"})
        c.query("Northwind.categoryByName", {"name": "Beverages"})
        c.close()
        methods = [(r.method, (r.body or {}).get("method"), r.headers.get("mcp-session-id")) for r in server.requests]
        self.assertEqual(
            methods,
            [
                ("POST", "initialize", None),
                ("POST", "notifications/initialized", "sess-1"),
                ("POST", "tools/call", "sess-1"),
                ("POST", "ping", "sess-1"),
                ("POST", "tools/call", "sess-1"),
                ("DELETE", None, "sess-1"),
            ],
        )
        self.assertEqual(server.requests[2].body["params"], {"name": "orm_execute", "arguments": {"query": "Products.map(p => p.name)", "data": {"a": 1}}})
        self.assertEqual(server.requests[4].body["params"], {"name": "query_Northwind__categoryByName", "arguments": {"name": "Beverages"}})
        self.assertEqual(server.requests[0].headers["x-api-key"], "k")

    def test_errors(self):
        def tools(name, args):
            if name == "orm_execute":
                return tool("ExecutionError: duplicate", True, {"error": "ExecutionError", "status": 409, "code": "23505", "message": "duplicate", "category": "unique", "entity": "Categories", "action": "insert"})
            if name == "schema_entities":
                return {"error": {"code": -32001, "message": "not authenticated"}}
            return tool("NotFoundError: nope", True)

        c, _ = self.client(tools)
        with self.assertRaises(GatewayError) as raised:
            c.execute("Categories.insert()")
        e = raised.exception
        self.assertEqual((e.code, e.name, e.status, e.db_code, e.category, e.entity, e.action, e.transport), (ErrorCode.UNIQUE, "ExecutionError", 409, "23505", "unique", "Categories", "insert", "mcp+http"))
        with self.assertRaises(GatewayError) as raised:
            c.schema.entities()
        self.assertIs(raised.exception.code, ErrorCode.UNAUTHORIZED)
        with self.assertRaises(GatewayError) as raised:
            c.plan("x")
        self.assertEqual((raised.exception.code, raised.exception.name), (ErrorCode.INTERNAL, "NotFoundError"))

    def test_truncated(self):
        cut = json.dumps({"rows": [1, 2], "truncated": True, "returned": 2, "total": 77})
        c, _ = self.client(lambda name, args: tool(cut))
        with self.assertRaises(GatewayError) as raised:
            c.execute("Products")
        self.assertIs(raised.exception.code, ErrorCode.TRUNCATED)
        c, _ = self.client(lambda name, args: tool(cut), truncated_rows=True)
        self.assertEqual(c.execute("Products")["total"], 77)

    def test_an_answer_as_an_event_stream(self):
        def tools(name, args):
            text = json.dumps({"jsonrpc": "2.0", "id": 3, "result": tool('{"version":"9"}')})
            return Reply(200, raw=f"event: message\ndata: {text}\n\n".encode(), headers={"Content-Type": "text/event-stream"})

        c, _ = self.client(tools)
        self.assertEqual(c.general.version(), {"version": "9"})

    def test_unsupported(self):
        c, _ = self.client(lambda name, args: tool("null"))
        for call in (lambda: c.files.list(), lambda: c.stream("Products"), lambda: c.general.schemas()):
            with self.assertRaises(GatewayError) as raised:
                call()
            self.assertIs(raised.exception.code, ErrorCode.UNSUPPORTED)


class McpSseTest(unittest.TestCase):
    def test_endpoint_and_answers(self):
        import queue


        answers: "queue.Queue[bytes]" = queue.Queue()

        def events():
            yield b"event: endpoint\ndata: /northwind/messages?session=s1\n\n"
            while True:
                item = answers.get()
                if item is None:
                    return
                yield item

        class Chunks(list):
            def __iter__(self):
                return events()

        def handler(s):
            if s.method == "GET":
                return Reply(200, chunks=Chunks(), headers={"Content-Type": "text/event-stream"})
            body = s.body
            if "id" in body:
                result = {"protocolVersion": "2025-03-26"} if body["method"] == "initialize" else tool('{"version":"9"}')
                answers.put(f"event: message\ndata: {json.dumps({'jsonrpc': '2.0', 'id': body['id'], 'result': result})}\n\n".encode())
            return Reply(202)

        server = FakeServer(handler)
        self.addCleanup(server.close)
        self.addCleanup(lambda: answers.put(None))
        c = connect(server.url.replace("http://", "mcp+sse://") + "/northwind", env=NO_ENV)
        self.addCleanup(c.close)
        self.assertEqual(c.general.version(), {"version": "9"})
        posts = [r.path for r in server.requests if r.method == "POST"]
        self.assertEqual(posts, ["/northwind/messages?session=s1"] * 3)


if __name__ == "__main__":
    unittest.main()
