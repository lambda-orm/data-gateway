"""The errors of the client: one exception, GatewayError, with the same code on every transport."""

from __future__ import annotations

from dataclasses import dataclass, field
from enum import Enum
from typing import Any, Optional


class ErrorCode(str, Enum):
    """The code of an error, the same on every transport and in every client of the Data Gateway (the table of the
    conformance suite: packages/conformance/README.md, "Errors")."""

    #: 400, 415 or 422: the query, the model or a value is wrong (SchemaError, SintaxisError, ValidationError…)
    INVALID = "invalid"
    #: 401: no credential or a wrong one
    UNAUTHORIZED = "unauthorized"
    #: 403: the credential lacks the permission
    FORBIDDEN = "forbidden"
    #: 404: a name the schema doesn't have, or a script's throw { status: 404 }
    NOT_FOUND = "not_found"
    #: 409 with the database's code of a unique key
    UNIQUE = "unique"
    #: 409 with the database's code of a foreign key
    FOREIGN_KEY = "foreign_key"
    #: any other 409
    CONFLICT = "conflict"
    #: 408 or 504, or the operation took longer than the timeout of the connection
    TIMEOUT = "timeout"
    #: 413
    TOO_LARGE = "too_large"
    #: 429
    RATE_LIMITED = "rate_limited"
    #: 503: the schema is not ready
    UNAVAILABLE = "unavailable"
    #: any other status
    INTERNAL = "internal"
    #: MCP only: the list was cut at the mcp.maxRows of the gateway (see truncated_rows)
    TRUNCATED = "truncated"
    #: the operation is not on that transport
    UNSUPPORTED = "unsupported"
    #: the connection failed (refused, closed, a handshake rejected)
    TRANSPORT = "transport"

    def __str__(self) -> str:
        return self.value


@dataclass
class Suggestion:
    """A name of a query that doesn't exist, with the closest ones of the schema."""

    name: str
    did_you_mean: list[str] = field(default_factory=list)


class GatewayError(Exception):
    """What every operation that fails raises, on any transport: branch on ``code``.

    ``status`` is the HTTP status the gateway answered it with (also on WebSocket and MCP), 0 when there is none;
    ``db_code`` the code of the database (Postgres 23505, MySQL ER_DUP_ENTRY…); ``category`` what kind of failure of
    the database it is, the same for every dialect (unique, foreign_key, not_null, check, lock_timeout, deadlock,
    serialization, query_timeout), with ``entity`` and ``action`` (insert, update, delete, select) of the sentence that
    failed; ``suggestions`` the names of the query that don't exist with the closest ones; ``details`` what the gateway
    adds to some errors (the management port), as it sent them.
    """

    def __init__(
        self,
        code: ErrorCode,
        message: str,
        *,
        name: str = "",
        status: int = 0,
        db_code: str = "",
        category: str = "",
        entity: str = "",
        action: str = "",
        suggestions: Optional[list[Suggestion]] = None,
        details: Any = None,
        transport: str = "",
        operation: str = "",
    ) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.name = name
        self.status = status
        self.db_code = db_code
        self.category = category
        self.entity = entity
        self.action = action
        self.suggestions = suggestions or []
        self.details = details
        self.transport = transport
        self.operation = operation

    def __str__(self) -> str:
        text = self.code.value
        if self.name:
            text += f" ({self.name})"
        return f"{text}: {self.message}"

    def __repr__(self) -> str:
        return (
            f"GatewayError(code={self.code.value!r}, name={self.name!r}, status={self.status}, "
            f"message={self.message!r}, transport={self.transport!r}, operation={self.operation!r})"
        )


def is_code(error: BaseException, code: ErrorCode) -> bool:
    """Tells whether ``error`` is a GatewayError with that code."""
    return isinstance(error, GatewayError) and error.code == code


UNIQUE_CODES = {"23505", "ER_DUP_ENTRY", "1062", "ORA-00001", "2627", "2601", "11000"}
FOREIGN_KEY_CODES = {"23503", "ER_NO_REFERENCED_ROW_2", "ER_ROW_IS_REFERENCED_2", "1451", "1452", "ORA-02291", "ORA-02292", "547"}

_BY_STATUS = {
    400: ErrorCode.INVALID,
    415: ErrorCode.INVALID,
    422: ErrorCode.INVALID,
    428: ErrorCode.INVALID,
    # management: the file changed since it was read
    412: ErrorCode.CONFLICT,
    401: ErrorCode.UNAUTHORIZED,
    403: ErrorCode.FORBIDDEN,
    404: ErrorCode.NOT_FOUND,
    408: ErrorCode.TIMEOUT,
    504: ErrorCode.TIMEOUT,
    413: ErrorCode.TOO_LARGE,
    429: ErrorCode.RATE_LIMITED,
    503: ErrorCode.UNAVAILABLE,
    # a route the gateway doesn't serve yet
    501: ErrorCode.UNSUPPORTED,
}


def code_of(status: int, db_code: str = "") -> ErrorCode:
    """The code of an error from the status the gateway answers and, for a conflict, the code of the database."""
    if status == 409:
        if db_code and db_code in UNIQUE_CODES:
            return ErrorCode.UNIQUE
        if db_code and db_code in FOREIGN_KEY_CODES:
            return ErrorCode.FOREIGN_KEY
        return ErrorCode.CONFLICT
    return _BY_STATUS.get(status, ErrorCode.INTERNAL)


def _db_code(value: Any) -> str:
    if value is None:
        return ""
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, float) and value.is_integer():
        return str(int(value))
    return str(value)


def _suggestions(value: Any) -> list[Suggestion]:
    out: list[Suggestion] = []
    if isinstance(value, list):
        for item in value:
            if isinstance(item, dict):
                did = item.get("didYouMean")
                out.append(Suggestion(name=str(item.get("name", "")), did_you_mean=[str(d) for d in did] if isinstance(did, list) else []))
    return out


def _text(value: Any) -> str:
    return value if isinstance(value, str) else ""


def gateway_error(
    transport: str,
    status: int,
    *,
    name: Any = "",
    db_code: Any = None,
    message: str = "",
    suggestions: Any = None,
    fault: Optional[dict] = None,
    details: Any = None,
) -> GatewayError:
    """The GatewayError of an answer of the gateway, on any transport: ``fault`` is the object (body, error.data or
    structuredContent) with its category, entity and action."""
    fault = fault if isinstance(fault, dict) else {}
    code_text = _db_code(db_code)
    category = _text(fault.get("category"))
    code = code_of(status, code_text)
    # the category of the gateway says it; the codes of the database are the fallback
    if status == 409 and category == "unique":
        code = ErrorCode.UNIQUE
    elif status == 409 and category == "foreign_key":
        code = ErrorCode.FOREIGN_KEY
    return GatewayError(
        code,
        message,
        name=_text(name),
        status=status,
        db_code=code_text,
        category=category,
        entity=_text(fault.get("entity")),
        action=_text(fault.get("action")),
        suggestions=_suggestions(suggestions),
        details=details,
        transport=transport,
    )


def transport_error(transport: str, message: str, operation: str = "") -> GatewayError:
    return GatewayError(ErrorCode.TRANSPORT, message, transport=transport, operation=operation)


def timeout_error(transport: str, operation: str, timeout: float) -> GatewayError:
    return GatewayError(ErrorCode.TIMEOUT, f"{operation} took longer than {timeout:g}s", transport=transport, operation=operation)


# where an operation that a transport doesn't have can be found
WHERE = {
    "subscribeEntity": "use a ws(s):// connection (or the SSE of GET /subscribe)",
    "subscribeQuery": "use a ws(s):// connection (or the SSE of GET /subscribe)",
    "unsubscribe": "use a ws(s):// connection",
    "on": "use a ws(s):// connection",
    "schemas": "use an http(s):// or ws(s):// connection to the root of the gateway",
    "files": "use an http(s):// or ws(s):// connection",
    "fileUpload": "use an http(s):// or ws(s):// connection",
    "fileUrl": "use an http(s):// or ws(s):// connection",
    "stream": "reads in streaming need an http(s):// or ws(s):// connection",
}


def unsupported(transport: str, operation: str) -> GatewayError:
    where = WHERE.get(operation, "not on this transport")
    return GatewayError(
        ErrorCode.UNSUPPORTED,
        f"{operation} is not available on {transport}: {where}",
        transport=transport,
        operation=operation,
    )
