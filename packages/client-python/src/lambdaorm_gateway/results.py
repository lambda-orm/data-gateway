"""The results of the queries made into types of the program by a factory."""

from __future__ import annotations

from typing import Any, Callable, Optional

#: makes a value of the program of a row (or of a result that is not a list): ``lambda row: Country(**row)``,
#: ``Country.from_json``
Factory = Callable[[Any], Any]


def made(result: Any, factory: Optional[Factory]) -> Any:
    """A result made by a factory: each row of a list, or the result itself when it is not a list (None stays None).
    Without a factory, the result as it comes."""
    if factory is None or result is None:
        return result
    if isinstance(result, list):
        return [factory(row) for row in result]
    return factory(result)
