"""The interactive transactions of the gateway (≥ 9.6, with transactions.enabled and the action transaction)."""

from __future__ import annotations

import threading
from typing import TYPE_CHECKING, Any, Optional

from .errors import ErrorCode, GatewayError
from .options import Options, options_json
from .results import Factory, made

if TYPE_CHECKING:  # pragma: no cover
    from .client import Client


class Transaction:
    """An interactive transaction: its executes and scripts see what it wrote, until commit or rollback. It holds a
    connection of the source in the gateway: end it. As a context manager it commits when its block ends well and
    rolls back when it raises::

        with client.begin() as tx:
            tx.execute("Categories.insert()", {"name": "Drinks"})
    """

    def __init__(self, client: "Client", id: str, stage: str = "", view: str = "", expires_at: str = "") -> None:
        self.client = client
        self.id = id
        self.stage = stage
        self.view = view
        self.expires_at = expires_at
        self._ended = False
        self._lock = threading.Lock()

    @property
    def ended(self) -> bool:
        """Whether it was committed or rolled back."""
        return self._ended

    def _check(self) -> None:
        if self._ended:
            raise GatewayError(ErrorCode.INVALID, f"the transaction {self.id} already ended", transport=self.client.transport.value)

    def execute(self, query: str, data: Any = None, options: Options = None, *, factory: Optional[Factory] = None) -> Any:
        """Runs a query in the transaction. ``factory`` makes a value of the program of each row (or of a result that is not a list)."""
        self._check()
        a = {"query": query, "data": data, "options": options_json(options), "transaction": self.id}
        return made(self.client._call("execute", a), factory)

    def execute_script(self, script: str, data: Any = None, options: Options = None, *, factory: Optional[Factory] = None) -> Any:
        """Runs a script in the transaction (the gateway needs scripts.enabled). ``factory`` makes a value of the program of each row (or of a result that is not a list)."""
        self._check()
        a = {"script": script, "data": data, "options": options_json(options), "transaction": self.id}
        return made(self.client._call("executeScript", a), factory)

    def commit(self) -> None:
        """Makes what it wrote durable, and ends it."""
        with self._lock:
            self._check()
            self._ended = True
        self.client._call("transactionCommit", {"id": self.id})

    def rollback(self) -> None:
        """Undoes what it wrote, and ends it (nothing when it already ended)."""
        with self._lock:
            if self._ended:
                return
            self._ended = True
        self.client._call("transactionRollback", {"id": self.id})

    def __enter__(self) -> "Transaction":
        return self

    def __exit__(self, kind: Optional[type], error: Optional[BaseException], traceback: Any) -> None:
        if kind is not None:
            try:
                self.rollback()
            except Exception:  # noqa: BLE001 - the error of the block is the one raised
                pass
            return
        if not self._ended:
            self.commit()

    def __repr__(self) -> str:
        return f"Transaction(id={self.id!r}, stage={self.stage!r}, view={self.view!r}, ended={self._ended})"
