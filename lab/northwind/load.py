#!/usr/bin/env python3
"""The tables of northwind and its data (packages/conformance/data.json), through the gateway. It writes in the stage
cqrs: each entity goes to the engine of its area, and the listener writes it in insights. What is there already stays.
At the end, it compares what each engine has with what insights has."""
import json
import os
import pathlib
import sys
import time
import urllib.error
import urllib.request

API, MANAGEMENT = "http://127.0.0.1:19791", "http://127.0.0.1:19792"
DATA = pathlib.Path(__file__).resolve().parents[2] / "packages/conformance/data.json"
AREAS = {
    "Oracle": ["Customers", "Employees", "Shippers"],
    "MariaDB": ["Categories", "Suppliers", "Products"],
    "MongoDB": ["Orders", "Orders.details"],
}
headers = {"X-Api-Key": os.environ.get("LAB_ADMIN_KEY", "northwind-lab-admin-key"), "Content-Type": "application/json"}


def ask(method, url, body=None):
    data = None if body is None else json.dumps(body).encode()
    try:
        with urllib.request.urlopen(urllib.request.Request(url, data, headers, method=method), timeout=120) as answer:
            text = answer.read()
    except urllib.error.HTTPError as error:
        sys.exit(f"{method} {url}: {error.code} {error.read().decode()[:800]}")
    return json.loads(text) if text else None


def execute(query, data=None, stage="cqrs"):
    return ask("POST", f"{API}/northwind/execute", {"query": query, "data": data or {}, "options": {"stage": stage}})


def count(entity, stage):
    found = execute(f"{entity}.map(p => ({{ n: count(1) }}))", stage=stage)
    return found[0]["n"] if found else 0


def create_tables(stage):
    commands = f"{MANAGEMENT}/admin/workspaces/northwind"
    preview = ask("POST", f"{commands}/commands/push/preview", {"stage": stage})
    if not any(source["sentences"] for source in preview.get("sentences", [])):
        return
    job = ask("POST", f"{commands}/commands/push", {"stage": stage, "previewId": preview["previewId"]})
    for _ in range(240):
        if job.get("status") not in ("queued", "pending", "running"):
            break
        time.sleep(0.5)
        job = ask("GET", f"{commands}/jobs/{job['id']}")
    if job.get("status") not in ("done", "succeeded", "completed", "ok"):
        sys.exit(f"the tables of {stage}: {json.dumps(job)[:1500]}")


def load():
    rows = {entity["entity"]: entity["rows"] for entity in json.loads(DATA.read_text())["entities"]}
    for customer in rows["Customers"]:
        # what these data call phone is the title of the contact
        customer["contactTitle"] = customer.pop("phone", None)
    # who each one reports to may come after: it is written when all of them are there
    chiefs = [(e["id"], e.pop("reportsToId")) for e in rows["Employees"] if e.get("reportsToId")]
    for entity in ["Categories", "Suppliers", "Products", "Customers", "Employees", "Shippers"]:
        execute(f"{entity}.bulkInsert()", rows[entity])
    for employee, chief in chiefs:
        execute("Employees.update(p => ({ reportsToId: chief })).filter(p => p.id == id)", {"id": employee, "chief": chief})
    for at in range(0, len(rows["Orders"]), 100):
        execute("Orders.bulkInsert().include(p => p.details)", rows["Orders"][at : at + 100])


headers["X-Data-Gateway-Session"] = ask("POST", f"{MANAGEMENT}/sessions")["token"]
create_tables("default")
create_tables("insights")
if count("Categories", "default"):
    print("northwind has its data: left as it is")
else:
    load()
different = False
for engine, entities in AREAS.items():
    for entity in entities:
        written, read = count(entity, "default"), count(entity, "insights")
        different |= written != read
        print(f"{engine:8} {entity:15} {written:5}   insights {read:5}{'   DIFFERENT' if written != read else ''}")
sys.exit(1 if different else 0)
