import base64
import unittest

from lambdaorm_gateway import ErrorCode, GatewayError
from lambdaorm_gateway.admin import SESSION_HEADER, AdminClient, ClientInfo, Credential
from tests.fake import FakeServer, Reply


class AdminTest(unittest.TestCase):
    def serve(self, handler):
        server = FakeServer(handler)
        self.addCleanup(server.close)
        return server

    def test_url(self):
        for url in ("ftp://gw", "http://user:pw@gw", "http://gw?key=x", "gw:8080"):
            with self.assertRaises(GatewayError, msg=url) as raised:
                AdminClient(url)
            self.assertIs(raised.exception.code, ErrorCode.INVALID)

    def test_login_session_and_logout(self):
        def handler(s):
            if s.path == "/sessions" and s.method == "POST":
                return Reply(201, {"id": "s1", "token": "secret-token", "credential": "modeler", "permissions": []})
            if s.path == "/sessions/current" and s.method == "DELETE":
                return Reply(204)
            if s.path == "/admin/me":
                return Reply(200, {"user": "modeler"})
            if s.path.startswith("/sessions?credential="):
                return Reply(200, {"revoked": 3})
            return Reply(404, {"error": "NotFoundError", "message": "no"})

        server = self.serve(handler)
        admin = AdminClient(server.url + "/")
        login = admin.login(Credential.basic("modeler", "pw"), ClientInfo(app="tests", version="1"))
        self.assertEqual((login["id"], admin.session), ("s1", "secret-token"))
        self.assertEqual(admin.me(), {"user": "modeler"})
        self.assertEqual(admin.revoke_credential("a b", except_current=True), 3)
        admin.logout()
        self.assertEqual(admin.session, "")
        first, me, revoke = server.requests[0], server.requests[1], server.requests[2]
        self.assertEqual(first.headers["authorization"], "Basic " + base64.b64encode(b"modeler:pw").decode())
        self.assertEqual(first.body, {"client": {"app": "tests", "version": "1"}})
        self.assertNotIn(SESSION_HEADER.lower(), first.headers)
        self.assertEqual(me.headers[SESSION_HEADER.lower()], "secret-token")
        self.assertEqual(revoke.path, "/sessions?credential=a+b&except=current")
        self.assertEqual(Credential.api_key("k").header, "X-Api-Key")
        self.assertEqual(Credential.bearer("t").value, "Bearer t")

    def test_errors(self):
        def handler(s):
            if s.path.endswith("/schema"):
                return Reply(412, {"error": "VersionError", "message": "changed", "details": {"version": "v2", "text": "x"}})
            return Reply(501, {"error": "NotImplementedError", "message": "not yet"})

        admin = AdminClient(self.serve(handler).url, session="tok")
        with self.assertRaises(GatewayError) as raised:
            admin.write_schema("iot/v1", "text", "v1")
        e = raised.exception
        self.assertEqual((e.code, e.name, e.status, e.details, e.operation), (ErrorCode.CONFLICT, "VersionError", 412, {"version": "v2", "text": "x"}, "writeSchema"))
        with self.assertRaises(GatewayError) as raised:
            admin.structure("", source="Northwind", stage="default")
        self.assertIs(raised.exception.code, ErrorCode.UNSUPPORTED)

    def test_command(self):
        polls = {"n": 0}

        def handler(s):
            if s.path.endswith("/commands/push/preview"):
                return Reply(200, {"previewId": "p1", "command": "push", "stage": "default"})
            if s.path.endswith("/commands/push"):
                return Reply(202, {"id": "j1", "status": "running"})
            if s.path.endswith("/jobs/j1"):
                polls["n"] += 1
                return Reply(200, {"id": "j1", "status": "running" if polls["n"] < 2 else "done", "result": {"ok": True}})
            if s.path.endswith("/commands/version"):
                return Reply(200, {"version": "1.0"})
            if s.path.endswith("/commands/drop/preview"):
                return Reply(200, {"previewId": "p2"})
            if s.path.endswith("/commands/drop"):
                return Reply(200, {"id": "j2", "status": "failed", "error": {"name": "ExecutionError", "message": "nope", "status": 409}})
            return Reply(404, {})

        server = self.serve(handler)
        admin = AdminClient(server.url, session="tok")
        job = admin.command("iot/v1", "push", {"stage": "default"}, {"allowDestructive": True})
        self.assertEqual((job["status"], job["result"]), ("done", {"ok": True}))
        self.assertEqual(server.requests[0].path, "/admin/workspaces/iot%2Fv1/commands/push/preview")
        self.assertEqual(server.requests[1].body, {"allowDestructive": True, "previewId": "p1"})
        self.assertEqual(admin.command("", "version")["result"], {"version": "1.0"})
        self.assertTrue(server.requests[-1].path.startswith("/admin/workspaces/~/commands/version"))
        with self.assertRaises(GatewayError) as raised:
            admin.command("iot/v1", "drop", {"stage": "default"})
        self.assertEqual((raised.exception.code, raised.exception.name, raised.exception.message), (ErrorCode.CONFLICT, "ExecutionError", "nope"))


if __name__ == "__main__":
    unittest.main()
