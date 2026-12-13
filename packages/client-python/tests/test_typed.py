import unittest

from lambdaorm_gateway.typed import (Bool, Date, Entity, Number, Relation, Text, bulk_insert, delete_all, func, query, select,
                   update_all, var)


class Categories(Entity):
    __entity__ = "Categories"
    id = Number("id")
    name = Text("name")
    products = Relation("products", "Products")


class Products(Entity):
    __entity__ = "Products"
    id = Number("id")
    name = Text("name")
    price = Number("price")
    discontinued = Bool("discontinued")
    category = Relation("category", "Categories")


class Orders(Entity):
    __entity__ = "Orders"
    id = Number("id")
    order_date = Date("orderDate")
    details = Relation("details", "OrderDetails")


class OrderDetails(Entity):
    __entity__ = "Orders.details"
    quantity = Number("quantity")
    product = Relation("product", "Products")


class TypedTest(unittest.TestCase):
    def test_values_are_variables(self):
        q = (query(Products)
             .filter((Products.price > 10) & ((Products.category.name == "Beverages") | ~Products.discontinued))
             .sort(Products.category.name.asc(), Products.price.desc())
             .page(1, 20))
        text, values = q.build()
        self.assertEqual(text, "Products.filter(p => ((p.price > _v1) && ((p.category.name == _v2) || !(p.discontinued))))"
                               ".sort(p => [asc(p.category.name), desc(p.price)]).page(1, 20)")
        self.assertEqual(values, {"_v1": 10, "_v2": "Beverages"})

    def test_functions_maps_and_includes(self):
        q = (query(Products)
             .filter(Products.name.upper().starts_with("CH") & Products.id.in_([1, 2]) & (Products.category.id == None)
                     & Products.price.between(var("low"), var("high")))
             .having(func.count(Products.id) > 5)
             .map(select(Products.category.name, products=func.count(Products.id), avg=func.round(func.avg(Products.price), 2))))
        self.assertEqual(q.text, "Products.filter(p => (((startsWith(upper(p.name), _v1) && in(p.id, [_v2, _v3]))"
                                 " && isNull(p.category.id)) && between(p.price, low, high)))"
                                 ".having(p => (count(p.id) > _v4))"
                                 ".map(p => {name: p.category.name, products: count(p.id), avg: round(avg(p.price), _v5)})")
        o = (query(Orders)
             .filter(func.year(Orders.order_date) == 1997)
             .include(Orders.details.filter(OrderDetails.quantity * OrderDetails.product.price >= var("total"))
                      .sort(OrderDetails.quantity).include(OrderDetails.product)))
        self.assertEqual(o.text, "Orders.filter(p => (year(p.orderDate) == _v1))"
                                 ".include(p => p.details.filter(q => ((q.quantity * q.product.price) >= total))"
                                 ".sort(q => q.quantity).include(q => q.product))")

    def test_writes(self):
        self.assertEqual(delete_all(Products).filter(Products.price < 1).text, "Products.deleteAll().filter(p => (p.price < _v1))")
        self.assertEqual(update_all(Products, select(price=Products.price * 1.1)).filter(Products.id == var("id")).text,
                         "Products.updateAll({price: (p.price * _v1)}).filter(p => (p.id == id))")
        self.assertEqual(bulk_insert(Orders).include(Orders.details).text, "Orders.bulkInsert().include(p => p.details)")

    def test_guards(self):
        with self.assertRaises(ValueError):
            var("a) || true")
        with self.assertRaises(ValueError):
            select(**{"a: 1, b": Products.id})
        with self.assertRaises(AttributeError):
            func.drop_table(Products.id)
        with self.assertRaises(TypeError):
            if Products.price > 1:
                pass


class RepositoryTest(unittest.TestCase):
    def test_the_values_go_with_the_data(self):
        from lambdaorm_gateway.repository import Repository

        class Client:
            def execute(self, text, data, options):
                self.sent = (text, data, options)
                return [{"id": 1}]

        client = Client()
        products = Repository(client, "Products", factory=lambda row: row["id"])
        rows = products.fetch(query(Products).filter(Products.price > var("min")).filter(Products.name == "Chai"),
                              {"min": 10})
        self.assertEqual(rows, [1])
        self.assertEqual(client.sent, ("Products.filter(p => (p.price > min)).filter(p => (p.name == _v1))",
                                       {"min": 10, "_v1": "Chai"}, None))
        with self.assertRaises(TypeError):
            products.run(query(Products).filter(Products.id == 1), [1])


if __name__ == "__main__":
    unittest.main()
