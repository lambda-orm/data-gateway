"""The Python client of the λORM Data Gateway: one API, five transports.

The scheme of the connection string chooses REST (http://, https://), JSON-RPC over WebSocket (ws://, wss://), MCP
Streamable HTTP (mcp+http://), MCP HTTP+SSE (mcp+sse://) or MCP over WebSocket (mcp+ws://); the same query gives the
same result, and the same error the same code, whichever you use.

::

    import os
    from lambdaorm_gateway import connect

    with connect("http://localhost:8080/northwind", api_key=os.environ["GATEWAY_KEY"]) as gw:
        products = gw.execute(
            "Products.filter(p => p.price > minPrice).map(p => ({ name: p.name, price: p.price })).sort(p => desc(p.price)).page(1, 3)",
            {"minPrice": 50},
        )

Every operation that fails raises GatewayError; branch on its code (``error.code is ErrorCode.UNIQUE``).
"""

__version__ = "0.5.0"

from .client import (  # noqa: E402
    EVENT_DATA_CHANGED,
    EVENT_QUERY_CHANGED,
    EVENT_QUEUE_COMPLETED,
    EVENT_QUEUE_FAILED,
    EVENT_SCHEMA_STATUS_CHANGED,
    EVENT_SUBSCRIPTION_FAILED,
    Client,
    FileOperations,
    GeneralOperations,
    SchemaOperations,
    StageOperations,
    Subscription,
    connect,
    is_approval_pending,
)
from .connection import DEFAULT_TIMEOUT, Transport, active_traceparent  # noqa: E402
from .errors import ErrorCode, GatewayError, Suggestion, code_of, is_code  # noqa: E402
from .operations import TRANSACTION_HEADER  # noqa: E402
from .options import (  # noqa: E402
    Event,
    FileUploadRequest,
    QueryOptions,
    ScriptOptions,
    SubscribeTarget,
    TransactionOptions,
)
from .repository import Query, Repository  # noqa: E402
from .results import Factory  # noqa: E402
from .stream import Stream  # noqa: E402
from .transaction import Transaction  # noqa: E402

__all__ = [
    "active_traceparent",
    "Factory",
    "__version__",
    "connect",
    "Client",
    "SchemaOperations",
    "StageOperations",
    "GeneralOperations",
    "FileOperations",
    "Subscription",
    "is_approval_pending",
    "Transport",
    "DEFAULT_TIMEOUT",
    "ErrorCode",
    "GatewayError",
    "Suggestion",
    "code_of",
    "is_code",
    "TRANSACTION_HEADER",
    "QueryOptions",
    "ScriptOptions",
    "TransactionOptions",
    "FileUploadRequest",
    "SubscribeTarget",
    "Event",
    "Repository",
    "Query",
    "Stream",
    "Transaction",
    "EVENT_QUEUE_COMPLETED",
    "EVENT_QUEUE_FAILED",
    "EVENT_SCHEMA_STATUS_CHANGED",
    "EVENT_DATA_CHANGED",
    "EVENT_QUERY_CHANGED",
    "EVENT_SUBSCRIPTION_FAILED",
]
