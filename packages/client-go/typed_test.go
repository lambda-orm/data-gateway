package gateway_test

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	gateway "github.com/lambda-orm/data-gateway/packages/client-go"
	"github.com/lambda-orm/data-gateway/packages/client-go/query"
)

type QCategory struct {
	query.Entity
	ID   query.Number
	Name query.String
}

func NewQCategory(path string) QCategory {
	e := query.NewEntity(path)
	return QCategory{Entity: e, ID: e.Number("id"), Name: e.String("name")}
}

type QProduct struct {
	query.Entity
	ID           query.Number
	Name         query.String
	Price        query.Number
	Discontinued query.Condition
}

func NewQProduct(path string) QProduct {
	e := query.NewEntity(path)
	return QProduct{Entity: e, ID: e.Number("id"), Name: e.String("name"), Price: e.Number("price"), Discontinued: e.Bool("discontinued")}
}

func (q QProduct) Category() QCategory { return NewQCategory(q.At("category")) }

type QOrder struct {
	query.Entity
	ID        query.Number
	OrderDate query.Date
}

func NewQOrder(path string) QOrder {
	e := query.NewEntity(path)
	return QOrder{Entity: e, ID: e.Number("id"), OrderDate: e.Date("orderDate")}
}

func (q QOrder) Details() query.List[QDetail] { return query.NewList(q.At("details"), NewQDetail) }

type QDetail struct {
	query.Entity
	Quantity query.Number
}

func NewQDetail(path string) QDetail {
	e := query.NewEntity(path)
	return QDetail{Entity: e, Quantity: e.Number("quantity")}
}

func (q QDetail) Product() QProduct { return NewQProduct(q.At("product")) }

type product struct {
	ID   int    `json:"id"`
	Name string `json:"name"`
}

func offline(t *testing.T) *gateway.Client {
	t.Helper()
	client, err := gateway.Connect(context.Background(), "http://127.0.0.1:1/lab")
	if err != nil {
		t.Fatal(err)
	}
	return client
}

func TestTypedConditionsWriteTheirValuesAsVariables(t *testing.T) {
	products := gateway.NewRepository[product](offline(t), "Products", gateway.RepositoryOptions{})
	q := gateway.Typed(products, NewQProduct).
		Filter(func(p QProduct) query.Condition {
			return p.Price.Gt(10).And(p.Category().Name.Eq("Beverages").Or(p.Discontinued.Not()))
		}).
		Sort(func(p QProduct) query.Expr { return query.Many(p.Category().Name, p.Price.Desc()) }).
		Page(1, 20)
	want := "Products.filter(p => p.price > _v1 && (p.category.name == _v2 || !p.discontinued))" +
		".sort(p => [p.category.name, desc(p.price)]).page(1, 20)"
	if q.Text() != want {
		t.Fatalf("\n got %s\nwant %s", q.Text(), want)
	}
	data, err := q.Data(map[string]any{"min": 3})
	if err != nil || data["min"] != float64(3) || data["_v1"] != 10 || data["_v2"] != "Beverages" {
		t.Fatalf("data %v %v", data, err)
	}
	if _, err := q.Data([]int{1}); err == nil {
		t.Fatal("the data of a typed query is an object")
	}
}

func TestTypedFunctionsMapsAndIncludes(t *testing.T) {
	products := gateway.NewRepository[product](offline(t), "Products", gateway.RepositoryOptions{})
	q := gateway.Typed(products, NewQProduct).
		Filter(func(p QProduct) query.Condition {
			return query.All(p.Name.Upper().StartsWith("CH"), p.ID.In([]int{1, 2}), p.Category().ID.Eq(nil),
				p.Price.Between(query.Var("low"), query.Var("high")))
		}).
		Having(func(p QProduct) query.Condition { return p.Price.Max().Gt(50) }).
		Map(func(p QProduct) query.Projection {
			return query.Project("category", p.Category().Name).And("products", query.Count()).And("avg", p.Price.Avg().Round(2))
		})
	want := "Products.filter(p => startsWith(upper(p.name), _v1) && in(p.id, _v2) && isNull(p.category.id) && between(p.price, low, high))" +
		".having(p => max(p.price) > _v3).map(p => { category: p.category.name, products: count(1), avg: round(avg(p.price), _v4) })"
	if q.Text() != want {
		t.Fatalf("\n got %s\nwant %s", q.Text(), want)
	}
	orders := gateway.NewRepository[product](offline(t), "Orders", gateway.RepositoryOptions{})
	o := gateway.Typed(orders, NewQOrder).
		Filter(func(o QOrder) query.Condition { return o.OrderDate.Year().Eq(1997) }).
		Include(func(o QOrder) query.Expr {
			return o.Details().
				Filter(func(d QDetail) query.Condition { return d.Quantity.Times(d.Product().Price).Ge(query.Var("total")) }).
				Sort(func(d QDetail) query.Expr { return d.Quantity }).
				Include(func(d QDetail) query.Expr { return d.Product() })
		})
	want = "Orders.filter(p => year(p.orderDate) == _v1)" +
		".include(p => p.details.filter(q1 => (q1.quantity * q1.product.price) >= total).sort(q2 => q2.quantity).include(q3 => q3.product))"
	if o.Text() != want {
		t.Fatalf("\n got %s\nwant %s", o.Text(), want)
	}
	defer func() {
		if recover() == nil {
			t.Fatal("a variable is a name")
		}
	}()
	query.Var("a) || true")
}

func TestTypedRunsWithItsValuesInTheData(t *testing.T) {
	var seen []map[string]any
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body map[string]any
		_ = json.NewDecoder(r.Body).Decode(&body)
		seen = append(seen, body)
		w.Header().Set("Content-Type", "application/json")
		if len(seen) == 1 {
			_, _ = w.Write([]byte(`[{"id":1,"name":"Chai"}]`))
		} else {
			_, _ = w.Write([]byte(`3`))
		}
	}))
	defer server.Close()
	client, err := gateway.Connect(context.Background(), server.URL+"/lab")
	if err != nil {
		t.Fatal(err)
	}
	products := gateway.NewRepository[product](client, "Products", gateway.RepositoryOptions{})
	first, err := gateway.Typed(products, NewQProduct).Filter(func(p QProduct) query.Condition { return p.ID.Eq(1) }).First(context.Background())
	if err != nil || first == nil || first.Name != "Chai" {
		t.Fatalf("first %v %v", first, err)
	}
	if seen[0]["query"] != "Products.filter(p => p.id == _v1)" || seen[0]["data"].(map[string]any)["_v1"] != float64(1) {
		t.Fatalf("seen %v", seen[0])
	}
	n, err := gateway.Typed(products, NewQProduct).Filter(func(p QProduct) query.Condition { return p.Price.Lt(1) }).DeleteAll(context.Background())
	if err != nil || n != 3 || seen[1]["query"] != "Products.deleteAll().filter(p => p.price < _v1)" {
		t.Fatalf("deleteAll %v %v %v", n, err, seen[1])
	}
}
