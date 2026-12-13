"""The conformance suite (packages/conformance) with the Python client: every case on the five transports, through the
public API of the client, and the subscriptions on ws. ``scripts/python.sh conformance/run.py`` with the environment
of the suite up (packages/conformance/README.md).

    scripts/python.sh conformance/run.py [--transport http,ws,mcp+http,mcp+sse,mcp+ws] [--case <text in the name>]
"""

from __future__ import annotations

import argparse
import base64
import glob
import hashlib
import hmac
import json
import os
import re
import sys
import threading
import time
from typing import Any, Callable, Optional

from lambdaorm_gateway import Client, GatewayError, QueryOptions, ScriptOptions, Transaction, connect
from lambdaorm_gateway.options import FileUploadRequest

SCHEMA = "northwind"
TRANSPORTS = ["http", "ws", "mcp+http", "mcp+sse", "mcp+ws"]


def connections() -> dict[str, str]:
    host = os.environ.get("CONFORMANCE_HOST") or "127.0.0.1"
    return {
        "http": f"http://{host}:19080/{SCHEMA}",
        "ws": f"ws://{host}:19083/{SCHEMA}",
        "mcp+http": f"mcp+http://{host}:19081/{SCHEMA}",
        "mcp+sse": f"mcp+sse://{host}:19081/{SCHEMA}",
        "mcp+ws": f"mcp+ws://{host}:19082/{SCHEMA}",
    }


KEYS = {"reader": "conformance-reader-key", "backend": "conformance-backend-key"}

# the JWT of the suite (runner/index.mjs): HS256 with this secret; public, only for tests
JWT_SECRET = b"conformance-jwt-secret-of-32-bytes!!"
JWT_ISSUER = "https://conformance.lambdaorm"
JWT_AUDIENCE = "data-gateway"


def b64(value: Any) -> str:
    text = json.dumps(value, separators=(",", ":")).encode()
    return base64.urlsafe_b64encode(text).rstrip(b"=").decode()


def jwt(sub: str, roles: list[str], expires_in: int, claims: dict[str, Any]) -> str:
    now = int(time.time())
    payload = {"iss": JWT_ISSUER, "aud": JWT_AUDIENCE, "sub": sub, "roles": roles, "tenant": "conformance", "iat": now, "exp": now + expires_in}
    payload.update(claims)
    unsigned = b64({"alg": "HS256", "typ": "JWT"}) + "." + b64(payload)
    signature = hmac.new(JWT_SECRET, unsigned.encode(), hashlib.sha256).digest()
    return unsigned + "." + base64.urlsafe_b64encode(signature).rstrip(b"=").decode()


def credential_of(name: str) -> dict[str, Any]:
    """How a credential of a case is sent: the options of connect (an API key, a token or a user)."""
    tokens = {
        "jwtReader": lambda: jwt("jwt-reader", ["northwind.shop.reader"], 600, {}),
        "jwtBackend": lambda: jwt("jwt-backend", ["northwind.shop.backend"], 600, {}),
        "jwtExpired": lambda: jwt("jwt-reader", ["northwind.shop.reader"], -120, {}),
        "jwtSales": lambda: jwt("jwt-sales", ["northwind.sales.reader"], 600, {"country": "Germany"}),
        "jwtSeller": lambda: jwt("jwt-seller", ["northwind.shop.seller"], 600, {"country": "Germany"}),
        "jwtCustomer": lambda: jwt("jwt-customer", ["northwind.shop.customer"], 600, {"country": "Germany"}),
    }
    # nothing of the environment: only the credential of the case
    none = {"api_key": "", "token": "", "basic": None}
    if name in tokens:
        return {**none, "token": tokens[name]()}
    if name == "basicReader":
        return {**none, "basic": ("basic-reader", "conformance-basic-password")}
    if name == "basicWrong":
        return {**none, "basic": ("basic-reader", "not-its-password")}
    return {**none, "api_key": KEYS.get(name, "")}


# the transactions the cases began, by their id
transactions: dict[str, Transaction] = {}

# ------------------------------------------------------------------------------------------------------------- the cases


def cases_dir() -> str:
    return os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "conformance", "cases")


def skipped(case: dict) -> bool:
    """The case requires a feature that CONFORMANCE_SKIP leaves out (a gateway without it)."""
    skip = {feature.strip() for feature in os.environ.get("CONFORMANCE_SKIP", "").split(",") if feature.strip()}
    return any(required in skip for required in case.get("requires") or [])


def load_cases() -> list[dict]:
    out: list[dict] = []
    for file in sorted(glob.glob(os.path.join(cases_dir(), "*.json"))):
        with open(file, encoding="utf-8") as f:
            try:
                cases = json.load(f)
            except ValueError as error:
                raise SystemExit(f"{file}: {error}") from error
        out.extend(case for case in cases if not skipped(case))
    return out


def steps_of(case: dict) -> list[dict]:
    if case.get("steps") is not None:
        return case["steps"]
    return [{key: case[key] for key in ("operation", "args", "expect", "mcp") if key in case}]


REF = re.compile(r"^\$(\d+)((?:\.\w+)*)$")


def resolve(value: Any, results: list[Any], transport: str) -> Any:
    """"$0", "$1"… is the result of that step ("$0.id" a field of it); "$transport" the name of the transport."""
    if isinstance(value, str):
        if value == "$transport":
            return transport
        m = REF.match(value)
        if m:
            i = int(m.group(1))
            if i >= len(results):
                return None
            out = results[i]
            for key in m.group(2).split(".")[1:]:
                out = out.get(key) if isinstance(out, dict) else None
            return out
        return value.replace("$transport", transport)
    if isinstance(value, list):
        return [resolve(item, results, transport) for item in value]
    if isinstance(value, dict):
        return {key: resolve(item, results, transport) for key, item in value.items()}
    return value


# ------------------------------------------------------------------------------------------------------- the operations


def query_options(value: Any) -> Optional[QueryOptions]:
    if not isinstance(value, dict):
        return None
    return QueryOptions(
        stage=value.get("stage", ""),
        view=value.get("view", ""),
        chunk_size=value.get("chunkSize", 0),
        try_all_can=value.get("tryAllCan", False),
        context=value.get("context"),
        max_rows=value.get("maxRows", 0),
        include_null=value.get("includeNull", False),
        include_empty=value.get("includeEmpty", False),
        batch_size=value.get("batchSize", 0),
    )


def script_options(value: Any) -> Optional[ScriptOptions]:
    options = query_options(value)
    if options is None:
        return None
    return ScriptOptions(**vars(options), timeout=value.get("timeout", 0), max_iterations=value.get("maxIterations", 0))


def s(a: dict, key: str) -> str:
    value = a.get(key)
    return value if isinstance(value, str) else ""


def op_stream(c: Client, a: dict) -> Any:
    """Its batches in one list; take: stop once it has that many (close stops the read in the gateway)."""
    take = a.get("take")
    rows: list[Any] = []
    with c.stream(s(a, "query"), a.get("data"), query_options(a.get("options"))) as stream:
        for batch in stream:
            rows.extend(batch)
            if isinstance(take, (int, float)) and len(rows) >= take:
                return rows[: int(take)]
    return rows


def op_execute(c: Client, a: dict) -> Any:
    if s(a, "transaction"):
        return transactions[s(a, "transaction")].execute(s(a, "query"), a.get("data"), query_options(a.get("options")))
    return c.execute(s(a, "query"), a.get("data"), query_options(a.get("options")))


def op_execute_script(c: Client, a: dict) -> Any:
    if s(a, "transaction"):
        return transactions[s(a, "transaction")].execute_script(s(a, "script"), a.get("data"), script_options(a.get("options")))
    return c.execute_script(s(a, "script"), a.get("data"), script_options(a.get("options")))


def op_begin(c: Client, a: dict) -> Any:
    tx = c.begin()
    transactions[tx.id] = tx
    return {"id": tx.id}


def op_file_upload(c: Client, a: dict) -> Any:
    size = a.get("size")
    return c.files.upload(s(a, "entity"), s(a, "property"), FileUploadRequest(size=int(size or 0), name=s(a, "name"), type=s(a, "type")))


# each operation of the cases as the public API of the client does it
OPERATIONS: dict[str, Callable[[Client, dict], Any]] = {
    "stream": op_stream,
    "execute": op_execute,
    "executeScript": op_execute_script,
    "transactionBegin": op_begin,
    "transactionCommit": lambda c, a: transactions[s(a, "id")].commit(),
    "transactionRollback": lambda c, a: transactions[s(a, "id")].rollback(),
    "plan": lambda c, a: c.plan(s(a, "query"), query_options(a.get("options"))),
    "metadata": lambda c, a: c.metadata(s(a, "query")),
    "model": lambda c, a: c.model(s(a, "query")),
    "parameters": lambda c, a: c.parameters(s(a, "query")),
    "constraints": lambda c, a: c.constraints(s(a, "query")),
    "queries": lambda c, a: c.queries(),
    "query": lambda c, a: c.query(s(a, "name"), a.get("data"), query_options(a.get("options"))),
    "callProcedure": lambda c, a: c.call_procedure(s(a, "name"), a.get("parameters"), query_options(a.get("options"))),
    "schemaVersion": lambda c, a: c.schema.version(),
    "domain": lambda c, a: c.schema.domain(),
    "entities": lambda c, a: c.schema.entities(),
    "entity": lambda c, a: c.schema.entity(s(a, "entity")),
    "search": lambda c, a: c.schema.search(s(a, "text")),
    "describe": lambda c, a: c.schema.describe(a.get("entities") or []),
    "enums": lambda c, a: c.schema.enums(),
    "enum": lambda c, a: c.schema.enum(s(a, "enum")),
    "sources": lambda c, a: c.schema.sources(),
    "source": lambda c, a: c.schema.source(s(a, "source")),
    "mappings": lambda c, a: c.schema.mappings(),
    "mapping": lambda c, a: c.schema.mapping(s(a, "mapping")),
    "stages": lambda c, a: c.schema.stages(),
    "stage": lambda c, a: c.schema.stage(s(a, "stage")),
    "views": lambda c, a: c.schema.views(),
    "stageExists": lambda c, a: {"exists": c.stage.exists(s(a, "stage"))},
    "stageExport": lambda c, a: c.stage.export(s(a, "stage")),
    "version": lambda c, a: c.general.version(),
    "health": lambda c, a: c.general.health(),
    "ping": lambda c, a: c.general.ping(),
    "schemas": lambda c, a: c.general.schemas(),
    "typings": lambda c, a: c.schema.typings(),
    "whoami": lambda c, a: c.whoami(),
    "files": lambda c, a: c.files.list(),
    "fileUpload": op_file_upload,
    "fileUrl": lambda c, a: c.files.url(s(a, "entity"), s(a, "property"), s(a, "key")),
}

# ------------------------------------------------------------------------------------------------------- comparisons


def equal(actual: Any, expected: Any) -> bool:
    """Equal as JSON: a boolean is not a number, the order of the keys of an object doesn't matter."""
    if isinstance(expected, bool) or isinstance(actual, bool):
        return isinstance(expected, bool) and isinstance(actual, bool) and actual == expected
    if isinstance(expected, (int, float)) and isinstance(actual, (int, float)):
        return actual == expected
    if isinstance(expected, list):
        return isinstance(actual, list) and len(actual) == len(expected) and all(equal(x, y) for x, y in zip(actual, expected))
    if isinstance(expected, dict):
        return isinstance(actual, dict) and actual.keys() == expected.keys() and all(equal(actual[k], v) for k, v in expected.items())
    return type(actual) is type(expected) and actual == expected


def matches(actual: Any, expected: Any) -> bool:
    """Every key of expected is in actual with a matching value; lists have the same length and match one by one."""
    if isinstance(expected, list):
        return isinstance(actual, list) and len(actual) == len(expected) and all(matches(x, y) for x, y in zip(actual, expected))
    if isinstance(expected, dict):
        return isinstance(actual, dict) and all(matches(actual.get(k), v) for k, v in expected.items())
    return equal(actual, expected)


def type_of(value: Any) -> str:
    if isinstance(value, str):
        return "string"
    if isinstance(value, bool):
        return "boolean"
    if isinstance(value, (int, float)):
        return "number"
    return "object"


def show(value: Any) -> str:
    text = json.dumps(value, ensure_ascii=False, separators=(",", ":"), default=str)
    return text[:300] + "…" if len(text) > 300 else text


def check(expect: dict, result: Any, error: Optional[GatewayError]) -> str:
    """"" when the outcome is what was expected; else what went wrong."""
    expected = expect.get("error")
    if isinstance(expected, dict):
        if error is None:
            return f"expected the error {show(expected)}, got the result {show(result)}"
        if error.code.value != expected.get("code"):
            return f"expected the error code {expected.get('code')}, got {error.code.value} ({error.name} {error.status}: {error.message})"
        if expected.get("name") and error.name != expected["name"]:
            return f"expected the error {expected['name']}, got {error.name}"
        for key, got in (("category", error.category), ("entity", error.entity), ("action", error.action)):
            want = expected.get(key)
            if want and got != want:
                return f"expected the error {key} {want}, got {got}"
        return ""
    if error is not None:
        return f"unexpected error {error.code.value} ({error.name} {error.status}): {error.message}"
    if "result" in expect and not equal(result, expect["result"]):
        return f"expected {show(expect['result'])}, got {show(result)}"
    if "match" in expect and not matches(result, expect["match"]):
        return f"expected to match {show(expect['match'])}, got {show(result)}"
    length = expect.get("length")
    if isinstance(length, (int, float)) and not isinstance(length, bool):
        if not isinstance(result, list) or len(result) != length:
            return f"expected a list of {length}, got {show(result)}"
    keys = expect.get("keys")
    if isinstance(keys, list):
        if not isinstance(result, dict) or any(key not in result for key in keys):
            return f"expected the keys {show(keys)}, got {show(result)}"
    kind = expect.get("type")
    if isinstance(kind, str) and type_of(result) != kind:
        return f"expected a {kind}, got {show(result)}"
    return ""


# ------------------------------------------------------------------------------------------------------------- the run


def run_case(case: dict, transport: str, client: Callable[[str, bool], Client]) -> str:
    credential = case.get("credential") or "reader"
    results: list[Any] = []
    for i, step in enumerate(steps_of(case)):
        try:
            conn = client(credential, bool(case.get("root")))
        except Exception as error:  # noqa: BLE001
            return f"failed to connect: {error}"
        operation = step.get("operation", "")
        run = OPERATIONS.get(operation)
        if run is None:
            return f"step {i}: the runner has no operation {operation}"
        a = resolve(step.get("args") or {}, results, transport)
        a = a if isinstance(a, dict) else {}
        error: Optional[GatewayError] = None
        result: Any = None
        try:
            result = json.loads(json.dumps(run(conn, a), default=str))
        except GatewayError as e:
            error = e
        except Exception as e:  # noqa: BLE001
            return f"step {i} ({operation}): failed to run: {type(e).__name__}: {e}"
        results.append(result)
        expect = step.get("expect") or {}
        if transport.startswith("mcp+") and step.get("mcp") is not None:
            expect = step["mcp"]
        expect = resolve(expect, results, transport)
        problem = check(expect if isinstance(expect, dict) else {}, result, error)
        if problem:
            return f"step {i} ({operation}): {problem}"
    return ""


def subscriptions(url: str) -> str:
    """A write reaches the subscription of its entity and the one of a query that reads it."""
    try:
        c = connect(url, **credential_of("backend"))
    except Exception as error:  # noqa: BLE001
        return f"failed to connect: {error}"
    with c:
        name = f"conformance python client subscription {time.time_ns()}"
        lock = threading.Lock()
        events: list[Any] = []

        def listener(event: Any) -> None:
            with lock:
                events.append(event)

        try:
            entity = c.subscribe(entity="Categories", listener=listener)
        except GatewayError as error:
            return f"subscribe to the entity: {error}"
        try:
            query = c.subscribe(query="Categories.filter(p => p.name == name).map(p => p.name)", data={"name": name}, listener=listener)
        except GatewayError as error:
            return f"subscribe to the query: {error}"
        if query.result != []:
            return f"the first result of the query: {show(query.result)}"
        try:
            c.execute("Categories.insert()", {"name": name})
        except GatewayError as error:
            return f"insert: {error}"
        want = show([{"name": name}])

        def arrived() -> bool:
            with lock:
                data = any(e.type == "data.changed" and e.subscription == entity.id for e in events)
                changed = any(
                    e.type == "query.changed" and e.subscription == query.id and show(e.params.get("result")) == want for e in events
                )
            return data and changed

        end = time.monotonic() + 3
        while not arrived() and time.monotonic() < end:
            time.sleep(0.05)
        for cleanup in (
            lambda: c.execute("Categories.delete().filter(p => p.name == name)", {"name": name}),
            entity.unsubscribe,
            query.unsubscribe,
        ):
            try:
                cleanup()
            except GatewayError:
                pass
        if not arrived():
            with lock:
                return "events: " + show([vars(e) for e in events])
    return ""


def main() -> int:
    parser = argparse.ArgumentParser(description="The conformance suite with the Python client")
    parser.add_argument("--transport", "-transport", default=",".join(TRANSPORTS), help="the transports, separated by commas")
    parser.add_argument("--case", "-case", default="", help="only the cases with this text in their name")
    options = parser.parse_args()
    cases = [case for case in load_cases() if not options.case or options.case in case.get("name", "")]
    urls = connections()
    chosen = [t.strip() for t in options.transport.split(",") if t.strip()]
    passed = failures = 0
    for transport in chosen:
        if transport not in urls:
            print(f"unknown transport {transport} ({', '.join(TRANSPORTS)})", file=sys.stderr)
            return 2
        opened: dict[str, Client] = {}

        def client(credential: str, root: bool, transport: str = transport) -> Client:
            key, url = credential, urls[transport]
            if root:
                # the root of the gateway: its URL without the schema
                key, url = credential + " /", url[: url.rindex("/")]
            if key not in opened:
                opened[key] = connect(url, **credential_of(credential))
            return opened[key]

        print(f"\n{transport}  {urls[transport]}")
        for case in cases:
            if case.get("transports") is not None and transport not in case["transports"]:
                continue
            problem = run_case(case, transport, client)
            if problem:
                failures += 1
                print(f"  ✗ {case['name']}\n      {problem}")
            else:
                passed += 1
                print(f"  ✓ {case['name']}")
            sys.stdout.flush()
        for c in opened.values():
            try:
                c.close()
            except Exception:  # noqa: BLE001
                pass
    if "ws" in chosen and not options.case:
        problem = subscriptions(urls["ws"])
        if problem:
            failures += 1
            print(f"  ✗ subscriptions: an entity and a query\n      {problem}")
        else:
            passed += 1
            print("  ✓ subscriptions: an entity and a query")
    print(f"\n{passed} passed, {failures} failed ({len(cases)} cases × {len(chosen)} transports, and the subscriptions)")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
