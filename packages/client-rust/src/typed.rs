//! The typed queries: the expression builder of λORM in Rust (`lambdaorm::builder`), the same API, for the queries
//! the gateway runs. The metamodel of each entity (`gateway build -l rust` writes it in `model.rs`) has its
//! properties and relations as constants: a comparison between different types, or a field of another entity in a
//! filter, doesn't compile.
//!
//! ```
//! use lambdaorm_gateway::typed::{select, var, Entity, Field, Relation};
//!
//! pub struct Countries;
//! impl Entity for Countries {
//!     const NAME: &'static str = "Countries";
//! }
//! impl Countries {
//!     pub const ISO3: Field<Countries, String> = Field::new("iso3");
//!     pub const NAME: Field<Countries, String> = Field::new("name");
//!     pub const REGION: Field<Countries, String> = Field::new("region");
//! }
//!
//! let query = Countries::filter(Countries::REGION.eq(var("region")) & Countries::NAME.starts_with("A"))
//!     .sort([Countries::NAME.desc()])
//!     .map(select().field(Countries::ISO3).field(Countries::NAME))
//!     .page(1, 10)
//!     .build();
//! assert_eq!(
//!     query.text(),
//!     "Countries.filter(p => ((p.region == region) && startsWith(p.name, _v1))).sort(p => desc(p.name))\
//!      .map(p => {iso3: p.iso3, name: p.name}).page(1, 10)"
//! );
//! assert_eq!(query.values()["_v1"], "A");
//! ```
//!
//! The one difference with `lambdaorm::builder`: the values a query meets go to its data as variables (`_v1`,
//! `_v2`…), never into its text; `var("region")` is a variable of the data given when it runs.

use std::marker::PhantomData;
use std::sync::Arc;

use serde_json::{Map, Value};

/// The tree of an expression: the fields are relative to the variable of their lambda (`p`, `q`, …), named by depth
#[derive(Clone, Debug)]
enum Node {
    /// `p.<path>`
    Field(Arc<str>),
    /// the variable of the lambda (`p => p`)
    Param,
    /// a variable of the data
    Var(Arc<str>),
    /// a value, a variable of the data when it is written
    Const(Value),
    /// a number of the text (the arguments of page)
    Literal(i64),
    Operator(&'static str, Vec<Node>),
    Call(&'static str, Vec<Node>),
    Obj(Vec<(Arc<str>, Node)>),
    List(Vec<Node>),
    /// a relation with its own clauses: `p.details.filter(q => …).map(q => …)`
    Sub(Arc<str>, Vec<Clause>),
}

#[derive(Clone, Debug)]
enum Clause {
    /// `.name(p => body)`
    Arrow(&'static str, Node),
    /// `.name(args)`
    Child(&'static str, Vec<Node>),
}

fn param(depth: usize) -> String {
    const NAMES: [&str; 8] = ["p", "q", "r", "s", "t", "u", "v", "w"];
    NAMES.get(depth).map_or_else(|| format!("p{depth}"), |p| (*p).to_owned())
}

/// Writes the text of a query, with explicit parentheses, and keeps its values as variables of the data
#[derive(Default)]
struct Writer {
    out: String,
    values: Map<String, Value>,
}

impl Writer {
    fn node(&mut self, node: &Node, depth: usize) {
        match node {
            Node::Field(path) => {
                self.out.push_str(&param(depth));
                self.out.push('.');
                self.out.push_str(path);
            }
            Node::Param => self.out.push_str(&param(depth)),
            Node::Var(name) => self.out.push_str(name),
            Node::Const(value) => {
                let name = format!("_v{}", self.values.len() + 1);
                self.values.insert(name.clone(), value.clone());
                self.out.push_str(&name);
            }
            Node::Literal(n) => self.out.push_str(&n.to_string()),
            Node::Operator(op, args) => {
                if let [single] = args.as_slice() {
                    self.out.push_str(op);
                    self.out.push('(');
                    self.node(single, depth);
                    self.out.push(')');
                } else {
                    self.out.push('(');
                    for (i, arg) in args.iter().enumerate() {
                        if i > 0 {
                            self.out.push(' ');
                            self.out.push_str(op);
                            self.out.push(' ');
                        }
                        self.node(arg, depth);
                    }
                    self.out.push(')');
                }
            }
            Node::Call(name, args) => {
                self.out.push_str(name);
                self.out.push('(');
                self.list(args, depth);
                self.out.push(')');
            }
            Node::Obj(items) => {
                self.out.push('{');
                for (i, (key, value)) in items.iter().enumerate() {
                    if i > 0 {
                        self.out.push_str(", ");
                    }
                    self.out.push_str(key);
                    self.out.push_str(": ");
                    self.node(value, depth);
                }
                self.out.push('}');
            }
            Node::List(items) => {
                self.out.push('[');
                self.list(items, depth);
                self.out.push(']');
            }
            Node::Sub(path, clauses) => {
                self.out.push_str(&param(depth));
                self.out.push('.');
                self.out.push_str(path);
                self.clauses(clauses, depth + 1);
            }
        }
    }

    fn list(&mut self, nodes: &[Node], depth: usize) {
        for (i, node) in nodes.iter().enumerate() {
            if i > 0 {
                self.out.push_str(", ");
            }
            self.node(node, depth);
        }
    }

    fn clauses(&mut self, clauses: &[Clause], depth: usize) {
        for clause in clauses {
            self.out.push('.');
            match clause {
                Clause::Arrow(name, body) => {
                    self.out.push_str(name);
                    self.out.push('(');
                    self.out.push_str(&param(depth));
                    self.out.push_str(" => ");
                    self.node(body, depth);
                    self.out.push(')');
                }
                Clause::Child(name, args) => {
                    self.out.push_str(name);
                    self.out.push('(');
                    self.list(args, depth);
                    self.out.push(')');
                }
            }
        }
    }
}

// -- types ---------------------------------------------------------------------------------------------------------

/// An entity of the metamodel (`gateway build -l rust` writes it): its name and the start of its queries
pub trait Entity: Sized {
    /// The name of the entity in the domain
    const NAME: &'static str;

    /// A query without clauses: `Countries`
    fn query() -> Query<Self> {
        Query::entity(Self::NAME)
    }

    /// `Countries.filter(p => …)`
    fn filter(condition: Expr<bool>) -> Query<Self> {
        Self::query().filter(condition)
    }

    /// `Countries.map(p => {…})`
    fn map(select: Select) -> Query<Self> {
        Self::query().map(select)
    }

    /// `Countries.map(p => <expression>)`
    fn map_one<T>(value: impl IntoExpr<T>) -> Query<Self> {
        Self::query().map_one(value)
    }

    /// `Countries.include(p => …)`
    fn include(includes: impl IntoIterator<Item = Include>) -> Query<Self> {
        Self::query().include(includes)
    }

    /// `Countries.sort(p => …)`
    fn sort(orders: impl IntoIterator<Item = Order>) -> Query<Self> {
        Self::query().sort(orders)
    }

    /// `Countries.first(p => p)`
    fn first() -> Query<Self> {
        Self::query().first()
    }

    /// `Countries.last(p => p)`
    fn last() -> Query<Self> {
        Self::query().last()
    }

    /// `Countries.distinct(p => {…})`
    fn distinct(select: Select) -> Query<Self> {
        Self::query().distinct(select)
    }

    /// `Countries.insert()`: the entity of the data
    fn insert() -> Query<Self> {
        Self::query().child("insert", Vec::new())
    }

    /// `Countries.bulkInsert()`: the list of the data
    fn bulk_insert() -> Query<Self> {
        Self::query().child("bulkInsert", Vec::new())
    }

    /// `Countries.update()`: the entity of the data, by its key
    fn update() -> Query<Self> {
        Self::query().child("update", Vec::new())
    }

    /// `Countries.update({…})`: the values of `assign`; with `filter`, the rows that meet it
    fn update_set(assign: Select) -> Query<Self> {
        Self::query().child("update", vec![assign.node()])
    }

    /// `Countries.updateAll({…})`: every row
    fn update_all(assign: Select) -> Query<Self> {
        Self::query().child("updateAll", vec![assign.node()])
    }

    /// `Countries.upsert()`
    fn upsert() -> Query<Self> {
        Self::query().child("upsert", Vec::new())
    }

    /// `Countries.merge()`
    fn merge() -> Query<Self> {
        Self::query().child("merge", Vec::new())
    }

    /// `Countries.bulkMerge()`
    fn bulk_merge() -> Query<Self> {
        Self::query().child("bulkMerge", Vec::new())
    }

    /// `Countries.delete()`: the entity of the data, by its key; with `filter`, the rows that meet it
    fn delete() -> Query<Self> {
        Self::query().child("delete", Vec::new())
    }

    /// `Countries.deleteAll()`: every row
    fn delete_all() -> Query<Self> {
        Self::query().child("deleteAll", Vec::new())
    }

    /// `Countries.bulkDelete()`
    fn bulk_delete() -> Query<Self> {
        Self::query().child("bulkDelete", Vec::new())
    }
}

/// An expression of type `T` (the type of Rust of its value: `String`, `i64`, `f64`, `bool`, `Value`)
#[must_use]
#[derive(Debug)]
pub struct Expr<T> {
    node: Node,
    _type: PhantomData<fn() -> T>,
}

impl<T> Clone for Expr<T> {
    fn clone(&self) -> Self {
        Self::new(self.node.clone())
    }
}

impl<T> Expr<T> {
    fn new(node: Node) -> Self {
        Self { node, _type: PhantomData }
    }

    fn operator<R>(self, op: &'static str, other: impl IntoExpr<T>) -> Expr<R> {
        Expr::new(Node::Operator(op, vec![self.node, other.into_expr().node]))
    }

    fn call<R>(name: &'static str, args: Vec<Node>) -> Expr<R> {
        Expr::new(Node::Call(name, args))
    }

    /// `==`
    pub fn eq(self, other: impl IntoExpr<T>) -> Expr<bool> {
        self.operator("==", other)
    }

    /// `!=`
    pub fn ne(self, other: impl IntoExpr<T>) -> Expr<bool> {
        self.operator("!=", other)
    }

    /// `>`
    pub fn gt(self, other: impl IntoExpr<T>) -> Expr<bool> {
        self.operator(">", other)
    }

    /// `>=`
    pub fn ge(self, other: impl IntoExpr<T>) -> Expr<bool> {
        self.operator(">=", other)
    }

    /// `<`
    pub fn lt(self, other: impl IntoExpr<T>) -> Expr<bool> {
        self.operator("<", other)
    }

    /// `<=`
    pub fn le(self, other: impl IntoExpr<T>) -> Expr<bool> {
        self.operator("<=", other)
    }

    /// `in(p.x, [a, b])` or `in(p.x, list)` (a variable)
    pub fn is_in(self, list: impl IntoList<T>) -> Expr<bool> {
        Self::call("in", vec![self.node, list.into_list().0])
    }

    /// `between(p.x, from, to)`
    pub fn between(self, from: impl IntoExpr<T>, to: impl IntoExpr<T>) -> Expr<bool> {
        Self::call("between", vec![self.node, from.into_expr().node, to.into_expr().node])
    }

    /// `isNull(p.x)`
    pub fn is_null(self) -> Expr<bool> {
        Self::call("isNull", vec![self.node])
    }

    /// `nvl(p.x, other)`
    pub fn nvl(self, other: impl IntoExpr<T>) -> Expr<T> {
        Self::call("nvl", vec![self.node, other.into_expr().node])
    }

    /// `asc(p.x)` for `sort`
    pub fn asc(self) -> Order {
        Order(Node::Call("asc", vec![self.node]))
    }

    /// `desc(p.x)` for `sort`
    pub fn desc(self) -> Order {
        Order(Node::Call("desc", vec![self.node]))
    }
}

impl Expr<String> {
    /// `like(p.x, pattern)`
    pub fn like(self, pattern: impl IntoExpr<String>) -> Expr<bool> {
        Self::call("like", vec![self.node, pattern.into_expr().node])
    }

    /// `includes(p.x, text)`
    pub fn includes(self, text: impl IntoExpr<String>) -> Expr<bool> {
        Self::call("includes", vec![self.node, text.into_expr().node])
    }

    /// `startsWith(p.x, text)`
    pub fn starts_with(self, text: impl IntoExpr<String>) -> Expr<bool> {
        Self::call("startsWith", vec![self.node, text.into_expr().node])
    }

    /// `endsWith(p.x, text)`
    pub fn ends_with(self, text: impl IntoExpr<String>) -> Expr<bool> {
        Self::call("endsWith", vec![self.node, text.into_expr().node])
    }

    /// `lower(p.x)`
    pub fn lower(self) -> Expr<String> {
        Self::call("lower", vec![self.node])
    }

    /// `upper(p.x)`
    pub fn upper(self) -> Expr<String> {
        Self::call("upper", vec![self.node])
    }
}

impl Expr<bool> {
    /// `a && b`
    pub fn and(self, other: impl IntoExpr<bool>) -> Expr<bool> {
        self.operator("&&", other)
    }

    /// `a || b`
    pub fn or(self, other: impl IntoExpr<bool>) -> Expr<bool> {
        self.operator("||", other)
    }

    /// `!a`
    #[allow(clippy::should_implement_trait)]
    pub fn not(self) -> Expr<bool> {
        Expr::new(Node::Operator("!", vec![self.node]))
    }
}

impl<R: IntoExpr<bool>> std::ops::BitAnd<R> for Expr<bool> {
    type Output = Expr<bool>;
    fn bitand(self, other: R) -> Expr<bool> {
        self.and(other)
    }
}

impl<R: IntoExpr<bool>> std::ops::BitOr<R> for Expr<bool> {
    type Output = Expr<bool>;
    fn bitor(self, other: R) -> Expr<bool> {
        self.or(other)
    }
}

impl std::ops::Not for Expr<bool> {
    type Output = Expr<bool>;
    fn not(self) -> Expr<bool> {
        Expr::not(self)
    }
}

/// The types with arithmetic: `+`, `-`, `*`, `/`
pub trait Numeric {}
impl Numeric for i64 {}
impl Numeric for f64 {}

macro_rules! arithmetic {
    ($($trait:ident $method:ident $op:literal),*) => {$(
        impl<T: Numeric, R: IntoExpr<T>> std::ops::$trait<R> for Expr<T> {
            type Output = Expr<T>;
            fn $method(self, other: R) -> Expr<T> {
                self.operator($op, other)
            }
        }
    )*};
}
arithmetic!(Add add "+", Sub sub "-", Mul mul "*", Div div "/");

/// What becomes an expression of type `T`: an expression, a field, a value
pub trait IntoExpr<T> {
    /// it as an expression
    fn into_expr(self) -> Expr<T>;
}

impl<T> IntoExpr<T> for Expr<T> {
    fn into_expr(self) -> Expr<T> {
        self
    }
}

macro_rules! literal {
    ($($ty:ty => $target:ty);* $(;)?) => {$(
        impl IntoExpr<$target> for $ty {
            fn into_expr(self) -> Expr<$target> {
                Expr::new(Node::Const(serde_json::json!(self)))
            }
        }
    )*};
}
literal! {
    &str => String;
    String => String;
    i64 => i64;
    i32 => i64;
    u32 => i64;
    f64 => f64;
    i64 => f64;
    i32 => f64;
    bool => bool;
}

impl IntoExpr<Value> for Value {
    fn into_expr(self) -> Expr<Value> {
        Expr::new(Node::Const(self))
    }
}

/// A list of `is_in`, built
#[derive(Clone, Debug)]
pub struct ListExpr(Node);

/// A list for `is_in`: values, or a variable with the list
pub trait IntoList<T> {
    /// it as a list
    fn into_list(self) -> ListExpr;
}

impl<T, X: IntoExpr<T>, const N: usize> IntoList<T> for [X; N] {
    fn into_list(self) -> ListExpr {
        ListExpr(Node::List(self.into_iter().map(|x| x.into_expr().node).collect()))
    }
}

impl<T, X: IntoExpr<T>> IntoList<T> for Vec<X> {
    fn into_list(self) -> ListExpr {
        ListExpr(Node::List(self.into_iter().map(|x| x.into_expr().node).collect()))
    }
}

impl<T> IntoList<T> for Expr<Vec<T>> {
    fn into_list(self) -> ListExpr {
        ListExpr(self.node)
    }
}

/// A variable of the data the query runs with: `var::<String>("region")`; the type comes from what it is compared
/// with. It panics if it is not a name.
pub fn var<T>(name: &str) -> Expr<T> {
    let valid = name.chars().next().is_some_and(|c| c.is_ascii_alphabetic()) && name.chars().all(|c| c.is_ascii_alphanumeric());
    assert!(valid, "a variable is a name: {name}");
    Expr::new(Node::Var(Arc::from(name)))
}

/// `null`
pub fn null<T>() -> Expr<T> {
    Expr::new(Node::Const(Value::Null))
}

/// `count(x)`
pub fn count<T>(value: impl IntoExpr<T>) -> Expr<i64> {
    Expr::new(Node::Call("count", vec![value.into_expr().node]))
}

/// `sum(x)`
pub fn sum<T: Numeric>(value: impl IntoExpr<T>) -> Expr<T> {
    Expr::new(Node::Call("sum", vec![value.into_expr().node]))
}

/// `avg(x)`
pub fn avg<T: Numeric>(value: impl IntoExpr<T>) -> Expr<f64> {
    Expr::new(Node::Call("avg", vec![value.into_expr().node]))
}

/// `max(x)`
pub fn max<T>(value: impl IntoExpr<T>) -> Expr<T> {
    Expr::new(Node::Call("max", vec![value.into_expr().node]))
}

/// `min(x)`
pub fn min<T>(value: impl IntoExpr<T>) -> Expr<T> {
    Expr::new(Node::Call("min", vec![value.into_expr().node]))
}

/// A property of an entity: `Field<Countries, String>` (a constant of the metamodel)
pub struct Field<E, T> {
    name: &'static str,
    _type: PhantomData<fn() -> (E, T)>,
}

impl<E, T> Field<E, T> {
    /// A field by its name in the domain (or a path: `customer.name`)
    pub const fn new(name: &'static str) -> Self {
        Self { name, _type: PhantomData }
    }

    /// Its name in the domain
    pub const fn name(&self) -> &'static str {
        self.name
    }

    /// The field as an expression (`p.<name>`)
    pub fn expr(self) -> Expr<T> {
        Expr::new(Node::Field(Arc::from(self.name)))
    }
}

impl<E, T> Clone for Field<E, T> {
    fn clone(&self) -> Self {
        *self
    }
}

impl<E, T> Copy for Field<E, T> {}

impl<E, T> std::fmt::Debug for Field<E, T> {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "Field({})", self.name)
    }
}

impl<E, T> IntoExpr<T> for Field<E, T> {
    fn into_expr(self) -> Expr<T> {
        self.expr()
    }
}

/// The methods of `Expr` on a field: `Countries::NAME.eq("Spain")`
macro_rules! forward {
    ($($method:ident ($($arg:ident: $ty:ty),*) -> $ret:ty;)*) => {
        impl<E, T> Field<E, T> {$(
            #[doc = concat!("`Expr::", stringify!($method), "` of the field")]
            pub fn $method(self, $($arg: $ty),*) -> $ret {
                self.expr().$method($($arg),*)
            }
        )*}
    };
}
forward! {
    eq(other: impl IntoExpr<T>) -> Expr<bool>;
    ne(other: impl IntoExpr<T>) -> Expr<bool>;
    gt(other: impl IntoExpr<T>) -> Expr<bool>;
    ge(other: impl IntoExpr<T>) -> Expr<bool>;
    lt(other: impl IntoExpr<T>) -> Expr<bool>;
    le(other: impl IntoExpr<T>) -> Expr<bool>;
    is_in(list: impl IntoList<T>) -> Expr<bool>;
    between(from: impl IntoExpr<T>, to: impl IntoExpr<T>) -> Expr<bool>;
    is_null() -> Expr<bool>;
    nvl(other: impl IntoExpr<T>) -> Expr<T>;
    asc() -> Order;
    desc() -> Order;
}

impl<E> Field<E, String> {
    /// `like(p.x, pattern)`
    pub fn like(self, pattern: impl IntoExpr<String>) -> Expr<bool> {
        self.expr().like(pattern)
    }

    /// `includes(p.x, text)`
    pub fn includes(self, text: impl IntoExpr<String>) -> Expr<bool> {
        self.expr().includes(text)
    }

    /// `startsWith(p.x, text)`
    pub fn starts_with(self, text: impl IntoExpr<String>) -> Expr<bool> {
        self.expr().starts_with(text)
    }

    /// `endsWith(p.x, text)`
    pub fn ends_with(self, text: impl IntoExpr<String>) -> Expr<bool> {
        self.expr().ends_with(text)
    }
}

/// A relation of an entity with another (`R`): `Relation<Orders, OrderDetails>`
pub struct Relation<E, R> {
    name: &'static str,
    _type: PhantomData<fn() -> (E, R)>,
}

impl<E, R> Relation<E, R> {
    /// A relation by its name in the domain
    pub const fn new(name: &'static str) -> Self {
        Self { name, _type: PhantomData }
    }

    /// Its name in the domain
    pub const fn name(&self) -> &'static str {
        self.name
    }

    /// The relation with its own clauses: `p.details.filter(q => …).map(q => …)`
    pub fn with(self, build: impl FnOnce(Query<R>) -> Query<R>) -> Include {
        let query = build(Query::relation(self.name));
        Include(Node::Sub(Arc::from(self.name), query.clauses))
    }

    /// A field of the related entity from this one (`p.customer.name`): to filter or show by a relation
    pub fn field<T>(self, field: Field<R, T>) -> Expr<T> {
        Expr::new(Node::Field(Arc::from(format!("{}.{}", self.name, field.name).as_str())))
    }
}

impl<E, R> Clone for Relation<E, R> {
    fn clone(&self) -> Self {
        *self
    }
}

impl<E, R> Copy for Relation<E, R> {}

impl<E, R> std::fmt::Debug for Relation<E, R> {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "Relation({})", self.name)
    }
}

/// What is included: a relation (`Orders::DETAILS.into()`) or a relation with its clauses (`.with(…)`)
#[derive(Clone, Debug)]
pub struct Include(Node);

impl<E, R> From<Relation<E, R>> for Include {
    fn from(relation: Relation<E, R>) -> Self {
        Include(Node::Field(Arc::from(relation.name)))
    }
}

/// An order of `sort`: `Countries::NAME.desc()`
#[derive(Clone, Debug)]
pub struct Order(Node);

impl<E, T> From<Field<E, T>> for Order {
    fn from(field: Field<E, T>) -> Self {
        Order(field.expr().node)
    }
}

/// The fields of a `map`, a `distinct` or the values of an `update`: `select().field(X).named("total", count(X))`
#[must_use]
#[derive(Clone, Debug, Default)]
pub struct Select {
    items: Vec<(Arc<str>, Node)>,
}

/// An empty `Select`
pub fn select() -> Select {
    Select::default()
}

impl Select {
    /// A field, with its name (the last part of its path)
    pub fn field<E, T>(mut self, field: Field<E, T>) -> Self {
        let key = field.name.rsplit('.').next().unwrap_or(field.name);
        self.items.push((Arc::from(key), field.expr().node));
        self
    }

    /// An expression with a name. It panics if it is not a name.
    pub fn named<T>(mut self, name: &str, value: impl IntoExpr<T>) -> Self {
        let valid = name.chars().next().is_some_and(|c| c.is_ascii_alphabetic() || c == '_')
            && name.chars().all(|c| c.is_ascii_alphanumeric() || c == '_');
        assert!(valid, "a field is a name: {name}");
        self.items.push((Arc::from(name), value.into_expr().node));
        self
    }

    /// For an `update`: the field takes the value (`{name: name}` with `set(X, var("name"))`)
    pub fn set<E, T>(mut self, field: Field<E, T>, value: impl IntoExpr<T>) -> Self {
        self.items.push((Arc::from(field.name), value.into_expr().node));
        self
    }

    fn node(self) -> Node {
        Node::Obj(self.items)
    }
}

/// A query of the entity `E`, clause by clause
#[must_use]
#[derive(Debug)]
pub struct Query<E> {
    root: Arc<str>,
    clauses: Vec<Clause>,
    _entity: PhantomData<fn() -> E>,
}

impl<E> Clone for Query<E> {
    fn clone(&self) -> Self {
        Self { root: Arc::clone(&self.root), clauses: self.clauses.clone(), _entity: PhantomData }
    }
}

impl<E> Query<E> {
    fn entity(name: &str) -> Self {
        Self { root: Arc::from(name), clauses: Vec::new(), _entity: PhantomData }
    }

    fn relation(name: &str) -> Self {
        Self::entity(name)
    }

    fn arrow(mut self, name: &'static str, body: Node) -> Self {
        self.clauses.push(Clause::Arrow(name, body));
        self
    }

    fn child(mut self, name: &'static str, args: Vec<Node>) -> Self {
        self.clauses.push(Clause::Child(name, args));
        self
    }

    /// `.filter(p => …)`
    pub fn filter(self, condition: Expr<bool>) -> Self {
        self.arrow("filter", condition.node)
    }

    /// `.having(p => …)`
    pub fn having(self, condition: Expr<bool>) -> Self {
        self.arrow("having", condition.node)
    }

    /// `.map(p => {…})`
    pub fn map(self, select: Select) -> Self {
        self.arrow("map", select.node())
    }

    /// `.map(p => <expression>)`
    pub fn map_one<T>(self, value: impl IntoExpr<T>) -> Self {
        self.arrow("map", value.into_expr().node)
    }

    /// `.distinct(p => {…})`
    pub fn distinct(self, select: Select) -> Self {
        self.arrow("distinct", select.node())
    }

    /// `.first(p => p)`
    pub fn first(self) -> Self {
        self.arrow("first", Node::Param)
    }

    /// `.last(p => p)`
    pub fn last(self) -> Self {
        self.arrow("last", Node::Param)
    }

    /// `.sort(p => …)`: one or several orders
    pub fn sort(self, orders: impl IntoIterator<Item = Order>) -> Self {
        let mut orders: Vec<Node> = orders.into_iter().map(|o| o.0).collect();
        let body = if orders.len() == 1 { orders.remove(0) } else { Node::List(orders) };
        self.arrow("sort", body)
    }

    /// `.include(p => …)`: one or several relations
    pub fn include(self, includes: impl IntoIterator<Item = Include>) -> Self {
        let mut includes: Vec<Node> = includes.into_iter().map(|i| i.0).collect();
        let body = if includes.len() == 1 { includes.remove(0) } else { Node::List(includes) };
        self.arrow("include", body)
    }

    /// `.page(page, records)`
    pub fn page(self, page: u32, records: u32) -> Self {
        self.child("page", vec![Node::Literal(i64::from(page)), Node::Literal(i64::from(records))])
    }

    /// The query finished: its text and the values it met
    pub fn build(&self) -> QueryExpr {
        let mut writer = Writer { out: self.root.to_string(), values: Map::new() };
        writer.clauses(&self.clauses, 0);
        QueryExpr { text: writer.out, values: writer.values }
    }
}

/// A query built with the builder: its text, and the values it met (variables of its data)
#[derive(Debug, Clone)]
pub struct QueryExpr {
    text: String,
    values: Map<String, Value>,
}

impl QueryExpr {
    /// The text of the query (`Countries.filter(p => p.iso3 == _v1)`)
    pub fn text(&self) -> &str {
        &self.text
    }

    /// The values the query met, by the names of their variables
    pub fn values(&self) -> &Map<String, Value> {
        &self.values
    }

    /// The data the query runs with: its values and those given (an object, or `()` for none)
    pub fn data(&self, data: impl serde::Serialize) -> crate::Result<Value> {
        use crate::error::{Error, ErrorCode};
        let mut out = match serde_json::to_value(data) {
            Ok(Value::Object(map)) => map,
            Ok(Value::Null) => Map::new(),
            Ok(_) => return Err(Error::new(ErrorCode::Invalid, "the data of a typed query is an object")),
            Err(e) => return Err(Error::new(ErrorCode::Invalid, format!("the data of the query is not JSON: {e}"))),
        };
        for (name, value) in &self.values {
            out.insert(name.clone(), value.clone());
        }
        Ok(Value::Object(out))
    }
}

impl std::fmt::Display for QueryExpr {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.text)
    }
}
