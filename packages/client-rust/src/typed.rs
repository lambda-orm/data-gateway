//! The typed queries: the metamodel of each entity (its properties as typed expressions, its relations as methods)
//! and what they write, the text of λORM. The values an expression meets go to the data of the query as variables
//! (`_v1`, `_v2`…), never into its text. It only writes what λORM has: no functions nor clauses of its own.
//!
//! ```no_run
//! # use lambdaorm_gateway::{Client, Repository, RepositoryOptions};
//! # use lambdaorm_gateway::typed::{Entity, List, Many, Number, Text, Path};
//! # #[derive(serde::Serialize, serde::Deserialize)] struct Product { id: i64 }
//! # #[derive(Clone)] struct QCategory { e: Entity, name: Text }
//! # impl QCategory { fn new(path: &str) -> Self { let e = Entity::new(path); QCategory { name: e.text("name"), e } } }
//! # impl Path for QCategory { fn entity(&self) -> &Entity { &self.e } }
//! # #[derive(Clone)] struct QProduct { e: Entity, price: Number, name: Text }
//! # impl QProduct {
//! #     fn new(path: &str) -> Self { let e = Entity::new(path); QProduct { price: e.number("price"), name: e.text("name"), e } }
//! #     fn category(&self) -> QCategory { QCategory::new(&self.e.at("category")) }
//! # }
//! # async fn f(client: Client) -> lambdaorm_gateway::Result<()> {
//! let products = Repository::<Product>::new(&client, "Products", RepositoryOptions::default());
//! let rows = products
//!     .typed(QProduct::new)
//!     .filter(|p| p.price.gt(10) & p.category().name.eq("Beverages"))
//!     .sort(|p| Many::of([p.category().name.asc(), p.price.desc()]))
//!     .list()
//!     .await?;
//! // Products.filter(p => p.price > _v1 && p.category.name == _v2).sort(p => [p.category.name, desc(p.price)])
//! # Ok(()) }
//! ```

use std::marker::PhantomData;
use std::rc::Rc;

use serde::de::DeserializeOwned;
use serde::Serialize;
use serde_json::{Map, Value as Json};

use crate::error::{Error, ErrorCode, Result};
use crate::repository::Repository;

/// Writes the expressions of a query: it keeps the values they meet, as variables of the data
#[derive(Default)]
pub struct Renderer {
    values: Map<String, Json>,
    lambdas: usize,
}

impl Renderer {
    /// The name of the variable of a value of the query
    pub fn bind(&mut self, value: Json) -> String {
        let name = format!("_v{}", self.values.len() + 1);
        self.values.insert(name.clone(), value);
        name
    }

    /// The values bound so far, by the names of their variables
    pub fn values(&self) -> &Map<String, Json> {
        &self.values
    }

    /// The lambda of a clause: `p => …`
    pub fn root<M, R: IntoExpr>(&mut self, meta: impl Fn(&str) -> M, body: impl FnOnce(&M) -> R) -> String {
        let text = body(&meta("p")).into_expr().render(self);
        format!("p => {text}")
    }

    fn lambda<M, R: IntoExpr>(&mut self, meta: &dyn Fn(&str) -> M, body: impl FnOnce(&M) -> R) -> String {
        self.lambdas += 1;
        let variable = format!("q{}", self.lambdas);
        let text = body(&meta(&variable)).into_expr().render(self);
        format!("{variable} => {text}")
    }
}

/// An expression of λORM: a property, a value, a function, an operation
#[derive(Clone)]
pub struct Expr(Rc<dyn Fn(&mut Renderer) -> String>);

impl Expr {
    fn new(text: impl Fn(&mut Renderer) -> String + 'static) -> Expr {
        Expr(Rc::new(text))
    }

    fn path(path: String) -> Expr {
        Expr::new(move |_| path.clone())
    }

    fn call(function: &'static str, arguments: Vec<Arg>) -> Expr {
        Expr::new(move |r| {
            let parts: Vec<String> = arguments.iter().map(|a| a.render(r)).collect();
            format!("{function}({})", parts.join(", "))
        })
    }

    fn binary(left: Expr, op: &'static str, right: Arg) -> Expr {
        Expr::new(move |r| {
            let left = left.render(r);
            format!("{left} {op} {}", right.render(r))
        })
    }

    /// Its text of λORM; its values go to the renderer
    pub fn render(&self, renderer: &mut Renderer) -> String {
        (self.0)(renderer)
    }
}

/// What an expression or a value is in a query: an expression, or a value of the data
#[derive(Clone)]
pub enum Arg {
    /// an expression
    Expr(Expr),
    /// a value, a variable of the query
    Value(Json),
}

impl Arg {
    fn render(&self, r: &mut Renderer) -> String {
        match self {
            Arg::Expr(e) => e.render(r),
            Arg::Value(v) => r.bind(v.clone()),
        }
    }
}

/// What can be an argument of an expression: an expression, or a value (numbers, texts, booleans, lists, JSON)
pub trait IntoArg {
    /// it as an argument
    fn into_arg(self) -> Arg;
}

macro_rules! value_args {
    ($($t:ty),*) => {$(
        impl IntoArg for $t {
            fn into_arg(self) -> Arg {
                Arg::Value(serde_json::json!(self))
            }
        }
    )*};
}
value_args!(i8, i16, i32, i64, u8, u16, u32, u64, f32, f64, bool, &str, String, Json);

impl<T: Serialize> IntoArg for Vec<T> {
    fn into_arg(self) -> Arg {
        Arg::Value(serde_json::to_value(self).unwrap_or(Json::Null))
    }
}

impl<T: Serialize> IntoArg for &[T] {
    fn into_arg(self) -> Arg {
        Arg::Value(serde_json::to_value(self).unwrap_or(Json::Null))
    }
}

impl<T: Serialize> IntoArg for Option<T> {
    fn into_arg(self) -> Arg {
        Arg::Value(serde_json::to_value(self).unwrap_or(Json::Null))
    }
}

/// What can be the body of a clause: an expression, a condition, a relation, a projection…
pub trait IntoExpr {
    /// it as an expression
    fn into_expr(self) -> Expr;
}

impl IntoExpr for Expr {
    fn into_expr(self) -> Expr {
        self
    }
}

impl IntoArg for Expr {
    fn into_arg(self) -> Arg {
        Arg::Expr(self)
    }
}

const OR: u8 = 0;
const AND: u8 = 1;
const COMPARISON: u8 = 2;
const ATOM: u8 = 3;

/// A condition of λORM: a comparison, a function that answers true or false, and their `&&` (`&`), `||` (`|`) and
/// `!`
#[derive(Clone)]
pub struct Condition {
    expr: Expr,
    precedence: u8,
}

impl Condition {
    fn new(expr: Expr, precedence: u8) -> Condition {
        Condition { expr, precedence }
    }

    fn operand(&self, over: u8) -> Expr {
        let c = self.clone();
        Expr::new(move |r| if c.precedence < over { format!("({})", c.expr.render(r)) } else { c.expr.render(r) })
    }

    /// `a && b`
    pub fn and(&self, other: Condition) -> Condition {
        let (a, b) = (self.operand(AND), other.operand(AND));
        Condition::new(Expr::new(move |r| format!("{} && {}", a.render(r), b.render(r))), AND)
    }

    /// `a || b`
    pub fn or(&self, other: Condition) -> Condition {
        let (a, b) = (self.operand(OR), other.operand(OR));
        Condition::new(Expr::new(move |r| format!("{} || {}", a.render(r), b.render(r))), OR)
    }

    /// `!a`
    pub fn not(&self) -> Condition {
        let a = self.operand(ATOM);
        Condition::new(Expr::new(move |r| format!("!{}", a.render(r))), ATOM)
    }
}

impl std::ops::BitAnd for Condition {
    type Output = Condition;
    fn bitand(self, other: Condition) -> Condition {
        self.and(other)
    }
}

impl std::ops::BitOr for Condition {
    type Output = Condition;
    fn bitor(self, other: Condition) -> Condition {
        self.or(other)
    }
}

impl std::ops::Not for Condition {
    type Output = Condition;
    fn not(self) -> Condition {
        Condition::not(&self)
    }
}

/// Every condition (`&&`)
pub fn all(conditions: impl IntoIterator<Item = Condition>) -> Option<Condition> {
    conditions.into_iter().reduce(|a, b| a.and(b))
}

/// Any of the conditions (`||`)
pub fn any(conditions: impl IntoIterator<Item = Condition>) -> Option<Condition> {
    conditions.into_iter().reduce(|a, b| a.or(b))
}

/// An expression with no operations of its own (json, vectors, points…): compared with `eq`, `ne`, `is_null`
#[derive(Clone)]
pub struct Value(Expr);

/// A number: a property, an operation, an aggregate
#[derive(Clone)]
pub struct Number(Expr);

/// A text: a property, a function of texts
#[derive(Clone)]
pub struct Text(Expr);

/// A date or a date with its time: a property, a function of dates
#[derive(Clone)]
pub struct Date(Expr);

macro_rules! expression {
    ($t:ident, $e:ident) => {
        impl IntoExpr for $t {
            fn into_expr(self) -> Expr {
                $e(self)
            }
        }

        impl IntoArg for $t {
            fn into_arg(self) -> Arg {
                Arg::Expr($e(self))
            }
        }

        impl IntoArg for &$t {
            fn into_arg(self) -> Arg {
                Arg::Expr($e(self.clone()))
            }
        }

        impl IntoExpr for &$t {
            fn into_expr(self) -> Expr {
                $e(self.clone())
            }
        }

        impl $t {
            fn expr(&self) -> Expr {
                $e(self.clone())
            }

            /// `a == b` (None: `isNull(a)`)
            pub fn eq(&self, value: impl IntoArg) -> Condition {
                match value.into_arg() {
                    Arg::Value(Json::Null) => self.is_null(),
                    arg => Condition::new(Expr::binary(self.expr(), "==", arg), COMPARISON),
                }
            }

            /// `a != b` (None: `isNotNull(a)`)
            pub fn ne(&self, value: impl IntoArg) -> Condition {
                match value.into_arg() {
                    Arg::Value(Json::Null) => self.is_not_null(),
                    arg => Condition::new(Expr::binary(self.expr(), "!=", arg), COMPARISON),
                }
            }

            /// `isNull(a)`
            pub fn is_null(&self) -> Condition {
                Condition::new(Expr::call("isNull", vec![Arg::Expr(self.expr())]), ATOM)
            }

            /// `isNotNull(a)`
            pub fn is_not_null(&self) -> Condition {
                Condition::new(Expr::call("isNotNull", vec![Arg::Expr(self.expr())]), ATOM)
            }

            /// `in(a, values)`: a list of the query, or a `var` of the data
            pub fn in_(&self, values: impl IntoArg) -> Condition {
                Condition::new(Expr::call("in", vec![Arg::Expr(self.expr()), values.into_arg()]), ATOM)
            }

            /// `count(a)`
            pub fn count(&self) -> Number {
                Number(Expr::call("count", vec![Arg::Expr(self.expr())]))
            }

            /// `nvl(a, other)`
            pub fn nvl(&self, other: impl IntoArg) -> Value {
                Value(Expr::call("nvl", vec![Arg::Expr(self.expr()), other.into_arg()]))
            }

            /// The expression in ascending order (a clause sort)
            pub fn asc(&self) -> Expr {
                self.expr()
            }

            /// `desc(a)` (a clause sort)
            pub fn desc(&self) -> Expr {
                Expr::call("desc", vec![Arg::Expr(self.expr())])
            }
        }
    };
}

fn value_expr(v: Value) -> Expr {
    v.0
}
fn number_expr(v: Number) -> Expr {
    v.0
}
fn text_expr(v: Text) -> Expr {
    v.0
}
fn date_expr(v: Date) -> Expr {
    v.0
}
fn condition_expr(c: Condition) -> Expr {
    c.expr
}

expression!(Value, value_expr);
expression!(Number, number_expr);
expression!(Text, text_expr);
expression!(Date, date_expr);
expression!(Condition, condition_expr);

macro_rules! ordered {
    ($t:ident) => {
        impl $t {
            /// `a > b`
            pub fn gt(&self, value: impl IntoArg) -> Condition {
                Condition::new(Expr::binary(self.expr(), ">", value.into_arg()), COMPARISON)
            }

            /// `a >= b`
            pub fn ge(&self, value: impl IntoArg) -> Condition {
                Condition::new(Expr::binary(self.expr(), ">=", value.into_arg()), COMPARISON)
            }

            /// `a < b`
            pub fn lt(&self, value: impl IntoArg) -> Condition {
                Condition::new(Expr::binary(self.expr(), "<", value.into_arg()), COMPARISON)
            }

            /// `a <= b`
            pub fn le(&self, value: impl IntoArg) -> Condition {
                Condition::new(Expr::binary(self.expr(), "<=", value.into_arg()), COMPARISON)
            }

            /// `between(a, from, to)`
            pub fn between(&self, from: impl IntoArg, to: impl IntoArg) -> Condition {
                Condition::new(Expr::call("between", vec![Arg::Expr(self.expr()), from.into_arg(), to.into_arg()]), ATOM)
            }

            /// `max(a)`
            pub fn max(&self) -> $t {
                $t(Expr::call("max", vec![Arg::Expr(self.expr())]))
            }

            /// `min(a)`
            pub fn min(&self) -> $t {
                $t(Expr::call("min", vec![Arg::Expr(self.expr())]))
            }
        }
    };
}

ordered!(Number);
ordered!(Text);
ordered!(Date);

impl Number {
    fn op(&self, op: &'static str, value: Arg) -> Number {
        let left = self.expr();
        Number(Expr::new(move |r| {
            let left = left.render(r);
            format!("({left} {op} {})", value.render(r))
        }))
    }

    fn of(&self, function: &'static str) -> Number {
        Number(Expr::call(function, vec![Arg::Expr(self.expr())]))
    }

    /// `sum(a)`
    pub fn sum(&self) -> Number {
        self.of("sum")
    }

    /// `avg(a)`
    pub fn avg(&self) -> Number {
        self.of("avg")
    }

    /// `round(a, decimals)`
    pub fn round(&self, decimals: i32) -> Number {
        Number(Expr::call("round", vec![Arg::Expr(self.expr()), decimals.into_arg()]))
    }

    /// `abs(a)`
    pub fn abs(&self) -> Number {
        self.of("abs")
    }

    /// `ceil(a)`
    pub fn ceil(&self) -> Number {
        self.of("ceil")
    }

    /// `floor(a)`
    pub fn floor(&self) -> Number {
        self.of("floor")
    }
}

macro_rules! arithmetic {
    ($trait:ident, $method:ident, $op:literal) => {
        impl<A: IntoArg> std::ops::$trait<A> for Number {
            type Output = Number;
            fn $method(self, value: A) -> Number {
                self.op($op, value.into_arg())
            }
        }

        impl<A: IntoArg> std::ops::$trait<A> for &Number {
            type Output = Number;
            fn $method(self, value: A) -> Number {
                self.op($op, value.into_arg())
            }
        }
    };
}

arithmetic!(Add, add, "+");
arithmetic!(Sub, sub, "-");
arithmetic!(Mul, mul, "*");
arithmetic!(Div, div, "/");

impl Text {
    fn of(&self, function: &'static str) -> Text {
        Text(Expr::call(function, vec![Arg::Expr(self.expr())]))
    }

    /// `like(a, pattern)`: `%` any text, `_` one character
    pub fn like(&self, pattern: impl IntoArg) -> Condition {
        Condition::new(Expr::call("like", vec![Arg::Expr(self.expr()), pattern.into_arg()]), ATOM)
    }

    /// `startsWith(a, prefix)`
    pub fn starts_with(&self, prefix: impl IntoArg) -> Condition {
        Condition::new(Expr::call("startsWith", vec![Arg::Expr(self.expr()), prefix.into_arg()]), ATOM)
    }

    /// `a.includes(part)`
    pub fn includes(&self, part: impl IntoArg) -> Condition {
        let (text, part) = (self.expr(), part.into_arg());
        Condition::new(
            Expr::new(move |r| {
                let text = text.render(r);
                format!("{text}.includes({})", part.render(r))
            }),
            ATOM,
        )
    }

    /// `upper(a)`
    pub fn upper(&self) -> Text {
        self.of("upper")
    }

    /// `lower(a)`
    pub fn lower(&self) -> Text {
        self.of("lower")
    }

    /// `trim(a)`
    pub fn trim(&self) -> Text {
        self.of("trim")
    }

    /// `substr(a, from, length)`
    pub fn substr(&self, from: i32, length: i32) -> Text {
        Text(Expr::call("substr", vec![Arg::Expr(self.expr()), from.into_arg(), length.into_arg()]))
    }

    /// `concat(a, others…)`
    pub fn concat(&self, others: impl IntoIterator<Item = Arg>) -> Text {
        let mut arguments = vec![Arg::Expr(self.expr())];
        arguments.extend(others);
        Text(Expr::call("concat", arguments))
    }
}

impl Date {
    fn number(&self, function: &'static str) -> Number {
        Number(Expr::call(function, vec![Arg::Expr(self.expr())]))
    }

    /// `year(a)`
    pub fn year(&self) -> Number {
        self.number("year")
    }

    /// `month(a)`
    pub fn month(&self) -> Number {
        self.number("month")
    }

    /// `day(a)`
    pub fn day(&self) -> Number {
        self.number("day")
    }

    /// `addDay(a, days)`
    pub fn add_day(&self, days: impl IntoArg) -> Date {
        Date(Expr::call("addDay", vec![Arg::Expr(self.expr()), days.into_arg()]))
    }

    /// `addMonth(a, months)`
    pub fn add_month(&self, months: impl IntoArg) -> Date {
        Date(Expr::call("addMonth", vec![Arg::Expr(self.expr()), months.into_arg()]))
    }

    /// `dayDiff(a, other)`
    pub fn day_diff(&self, other: impl IntoArg) -> Number {
        Number(Expr::call("dayDiff", vec![Arg::Expr(self.expr()), other.into_arg()]))
    }
}

/// A variable of the data of the query, by its name: `p.price.gt(var("minPrice"))` writes `p.price > minPrice`, its
/// value in the data the query runs with. It panics if it is not a name.
pub fn var(name: &str) -> Number {
    let valid = name.chars().next().is_some_and(|c| c.is_ascii_alphabetic()) && name.chars().all(|c| c.is_ascii_alphanumeric());
    assert!(valid, "a variable is a name: {name}");
    Number(Expr::path(name.to_owned()))
}

/// `count(1)`: the rows of each group
pub fn count() -> Number {
    Number(Expr::path("count(1)".into()))
}

/// `today()`
pub fn today() -> Date {
    Date(Expr::path("today()".into()))
}

/// `now()`
pub fn now() -> Date {
    Date(Expr::path("now()".into()))
}

/// A value of the query as an expression (a variable of the query)
pub fn val(value: impl IntoArg) -> Value {
    let arg = value.into_arg();
    Value(Expr::new(move |r| arg.render(r)))
}

/// Several expressions in one clause: the relations of an include, the orders of a sort: `[a, b, …]`
pub struct Many;

impl Many {
    /// `[a, b, …]`
    pub fn of(items: impl IntoIterator<Item = Expr>) -> Expr {
        let items: Vec<Expr> = items.into_iter().collect();
        Expr::new(move |r| {
            let parts: Vec<String> = items.iter().map(|i| i.render(r)).collect();
            format!("[{}]", parts.join(", "))
        })
    }
}

/// What each row answers (a clause map): `Projection::of("name", &p.name).and("total", p.price.sum())` writes
/// `{ name: p.name, total: sum(p.price) }`; aggregates group by the other fields. It panics if a field is not a name.
#[derive(Clone, Default)]
pub struct Projection(Vec<(String, Expr)>);

impl Projection {
    /// A projection of one field
    pub fn of(name: &str, value: impl IntoExpr) -> Projection {
        Projection::default().and(name, value)
    }

    /// The projection with another field
    pub fn and(mut self, name: &str, value: impl IntoExpr) -> Projection {
        let valid = name.chars().next().is_some_and(|c| c.is_ascii_alphabetic() || c == '_')
            && name.chars().all(|c| c.is_ascii_alphanumeric() || c == '_');
        assert!(valid, "a field is a name: {name}");
        self.0.push((name.to_owned(), value.into_expr()));
        self
    }
}

impl IntoExpr for Projection {
    fn into_expr(self) -> Expr {
        Expr::new(move |r| {
            let parts: Vec<String> = self.0.iter().map(|(n, v)| format!("{n}: {}", v.render(r))).collect();
            format!("{{ {} }}", parts.join(", "))
        })
    }
}

/// The metamodel of an entity on a path of a query (`p`, `p.category`), a field of the one of each entity:
///
/// ```ignore
/// #[derive(Clone)]
/// pub struct QProduct { e: Entity, pub id: Number, pub name: Text }
/// impl QProduct {
///     pub fn new(path: &str) -> Self { let e = Entity::new(path); QProduct { id: e.number("id"), name: e.text("name"), e } }
///     pub fn category(&self) -> QCategory { QCategory::new(&self.e.at("category")) }
///     pub fn details(&self) -> List<QDetail> { List::new(&self.e.at("details"), QDetail::new) }
/// }
/// impl Path for QProduct { fn entity(&self) -> &Entity { &self.e } }
/// ```
#[derive(Clone)]
pub struct Entity(String);

impl Entity {
    /// The metamodel of an entity on a path
    pub fn new(path: &str) -> Entity {
        Entity(path.to_owned())
    }

    /// The path of a property or a relation of the entity
    pub fn at(&self, name: &str) -> String {
        format!("{}.{name}", self.0)
    }

    /// A property of type integer or decimal
    pub fn number(&self, name: &str) -> Number {
        Number(Expr::path(self.at(name)))
    }

    /// A property of type string
    pub fn text(&self, name: &str) -> Text {
        Text(Expr::path(self.at(name)))
    }

    /// A property of type date or dateTime
    pub fn date(&self, name: &str) -> Date {
        Date(Expr::path(self.at(name)))
    }

    /// A property of type boolean: a condition
    pub fn bool(&self, name: &str) -> Condition {
        Condition::new(Expr::path(self.at(name)), ATOM)
    }

    /// A property of a type with no operations of its own (json, vector, point…)
    pub fn other(&self, name: &str) -> Value {
        Value(Expr::path(self.at(name)))
    }
}

/// The metamodel of an entity: its path in the query (a relation to one is an expression of an include)
pub trait Path {
    /// its `Entity`
    fn entity(&self) -> &Entity;
}

impl<P: Path> IntoExpr for P {
    fn into_expr(self) -> Expr {
        Expr::path(self.entity().0.clone())
    }
}

/// A relation to many (`p.details`) in an include, with its own clauses:
/// `p.details().filter(|d| d.quantity.ge(10)).include(|d| d.product())`
pub struct List<E> {
    expr: Expr,
    meta: Rc<dyn Fn(&str) -> E>,
}

impl<E: 'static> List<E> {
    /// The relation to many on a path, with the metamodel of its entity
    pub fn new(path: &str, meta: impl Fn(&str) -> E + 'static) -> List<E> {
        List { expr: Expr::path(path.to_owned()), meta: Rc::new(meta) }
    }

    fn clause<R: IntoExpr>(self, name: &'static str, body: impl Fn(&E) -> R + 'static) -> List<E> {
        let (expr, meta) = (self.expr, self.meta.clone());
        let inner = meta.clone();
        List {
            expr: Expr::new(move |r| {
                let head = expr.render(r);
                let lambda = r.lambda(&*inner, &body);
                format!("{head}.{name}({lambda})")
            }),
            meta,
        }
    }

    /// The rows it brings that meet a condition
    pub fn filter(self, condition: impl Fn(&E) -> Condition + 'static) -> List<E> {
        self.clause("filter", condition)
    }

    /// What each row it brings answers
    pub fn map(self, projection: impl Fn(&E) -> Projection + 'static) -> List<E> {
        self.clause("map", projection)
    }

    /// The rows it brings, in an order
    pub fn sort<R: IntoExpr>(self, order: impl Fn(&E) -> R + 'static) -> List<E> {
        self.clause("sort", order)
    }

    /// The rows it brings with their relations
    pub fn include<R: IntoExpr>(self, relations: impl Fn(&E) -> R + 'static) -> List<E> {
        self.clause("include", relations)
    }
}

impl<E> IntoExpr for List<E> {
    fn into_expr(self) -> Expr {
        self.expr
    }
}

/// A query of an entity built with its metamodel, checked by the compiler: it writes the same text of λORM a `Query`
/// takes, the values it meets as variables of the data, never in the text
pub struct TypedQuery<T, M> {
    repository: Repository<T>,
    meta: fn(&str) -> M,
    values: Map<String, Json>,
    lambdas: usize,
    clauses: Vec<String>,
    entity: PhantomData<fn() -> M>,
}

impl<T: Serialize + DeserializeOwned, M> TypedQuery<T, M> {
    pub(crate) fn new(repository: Repository<T>, meta: fn(&str) -> M) -> Self {
        TypedQuery { repository, meta, values: Map::new(), lambdas: 0, clauses: Vec::new(), entity: PhantomData }
    }

    fn render<R: IntoExpr>(&mut self, body: impl FnOnce(&M) -> R) -> String {
        let mut renderer = Renderer { values: std::mem::take(&mut self.values), lambdas: self.lambdas };
        let text = renderer.root(self.meta, body);
        self.values = renderer.values;
        self.lambdas = renderer.lambdas;
        text
    }

    fn clause<R: IntoExpr>(mut self, name: &str, body: impl FnOnce(&M) -> R) -> Self {
        let text = self.render(body);
        self.clauses.push(format!(".{name}({text})"));
        self
    }

    /// Keeps the rows of a condition: `|p| p.region.eq(region)`
    pub fn filter(self, condition: impl FnOnce(&M) -> Condition) -> Self {
        self.clause("filter", condition)
    }

    /// Brings relations: one (`|p| p.category()`), several (`|p| Many::of([p.customer().into_expr(), …])`), a list
    /// with its own clauses (`|p| p.details().include(|d| d.product())`)
    pub fn include<R: IntoExpr>(self, relations: impl FnOnce(&M) -> R) -> Self {
        self.clause("include", relations)
    }

    /// Filters the groups of a map with aggregates: `|_| count().gt(1)`
    pub fn having(self, condition: impl FnOnce(&M) -> Condition) -> Self {
        self.clause("having", condition)
    }

    /// What each row answers: `|p| Projection::of("name", &p.name).and("total", p.price.sum())`
    pub fn map(self, projection: impl FnOnce(&M) -> Projection) -> Self {
        self.clause("map", projection)
    }

    /// Orders the rows: `|p| p.name.asc()`, `|p| p.name.desc()`, `|p| Many::of([p.region.asc(), p.name.desc()])`
    pub fn sort<R: IntoExpr>(self, order: impl FnOnce(&M) -> R) -> Self {
        self.clause("sort", order)
    }

    /// A page of the rows: its number, from 1, and its size
    pub fn page(mut self, page: u32, records: u32) -> Self {
        self.clauses.push(format!(".page({page}, {records})"));
        self
    }

    /// The query of λORM the gateway runs
    pub fn text(&self) -> String {
        format!("{}{}", self.repository.name, self.clauses.concat())
    }

    /// The values the query met, by the names of their variables
    pub fn values(&self) -> &Map<String, Json> {
        &self.values
    }

    /// The data the query runs with: its values and those given (an object, or `()`/`None` for none)
    pub fn data(&self, data: impl Serialize) -> Result<Json> {
        let mut out = match serde_json::to_value(data) {
            Ok(Json::Object(map)) => map,
            Ok(Json::Null) => Map::new(),
            Ok(_) => return Err(Error::new(ErrorCode::Invalid, "the data of a typed query is an object")),
            Err(e) => return Err(Error::new(ErrorCode::Invalid, format!("the data of the query is not JSON: {e}"))),
        };
        for (name, value) in &self.values {
            out.insert(name.clone(), value.clone());
        }
        Ok(Json::Object(out))
    }

    async fn run<R: DeserializeOwned>(&self, text: &str, data: impl Serialize) -> Result<R> {
        let r = &self.repository;
        r.client().execute_as(text, self.data(data)?, r.query_options().as_ref()).await
    }

    /// Runs the query with the variables of `data` (`()`: none): its result as it comes
    pub async fn execute(&self, data: impl Serialize) -> Result<Json> {
        self.run(&self.text(), data).await
    }

    /// Runs the query and reads its result into R (the shape of its map)
    pub async fn execute_as<R: DeserializeOwned>(&self, data: impl Serialize) -> Result<R> {
        self.run(&self.text(), data).await
    }

    /// Runs the query and reads its rows into T
    pub async fn list(&self) -> Result<Vec<T>> {
        self.run(&self.text(), ()).await
    }

    /// The first row of the query, None when there is none
    pub async fn first(&self) -> Result<Option<T>> {
        Ok(self.list().await?.into_iter().next())
    }

    async fn action(&self, action: &str) -> Result<i64> {
        let text = format!("{}.{action}{}", self.repository.name, self.clauses.concat());
        let result: Json = self.run(&text, ()).await?;
        Ok(count_of(&result))
    }

    /// Deletes the rows of the query (its filter; none: all of them): the number of rows
    pub async fn delete_all(&self) -> Result<i64> {
        self.action("deleteAll()").await
    }

    /// Sets what `set` says in the rows of the query (its filter): `|_| Projection::of("price", val(price))`
    pub async fn update_all(mut self, set: impl FnOnce(&M) -> Projection) -> Result<i64> {
        let text = self.render(set);
        self.action(&format!("updateAll({text})")).await
    }
}

fn count_of(result: &Json) -> i64 {
    match result {
        Json::Number(n) => n.as_i64().or_else(|| n.as_f64().map(|f| f as i64)).unwrap_or(0),
        Json::Array(items) => items.iter().map(count_of).sum(),
        _ => 0,
    }
}
