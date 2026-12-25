"""The repository of an entity: the methods of λORM's Repository, each one a query of λORM the gateway runs with the
permissions of the credential."""

from __future__ import annotations

from typing import TYPE_CHECKING, Any, Callable, Generic, Iterable, Optional, TypeVar

from .results import Factory, made

if TYPE_CHECKING:  # pragma: no cover
    from . import typed
    from .client import Client

T = TypeVar("T")


def count(result: Any) -> int:
    """A result of λORM that is a number of rows (a number, or a list of them)."""
    if isinstance(result, bool):
        return 0
    if isinstance(result, (int, float)):
        return int(result)
    if isinstance(result, list):
        return sum(count(item) for item in result)
    return 0


def _merge(data: Any, values: dict[str, Any]) -> Any:
    """The data of a typed query: the user's data with the values of the query (``_v1``, ``_v2``…)."""
    if not values:
        return data
    if data is None:
        return dict(values)
    if isinstance(data, dict):
        return {**data, **values}
    raise TypeError("a typed query with values takes its data as a dict")


class Repository(Generic[T]):
    """The repository of an entity on a connection to the gateway: insert, update, list, first… and query(), each one a
    query of λORM. ``factory`` makes a T of each row (a dataclass: ``lambda row: Country(**row)``); without it, the
    rows are dicts. An entity given to a write may be a dict or a dataclass.

    ::

        countries = Repository(client, "Countries")
        argentina = countries.query().filter("p => p.iso3 == iso3").include("p => p.states").first({"iso3": "ARG"})
    """

    def __init__(
        self,
        client: "Client",
        name: str,
        *,
        stage: str = "",
        view: str = "",
        factory: Optional[Callable[[dict[str, Any]], T]] = None,
    ) -> None:
        #: the name of the entity in the domain
        self.name = name
        self.client = client
        self.stage = stage
        self.view = view
        self.factory = factory

    def _options(self) -> Optional[dict[str, Any]]:
        if not self.stage and not self.view:
            return None
        options: dict[str, Any] = {}
        if self.stage:
            options["stage"] = self.stage
        if self.view:
            options["view"] = self.view
        return options

    def _rows(self, result: Any) -> list[T]:
        rows = result if isinstance(result, list) else []
        if self.factory is None:
            return rows
        return [self.factory(row) for row in rows]

    def execute(self, query: str, data: Any = None, *, factory: Optional[Factory] = None) -> Any:
        """Runs a query of the entity given after its name: ``.filter(p => p.id == id)``. ``factory`` makes a value of the program of each row (or of a result that is not a list)."""
        return made(self.client.execute(self.name + query, data, self._options()), factory)

    def query(self) -> "Query[T]":
        """A query of the entity built by its clauses: filter, include, having, map, sort, page."""
        return Query(self)

    def run(self, query: "typed.Query", data: Any = None, *, factory: Optional[Factory] = None) -> Any:
        """Runs a typed query (``lambdaorm_gateway.typed``) with its values merged into the data, and answers its
        result as it comes, or made by ``factory``::

            countries.run(query(Countries).filter(Countries.region == "Europe").map(select(Countries.name)))
        """
        text, values = query.build()
        return made(self.client.execute(text, _merge(data, values), self._options()), factory)

    def fetch(self, query: "typed.Query", data: Any = None) -> list[T]:
        """Runs a typed query and answers its rows (made by the factory of the repository, when it has one)."""
        return self._rows(self.run(query, data))

    def count(self, query: "typed.Query", data: Any = None) -> int:
        """Runs a typed write (``delete_all(Countries).filter(…)``) and answers the number of its rows."""
        return count(self.run(query, data))

    def insert(self, entity: Any, *include: str) -> Any:
        """Inserts an entity (with the relations of include, if given) and answers what λORM answers: its keys."""
        return self.query()._include(include)._action("insert()", entity)

    def bulk_insert(self, entities: Iterable[Any], *include: str) -> Any:
        """Inserts several entities (with the relations of include, if given)."""
        return self.query()._include(include)._action("bulkInsert()", list(entities))

    def update(self, entity: Any, *include: str) -> int:
        """Updates an entity by its key (with the relations of include): the number of rows."""
        return count(self.query()._include(include)._action("update()", entity))

    def merge(self, entity: Any, *include: str) -> int:
        """Updates or inserts an entity (with the relations of include): the number of rows."""
        return count(self.query()._include(include)._action("merge()", entity))

    def upsert(self, entity: Any, *include: str) -> int:
        """Inserts or updates an entity (with the relations of include): the number of rows."""
        return count(self.query()._include(include)._action("upsert()", entity))

    def delete(self, entity: Any, *include: str) -> int:
        """Deletes an entity by its key (with the relations of include): the number of rows."""
        return count(self.query()._include(include)._action("delete()", entity))

    def bulk_delete(self, entities: Iterable[Any], *include: str) -> int:
        """Deletes several entities by their keys (with the relations of include): the number of rows."""
        return count(self.query()._include(include)._action("bulkDelete()", list(entities)))

    def bulk_merge(self, entities: Iterable[Any], *include: str) -> Any:
        """Updates or inserts several entities."""
        return self.query()._include(include)._action("bulkMerge()", list(entities))

    def list(self, data: Any = None) -> list[T]:
        """Every entity (as query().list)."""
        return self.query().list(data)


class Query(Generic[T]):
    """A query of an entity, built by its clauses (in the order of λORM: filter, include, having, map, sort, page) as
    texts of λORM: ``p => p.iso3 == iso3``; the values go in its data, never in its text. It runs with an action:
    execute, list, first, delete_all, update_all… The clauses are kept, so a Query is not shared between threads."""

    def __init__(self, repository: Repository[T]) -> None:
        self._repository = repository
        self._clauses: list[str] = []

    def _clause(self, name: str, predicate: str) -> "Query[T]":
        self._clauses.append(f".{name}({predicate})")
        return self

    def _include(self, include: Iterable[str]) -> "Query[T]":
        for predicate in include:
            if predicate:
                self._clause("include", predicate)
        return self

    def filter(self, predicate: str) -> "Query[T]":
        """Keeps the rows of a predicate: ``p => p.region == region``."""
        return self._clause("filter", predicate)

    def include(self, predicate: str) -> "Query[T]":
        """Brings the relations: ``p => p.states``, ``p => [p.states, p.region]``, ``p => p.states.filter(s => …)``."""
        return self._clause("include", predicate)

    def having(self, predicate: str) -> "Query[T]":
        """Filters the groups of a map with aggregates."""
        return self._clause("having", predicate)

    def map(self, predicate: str) -> "Query[T]":
        """What each row answers: ``p => { name: p.name, count: count(1) }``."""
        return self._clause("map", predicate)

    def sort(self, predicate: str) -> "Query[T]":
        """Orders the rows: ``p => p.name``, ``p => [p.region, desc(p.name)]``."""
        return self._clause("sort", predicate)

    def page(self, page: int, records: int) -> "Query[T]":
        """A page of the rows: its number (from 1) and its size."""
        self._clauses.append(f".page({int(page)}, {int(records)})")
        return self

    def text(self) -> str:
        """The query of λORM the gateway runs: ``Countries.filter(p => p.iso3 == iso3).include(p => p.states)``."""
        return self._repository.name + "".join(self._clauses)

    def _action(self, action: str, data: Any) -> Any:
        query = self._repository.name + "." + action + "".join(self._clauses)
        return self._repository.client.execute(query, data, self._repository._options())

    def execute(self, data: Any = None, *, factory: Optional[Factory] = None) -> Any:
        """Runs the query and answers its result as it comes (a map answers other shapes than T), or made by
        ``factory``: ``.map("p => { country: p.country.name, states: count(p.id) }").execute(factory=Total.from_json)``."""
        return made(self._repository.client.execute(self.text(), data, self._repository._options()), factory)

    def list(self, data: Any = None) -> list[T]:
        """Runs the query and answers its rows (made by the factory of the repository, when it has one)."""
        return self._repository._rows(self.execute(data))

    def first(self, data: Any = None) -> Optional[T]:
        """The first row of the query, None when there is none."""
        rows = self._repository._rows(self._action("first()", data))
        return rows[0] if rows else None

    def delete_all(self, data: Any = None) -> int:
        """Deletes the rows of the query (its filter): the number of rows."""
        return count(self._action("deleteAll()", data))

    def update_all(self, set: str, data: Any = None) -> int:
        """Sets what ``set`` says in the rows of the query (its filter): ``p => { name: concat(p.name, '!') }``."""
        return count(self._action(f"updateAll({set})", data))

    def bulk_insert(self, entities: Iterable[Any]) -> Any:
        """Inserts several entities with the relations of the query's include."""
        return self._action("bulkInsert()", list(entities))

    def insert(self, entity: Any) -> Any:
        """Inserts an entity with the relations of the query's include."""
        return self._action("insert()", entity)
