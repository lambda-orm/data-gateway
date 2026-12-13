using LambdaOrm.DataGateway.Typed;
using Xunit;

namespace LambdaOrm.DataGateway.Tests;

public sealed class QCategory(string path) : EntityPath(path)
{
    public NumberExpr Id => Number("id");
    public StringExpr Name => Text("name");
    public ListPath<QProduct> Products => Many("products", p => new QProduct(p));
}

public sealed class QProduct(string path) : EntityPath(path)
{
    public NumberExpr Id => Number("id");
    public StringExpr Name => Text("name");
    public NumberExpr Price => Number("price");
    public Condition Discontinued => Bool("discontinued");
    public QCategory Category => One("category", p => new QCategory(p));
}

public sealed class QOrder(string path) : EntityPath(path)
{
    public NumberExpr Id => Number("id");
    public DateExpr OrderDate => Date("orderDate");
    public ListPath<QDetail> Details => Many("details", p => new QDetail(p));
}

public sealed class QDetail(string path) : EntityPath(path)
{
    public NumberExpr Quantity => Number("quantity");
    public QProduct Product => One("product", p => new QProduct(p));
}

public record Product(int Id, string Name);

public class TypedQueryTests
{
    private static async Task<(FakeHandler, GatewayClient)> Client(params (int, string)[] answers)
    {
        var handler = new FakeHandler(answers);
        var gw = await GatewayClient.ConnectAsync("http://gw/lab", new GatewayOptions { HttpClient = new HttpClient(handler), Environment = _ => null });
        return (handler, gw);
    }

    [Fact]
    public async Task ConditionsWriteTheirValuesAsVariables()
    {
        var (_, gw) = await Client();
        await using var _gw = gw;
        var q = new Repository<Product>(gw, "Products").Query(p => new QProduct(p))
            .Filter(p => p.Price > 10 & (p.Category.Name.Eq("Beverages") | !p.Discontinued))
            .Sort(p => Many.Of(p.Category.Name, p.Price.Desc()))
            .Page(1, 20);
        Assert.Equal("Products.filter(p => p.price > _v1 && (p.category.name == _v2 || !p.discontinued))"
            + ".sort(p => [p.category.name, desc(p.price)]).page(1, 20)", q.Text);
        Assert.Equal(10, q.Values["_v1"]);
        Assert.Equal("{\"min\":3,\"_v1\":10,\"_v2\":\"Beverages\"}", q.Data(new { min = 3 }).ToJsonString());
    }

    [Fact]
    public async Task FunctionsNullsListsAndVariablesOfTheData()
    {
        var (_, gw) = await Client();
        await using var _gw = gw;
        var q = new Repository<Product>(gw, "Products").Query(p => new QProduct(p))
            .Filter(p => p.Name.Upper().StartsWith("CH") & p.Id.In(new[] { 1, 2 }) & p.Category.Id.Eq(null)
                & p.Price.Between(Var.Of("low"), Var.Of("high")) & p.Name.Like("%a_"));
        Assert.Equal("Products.filter(p => startsWith(upper(p.name), _v1) && in(p.id, _v2) && isNull(p.category.id)"
            + " && between(p.price, low, high) && like(p.name, _v3))", q.Text);
        Assert.Throws<ArgumentException>(() => Var.Of("a) || true"));
        Assert.Throws<ArgumentException>(() => Projection.Of("a: 1, b", Fn.Count()));
    }

    [Fact]
    public async Task MapsIncludesAndArithmetic()
    {
        var (_, gw) = await Client();
        await using var _gw = gw;
        var products = new Repository<Product>(gw, "Products").Query(p => new QProduct(p))
            .Having(p => p.Price.Max() > 50)
            .Map(p => Projection.Of("category", p.Category.Name).And("products", Fn.Count()).And("avg", p.Price.Avg().Round(2)))
            .Sort(p => p.Category.Name);
        Assert.Equal("Products.having(p => max(p.price) > _v1)"
            + ".map(p => { category: p.category.name, products: count(1), avg: round(avg(p.price), _v2) })"
            + ".sort(p => p.category.name)", products.Text);
        var orders = new Repository<Product>(gw, "Orders").Query(o => new QOrder(o))
            .Filter(o => o.OrderDate.Year().Eq(1997))
            .Include(o => o.Details.Filter(d => d.Quantity * d.Product.Price >= Var.Of("total")).Sort(d => d.Quantity).Include(d => d.Product));
        Assert.Equal("Orders.filter(p => year(p.orderDate) == _v1)"
            + ".include(p => p.details.filter(q1 => (q1.quantity * q1.product.price) >= total).sort(q2 => q2.quantity).include(q3 => q3.product))", orders.Text);
    }

    [Fact]
    public async Task ItRunsWithItsValuesInTheData()
    {
        var (handler, gw) = await Client((200, "[{\"id\":1,\"name\":\"Chai\"}]"), (200, "3"));
        await using var _gw = gw;
        var products = new Repository<Product>(gw, "Products");
        var first = await products.Query(p => new QProduct(p)).Filter(p => p.Id.Eq(1)).FirstAsync();
        Assert.Equal("Chai", first!.Name);
        Assert.Equal("Products.filter(p => p.id == _v1)", handler.Seen[0].Body!["query"]!.GetValue<string>());
        Assert.Equal(1, handler.Seen[0].Body!["data"]!["_v1"]!.GetValue<int>());
        Assert.Equal(3, await products.Query(p => new QProduct(p)).Filter(p => p.Price < 1).DeleteAllAsync());
        Assert.Equal("Products.deleteAll().filter(p => p.price < _v1)", handler.Seen[1].Body!["query"]!.GetValue<string>());
    }
}
