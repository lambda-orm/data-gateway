"""The REST API: each operation a request under the route of the schema."""

from __future__ import annotations

from typing import Any, Callable

from . import _http
from .connection import Target, Transport
from .errors import GatewayError, gateway_error, transport_error, unsupported
from .operations import REST, TRANSACTION_HEADER, Args


class TransportBase:
    """A transport: an operation of the common API in, its result as JSON (or a GatewayError) out."""

    target: Target

    @property
    def name(self) -> Transport:
        return self.target.transport

    def open(self) -> None:  # pragma: no cover - the transports with a connection override it
        return None

    def close(self) -> None:  # pragma: no cover
        return None

    def call(self, operation: str, a: Args) -> Any:  # pragma: no cover
        raise NotImplementedError

    # a transport with the notifications of the gateway (only the WebSocket one) overrides it
    def on(self, method: str, listener: Callable[[Any], None]) -> Callable[[], None]:
        raise unsupported(self.name.value, "on")

    @property
    def notifies(self) -> bool:
        return False

    @property
    def streams(self) -> bool:
        return False


def error_of_body(transport: str, status: int, text: bytes) -> GatewayError:
    """The GatewayError of an answer of REST that is not 2xx: its body { error, code, message, suggestions, category,
    entity, action }."""
    payload = _http.try_loads(text) if text else None
    if not isinstance(payload, dict):
        payload = {}
    message = payload.get("message") if isinstance(payload.get("message"), str) else ""
    if not message:
        message = text.decode("utf-8", "replace").strip() if text else ""
    if not message:
        message = _http.STATUS_TEXT.get(status, f"status {status}")
    return gateway_error(
        transport,
        status,
        name=payload.get("error", ""),
        db_code=payload.get("code"),
        message=message,
        suggestions=payload.get("suggestions"),
        fault=payload,
    )


class RestTransport(TransportBase):
    def __init__(self, target: Target) -> None:
        self.target = target

    @property
    def streams(self) -> bool:
        return True

    def open(self) -> None:
        return None

    def close(self) -> None:
        return None

    def call(self, operation: str, a: Args) -> Any:
        route = REST.get(operation)
        if route is None:
            raise unsupported(Transport.HTTP.value, operation)
        to = route(a)
        body = None
        if to.body is not None:
            try:
                body = _http.dumps(to.body).encode()
            except (TypeError, ValueError) as error:
                raise _http.invalid_arguments(Transport.HTTP.value, operation, error) from error
        url = self.target.url + to.path
        headers = self.target.headers_of()
        if body is not None:
            headers["Content-Type"] = "application/json"
        transaction = a.get("transaction")
        if isinstance(transaction, str) and transaction:
            headers[TRANSACTION_HEADER] = transaction
        headers["Accept"] = "application/json"
        response = _http.request(
            to.method, url, headers, body, self.target.timeout, transport=Transport.HTTP.value, operation=operation
        )
        if response.status == 204:
            return None
        text = response.body
        if 200 <= response.status < 300:
            trimmed = text.strip()
            if not trimmed:
                return None
            # typings: the declarations of TypeScript, a text; as a string, like the other transports
            if response.header("Content-Type").startswith("text/plain"):
                return text.decode("utf-8", "replace")
            try:
                return _http.loads(trimmed)
            except ValueError:
                raise transport_error(Transport.HTTP.value, f"{to.method} {to.path} answered something that is not JSON") from None
        raise error_of_body(Transport.HTTP.value, response.status, text)
