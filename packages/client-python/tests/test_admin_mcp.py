import json
import unittest

from lambdaorm_gateway import ErrorCode, GatewayError
from lambdaorm_gateway.admin import MCP, SESSION_HEADER, AdminClient, Credential
from tests.fake import FakeServer, Reply


def tool(value, is_error=False, structured=None):
    result = {"content": [{"type": "text", "text": value if isinstance(value, str) else json.dumps(value)}], "isError": is_error}
    if structured is not None:
        result["structuredContent"] = structured
    return result


class AdminMcpTest(unittest.TestCase):
    def serve(self, tools, writes=True):
        """A fake management: POST /sessions logs in, /admin/mcp answers tools/list and, by tools(name, arguments),
        tools/call; without writes, the tools that write are unknown as the gateway answers them."""

        def handler(s):
            if s.path == "/sessions" and s.method == "POST":
                return Reply(201, {"id": "s1", "token": "tok"})
            if s.path == "/sessions/current" and s.method == "DELETE":
                return Reply(204)
            if s.path != "/admin/mcp" or s.method != "POST":
                return Reply(404, {"error": "NotFoundError", "message": "no route"})
            if s.headers.get(SESSION_HEADER.lower()) != "tok":
                return Reply(401, {"error": "UnauthorizedError", "message": "no session"})
            body = s.body
            if body["method"] == "tools/list":
                return Reply(200, {"jsonrpc": "2.0", "id": body["id"], "result": {"tools": [{"name": "admin_me", "inputSchema": {"type": "object"}}]}})
            name, args = body["params"]["name"], body["params"]["arguments"]
            if not writes and name in ("admin_schema_put", "admin_command_run"):
                message = f'unknown tool "{name}" (the tools that write need mcp.adminWrites)'
                return Reply(200, {"jsonrpc": "2.0", "id": body["id"], "error": {"code": -32602, "message": message}})
            return Reply(200, {"jsonrpc": "2.0", "id": body["id"], "result": tools(name, args)})

        server = FakeServer(handler)
        self.addCleanup(server.close)
        return server

    def calls(self, server):
        return [(r.body["params"]["name"], r.body["params"]["arguments"]) for r in server.requests if r.path == "/admin/mcp" and r.body["method"] == "tools/call"]

    def test_transport_option(self):
        with self.assertRaises(GatewayError) as raised:
            AdminClient("http://gw", transport="grpc")
        self.assertIs(raised.exception.code, ErrorCode.INVALID)
        self.assertEqual(AdminClient("http://gw").transport, "rest")

    def test_methods_go_through_their_tools(self):
        answers = {
            "admin_me": {"user": "modeler"},
            "admin_workspaces": [{"path": "iot/v1"}],
            "admin_workspace_create": {"path": "iot/v2", "version": "v1", "status": "ready"},
            "admin_workspace_remove": {"trash": ".trash/iot_v2"},
            "admin_schema_get": {"text": "domain: {}", "version": "v1"},
            "admin_schema_put": {"version": "v2"},
            "admin_schema_patch": {"version": "v3", "references": []},
            "admin_references": [{"at": ["domain"]}],
            "admin_variables": [{"name": "DB", "set": True}],
            "admin_variables_set": {"variables": []},
            "admin_validate": {"errors": [], "warnings": []},
            "admin_build": {"language": "python", "base": "src", "files": [{"path": "model.py", "bytes": 3, "content": "x=1"}]},
            "admin_structure": {"sources": []},
            "admin_commands": {"stages": ["default"]},
            "admin_command_preview": {"previewId": "p1", "command": "push"},
            "admin_command_run": {"id": "j1", "status": "running"},
            "admin_jobs": [{"id": "j1"}],
            "admin_job": {"id": "j1", "status": "done", "result": {"ok": True}},
        }
        server = self.serve(lambda name, args: tool(answers[name]))
        admin = AdminClient(server.url, transport=MCP)
        admin.login(Credential.api_key("k"))
        self.assertEqual(admin.me(), {"user": "modeler"})
        self.assertEqual(admin.workspaces(), [{"path": "iot/v1"}])
        self.assertEqual(admin.create_workspace("iot/v2", copy_of="iot/v1")["status"], "ready")
        self.assertEqual(admin.remove_workspace("iot/v2", "iot/v2"), ".trash/iot_v2")
        self.assertEqual(admin.read_schema(""), {"text": "domain: {}", "version": "v1"})
        self.assertEqual(admin.write_schema("iot/v1", "domain: {}", "v1"), "v2")
        self.assertEqual(admin.patch_schema("iot/v1", "rename", ["domain", "entities", "A"], to="B")["version"], "v3")
        admin.references("iot/v1", ["domain"])
        admin.variables("iot/v1")
        admin.set_variables("iot/v1", {"DB": "x"}, ["OLD"])
        admin.validate("domain: {}")
        built = admin.build("iot/v1", language="python")
        self.assertEqual(built["files"], [{"path": "model.py", "bytes": 3}])
        self.assertEqual(admin.build("iot/v1", content=True)["files"][0]["content"], "x=1")
        admin.structure("iot/v1", source="main")
        admin.commands("iot/v1")
        job = admin.command("iot/v1", "push", {"stage": "default"}, {"allowDestructive": True})
        self.assertEqual(job["result"], {"ok": True})
        self.assertEqual(
            self.calls(server),
            [
                ("admin_me", {}),
                ("admin_workspaces", {}),
                ("admin_workspace_create", {"path": "iot/v2", "copyOf": "iot/v1"}),
                ("admin_workspace_remove", {"schema": "iot/v2", "confirm": "iot/v2"}),
                ("admin_schema_get", {"schema": ""}),
                ("admin_schema_put", {"schema": "iot/v1", "text": "domain: {}", "version": "v1"}),
                ("admin_schema_patch", {"schema": "iot/v1", "op": "rename", "at": ["domain", "entities", "A"], "to": "B"}),
                ("admin_references", {"schema": "iot/v1", "at": ["domain"]}),
                ("admin_variables", {"schema": "iot/v1"}),
                ("admin_variables_set", {"schema": "iot/v1", "set": {"DB": "x"}, "remove": ["OLD"]}),
                ("admin_validate", {"text": "domain: {}"}),
                ("admin_build", {"schema": "iot/v1", "language": "python"}),
                ("admin_build", {"schema": "iot/v1"}),
                ("admin_structure", {"schema": "iot/v1", "source": "main"}),
                ("admin_commands", {"schema": "iot/v1"}),
                ("admin_command_preview", {"stage": "default", "schema": "iot/v1", "command": "push"}),
                ("admin_command_run", {"allowDestructive": True, "previewId": "p1", "schema": "iot/v1", "command": "push"}),
                ("admin_job", {"schema": "iot/v1", "id": "j1"}),
            ],
        )
        # the session goes in its header; login and logout stay on REST
        admin.logout()
        paths = [(r.method, r.path) for r in server.requests if r.path != "/admin/mcp"]
        self.assertEqual(paths, [("POST", "/sessions"), ("DELETE", "/sessions/current")])

    def test_run_without_job_and_jobs(self):
        server = self.serve(lambda name, args: tool({"version": "7.0"} if name == "admin_command_run" else []))
        admin = AdminClient(server.url, session="tok", transport=MCP)
        self.assertEqual(admin.run("", "version"), {"schema": "", "command": "version", "status": "done", "result": {"version": "7.0"}})
        self.assertEqual(admin.jobs(""), [])

    def test_error_result(self):
        structured = {"error": "VersionError", "status": 412, "message": "changed", "details": {"version": "v2", "text": "x"}}
        server = self.serve(lambda name, args: tool("VersionError: changed", True, structured))
        admin = AdminClient(server.url, session="tok", transport=MCP)
        with self.assertRaises(GatewayError) as raised:
            admin.read_schema("iot/v1")
        e = raised.exception
        self.assertEqual(
            (e.code, e.name, e.status, e.message, e.details, e.operation, e.transport),
            (ErrorCode.CONFLICT, "VersionError", 412, "changed", {"version": "v2", "text": "x"}, "readSchema", "mcp+http"),
        )

    def test_not_authenticated(self):
        server = self.serve(lambda name, args: tool({}))
        with self.assertRaises(GatewayError) as raised:
            AdminClient(server.url, session="other", transport=MCP).me()
        self.assertEqual((raised.exception.code, raised.exception.name, raised.exception.operation), (ErrorCode.UNAUTHORIZED, "UnauthorizedError", "me"))

    def test_writes_off_is_forbidden(self):
        server = self.serve(lambda name, args: tool({}), writes=False)
        admin = AdminClient(server.url, session="tok", transport=MCP)
        for write in (lambda: admin.write_schema("iot/v1", "x", "v1"), lambda: admin.run("iot/v1", "push", {"previewId": "p"})):
            with self.assertRaises(GatewayError) as raised:
                write()
            self.assertIs(raised.exception.code, ErrorCode.FORBIDDEN)
            self.assertIn("mcp.adminWrites", raised.exception.message)

    def test_do_is_unsupported(self):
        admin = AdminClient("http://127.0.0.1:1", transport=MCP)
        with self.assertRaises(GatewayError) as raised:
            admin.do("GET", "/admin/history")
        self.assertIs(raised.exception.code, ErrorCode.UNSUPPORTED)
        self.assertIn("no tool", raised.exception.message)

    def test_tools_and_call_tool_on_both_transports(self):
        server = self.serve(lambda name, args: tool({"name": name, "args": args}))
        for transport in ("rest", "mcp"):
            admin = AdminClient(server.url, session="tok", transport=transport)
            self.assertEqual([t["name"] for t in admin.tools()], ["admin_me"])
            self.assertEqual(admin.call_tool("admin_files", {"schema": "iot/v1", "dir": "src"}), {"name": "admin_files", "args": {"schema": "iot/v1", "dir": "src"}})


if __name__ == "__main__":
    unittest.main()
