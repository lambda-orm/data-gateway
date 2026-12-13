import base64
import unittest

from lambdaorm_gateway.connection import DEFAULT_TIMEOUT, Transport, parse
from tests.fake import NO_ENV


class ParseTest(unittest.TestCase):
    def test_transports(self):
        cases = {
            "http://gw:8080/northwind": (Transport.HTTP, "http://gw:8080/northwind"),
            "https://gw/data/iot/v1/": (Transport.HTTP, "https://gw/data/iot/v1"),
            "ws://gw:8083/northwind": (Transport.WEBSOCKET, "ws://gw:8083/northwind"),
            "wss://gw/northwind": (Transport.WEBSOCKET, "wss://gw/northwind"),
            "mcp+http://gw:8081/northwind": (Transport.MCP_HTTP, "http://gw:8081/northwind"),
            "mcp+https://gw/northwind": (Transport.MCP_HTTP, "https://gw/northwind"),
            "mcp+sse://gw:8081/northwind": (Transport.MCP_SSE, "http://gw:8081/northwind"),
            "mcp+sses://gw/northwind": (Transport.MCP_SSE, "https://gw/northwind"),
            "mcp+ws://gw:8082/iot/v1": (Transport.MCP_WEBSOCKET, "ws://gw:8082/iot/v1"),
            "mcp+wss://gw/northwind": (Transport.MCP_WEBSOCKET, "wss://gw/northwind"),
        }
        for connection, (transport, url) in cases.items():
            target = parse(connection, env=NO_ENV)
            self.assertEqual((target.transport, target.url), (transport, url), connection)
            self.assertEqual(target.timeout, DEFAULT_TIMEOUT)

    def test_rejects(self):
        for connection, want in {
            "": "no connection string",
            "ftp://gw/northwind": "unknown transport",
            "http://user:pass@gw/northwind": "credential",
            "http://gw/northwind?apiKey=x": "credential (apiKey=)",
            "http://gw/northwind?token=x": "credential",
            "http://gw/northwind?nope=1": "unknown option",
            "not a url": "invalid connection string",
        }.items():
            with self.assertRaises(ValueError, msg=connection) as raised:
                parse(connection, env=NO_ENV)
            self.assertIn(want, str(raised.exception), connection)

    def test_options_and_environment(self):
        env = {
            "DATA_GATEWAY_URL": "ws://gw/northwind?timeout=1500&stage=test",
            "DATA_GATEWAY_API_KEY": "env-key",
            "DATA_GATEWAY_TOKEN": "env-token",
        }
        target = parse("", env=env.get)
        self.assertEqual(target.transport, Transport.WEBSOCKET)
        self.assertEqual(target.timeout, 1.5)
        self.assertEqual(target.stage, "test")
        self.assertEqual(target.headers, {"X-Api-Key": "env-key", "Authorization": "Bearer env-token"})
        # the options go before the environment
        target = parse("", env=env.get, api_key="k", api_key_header="X-Key", token="", timeout=2, stage="prod", headers={"X-Tenant": "t"})
        self.assertEqual(target.headers, {"X-Key": "k", "X-Tenant": "t"})
        self.assertEqual((target.timeout, target.stage), (2, "prod"))

    def test_basic(self):
        target = parse("http://gw/northwind", env=NO_ENV, basic=("ana", "secret"))
        self.assertEqual(target.headers["Authorization"], "Basic " + base64.b64encode(b"ana:secret").decode())
        env = {"DATA_GATEWAY_USER": "ana", "DATA_GATEWAY_PASSWORD": "pw"}
        self.assertTrue(parse("http://gw/n", env=env.get).headers["Authorization"].startswith("Basic "))
        # a token goes before them
        self.assertEqual(parse("http://gw/n", env=env.get, token="t").headers["Authorization"], "Bearer t")
        with self.assertRaises(ValueError):
            parse("http://gw/n", env=NO_ENV, basic=("a:b", "pw"))

    def test_token_fn_and_traceparent(self):
        tokens = iter(["one", "two"])
        target = parse("http://gw/n", env=NO_ENV, token="fixed", token_fn=lambda: next(tokens), traceparent=lambda: "00-abc-def-01")
        self.assertNotIn("Authorization", target.headers)
        self.assertEqual(target.headers_of()["Authorization"], "Bearer one")
        self.assertEqual(target.headers_of(), {"Authorization": "Bearer two", "traceparent": "00-abc-def-01"})

        def broken():
            raise RuntimeError("no trace")

        # a trace never fails a request
        self.assertEqual(parse("http://gw/n", env=NO_ENV, traceparent=broken).headers_of(), {})


if __name__ == "__main__":
    unittest.main()
