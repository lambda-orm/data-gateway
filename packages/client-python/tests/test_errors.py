import unittest

from lambdaorm_gateway import ErrorCode, GatewayError, code_of, is_code
from lambdaorm_gateway.errors import gateway_error, unsupported


class ErrorsTest(unittest.TestCase):
    def test_code_of(self):
        table = {
            (400, ""): ErrorCode.INVALID,
            (415, ""): ErrorCode.INVALID,
            (422, ""): ErrorCode.INVALID,
            (401, ""): ErrorCode.UNAUTHORIZED,
            (403, ""): ErrorCode.FORBIDDEN,
            (404, ""): ErrorCode.NOT_FOUND,
            (409, "23505"): ErrorCode.UNIQUE,
            (409, "ER_DUP_ENTRY"): ErrorCode.UNIQUE,
            (409, "11000"): ErrorCode.UNIQUE,
            (409, "23503"): ErrorCode.FOREIGN_KEY,
            (409, "547"): ErrorCode.FOREIGN_KEY,
            (409, ""): ErrorCode.CONFLICT,
            (412, ""): ErrorCode.CONFLICT,
            (408, ""): ErrorCode.TIMEOUT,
            (504, ""): ErrorCode.TIMEOUT,
            (413, ""): ErrorCode.TOO_LARGE,
            (429, ""): ErrorCode.RATE_LIMITED,
            (503, ""): ErrorCode.UNAVAILABLE,
            (501, ""): ErrorCode.UNSUPPORTED,
            (500, ""): ErrorCode.INTERNAL,
            (418, ""): ErrorCode.INTERNAL,
        }
        for (status, db), code in table.items():
            self.assertIs(code_of(status, db), code, (status, db))

    def test_category_goes_before_the_code_of_the_database(self):
        e = gateway_error("http", 409, name="ExecutionError", db_code=1, message="m", fault={"category": "foreign_key", "entity": "Orders", "action": "insert"})
        self.assertIs(e.code, ErrorCode.FOREIGN_KEY)
        self.assertEqual((e.db_code, e.category, e.entity, e.action), ("1", "foreign_key", "Orders", "insert"))
        self.assertEqual(str(e), "foreign_key (ExecutionError): m")
        self.assertTrue(is_code(e, ErrorCode.FOREIGN_KEY))
        self.assertFalse(is_code(ValueError(), ErrorCode.FOREIGN_KEY))

    def test_unsupported(self):
        e = unsupported("mcp+http", "files")
        self.assertIsInstance(e, GatewayError)
        self.assertIs(e.code, ErrorCode.UNSUPPORTED)
        self.assertIn("http(s):// or ws(s)://", e.message)
        self.assertEqual(e.operation, "files")


if __name__ == "__main__":
    unittest.main()
