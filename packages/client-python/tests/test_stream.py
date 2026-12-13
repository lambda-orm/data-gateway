import unittest

from lambdaorm_gateway import ErrorCode, GatewayError, QueryOptions, connect
from tests.fake import NO_ENV, FakeServer, Reply


class NdjsonTest(unittest.TestCase):
    def client(self, handler):
        server = FakeServer(handler)
        self.addCleanup(server.close)
        c = connect(server.url + "/northwind", env=NO_ENV)
        self.addCleanup(c.close)
        return c, server

    def test_rows_in_batches(self):
        chunks = [b'{"id":1}\n{"id":2}\n', b'{"id":3}\n{"@end":{"rows":3}}\n']
        c, server = self.client(lambda s: Reply(200, chunks=chunks))
        with c.stream("Products.map(p => p.id)", options=QueryOptions(batch_size=2)) as stream:
            rows = list(stream.rows())
        self.assertEqual(rows, [{"id": 1}, {"id": 2}, {"id": 3}])
        r = server.requests[0]
        self.assertEqual((r.path, r.headers["accept"]), ("/northwind/execute", "application/x-ndjson"))
        self.assertEqual(r.body["options"], {"batchSize": 2})

    def test_an_error_after_the_first_rows(self):
        chunks = [b'{"id":1}\n', b'{"@error":{"error":"TooManyRowsError","message":"more than 1","status":400}}\n']
        c, _ = self.client(lambda s: Reply(200, chunks=chunks))
        stream = c.stream("Products")
        self.assertEqual(next(stream), [{"id": 1}])
        with self.assertRaises(GatewayError) as raised:
            next(stream)
        e = raised.exception
        self.assertEqual((e.code, e.name, e.operation), (ErrorCode.INVALID, "TooManyRowsError", "stream"))
        with self.assertRaises(StopIteration):
            next(stream)

    def test_cut_before_its_end(self):
        c, _ = self.client(lambda s: Reply(200, chunks=[b'{"id":1}\n']))
        stream = c.stream("Products")
        self.assertEqual(next(stream), [{"id": 1}])
        with self.assertRaises(GatewayError) as raised:
            next(stream)
        self.assertIs(raised.exception.code, ErrorCode.TRANSPORT)

    def test_an_error_before_the_first_row(self):
        c, _ = self.client(lambda s: Reply(400, {"error": "SchemaError", "message": "Nope?"}))
        with self.assertRaises(GatewayError) as raised:
            c.stream("Nope")
        self.assertEqual((raised.exception.code, raised.exception.name, raised.exception.operation), (ErrorCode.INVALID, "SchemaError", "stream"))

    def test_not_ndjson(self):
        c, _ = self.client(lambda s: Reply(200, [{"id": 1}]))
        with self.assertRaises(GatewayError) as raised:
            c.stream("Products")
        self.assertIs(raised.exception.code, ErrorCode.TRANSPORT)


if __name__ == "__main__":
    unittest.main()
