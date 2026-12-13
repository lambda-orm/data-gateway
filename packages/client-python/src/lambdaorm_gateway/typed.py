"""Typed queries: the metamodel of each entity (``gateway build -l python`` writes it) and the expressions of λORM
with the operators of Python, like SQLAlchemy::

    from lambdaorm_gateway.typed import query, select, func, var

    q = (query(Products)
         .filter((Products.price > var("min")) & (Products.category.name == "Beverages"))
         .include(Products.category)
         .sort(Products.price.desc())
         .page(1, 20))
    # Products.filter(p => ((p.price > min) && (p.category.name == _v1))).include(p => p.category)...

The values a query meets go to its data as variables (``_v1``, ``_v2``…), never into its text. It only writes what
λORM has: its functions are the ones of ``func``.
"""

from __future__ import annotations

import re
from typing import Any, Callable, Dict, Iterable, List, Optional, Tuple, Union

__all__ = [
    "Entity", "Field", "Text", "Number", "Date", "Bool", "Value", "Relation", "Expr", "Order", "Include",
    "Select", "Query", "query", "select", "var", "func",
]

_NAME = re.compile(r"^[A-Za-z][A-Za-z0-9]*$")
_FIELD = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*$")


def _param(depth: int) -> str:
    names = ["p", "q", "r", "s", "t", "u", "v", "w"]
    return names[depth] if depth < len(names) else f"p{depth}"


# -- the tree ------------------------------------------------------------------------------------------------------

class _Node:
    def write(self, w: "_Writer", depth: int) -> None:
        raise NotImplementedError


class _FieldNode(_Node):
    def __init__(self, path: str):
        self.path = path

    def write(self, w, depth):
        w.out.append(f"{_param(depth)}.{self.path}")


class _ParamNode(_Node):
    def write(self, w, depth):
        w.out.append(_param(depth))


class _VarNode(_Node):
    def __init__(self, name: str):
        self.name = name

    def write(self, w, depth):
        w.out.append(self.name)


class _ConstNode(_Node):
    def __init__(self, value: Any):
        self.value = value

    def write(self, w, depth):
        w.out.append(w.bind(self.value))


class _LiteralNode(_Node):
    def __init__(self, text: str):
        self.text = text

    def write(self, w, depth):
        w.out.append(self.text)


class _OperatorNode(_Node):
    def __init__(self, op: str, args: List[_Node]):
        self.op, self.args = op, args

    def write(self, w, depth):
        if len(self.args) == 1:
            w.out.append(f"{self.op}(")
            self.args[0].write(w, depth)
            w.out.append(")")
            return
        w.out.append("(")
        for i, arg in enumerate(self.args):
            if i:
                w.out.append(f" {self.op} ")
            arg.write(w, depth)
        w.out.append(")")


class _CallNode(_Node):
    def __init__(self, name: str, args: List[_Node]):
        self.name, self.args = name, args

    def write(self, w, depth):
        w.out.append(f"{self.name}(")
        w.list(self.args, depth)
        w.out.append(")")


class _MethodNode(_Node):
    """``a.includes(b)``"""

    def __init__(self, target: _Node, name: str, args: List[_Node]):
        self.target, self.name, self.args = target, name, args

    def write(self, w, depth):
        self.target.write(w, depth)
        w.out.append(f".{self.name}(")
        w.list(self.args, depth)
        w.out.append(")")


class _ObjNode(_Node):
    def __init__(self, items: List[Tuple[str, _Node]]):
        self.items = items

    def write(self, w, depth):
        w.out.append("{")
        for i, (key, value) in enumerate(self.items):
            if i:
                w.out.append(", ")
            w.out.append(f"{key}: ")
            value.write(w, depth)
        w.out.append("}")


class _ListNode(_Node):
    def __init__(self, items: List[_Node]):
        self.items = items

    def write(self, w, depth):
        w.out.append("[")
        w.list(self.items, depth)
        w.out.append("]")


class _SubNode(_Node):
    """A relation with its own clauses: ``p.details.filter(q => …)``"""

    def __init__(self, path: str, clauses: List[Tuple[str, str, Any]]):
        self.path, self.clauses = path, clauses

    def write(self, w, depth):
        w.out.append(f"{_param(depth)}.{self.path}")
        w.clauses(self.clauses, depth + 1)


class _Writer:
    def __init__(self):
        self.out: List[str] = []
        self.values: Dict[str, Any] = {}

    def bind(self, value: Any) -> str:
        name = f"_v{len(self.values) + 1}"
        self.values[name] = value
        return name

    def list(self, nodes: List[_Node], depth: int) -> None:
        for i, node in enumerate(nodes):
            if i:
                self.out.append(", ")
            node.write(self, depth)

    def clauses(self, clauses, depth: int) -> None:
        for kind, name, body in clauses:
            self.out.append(f".{name}(")
            if kind == "arrow":
                self.out.append(f"{_param(depth)} => ")
                body.write(self, depth)
            else:
                self.list(body, depth)
            self.out.append(")")


def _node(value: Any) -> _Node:
    if isinstance(value, Expr):
        return value._node
    if isinstance(value, (Order, Include)):
        return value._node
    return _ConstNode(value)


# -- expressions ---------------------------------------------------------------------------------------------------

class Expr:
    """An expression of λORM: a property, a value, a function, an operation; with the operators of Python."""

    __slots__ = ("_node",)

    def __init__(self, node: _Node):
        self._node = node

    def _op(self, op: str, other: Any) -> "Expr":
        return Expr(_OperatorNode(op, [self._node, _node(other)]))

    def _rop(self, op: str, other: Any) -> "Expr":
        return Expr(_OperatorNode(op, [_node(other), self._node]))

    # comparisons
    def __eq__(self, other: Any) -> "Expr":  # type: ignore[override]
        return self.is_null() if other is None else self._op("==", other)

    def __ne__(self, other: Any) -> "Expr":  # type: ignore[override]
        return self.is_not_null() if other is None else self._op("!=", other)

    def __gt__(self, other: Any) -> "Expr":
        return self._op(">", other)

    def __ge__(self, other: Any) -> "Expr":
        return self._op(">=", other)

    def __lt__(self, other: Any) -> "Expr":
        return self._op("<", other)

    def __le__(self, other: Any) -> "Expr":
        return self._op("<=", other)

    __hash__ = object.__hash__

    def __bool__(self) -> bool:
        raise TypeError("an expression of λORM has no truth value: use & | ~ instead of and, or, not")

    # logic
    def __and__(self, other: Any) -> "Expr":
        return self._op("&&", other)

    def __or__(self, other: Any) -> "Expr":
        return self._op("||", other)

    def __invert__(self) -> "Expr":
        return Expr(_OperatorNode("!", [self._node]))

    # arithmetic
    def __add__(self, other):
        return self._op("+", other)

    def __radd__(self, other):
        return self._rop("+", other)

    def __sub__(self, other):
        return self._op("-", other)

    def __rsub__(self, other):
        return self._rop("-", other)

    def __mul__(self, other):
        return self._op("*", other)

    def __rmul__(self, other):
        return self._rop("*", other)

    def __truediv__(self, other):
        return self._op("/", other)

    def __rtruediv__(self, other):
        return self._rop("/", other)

    # functions of a value
    def is_null(self) -> "Expr":
        """``isNull(a)``"""
        return Expr(_CallNode("isNull", [self._node]))

    def is_not_null(self) -> "Expr":
        """``isNotNull(a)``"""
        return Expr(_CallNode("isNotNull", [self._node]))

    def in_(self, values: Union[Iterable[Any], "Expr"]) -> "Expr":
        """``in(a, [values])``, or ``in(a, list)`` with a ``var`` of the data"""
        if isinstance(values, Expr):
            return Expr(_CallNode("in", [self._node, values._node]))
        return Expr(_CallNode("in", [self._node, _ListNode([_node(v) for v in values])]))

    def between(self, low: Any, high: Any) -> "Expr":
        """``between(a, low, high)``"""
        return Expr(_CallNode("between", [self._node, _node(low), _node(high)]))

    def nvl(self, other: Any) -> "Expr":
        """``nvl(a, other)``"""
        return Expr(_CallNode("nvl", [self._node, _node(other)]))

    def like(self, pattern: Any) -> "Expr":
        """``like(a, pattern)``: % any text, _ one character"""
        return Expr(_CallNode("like", [self._node, _node(pattern)]))

    def starts_with(self, text: Any) -> "Expr":
        """``startsWith(a, text)``"""
        return Expr(_CallNode("startsWith", [self._node, _node(text)]))

    def ends_with(self, text: Any) -> "Expr":
        """``endsWith(a, text)``"""
        return Expr(_CallNode("endsWith", [self._node, _node(text)]))

    def includes(self, text: Any) -> "Expr":
        """``a.includes(text)``"""
        return Expr(_MethodNode(self._node, "includes", [_node(text)]))

    def upper(self) -> "Expr":
        """``upper(a)``"""
        return Expr(_CallNode("upper", [self._node]))

    def lower(self) -> "Expr":
        """``lower(a)``"""
        return Expr(_CallNode("lower", [self._node]))

    def asc(self) -> "Order":
        """``asc(a)``, for sort"""
        return Order(_CallNode("asc", [self._node]))

    def desc(self) -> "Order":
        """``desc(a)``, for sort"""
        return Order(_CallNode("desc", [self._node]))


class Order:
    """An order of ``sort``: ``Countries.name.desc()``."""

    __slots__ = ("_node",)

    def __init__(self, node: _Node):
        self._node = node


class Include:
    """What ``include`` brings: a relation, or a relation with its own clauses."""

    __slots__ = ("_node",)

    def __init__(self, node: _Node):
        self._node = node


def var(name: str) -> Expr:
    """A variable of the data the query runs with: ``Countries.region == var("region")``."""
    if not _NAME.match(name):
        raise ValueError(f"a variable is a name: {name}")
    return Expr(_VarNode(name))


class _Functions:
    """The functions of λORM: ``func.count(Products.id)``, ``func.year(Orders.order_date)``…"""

    _NAMES = {
        # aggregates
        "count": "count", "sum": "sum", "avg": "avg", "max": "max", "min": "min",
        # dates
        "year": "year", "month": "month", "day": "day", "weekday": "weekday", "hour": "hour", "today": "today",
        "now": "now", "add_day": "addDay", "add_month": "addMonth", "add_year": "addYear", "day_diff": "dayDiff",
        "date_to_string": "dateToString",
        # strings
        "upper": "upper", "lower": "lower", "concat": "concat", "substr": "substr", "trim": "trim",
        "replace": "replace", "lpad": "lpad", "rpad": "rpad", "str_count": "strCount",
        # numbers
        "round": "round", "abs": "abs", "ceil": "ceil", "floor": "floor", "trunc": "trunc", "to_number": "toNumber",
        # nulls
        "nvl": "nvl", "is_null": "isNull", "is_not_null": "isNotNull",
        # json, vectors and places
        "json_has": "jsonHas", "json_set": "jsonSet", "cosine_distance": "cosineDistance",
        "l2_distance": "l2Distance", "inner_product": "innerProduct", "point": "point", "distance": "distance",
        "within": "within", "inside": "inside",
    }

    def __getattr__(self, name: str) -> Callable[..., Expr]:
        function = self._NAMES.get(name)
        if function is None:
            raise AttributeError(f"λORM has no function {name}")

        def call(*args: Any) -> Expr:
            return Expr(_CallNode(function, [_node(a) for a in args]))

        call.__name__ = name
        return call

    def __dir__(self):
        return list(self._NAMES)


func = _Functions()


# -- the metamodel -------------------------------------------------------------------------------------------------

class Field(Expr):
    """A property of an entity, a class attribute of its metamodel: ``iso3 = Text("iso3")``."""

    __slots__ = ("name",)

    def __init__(self, name: str):
        super().__init__(_FieldNode(name))
        self.name = name

    def _at(self, prefix: str) -> "Field":
        field = type(self)(f"{prefix}.{self.name}")
        return field


class Text(Field):
    """A property of type string."""


class Number(Field):
    """A property of type integer or decimal."""


class Date(Field):
    """A property of type date or dateTime."""


class Bool(Field):
    """A property of type boolean: a condition."""


class Value(Field):
    """A property of a type with no operations of its own (json, vectors, points)."""


_REGISTRY: Dict[str, type] = {}


class Entity:
    """The metamodel of an entity: its name (``__entity__``), its properties (``Field``) and relations
    (``Relation``) as class attributes. ``gateway build -l python`` writes it::

        class Countries(Entity):
            __entity__ = "Countries"
            iso3 = Text("iso3")
            name = Text("name")
            states = Relation("states", "States")
    """

    __entity__: str = ""

    def __init_subclass__(cls, **kwargs):
        super().__init_subclass__(**kwargs)
        _REGISTRY[cls.__name__] = cls
        if not cls.__entity__:
            cls.__entity__ = cls.__name__


class Relation:
    """A relation of an entity with another (a class, its name, or a function that answers it): its fields are
    reached through it (``Products.category.name`` is ``p.category.name``), and with clauses it is an include of its
    own (``Orders.details.filter(OrderDetails.quantity >= 10)``)."""

    def __init__(self, name: str, target: Union[str, type, Callable[[], type]], path: Optional[str] = None,
                 clauses: Optional[list] = None):
        self._name = name
        self._target = target
        self._path = path or name
        self._clauses = clauses or []

    def _entity(self) -> type:
        target = self._target
        if isinstance(target, str):
            if target not in _REGISTRY:
                raise LookupError(f"the metamodel {target} is not defined")
            return _REGISTRY[target]
        if isinstance(target, type):
            return target
        return target()

    def __getattr__(self, name: str) -> Any:
        if name.startswith("_"):
            raise AttributeError(name)
        member = getattr(self._entity(), name)
        if isinstance(member, Field):
            return member._at(self._path)
        if isinstance(member, Relation):
            return Relation(member._name, member._target, f"{self._path}.{member._path}")
        raise AttributeError(name)

    def _with(self, kind: str, name: str, body: Any) -> "Relation":
        return Relation(self._name, self._target, self._path, self._clauses + [(kind, name, body)])

    def filter(self, condition: Expr) -> "Relation":
        """The rows it brings that meet a condition"""
        return self._with("arrow", "filter", condition._node)

    def map(self, fields: "Select") -> "Relation":
        """What each row it brings answers"""
        return self._with("arrow", "map", fields._node())

    def sort(self, *orders: Union[Order, Expr]) -> "Relation":
        """The rows it brings, in an order"""
        return self._with("arrow", "sort", _many([_node(o) for o in orders]))

    def include(self, *relations: Union["Relation", Include]) -> "Relation":
        """The rows it brings with their relations"""
        return self._with("arrow", "include", _many([_include(r) for r in relations]))

    def _include_node(self) -> _Node:
        if self._clauses:
            return _SubNode(self._path, self._clauses)
        return _FieldNode(self._path)


def _include(value: Union[Relation, Include]) -> _Node:
    if isinstance(value, Relation):
        return value._include_node()
    return value._node


def _many(nodes: List[_Node]) -> _Node:
    return nodes[0] if len(nodes) == 1 else _ListNode(nodes)


class Select:
    """The fields of a ``map``, a ``distinct`` or the values of an ``update``: ``select(Countries.iso3,
    total=func.count(Countries.iso3))``."""

    def __init__(self, items: List[Tuple[str, _Node]]):
        self._items = items

    def _node(self) -> _Node:
        return _ObjNode(self._items)


def select(*fields: Field, **named: Any) -> Select:
    """Fields by their names (the last part of their path) and expressions with a name"""
    items: List[Tuple[str, _Node]] = []
    for field in fields:
        if not isinstance(field, Field):
            raise TypeError("a field without a name: give it one, select(name=expression)")
        items.append((field.name.rsplit(".", 1)[-1], field._node))
    for name, value in named.items():
        if not _FIELD.match(name):
            raise ValueError(f"a field is a name: {name}")
        items.append((name, _node(value)))
    return Select(items)


class Query:
    """A query of an entity, clause by clause; ``build()`` gives its text and its values."""

    def __init__(self, root: str, clauses: Optional[list] = None):
        self._root = root
        self._clauses = clauses or []

    def _arrow(self, name: str, body: _Node) -> "Query":
        return Query(self._root, self._clauses + [("arrow", name, body)])

    def _child(self, name: str, args: List[_Node]) -> "Query":
        return Query(self._root, self._clauses + [("child", name, args)])

    def filter(self, condition: Expr) -> "Query":
        """``.filter(p => …)``"""
        return self._arrow("filter", condition._node)

    def having(self, condition: Expr) -> "Query":
        """``.having(p => …)``"""
        return self._arrow("having", condition._node)

    def map(self, fields: Union[Select, Expr]) -> "Query":
        """``.map(p => {…})`` or ``.map(p => <expression>)``"""
        return self._arrow("map", fields._node() if isinstance(fields, Select) else fields._node)

    def distinct(self, fields: Select) -> "Query":
        """``.distinct(p => {…})``"""
        return self._arrow("distinct", fields._node())

    def include(self, *relations: Union[Relation, Include]) -> "Query":
        """``.include(p => …)``: one or several relations"""
        return self._arrow("include", _many([_include(r) for r in relations]))

    def sort(self, *orders: Union[Order, Expr]) -> "Query":
        """``.sort(p => …)``: one or several orders"""
        return self._arrow("sort", _many([_node(o) for o in orders]))

    def page(self, page: int, records: int) -> "Query":
        """``.page(page, records)``"""
        return self._child("page", [_LiteralNode(str(int(page))), _LiteralNode(str(int(records)))])

    def first(self) -> "Query":
        """``.first(p => p)``"""
        return self._arrow("first", _ParamNode())

    def last(self) -> "Query":
        """``.last(p => p)``"""
        return self._arrow("last", _ParamNode())

    def build(self) -> Tuple[str, Dict[str, Any]]:
        """Its text of λORM and the values it met, by the names of their variables"""
        writer = _Writer()
        writer.out.append(self._root)
        writer.clauses(self._clauses, 0)
        return "".join(writer.out), writer.values

    @property
    def text(self) -> str:
        """Its text of λORM"""
        return self.build()[0]

    def __str__(self) -> str:
        return self.text


def query(entity: type) -> Query:
    """A query of an entity of the metamodel: ``query(Countries).filter(Countries.name == "Spain")``"""
    return Query(entity.__entity__)


def insert(entity: type) -> Query:
    """``Countries.insert()``: the entity of the data"""
    return Query(entity.__entity__)._child("insert", [])


def bulk_insert(entity: type) -> Query:
    """``Countries.bulkInsert()``: the list of the data"""
    return Query(entity.__entity__)._child("bulkInsert", [])


def update(entity: type, values: Optional[Select] = None) -> Query:
    """``Countries.update()`` (the entity of the data, by its key) or ``Countries.update({…})`` with a filter"""
    return Query(entity.__entity__)._child("update", [values._node()] if values else [])


def update_all(entity: type, values: Select) -> Query:
    """``Countries.updateAll({…})``: every row (or the rows of its filter)"""
    return Query(entity.__entity__)._child("updateAll", [values._node()])


def delete(entity: type) -> Query:
    """``Countries.delete()``: the entity of the data, by its key; with a filter, the rows that meet it"""
    return Query(entity.__entity__)._child("delete", [])


def delete_all(entity: type) -> Query:
    """``Countries.deleteAll()``: every row (or the rows of its filter)"""
    return Query(entity.__entity__)._child("deleteAll", [])


__all__ += ["insert", "bulk_insert", "update", "update_all", "delete", "delete_all"]
