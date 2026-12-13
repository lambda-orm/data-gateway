"""The client of the transport management of a λORM Data Gateway: its sessions (the login with a credential gives a
token, and every other request carries the token) and its administration (/admin). It is the API dgw uses.

::

    admin = AdminClient("https://admin.example.com")
    login = admin.login(Credential.basic("modeler", password), ClientInfo(app="my-tool"))
    me = admin.me()
    admin.logout()

A failure is a GatewayError, the same as the operations of the data: branch on its code.

With ``transport="mcp"`` the methods that have a tool in the MCP of management (``{basePath}/admin/mcp``) go through
its ``tools/call`` and answer what they answer over REST; the sessions stay on REST (``POST /sessions`` creates them),
and ``do`` raises the code unsupported. ``tools()`` and ``call_tool()`` use that MCP in both modes.
"""

from __future__ import annotations

import base64
import itertools
import time
from dataclasses import dataclass
from typing import Any, Iterable, Mapping, Optional
from urllib.parse import quote, quote_plus, urlsplit

from .. import _http
from ..connection import DEFAULT_TIMEOUT, Target, Transport
from ..errors import ErrorCode, GatewayError, code_of
from ..mcp import McpBase

__all__ = ["SESSION_HEADER", "AdminClient", "ClientInfo", "Credential", "PREVIEWED", "REST", "MCP"]

#: the header that carries the token of a session
SESSION_HEADER = "X-Data-Gateway-Session"

#: the commands that run what their preview showed
PREVIEWED = frozenset({"push", "drop", "import", "migrate", "seed", "pull", "introspect", "incorporate"})

_HTTP = Transport.HTTP.value
_MCP = Transport.MCP_HTTP.value

#: the transports of the administration: its REST API (the default) or its MCP server ({basePath}/admin/mcp)
REST = "rest"
MCP = "mcp"


@dataclass(frozen=True)
class Credential:
    """How login proves who it is: basic, api_key or bearer."""

    header: str
    value: str

    @staticmethod
    def basic(user: str, password: str) -> "Credential":
        """A user and its password (Authorization: Basic)."""
        return Credential("Authorization", "Basic " + base64.b64encode(f"{user}:{password}".encode()).decode())

    @staticmethod
    def api_key(key: str, header: str = "") -> "Credential":
        """An API key, in X-Api-Key or the header given."""
        return Credential(header or "X-Api-Key", key)

    @staticmethod
    def bearer(token: str) -> "Credential":
        """A token (a JWT, or a key the gateway takes as Bearer)."""
        return Credential("Authorization", "Bearer " + token)


@dataclass
class ClientInfo:
    """What the session tells of who opened it (the IDE lists it): its application, version and kind."""

    app: str = ""
    version: str = ""
    kind: str = ""

    def to_json(self) -> dict[str, str]:
        return {k: v for k, v in (("app", self.app), ("version", self.version), ("kind", self.kind)) if v}


def _workspace(schema: str) -> str:
    """The route of the workspace of a schema (iot/v1; "" is the schema at the root of a gateway with one)."""
    return "/admin/workspaces/~" if not schema else "/admin/workspaces/" + quote(schema, safe="")


def _drop_empty(values: Mapping[str, Any]) -> dict[str, Any]:
    return {k: v for k, v in values.items() if v not in (None, "", False, [], {})}


class _AdminMcp(McpBase):
    """The MCP of management (stateless Streamable HTTP: a POST to {base}/admin/mcp per request), with the session or
    the headers of the client on every request; no initialize: the gateway answers tools/call without it."""

    def __init__(self, client: "AdminClient") -> None:
        self.target = Target(Transport.MCP_HTTP, client.base + "/admin", timeout=client.timeout, truncated_rows=True)
        self.client = client
        self._ids = itertools.count(1)

    def request(self, method: str, params: Any) -> dict:
        endpoint = self.target.url + "/mcp"
        headers = dict(self.client.headers)
        headers["Content-Type"] = "application/json"
        headers["Accept"] = "application/json, text/event-stream"
        if self.client.session:
            headers[SESSION_HEADER] = self.client.session
        body = {"jsonrpc": "2.0", "id": next(self._ids), "method": method, "params": params}
        response = _http.request("POST", endpoint, headers, _http.dumps(body).encode(), self.client.timeout, transport=_MCP, operation=method)
        payload = response.body
        if "text/event-stream" in response.header("Content-Type"):
            # the last data of the stream is the answer
            datas = [line[5:].strip() for line in payload.decode("utf-8", "replace").splitlines() if line.startswith("data:")]
            payload = next((d for d in reversed(datas) if d), "").encode()
        message = _http.try_loads(payload) if payload.strip() else None
        if isinstance(message, dict) and ("result" in message or isinstance(message.get("error"), dict)):
            return message
        # not JSON-RPC: an error of /admin before the MCP (no session, a wrong credential), as REST answers it
        raise _rest_error(response.status, payload, _MCP, method)

    def rpc(self, operation: str, method: str, params: Any) -> Any:
        """The result of a JSON-RPC request; its error as a GatewayError (a tool that writes, absent because the
        gateway has mcp.adminWrites off: the code forbidden)."""
        try:
            message = self._request(operation, method, params)
            error = message.get("error")
            if error is not None:
                text = error.get("message") if isinstance(error, dict) else None
                if isinstance(text, str) and text.startswith("unknown tool") and "mcp.adminWrites" in text:
                    raise GatewayError(
                        ErrorCode.FORBIDDEN,
                        f"{text}: this gateway has mcp.adminWrites off, so its MCP of management doesn't write",
                        name="McpError",
                        status=403,
                        transport=_MCP,
                    )
                raise self.rpc_error(error)
            if method == "tools/call":
                return self.tool_result(message.get("result"))
            return message.get("result")
        except GatewayError as error:
            error.operation = operation
            raise


class AdminClient:
    """A connection to the transport management of a gateway; with a session after login (or ``session=``).

    ``base_url`` is http(s)://host:port[/basePath], without a credential; ``timeout`` the seconds of each request;
    ``headers`` added to every request; ``transport`` "rest" (the default) or "mcp": the methods with a tool of the
    MCP of management go through it (the sessions stay on REST).
    """

    def __init__(
        self,
        base_url: str,
        *,
        session: str = "",
        timeout: float = DEFAULT_TIMEOUT,
        headers: Optional[Mapping[str, str]] = None,
        transport: str = REST,
    ) -> None:
        parts = urlsplit(base_url)
        if parts.scheme not in ("http", "https") or not parts.netloc:
            raise GatewayError(
                ErrorCode.INVALID, f"the URL of management is http(s)://host:port[/basePath], not {base_url}", transport=_HTTP
            )
        if "@" in parts.netloc or parts.query:
            raise GatewayError(ErrorCode.INVALID, "a credential is never part of the URL of management", transport=_HTTP)
        self.base = base_url.rstrip("/")
        self.timeout = timeout
        self.headers = dict(headers or {})
        self.session = session
        if transport not in (REST, MCP):
            raise GatewayError(ErrorCode.INVALID, f'the transport of the administration is "rest" or "mcp", not {transport!r}', transport=_HTTP)
        self.transport = transport
        self._mcp = _AdminMcp(self)

    # --------------------------------------------------------------------------------------------------- sessions

    def login(self, credential: Credential, client: Optional[ClientInfo] = None) -> dict[str, Any]:
        """Opens a session with a credential; the client keeps its token for the requests that follow: { id, token,
        credential, permissions, createdAt, expiresAt, idleTimeoutMs } (the token is secret)."""
        login = self._do("login", "POST", "/sessions", {"client": (client or ClientInfo()).to_json()}, credential)
        if isinstance(login, dict) and isinstance(login.get("token"), str):
            self.session = login["token"]
        return login

    def logout(self) -> None:
        """Closes the session of the client."""
        self._do("logout", "DELETE", "/sessions/current")
        self.session = ""

    def current(self) -> Any:
        """The session of the client as the gateway lists it (id, credential, dates, ip, client, connected…)."""
        return self._do("session", "GET", "/sessions/current")

    def sessions(self, all: bool = False) -> Any:
        """The sessions of the credential of the client; ``all``, every credential's (the action session.admin)."""
        return self._do("sessions", "GET", "/sessions?all=true" if all else "/sessions")

    def revoke(self, id: str) -> None:
        """Ends a session by its id: one of its own credential, or any with session.admin."""
        self._do("revoke", "DELETE", "/sessions/" + quote(id, safe=""))

    def revoke_credential(self, credential: str, except_current: bool = False) -> int:
        """Ends every session of a credential (but the client's own with except_current): how many."""
        path = "/sessions?credential=" + quote_plus(credential)
        if except_current:
            path += "&except=current"
        result = self._do("revoke", "DELETE", path)
        return int(result.get("revoked", 0)) if isinstance(result, dict) else 0

    def me(self) -> Any:
        """Who the session is: its user, how it came in, its roles of the administration and, by schema, its role, its
        stages and its actions."""
        if self.transport == MCP:
            return self._tool("me", "admin_me", {})
        return self._do("me", "GET", "/admin/me")

    def do(self, method: str, path: str, body: Any = None) -> Any:
        """Sends a request of management with the session (a path under the base, /admin/…): the JSON it answers.
        For the routes this client has no method for yet. Not with transport "mcp": call_tool is its way there."""
        if self.transport == MCP:
            raise GatewayError(
                ErrorCode.UNSUPPORTED,
                "do is not available on mcp: the MCP of management has no tool for it (call_tool calls its tools)",
                transport=_MCP,
                operation="do",
            )
        return self._do(f"{method} {path}", method, path, body)

    # --------------------------------------------------------------------------------------------------- MCP

    def tools(self) -> list[dict[str, Any]]:
        """The tools of the MCP of management ({basePath}/admin/mcp), with either transport: [{ name, title,
        description, inputSchema, annotations }] (the ones that write only with mcp.adminWrites)."""
        result = self._mcp.rpc("tools", "tools/list", {})
        tools = result.get("tools") if isinstance(result, dict) else None
        return tools if isinstance(tools, list) else []

    def call_tool(self, name: str, arguments: Optional[Mapping[str, Any]] = None) -> Any:
        """Calls a tool of the MCP of management by its name, with either transport: the JSON of its result."""
        return self._mcp.rpc(name, "tools/call", {"name": name, "arguments": dict(arguments or {})})

    def _tool(self, operation: str, name: str, arguments: Mapping[str, Any]) -> Any:
        return self._mcp.rpc(operation, "tools/call", {"name": name, "arguments": dict(arguments)})

    # --------------------------------------------------------------------------------------------------- workspaces

    def workspaces(self) -> Any:
        """The workspaces of the schemas the session reads: their route, state and the version of their file."""
        if self.transport == MCP:
            return self._tool("workspaces", "admin_workspaces", {})
        return self._do("workspaces", "GET", "/admin/workspaces")

    def create_workspace(self, path: str, *, template: str = "", copy_of: str = "", name: str = "", description: str = "") -> Any:
        """Creates a workspace under orm.workspacePath and serves its schema (the action schema.admin): the template
        empty, or a copy of another schema. { path, version, status }."""
        body = {"path": path, **_drop_empty({"template": template, "copyOf": copy_of, "name": name, "description": description})}
        if self.transport == MCP:
            return self._tool("createWorkspace", "admin_workspace_create", body)
        return self._do("createWorkspace", "POST", "/admin/workspaces", body)

    def remove_workspace(self, schema: str, confirm: str) -> str:
        """Moves a workspace to .trash and stops serving its schema; confirm repeats its route. Where it went."""
        if self.transport == MCP:
            removed = self._tool("removeWorkspace", "admin_workspace_remove", {"schema": schema, "confirm": confirm})
        else:
            removed = self._do("removeWorkspace", "DELETE", _workspace(schema) + "?confirm=" + quote_plus(confirm))
        return removed.get("trash", "") if isinstance(removed, dict) else ""

    def read_schema(self, schema: str) -> dict[str, Any]:
        """The lambdaORM.yaml of a schema: { text, version }; all of it with config.read, else the sections the
        session reads."""
        if self.transport == MCP:
            return self._tool("readSchema", "admin_schema_get", {"schema": schema})
        return self._do("readSchema", "GET", _workspace(schema) + "/schema")

    def write_schema(self, schema: str, text: str, if_version: str) -> str:
        """Writes the lambdaORM.yaml if it is still the version read; a 412 (the code conflict) brings in details the
        version and the text there are now. The new version."""
        if self.transport == MCP:
            written = self._tool("writeSchema", "admin_schema_put", {"schema": schema, "text": text, "version": if_version})
        else:
            written = self._do("writeSchema", "PUT", _workspace(schema) + "/schema", {"text": text, "version": if_version})
        return written.get("version", "") if isinstance(written, dict) else ""

    def validate(self, text: str) -> Any:
        """The issues of a lambdaORM.yaml, with their line."""
        if self.transport == MCP:
            return self._tool("validate", "admin_validate", {"text": text})
        return self._do("validate", "POST", "/admin/validate", {"text": text})

    def patch_schema(
        self, schema: str, op: str, at: Iterable[str], *, value: Any = None, to: str = "", expected: Any = None
    ) -> Any:
        """Applies one change of one element of a schema, keeping the rest of the file: ``op`` set, add, remove or
        rename; ``at`` names it by names (["domain", "entities", "Products"]); ``value`` the element as it will be
        (set) or the new item (add); ``to`` the new name (rename); ``expected`` the element as it was read (another
        value now and nothing changes: 412). The new version and what pointed to the element."""
        body: dict[str, Any] = {"op": op, "at": list(at)}
        if value is not None:
            body["value"] = value
        if to:
            body["to"] = to
        if expected is not None:
            body["expected"] = expected
        if self.transport == MCP:
            return self._tool("patchSchema", "admin_schema_patch", {"schema": schema, **body})
        return self._do("patchSchema", "PATCH", _workspace(schema) + "/schema", body)

    def references(self, schema: str, at: Iterable[str]) -> Any:
        """The elements that use one: what a remove leaves pointing to nothing."""
        if self.transport == MCP:
            return self._tool("references", "admin_references", {"schema": schema, "at": list(at)})
        return self._do("references", "POST", _workspace(schema) + "/references", {"at": list(at)})

    def variables(self, schema: str) -> Any:
        """The variables of a workspace: the ones its schema names and the ones its .env defines, never a value."""
        if self.transport == MCP:
            return self._tool("variables", "admin_variables", {"schema": schema})
        return self._do("variables", "GET", _workspace(schema) + "/variables")

    def set_variables(self, schema: str, set: Optional[Mapping[str, str]] = None, remove: Optional[Iterable[str]] = None) -> Any:
        """Sets and removes variables of the .env of a workspace; its schema reloads with them."""
        body = {"set": dict(set or {}), "remove": list(remove or [])}
        if self.transport == MCP:
            return self._tool("setVariables", "admin_variables_set", {"schema": schema, **body})
        return self._do("setVariables", "PUT", _workspace(schema) + "/variables", body)

    # --------------------------------------------------------------------------------------------------- code

    def build(
        self,
        schema: str,
        *,
        language: str = "",
        model: Optional[bool] = None,
        repositories: Optional[bool] = None,
        view: str = "",
        namespace: str = "",
        jpa: bool = False,
        all_roles: bool = False,
        write: bool = False,
        content: bool = False,
    ) -> dict[str, Any]:
        """Generates the code of the domain of a schema (the action sourceCode.write): { language, base, files: [{
        path, bytes, written, content }] }."""
        body = _drop_empty(
            {"language": language, "view": view, "namespace": namespace, "jpa": jpa, "allRoles": all_roles, "write": write, "content": content}
        )
        if model is not None:
            body["model"] = model
        if repositories is not None:
            body["repositories"] = repositories
        if self.transport == MCP:
            # the tool always gives the text of the files: without content, the files as REST answers them
            body.pop("content", None)
            built = self._tool("build", "admin_build", {"schema": schema, **body})
            if not content and isinstance(built, dict) and isinstance(built.get("files"), list):
                built["files"] = [{k: v for k, v in f.items() if k != "content"} if isinstance(f, dict) else f for f in built["files"]]
            return built
        return self._do("build", "POST", _workspace(schema) + "/build", body)

    def structure(self, schema: str, source: str = "", stage: str = "") -> Any:
        """What λORM reads of the databases of a source (empty: every source of the stage) in a stage (empty: the
        first one): tables, columns, keys, relations (the action infrastructure.read)."""
        if self.transport == MCP:
            return self._tool("structure", "admin_structure", {"schema": schema, **_drop_empty({"source": source, "stage": stage})})
        route = _workspace(schema) + ("/sources/" + quote(source, safe="") + "/structure" if source else "/structure")
        if stage:
            route += "?stage=" + quote_plus(stage)
        return self._do("structure", "GET", route)

    # --------------------------------------------------------------------------------------------------- commands

    def commands(self, schema: str) -> Any:
        """What a session may run in a schema: its stages, by command whether it may, and the job running."""
        if self.transport == MCP:
            return self._tool("commands", "admin_commands", {"schema": schema})
        return self._do("commands", "GET", _workspace(schema) + "/commands")

    def preview(self, schema: str, command: str, request: Optional[Mapping[str, Any]] = None) -> dict[str, Any]:
        """What a command would do: { previewId, command, stage, expiresAt, … }. ``request`` with the names of the
        gateway: stage, source, entities, data, name, version, columns, names, tablePrefix, keep."""
        if self.transport == MCP:
            return self._tool("preview", "admin_command_preview", {**_drop_empty(request or {}), "schema": schema, "command": command})
        path = _workspace(schema) + "/commands/" + quote(command, safe="") + "/preview"
        return self._do("preview", "POST", path, _drop_empty(request or {}))

    def run(self, schema: str, command: str, request: Optional[Mapping[str, Any]] = None) -> dict[str, Any]:
        """Starts a command: the job started (version answers at once: its result is the answer). ``request``:
        previewId, stage, source, entities, allowDestructive, save, functions."""
        if self.transport == MCP:
            answer = self._tool("run", "admin_command_run", {**_drop_empty(request or {}), "schema": schema, "command": command})
        else:
            path = _workspace(schema) + "/commands/" + quote(command, safe="")
            answer = self._do("run", "POST", path, _drop_empty(request or {}))
        if not isinstance(answer, dict) or not answer.get("id"):
            # version: no job
            return {"schema": schema, "command": command, "status": "done", "result": answer}
        return answer

    def jobs(self, schema: str) -> list[dict[str, Any]]:
        """The jobs of a schema the gateway keeps, the newest first (without their result)."""
        if self.transport == MCP:
            return self._tool("jobs", "admin_jobs", {"schema": schema}) or []
        return self._do("jobs", "GET", _workspace(schema) + "/jobs") or []

    def job(self, schema: str, id: str) -> dict[str, Any]:
        """One job, with its result: { id, schema, command, status (running, done, failed), result, error, … }."""
        if self.transport == MCP:
            return self._tool("job", "admin_job", {"schema": schema, "id": id})
        return self._do("job", "GET", _workspace(schema) + "/jobs/" + quote(id, safe=""))

    def wait_job(self, schema: str, id: str, interval: float = 0.5, timeout: Optional[float] = None) -> dict[str, Any]:
        """Asks for a job until it finishes: every ``interval`` seconds; past ``timeout`` (None: no limit), the code
        timeout."""
        deadline = None if timeout is None else time.monotonic() + timeout
        while True:
            job = self.job(schema, id)
            if job.get("status") != "running":
                return job
            if deadline is not None and time.monotonic() >= deadline:
                raise GatewayError(ErrorCode.TIMEOUT, f"the job {id} is still running", transport=self._transport, operation="job")
            time.sleep(interval if interval > 0 else 0.5)

    def command(
        self,
        schema: str,
        command: str,
        request: Optional[Mapping[str, Any]] = None,
        run: Optional[Mapping[str, Any]] = None,
    ) -> dict[str, Any]:
        """Runs a command from its preview to its result: the preview (for those that have one), the run and the wait
        for its job. A job that failed raises GatewayError with its status and message. ``run`` gives
        allowDestructive, save and functions; its previewId is the one of the preview."""
        request = dict(request or {})
        to_run = dict(run or {})
        if command in PREVIEWED:
            to_run["previewId"] = self.preview(schema, command, request).get("previewId", "")
        else:
            for key in ("stage", "source", "entities"):
                if request.get(key):
                    to_run[key] = request[key]
        job = self.run(schema, command, to_run)
        if job.get("status") == "running":
            job = self.wait_job(schema, job["id"])
        if job.get("status") == "failed":
            failure = job.get("error") if isinstance(job.get("error"), dict) else None
            if failure is None:
                raise GatewayError(ErrorCode.INTERNAL, f"{command} failed", transport=self._transport, operation=command, details=job)
            status = failure.get("status") if isinstance(failure.get("status"), int) else 0
            raise GatewayError(
                code_of(status),
                failure.get("message") or f"{command} failed",
                name=failure.get("name") or "",
                status=status,
                transport=self._transport,
                operation=command,
                details=job,
            )
        return job

    # --------------------------------------------------------------------------------------------------- requests

    @property
    def _transport(self) -> str:
        return _MCP if self.transport == MCP else _HTTP

    def _do(self, operation: str, method: str, path: str, body: Any = None, credential: Optional[Credential] = None) -> Any:
        data = None
        if body is not None:
            try:
                data = _http.dumps(body).encode()
            except (TypeError, ValueError) as error:
                raise GatewayError(ErrorCode.INVALID, f"the body is not JSON: {error}", transport=_HTTP, operation=operation) from error
        headers = dict(self.headers)
        headers["Accept"] = "application/json"
        if data is not None:
            headers["Content-Type"] = "application/json"
        if credential is not None:
            headers[credential.header] = credential.value
        elif self.session:
            headers[SESSION_HEADER] = self.session
        response = _http.request(method, self.base + path, headers, data, self.timeout, transport=_HTTP, operation=operation)
        text = response.body
        if 200 <= response.status < 300:
            trimmed = text.strip()
            if response.status == 204 or not trimmed:
                return None
            try:
                return _http.loads(trimmed)
            except ValueError:
                raise GatewayError(
                    ErrorCode.TRANSPORT, f"{method} {path} answered something that is not JSON", transport=_HTTP, operation=operation
                ) from None
        raise _rest_error(response.status, text, _HTTP, operation)


def _rest_error(status: int, text: bytes, transport: str, operation: str) -> GatewayError:
    """The GatewayError of an answer of /admin or /sessions that is not a success: { error, message, details }."""
    payload = _http.try_loads(text) if text else None
    payload = payload if isinstance(payload, dict) else {}
    message = payload.get("message") if isinstance(payload.get("message"), str) else ""
    message = message or text.decode("utf-8", "replace").strip() or _http.STATUS_TEXT.get(status, f"status {status}")
    code = code_of(status)
    if status == 501:
        # a route this gateway doesn't have yet
        code = ErrorCode.UNSUPPORTED
    elif 200 <= status < 300:
        code = ErrorCode.TRANSPORT
        message = f"POST /admin/mcp answered something that is not JSON-RPC: {message}"
    return GatewayError(
        code,
        message,
        name=payload.get("error") if isinstance(payload.get("error"), str) else "",
        status=status,
        details=payload.get("details"),
        transport=transport,
        operation=operation,
    )
