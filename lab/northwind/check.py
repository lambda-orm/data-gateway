#!/usr/bin/env python3
"""CQRS, checked: the same rows in the engines and in insights, and what is written in cqrs is in both. It leaves the
data as they were."""
import json
import os
import sys
import urllib.error
import urllib.request

API = "http://127.0.0.1:19791/northwind"
failed = []


def ask(path, body):
    request = urllib.request.Request(f"{API}/{path}", json.dumps(body).encode(), {"X-Api-Key": os.environ.get("LAB_ADMIN_KEY", "northwind-lab-admin-key"), "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(request, timeout=60) as answer:
            return json.loads(answer.read() or b"null")
    except urllib.error.HTTPError as error:
        return {"failed": error.code, "text": error.read().decode()[:300]}


def execute(query, stage, **data):
    return ask("execute", {"query": query, "data": data, "options": {"stage": stage}})


def check(what, ok, detail=""):
    print("ok  " if ok else "FAIL", what, "" if ok else str(detail)[:600])
    if not ok:
        failed.append(what)


def plain(value):
    """A null is as if it weren't there, and a number is the same as 1 and as 1.0"""
    if isinstance(value, dict):
        return {k: plain(v) for k, v in sorted(value.items()) if v is not None}
    if isinstance(value, list):
        return [plain(v) for v in value]
    return float(value) if isinstance(value, (int, float)) and not isinstance(value, bool) else value


def difference(a, b):
    if isinstance(a, list) and isinstance(b, list):
        return next(((x, y) for x, y in zip(a, b) if x != y), (len(a), len(b)))
    return a, b


for entity in ["Customers", "Employees", "Shippers", "Categories", "Suppliers", "Products", "Orders", "Orders.details"]:
    # in the order of here: each engine has its own for the texts
    rows = [plain(execute(entity, stage)) for stage in ("default", "insights")]
    rows = [sorted(r, key=lambda row: json.dumps(row, sort_keys=True)) if isinstance(r, list) else r for r in rows]
    check(f"{entity}: the same rows in both", isinstance(rows[0], list) and bool(rows[0]) and rows[0] == rows[1], difference(*rows))

query = ("Orders.filter(p => p.id == id).include(p => [p.customer.map(p => p.name), p.employee.map(p => p.lastName), "
         "p.details.include(p => p.product.include(p => p.category.map(p => p.name)).map(p => p.name)).map(p => [p.productId, p.quantity])]).map(p => [p.id, p.freight])")
across, single = plain(execute(query, "default", id=1)), plain(execute(query, "cqrs", id=1))
check("an order with its customer, employee, details, products and categories: the same", bool(across) and across == single, (across, single))

SHIPPER = "Shippers.filter(p => p.name == name)"
execute("Shippers.delete().filter(p => p.name == name)", "cqrs", name="Lab CQRS")
for what, write, data, phone in [
    ("an insert", "Shippers.insert()", {"phone": "1"}, "1"),
    ("an update", "Shippers.update(p => ({ phone: phone })).filter(p => p.name == name)", {"phone": "2"}, "2"),
    ("a delete", "Shippers.delete().filter(p => p.name == name)", {}, None),
]:
    done = execute(write, "cqrs", name="Lab CQRS", **data)
    found = [execute(SHIPPER, stage, name="Lab CQRS") for stage in ("default", "insights")]
    check(f"{what} in cqrs is in Oracle and in insights", all(isinstance(f, list) and [r.get("phone") for r in f] == ([phone] if phone else []) for f in found), (done, found))

# only in insights, one with the same name: the listener can't write it there, and the write in Oracle is undone
execute("Shippers.insert()", "insights", name="Lab CQRS", phone="9")
refused = execute("Shippers.insert()", "cqrs", name="Lab CQRS", phone="1")
check("what insights refuses isn't written in Oracle either", isinstance(refused, dict) and "failed" in refused and execute(SHIPPER, "default", name="Lab CQRS") == [], refused)
execute("Shippers.delete().filter(p => p.name == name)", "insights", name="Lab CQRS")
sys.exit(1 if failed else 0)
