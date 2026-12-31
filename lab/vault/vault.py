#!/usr/bin/env python3
"""The vault of the labs (README.md).

  vault.py up            starts it and opens it; the first time, creates it
  vault.py load <lab>    loads <lab>.vault.yaml (or .json) in secret/<lab>, and writes <lab>.vault.env for its gateway
  vault.py status        whether it is open, and the names of the variables of each lab
  vault.py down          stops it; what it has stays

Its files are in ~/.config/data-gateway-lab (LAB_VAULT_DIR), never in a repository."""
import json
import os
import pathlib
import re
import subprocess
import sys
import time
import urllib.error
import urllib.request

HERE = pathlib.Path(__file__).resolve().parent
DIR = pathlib.Path(os.environ.get("LAB_VAULT_DIR") or pathlib.Path.home() / ".config/data-gateway-lab")
KEYS = DIR / "vault.keys.json"
URL = f"http://127.0.0.1:{os.environ.get('VAULT_PORT', '18201')}"


def ask(method, path, body=None, token=None, content="application/json", ok=(200, 204)):
    """The JSON it answers; None: there is none"""
    headers = {"Content-Type": content, **({"X-Vault-Token": token} if token else {})}
    data = None if body is None else json.dumps(body).encode()
    request = urllib.request.Request(f"{URL}/v1/{path}", data, headers, method=method)
    try:
        with urllib.request.urlopen(request, timeout=10) as answer:
            status, text = answer.status, answer.read()
    except urllib.error.HTTPError as error:
        status, text = error.code, error.read()
    if status == 404:
        return None
    if status not in ok:
        sys.exit(f"the vault answers {status} to {path}: {', '.join(json.loads(text or b'{}').get('errors') or [])}")
    return json.loads(text) if text else {}


def write_private(file, text):
    """Only its user reads it"""
    DIR.mkdir(parents=True, exist_ok=True)
    other = file.with_name(file.name + ".new")
    other.unlink(missing_ok=True)
    with os.fdopen(os.open(other, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "w") as out:
        out.write(text)
    other.replace(file)


def compose(*args):
    subprocess.run(["docker", "compose", "-f", str(HERE / "compose.yaml"), *args], check=True)


def seal():
    for _ in range(60):
        try:
            return ask("GET", "sys/seal-status")
        except OSError:
            time.sleep(0.5)
    sys.exit(f"the vault doesn't answer in {URL}: vault.py up")


def root():
    if not KEYS.exists():
        sys.exit(f"{KEYS} isn't there: vault.py up creates it, or it is the copy of who created the vault")
    return json.loads(KEYS.read_text())


def up():
    compose("up", "-d")
    state = seal()
    if not state["initialized"]:
        if KEYS.exists():
            sys.exit(f"{KEYS} is of another vault: keep it elsewhere, and run this again")
        made = ask("PUT", "sys/init", {"secret_shares": 1, "secret_threshold": 1})
        write_private(KEYS, json.dumps({"key": made["keys_base64"][0], "token": made["root_token"]}))
        state = seal()
    keys = root()
    if state["sealed"]:
        ask("PUT", "sys/unseal", {"key": keys["key"]})
    # a node by itself takes a moment to be the active one
    for _ in range(60):
        if ask("GET", "sys/health", ok=(200, 429, 472, 473, 503)).get("standby") is False:
            break
        time.sleep(0.5)
    if "secret/" not in ask("GET", "sys/mounts", token=keys["token"])["data"]:
        ask("POST", "sys/mounts/secret", {"type": "kv", "options": {"version": "2"}}, keys["token"])
        # the engine is being prepared
        time.sleep(2)
    print(f"open in {URL}. The token to enter: python3 -c 'import json; print(json.load(open(\"{KEYS}\"))[\"token\"])'")


def written(lab):
    for kind in ("yaml", "json"):
        file = DIR / f"{lab}.vault.{kind}"
        if file.exists():
            break
    else:
        return {}
    if kind == "yaml":
        import yaml  # python3-yaml

        read = yaml.safe_load(file.read_text())
    else:
        read = json.loads(file.read_text())
    if not isinstance(read, dict):
        sys.exit(f"{file} is a map, NAME: value")
    empty = [name for name, value in read.items() if value in (None, "")]
    if empty:
        sys.exit(f"{file}, without value: {', '.join(empty)}. Nothing was loaded")
    # a connection may be a map: the gateway reads it as JSON
    return {str(name): value if isinstance(value, str) else json.dumps(value) for name, value in read.items()}


def load(lab):
    if not re.fullmatch(r"[a-z0-9][a-z0-9-]*", lab):
        sys.exit("the name of a lab: letters, numbers and -")
    token = root()["token"]
    data, there = written(lab), ask("GET", f"secret/data/{lab}", token=token)
    if not data and not there:
        sys.exit(f"there is no {DIR / lab}.vault.yaml, nor secret/{lab} in the vault")
    if data and there:
        # what the file doesn't say, stays
        ask("PATCH", f"secret/data/{lab}", {"data": data}, token, "application/merge-patch+json")
    elif data:
        ask("POST", f"secret/data/{lab}", {"data": data}, token)
    environment = DIR / f"{lab}.vault.env"
    if not environment.exists():
        policy = f'path "secret/data/{lab}" {{ capabilities = ["read"] }}'
        ask("PUT", f"sys/policies/acl/lab-{lab}", {"policy": policy}, token)
        # it ends if no gateway uses it in 90 days
        own = {"policies": [f"lab-{lab}"], "period": "2160h", "no_parent": True, "display_name": f"lab-{lab}"}
        given = ask("POST", "auth/token/create", own, token)["auth"]["client_token"]
        lines = {"TYPE": "hashicorp", "URL": "http://labs-vault:8200", "PATH": lab, "TOKEN": given}
        write_private(environment, "".join(f"DATA_GATEWAY_VAULT_{name}={value}\n" for name, value in lines.items()))
    print(f"secret/{lab}: {', '.join(data) or 'as it was'}. Its gateway enters with {environment}")


def status():
    state = seal()
    print("open" if not state["sealed"] else "closed: vault.py up")
    if state["sealed"]:
        return
    token = root()["token"]
    labs = ask("GET", "secret/metadata?list=true", token=token) or {"data": {"keys": []}}
    for lab in labs["data"]["keys"]:
        found = ask("GET", f"secret/data/{lab}", token=token)
        print(f"{lab}: {', '.join(found['data']['data'])}" if found else f"{lab}: deleted")


if __name__ == "__main__":
    match sys.argv[1:]:
        case ["up"]:
            up()
        case ["load", lab]:
            load(lab)
        case ["status"]:
            status()
        case ["down"]:
            compose("stop")
        case _:
            sys.exit(__doc__)
