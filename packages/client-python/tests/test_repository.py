import unittest
from dataclasses import dataclass

from lambdaorm_gateway import Repository, connect
from tests.fake import NO_ENV, FakeServer, Reply


@dataclass
class Category:
    id: int = 0
    name: str = ""


class RepositoryTest(unittest.TestCase):
    def test_texts_and_data(self):
        answers = {"first": [{"id": 1, "name": "Beverages"}], "count": 2, "list": [{"id": 1, "name": "a"}, {"id": 2, "name": "b"}]}

        def handler(s):
            query = s.body["query"]
            if ".first()" in query:
                return Reply(200, answers["first"])
            if query.startswith("Categories.update") or "deleteAll" in query or "bulkDelete" in query or "updateAll" in query:
                return Reply(200, answers["count"])
            if "bulkInsert" in query:
                return Reply(200, [1, 1])
            return Reply(200, answers["list"])

        server = FakeServer(handler)
        self.addCleanup(server.close)
        c = connect(server.url + "/northwind", env=NO_ENV)
        self.addCleanup(c.close)
        categories = Repository(c, "Categories", view="shop.backend", factory=lambda row: Category(**row))
        first = categories.query().filter("p => p.name == name").include("p => p.products").first({"name": "Beverages"})
        self.assertEqual(first, Category(1, "Beverages"))
        self.assertEqual(categories.update(Category(1, "Drinks"), "p => p.products"), 2)
        self.assertEqual(categories.query().filter("p => p.id > id").delete_all({"id": 10}), 2)
        self.assertEqual(categories.query().filter("p => p.id == id").update_all("p => { name: name }", {"id": 1, "name": "x"}), 2)
        rows = categories.query().map("p => p.name").sort("p => desc(p.name)").page(2, 10).list()
        self.assertEqual(rows, [Category(1, "a"), Category(2, "b")])
        categories.bulk_insert([Category(0, "x"), {"name": "y"}])
        self.assertEqual(categories.bulk_delete([Category(1, "x"), {"id": 2}], "p => p.products"), 2)
        queries = [(r.body["query"], r.body["data"]) for r in server.requests]
        self.assertEqual(
            queries,
            [
                ("Categories.first().filter(p => p.name == name).include(p => p.products)", {"name": "Beverages"}),
                ("Categories.update().include(p => p.products)", {"id": 1, "name": "Drinks"}),
                ("Categories.deleteAll().filter(p => p.id > id)", {"id": 10}),
                ("Categories.updateAll(p => { name: name }).filter(p => p.id == id)", {"id": 1, "name": "x"}),
                ("Categories.map(p => p.name).sort(p => desc(p.name)).page(2, 10)", {}),
                ("Categories.bulkInsert()", [{"id": 0, "name": "x"}, {"name": "y"}]),
                ("Categories.bulkDelete().include(p => p.products)", [{"id": 1, "name": "x"}, {"id": 2}]),
            ],
        )
        self.assertEqual(server.requests[0].body["options"], {"view": "shop.backend"})
        self.assertEqual(categories.query().filter("p => p.id == id").text(), "Categories.filter(p => p.id == id)")


if __name__ == "__main__":
    unittest.main()


@dataclass
class Total:
    category: str = ""
    products: int = 0


class FactoryTest(unittest.TestCase):
    """The results of the text queries made by a factory: the client, a repository, its queries, a transaction."""

    def test_execute_with_a_factory(self):
        def handler(s):
            if s.path.endswith("/executeScript") or "script" in s.body:
                return Reply(200, {"category": "x", "products": 1})
            return Reply(200, [{"category": "Beverages", "products": 12}, {"category": "Seafood", "products": 12}])

        server = FakeServer(handler)
        self.addCleanup(server.close)
        c = connect(server.url + "/northwind", env=NO_ENV)
        self.addCleanup(c.close)
        totals = [Total("Beverages", 12), Total("Seafood", 12)]
        text = "Products.map(p => { category: p.category.name, products: count(p.id) })"
        made = lambda row: Total(**row)  # noqa: E731
        self.assertEqual(c.execute(text, factory=made), totals)
        self.assertEqual(c.execute(text)[0], {"category": "Beverages", "products": 12})
        self.assertEqual(c.execute_script("Products.first(p => p.id)", factory=made), Total("x", 1))
        products = Repository(c, "Products")
        query = products.query().map("p => { category: p.category.name, products: count(p.id) }")
        self.assertEqual(query.execute(factory=made), totals)
        self.assertEqual(products.execute(".map(p => { category: p.category.name, products: count(p.id) })", factory=made), totals)
