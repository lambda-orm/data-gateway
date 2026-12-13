"""The JSON-RPC 2.0 API of the gateway over WebSocket, with its notifications."""

from __future__ import annotations

from typing import Any, Callable

from .connection import Target, Transport
from .errors import GatewayError, timeout_error, transport_error, unsupported
from .operations import RPC, Args
from .rest import TransportBase
from .rpcsocket import RpcSocket, rpc_failure


def open_socket(target: Target, socket: RpcSocket) -> None:
    """Opens the socket of a transport with the headers of the moment, within the timeout of the connection."""
    headers = target.headers_of()
    try:
        socket.open(headers, target.timeout)
    except GatewayError as error:
        error.transport = target.transport.value
        raise
    except TimeoutError as error:
        raise timeout_error(target.transport.value, "connect", target.timeout) from error
    except Exception as error:  # noqa: BLE001
        raise transport_error(
            target.transport.value, f"can't connect to {socket.url} (refused, or the credential was rejected): {error}", "connect"
        ) from error


class WebSocketTransport(TransportBase):
    def __init__(self, target: Target) -> None:
        self.target = target
        self.socket = RpcSocket(target.url, target.traceparent_of)

    @property
    def notifies(self) -> bool:
        return True

    @property
    def streams(self) -> bool:
        return True

    def open(self) -> None:
        open_socket(self.target, self.socket)

    def close(self) -> None:
        self.socket.close()

    def call(self, operation: str, a: Args) -> Any:
        route = RPC.get(operation)
        if route is None:
            raise unsupported(Transport.WEBSOCKET.value, operation)
        to = route(a)
        try:
            message = self.socket.request(to.method, to.params, self.target.timeout)
        except TimeoutError:
            raise timeout_error(Transport.WEBSOCKET.value, operation, self.target.timeout) from None
        if message.get("error") is not None:
            raise rpc_failure(Transport.WEBSOCKET.value, message)
        return message.get("result")

    def on(self, method: str, listener: Callable[[Any], None]) -> Callable[[], None]:
        return self.socket.on(method, listener)
