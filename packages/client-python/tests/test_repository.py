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
            if query.startswith("Categories.update") or "deleteAll" in query or "updateAll" in query:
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
            ],
        )
        self.assertEqual(server.requests[0].body["options"], {"view": "shop.backend"})
        self.assertEqual(categories.query().filter("p => p.id == id").text(), "Categories.filter(p => p.id == id)")


if __name__ == "__main__":
    unittest.main()
