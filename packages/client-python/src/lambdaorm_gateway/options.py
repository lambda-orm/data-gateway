"""The options of a query, of a script and of a file to upload."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Optional, Union


@dataclass
class QueryOptions:
    """The options of a query (QueryOptions of λORM). The stage of the connection (``stage=``, ``?stage=``) fills
    ``stage`` when it is empty. A dict with the names of the gateway (``{"stage": …, "batchSize": …}``) works too."""

    stage: str = ""
    view: str = ""
    chunk_size: int = 0
    try_all_can: bool = False
    context: Optional[dict[str, Any]] = None
    #: a query across sources: the rows it can bring to sort or group in memory
    max_rows: int = 0
    #: a read keeps the properties whose value is null (λORM ≥ 5 leaves them out, includes too)
    include_null: bool = False
    #: a read keeps the properties whose value is "" or [] (an include without rows)
    include_empty: bool = False
    #: only for stream: the rows of each batch (1 to 10 000; the gateway's default when 0)
    batch_size: int = 0

    def to_json(self) -> dict[str, Any]:
        out: dict[str, Any] = {}
        pairs = (
            ("stage", self.stage),
            ("view", self.view),
            ("chunkSize", self.chunk_size),
            ("tryAllCan", self.try_all_can),
            ("context", self.context),
            ("maxRows", self.max_rows),
            ("includeNull", self.include_null),
            ("includeEmpty", self.include_empty),
            ("batchSize", self.batch_size),
        )
        for key, value in pairs:
            if value:
                out[key] = value
        return out


@dataclass
class ScriptOptions(QueryOptions):
    """The options of a script: those of a query, and its limits."""

    #: in milliseconds: past it the loops of the script stop and its transaction rolls back
    timeout: int = 0
    #: of all the loops of the script together
    max_iterations: int = 0

    def to_json(self) -> dict[str, Any]:
        out = super().to_json()
        if self.timeout:
            out["timeout"] = self.timeout
        if self.max_iterations:
            out["maxIterations"] = self.max_iterations
        return out


Options = Union[QueryOptions, dict, None]


def options_json(options: Options) -> Optional[dict[str, Any]]:
    """Options as the object the gateway takes; None for none."""
    if options is None:
        return None
    if isinstance(options, QueryOptions):
        return options.to_json()
    if isinstance(options, dict):
        return dict(options)
    raise TypeError("options is a QueryOptions, a ScriptOptions or a dict")


def with_stage(options: Options, stage: str) -> Optional[dict[str, Any]]:
    """The options with the stage of the connection when they don't say one."""
    out = options_json(options)
    if not stage or (out is not None and out.get("stage")):
        return out
    out = dict(out or {})
    out["stage"] = stage
    return out


@dataclass
class FileUploadRequest:
    """What to upload: its name (for the extension of its key), its type (MIME) and its size in bytes."""

    size: int
    name: str = ""
    type: str = ""


@dataclass
class TransactionOptions:
    """The stage and the view of an interactive transaction (empty: those of the connection)."""

    stage: str = ""
    view: str = ""


@dataclass
class SubscribeTarget:
    """What a subscription follows: an entity, a query (with its data) or a named query (name, data)."""

    entity: str = ""
    query: str = ""
    name: str = ""
    data: Any = None


@dataclass
class Event:
    """A notification of a subscription: ``type`` is data.changed, query.changed or subscription.failed; ``params``
    all of it (the action, keys and count of a write of the entity; the result of the query again)."""

    type: str
    subscription: str
    params: dict[str, Any] = field(default_factory=dict)
