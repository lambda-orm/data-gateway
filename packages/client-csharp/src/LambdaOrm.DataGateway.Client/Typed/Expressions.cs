using System.Collections;
using System.Text;
using System.Text.RegularExpressions;

namespace LambdaOrm.DataGateway.Typed;

/// <summary>
/// Writes the expressions of a typed query as text of λORM: the values it meets go to the data of the query as
/// variables (<c>_v1</c>, <c>_v2</c>…), never into the text; each lambda gets its own variable.
/// </summary>
public sealed class Renderer
{
    private readonly Dictionary<string, object?> values = new();
    private int lambdas;

    /// <summary>The values bound so far, by the names of their variables.</summary>
    public IReadOnlyDictionary<string, object?> Values => values;

    /// <summary>A value as a variable of the query: the name of its variable.</summary>
    public string Bind(object? value)
    {
        var name = $"_v{values.Count + 1}";
        values[name] = value;
        return name;
    }

    /// <summary>A lambda of λORM over an entity, <c>q1 => …</c>, its body written by body.</summary>
    public string Lambda<M>(Func<string, M> meta, Func<M, Expr> body)
    {
        var variable = $"q{++lambdas}";
        return $"{variable} => {body(meta(variable)).Render(this)}";
    }

    /// <summary>The root lambda of a clause: <c>p => …</c>.</summary>
    public string Root<M>(Func<string, M> meta, Func<M, Expr> body) => $"p => {body(meta("p")).Render(this)}";
}

/// <summary>
/// An expression of λORM, written by a <see cref="Renderer"/>: a property (<c>p.name</c>), a value (a variable of
/// the query), a function (<c>upper(p.name)</c>), an operation. It only writes what λORM has.
/// </summary>
public abstract class Expr
{
    private readonly Func<Renderer, string> text;

    /// <summary>An expression by its text.</summary>
    protected Expr(Func<Renderer, string> text) => this.text = text;

    /// <summary>Its text of λORM; its values go to the renderer.</summary>
    public string Render(Renderer renderer) => text(renderer);

    internal static Func<Renderer, string> Of(object? value) => value switch
    {
        Expr e => e.Render,
        _ => r => r.Bind(value),
    };

    internal static Func<Renderer, string> Path(string path) => _ => path;

    internal static Func<Renderer, string> Call(string function, params object?[] arguments) => r =>
    {
        var output = new StringBuilder(function).Append('(');
        for (var i = 0; i < arguments.Length; i++)
        {
            if (i > 0) output.Append(", ");
            output.Append(Of(arguments[i])(r));
        }
        return output.Append(')').ToString();
    };

    internal static Func<Renderer, string> Binary(Expr left, string op, object? right) => r => $"{left.Render(r)} {op} {Of(right)(r)}";

    /// <summary><c>a == b</c> (null: <c>isNull(a)</c>).</summary>
    public Condition Eq(object? value) => value is null ? IsNull() : new(Binary(this, "==", value), Condition.Comparison);

    /// <summary><c>a != b</c> (null: <c>isNotNull(a)</c>).</summary>
    public Condition Ne(object? value) => value is null ? IsNotNull() : new(Binary(this, "!=", value), Condition.Comparison);

    /// <summary><c>isNull(a)</c>.</summary>
    public Condition IsNull() => new(Call("isNull", this), Condition.Atom);

    /// <summary><c>isNotNull(a)</c>.</summary>
    public Condition IsNotNull() => new(Call("isNotNull", this), Condition.Atom);

    /// <summary><c>in(a, values)</c>: values a list of the query, or a <see cref="Var"/> of the data.</summary>
    public Condition In(IEnumerable values) => new(Call("in", this, values), Condition.Atom);

    /// <summary><c>in(a, variable)</c>: a list of the data of the query.</summary>
    public Condition In(Var variable) => new(Call("in", this, variable), Condition.Atom);

    /// <summary><c>count(a)</c>.</summary>
    public NumberExpr Count() => new(Call("count", this));

    /// <summary><c>nvl(a, other)</c>.</summary>
    public ValueExpr Nvl(object? other) => new(Call("nvl", this, other));

    /// <summary>This expression in ascending order (a clause Sort).</summary>
    public Order Asc() => new(Render);

    /// <summary><c>desc(a)</c> (a clause Sort).</summary>
    public Order Desc() => new(Call("desc", this));
}

/// <summary>An expression with no operations of its own (json, vectors, points…): compared with Eq, Ne, IsNull.</summary>
public sealed class ValueExpr : Expr
{
    internal ValueExpr(Func<Renderer, string> text) : base(text) { }
}

/// <summary>A condition of λORM: a comparison, a function that answers true or false, and their <c>&amp;&amp; || !</c>.</summary>
public class Condition : Expr
{
    internal const int Atom = 3;
    internal const int Comparison = 2;
    internal const int AndLevel = 1;
    internal const int OrLevel = 0;
    private readonly int precedence;

    internal Condition(Func<Renderer, string> text, int precedence) : base(text) => this.precedence = precedence;

    private static Func<Renderer, string> Operand(Condition c, int over) =>
        r => c.precedence < over ? $"({c.Render(r)})" : c.Render(r);

    /// <summary><c>a &amp;&amp; b</c>.</summary>
    public Condition And(Condition other) =>
        new(r => $"{Operand(this, AndLevel)(r)} && {Operand(other, AndLevel)(r)}", AndLevel);

    /// <summary><c>a || b</c>.</summary>
    public Condition Or(Condition other) =>
        new(r => $"{Operand(this, OrLevel)(r)} || {Operand(other, OrLevel)(r)}", OrLevel);

    /// <summary><c>!a</c>.</summary>
    public Condition Not() => new(r => "!" + Operand(this, Atom)(r), Atom);

    /// <summary><c>a &amp;&amp; b</c>.</summary>
    public static Condition operator &(Condition a, Condition b) => a.And(b);

    /// <summary><c>a || b</c>.</summary>
    public static Condition operator |(Condition a, Condition b) => a.Or(b);

    /// <summary><c>!a</c>.</summary>
    public static Condition operator !(Condition a) => a.Not();

    /// <summary>All of them (<c>&amp;&amp;</c>).</summary>
    public static Condition All(params Condition[] conditions) => conditions.Aggregate((a, b) => a.And(b));

    /// <summary>Any of them (<c>||</c>).</summary>
    public static Condition Any(params Condition[] conditions) => conditions.Aggregate((a, b) => a.Or(b));
}

/// <summary>An expression with an order: numbers, texts, dates.</summary>
public abstract class ComparableExpr : Expr
{
    /// <summary>An expression by its text.</summary>
    protected ComparableExpr(Func<Renderer, string> text) : base(text) { }

    /// <summary><c>a &gt; b</c>.</summary>
    public Condition Gt(object? value) => new(Binary(this, ">", value), Condition.Comparison);

    /// <summary><c>a &gt;= b</c>.</summary>
    public Condition Ge(object? value) => new(Binary(this, ">=", value), Condition.Comparison);

    /// <summary><c>a &lt; b</c>.</summary>
    public Condition Lt(object? value) => new(Binary(this, "<", value), Condition.Comparison);

    /// <summary><c>a &lt;= b</c>.</summary>
    public Condition Le(object? value) => new(Binary(this, "<=", value), Condition.Comparison);

    /// <summary><c>between(a, from, to)</c>.</summary>
    public Condition Between(object? from, object? to) => new(Call("between", this, from, to), Condition.Atom);

    /// <summary><c>a &gt; b</c>.</summary>
    public static Condition operator >(ComparableExpr a, object? b) => a.Gt(b);

    /// <summary><c>a &lt; b</c>.</summary>
    public static Condition operator <(ComparableExpr a, object? b) => a.Lt(b);

    /// <summary><c>a &gt;= b</c>.</summary>
    public static Condition operator >=(ComparableExpr a, object? b) => a.Ge(b);

    /// <summary><c>a &lt;= b</c>.</summary>
    public static Condition operator <=(ComparableExpr a, object? b) => a.Le(b);
}

/// <summary>A number: a property, an operation, an aggregate.</summary>
public sealed class NumberExpr : ComparableExpr
{
    internal NumberExpr(Func<Renderer, string> text) : base(text) { }

    private NumberExpr Op(string op, object? value) => new(r => $"({Render(r)} {op} {Of(value)(r)})");

    /// <summary><c>a + b</c>.</summary>
    public NumberExpr Plus(object? value) => Op("+", value);

    /// <summary><c>a - b</c>.</summary>
    public NumberExpr Minus(object? value) => Op("-", value);

    /// <summary><c>a * b</c>.</summary>
    public NumberExpr Times(object? value) => Op("*", value);

    /// <summary><c>a / b</c>.</summary>
    public NumberExpr Div(object? value) => Op("/", value);

    /// <summary><c>a + b</c>.</summary>
    public static NumberExpr operator +(NumberExpr a, object? b) => a.Plus(b);

    /// <summary><c>a - b</c>.</summary>
    public static NumberExpr operator -(NumberExpr a, object? b) => a.Minus(b);

    /// <summary><c>a * b</c>.</summary>
    public static NumberExpr operator *(NumberExpr a, object? b) => a.Times(b);

    /// <summary><c>a / b</c>.</summary>
    public static NumberExpr operator /(NumberExpr a, object? b) => a.Div(b);

    /// <summary><c>sum(a)</c>.</summary>
    public NumberExpr Sum() => new(Call("sum", this));

    /// <summary><c>avg(a)</c>.</summary>
    public NumberExpr Avg() => new(Call("avg", this));

    /// <summary><c>max(a)</c>.</summary>
    public NumberExpr Max() => new(Call("max", this));

    /// <summary><c>min(a)</c>.</summary>
    public NumberExpr Min() => new(Call("min", this));

    /// <summary><c>round(a, decimals)</c>.</summary>
    public NumberExpr Round(int decimals) => new(Call("round", this, decimals));

    /// <summary><c>abs(a)</c>.</summary>
    public NumberExpr Abs() => new(Call("abs", this));

    /// <summary><c>ceil(a)</c>.</summary>
    public NumberExpr Ceil() => new(Call("ceil", this));

    /// <summary><c>floor(a)</c>.</summary>
    public NumberExpr Floor() => new(Call("floor", this));
}

/// <summary>A text: a property, a function of texts.</summary>
public sealed class StringExpr : ComparableExpr
{
    internal StringExpr(Func<Renderer, string> text) : base(text) { }

    /// <summary><c>like(a, pattern)</c>: <c>%</c> any text, <c>_</c> one character.</summary>
    public Condition Like(object? pattern) => new(Call("like", this, pattern), Condition.Atom);

    /// <summary><c>startsWith(a, prefix)</c>.</summary>
    public Condition StartsWith(object? prefix) => new(Call("startsWith", this, prefix), Condition.Atom);

    /// <summary><c>a.includes(part)</c>.</summary>
    public Condition Includes(object? part) => new(r => $"{Render(r)}.includes({Of(part)(r)})", Condition.Atom);

    /// <summary><c>upper(a)</c>.</summary>
    public StringExpr Upper() => new(Call("upper", this));

    /// <summary><c>lower(a)</c>.</summary>
    public StringExpr Lower() => new(Call("lower", this));

    /// <summary><c>trim(a)</c>.</summary>
    public StringExpr Trim() => new(Call("trim", this));

    /// <summary><c>substr(a, from, length)</c>.</summary>
    public StringExpr Substr(int from, int length) => new(Call("substr", this, from, length));

    /// <summary><c>concat(a, others…)</c>.</summary>
    public StringExpr Concat(params object?[] others) => new(Call("concat", [this, .. others]));

    /// <summary><c>max(a)</c>.</summary>
    public StringExpr Max() => new(Call("max", this));

    /// <summary><c>min(a)</c>.</summary>
    public StringExpr Min() => new(Call("min", this));
}

/// <summary>A date or a date with its time: a property, a function of dates.</summary>
public sealed class DateExpr : ComparableExpr
{
    internal DateExpr(Func<Renderer, string> text) : base(text) { }

    /// <summary><c>year(a)</c>.</summary>
    public NumberExpr Year() => new(Call("year", this));

    /// <summary><c>month(a)</c>.</summary>
    public NumberExpr Month() => new(Call("month", this));

    /// <summary><c>day(a)</c>.</summary>
    public NumberExpr Day() => new(Call("day", this));

    /// <summary><c>addDay(a, days)</c>.</summary>
    public DateExpr AddDay(object? days) => new(Call("addDay", this, days));

    /// <summary><c>addMonth(a, months)</c>.</summary>
    public DateExpr AddMonth(object? months) => new(Call("addMonth", this, months));

    /// <summary><c>dayDiff(a, other)</c>.</summary>
    public NumberExpr DayDiff(object? other) => new(Call("dayDiff", this, other));

    /// <summary><c>max(a)</c>.</summary>
    public DateExpr Max() => new(Call("max", this));

    /// <summary><c>min(a)</c>.</summary>
    public DateExpr Min() => new(Call("min", this));
}

/// <summary>
/// A variable of the data of the query, by its name: <c>p.Price > Var.Of("minPrice")</c> writes
/// <c>p.price > minPrice</c>, its value in the data the query runs with.
/// </summary>
public sealed partial class Var : ComparableExpr
{
    private Var(string name) : base(Path(name)) { }

    /// <summary>The variable of that name of the data.</summary>
    public static Var Of(string name) =>
        Name().IsMatch(name) ? new Var(name) : throw new ArgumentException($"a variable is a name: {name}", nameof(name));

    [GeneratedRegex("^[A-Za-z][A-Za-z0-9]*$")]
    private static partial Regex Name();
}

/// <summary>An order of a clause Sort: <c>p.name</c> or <c>desc(p.name)</c>.</summary>
public sealed class Order : Expr
{
    internal Order(Func<Renderer, string> text) : base(text) { }
}

/// <summary>Several expressions in one clause: <c>[p.customer, p.details]</c>, <c>[p.region, desc(p.name)]</c>.</summary>
public sealed class Many : Expr
{
    private Many(Func<Renderer, string> text) : base(text) { }

    /// <summary>The relations of an Include, or the orders of a Sort: <c>[a, b, …]</c>.</summary>
    public static Many Of(params Expr[] items) => new(r => "[" + string.Join(", ", items.Select(i => i.Render(r))) + "]");
}

/// <summary>
/// What each row answers (a clause Map): <c>Projection.Of("name", p.Name).And("total", p.Price.Sum())</c> writes
/// <c>{ name: p.name, total: sum(p.price) }</c>; aggregates group by the other fields.
/// </summary>
public sealed partial class Projection : Expr
{
    private readonly IReadOnlyList<(string Name, Expr Value)> fields;

    private Projection(IReadOnlyList<(string Name, Expr Value)> fields)
        : base(r => "{ " + string.Join(", ", fields.Select(f => $"{f.Name}: {f.Value.Render(r)}")) + " }") =>
        this.fields = fields;

    /// <summary>A projection of one field.</summary>
    public static Projection Of(string name, Expr value) => new Projection([]).And(name, value);

    /// <summary>The projection with another field.</summary>
    public Projection And(string name, Expr value)
    {
        if (!Field().IsMatch(name)) throw new ArgumentException($"a field is a name: {name}", nameof(name));
        return new Projection([.. fields, (name, value)]);
    }

    [GeneratedRegex("^[A-Za-z_][A-Za-z0-9_]*$")]
    private static partial Regex Field();
}

/// <summary>The functions of λORM that are not of a value: <c>count(1)</c>, <c>today()</c>, <c>now()</c>.</summary>
public static class Fn
{
    /// <summary><c>count(1)</c>: the rows of each group.</summary>
    public static NumberExpr Count() => new(_ => "count(1)");

    /// <summary><c>today()</c>.</summary>
    public static DateExpr Today() => new(_ => "today()");

    /// <summary><c>now()</c>.</summary>
    public static DateExpr Now() => new(_ => "now()");

    /// <summary>A value of the query as an expression (a variable of the query).</summary>
    public static ValueExpr Value(object? value) => new(Expr.Of(value));
}

/// <summary>
/// The metamodel of an entity on a path of a query (<c>p</c>, <c>p.category</c>): its properties as typed
/// expressions and its relations. The one of each entity is generated by <c>dgw build -l csharp</c> (or written):
/// <code>
/// public sealed class QProduct(string path) : EntityPath(path)
/// {
///     public NumberExpr Id => Number("id");
///     public StringExpr Name => Text("name");
///     public QCategory Category => One("category", p => new QCategory(p));
///     public ListPath&lt;QOrderDetail&gt; Details => Many("details", p => new QOrderDetail(p));
/// }
/// </code>
/// </summary>
public abstract class EntityPath(string path) : Expr(Path(path))
{
    private string At(string name) => $"{path}.{name}";

    /// <summary>A property of type string.</summary>
    protected StringExpr Text(string name) => new(Path(At(name)));

    /// <summary>A property of type integer or decimal.</summary>
    protected NumberExpr Number(string name) => new(Path(At(name)));

    /// <summary>A property of type date or dateTime.</summary>
    protected DateExpr Date(string name) => new(Path(At(name)));

    /// <summary>A property of type boolean: a condition.</summary>
    protected Condition Bool(string name) => new(Path(At(name)), Condition.Atom);

    /// <summary>A property of a type with no operations of its own (json, vector, point…).</summary>
    protected ValueExpr Other(string name) => new(Path(At(name)));

    /// <summary>A relation to one.</summary>
    protected E One<E>(string name, Func<string, E> meta) where E : EntityPath => meta(At(name));

    /// <summary>A relation to many.</summary>
    protected ListPath<E> Many<E>(string name, Func<string, E> meta) where E : EntityPath => new(Path(At(name)), meta);
}

/// <summary>
/// A relation to many (<c>p.details</c>) in an Include, with its own clauses:
/// <c>p.Details.Filter(d => d.Quantity >= 10).Include(d => d.Product)</c>.
/// </summary>
public sealed class ListPath<E> : Expr where E : EntityPath
{
    private readonly Func<string, E> meta;

    internal ListPath(Func<Renderer, string> text, Func<string, E> meta) : base(text) => this.meta = meta;

    private ListPath<E> Clause(string name, Func<E, Expr> body) =>
        new(r => $"{Render(r)}.{name}({r.Lambda(meta, body)})", meta);

    /// <summary>The rows it brings that meet a condition.</summary>
    public ListPath<E> Filter(Func<E, Condition> condition) => Clause("filter", condition);

    /// <summary>What each row it brings answers.</summary>
    public ListPath<E> Map(Func<E, Projection> projection) => Clause("map", projection);

    /// <summary>The rows it brings, in an order.</summary>
    public ListPath<E> Sort(Func<E, Expr> order) => Clause("sort", order);

    /// <summary>The rows it brings with their relations.</summary>
    public ListPath<E> Include(Func<E, Expr> relations) => Clause("include", relations);
}
