# An MCP server as a source

The dialect **`Mcp`** makes the tools of a server of the [Model Context Protocol](https://modelcontextprotocol.io) the
operations of the entities of the domain: relations, `include`, validations, views and observability, as with a
database. It is the [REST API source](HttpSource.md) with another transport: the same plan (the key, the arguments the
tool filters by, the rest in memory). It needs λORM 0.1.22 or later.

```yaml
infrastructure:
  mappings:
    - name: gitea
      entities:
        - name: Issues
          mapping: list_issues                          # the tool of the list
          mcp:
            get: issue_read?method=get&index={id}       # a fixed argument, and the one of the key
            insert: issue_write?method=create
            items: issues                               # where the rows are in the answer
            filters: [state]                            # the properties the tool filters by
            params: [owner, repo]                       # arguments that the answer doesn't have
  sources:
    - name: gitea
      dialect: Mcp
      mapping: gitea
      connection:
        url: http://localhost:8080/mcp
        headers: { Authorization: "Bearer ${GITEA_TOKEN}" }
```

## The tools of an entity

Tools have no convention of names, so **what an entity doesn't declare doesn't exist**, except its list (`list`, or its
`mapping`). An `insert` on an entity without `insert` is an error, before calling anything.

| Key | Description | Example |
| --- | --- | --- |
| `list` | The tool of the list, when it isn't the mapping; `none`: only read by its key | `issues?state=all` |
| `get` | The tool of one row; without it, the key is looked for in the list | `issue_read?index={id}` |
| `insert`, `update`, `delete` | The tools that write | `issue_write?method=create` |
| `items` | Where the rows are in the answer | `result.records` |
| `filters` | The properties the tool of the list filters by; the rest of the filter runs in memory | `[state]` |
| `params` | Arguments that the answer doesn't have: properties that are only compared by equality | `[owner, repo]` |
| `body` | The argument that takes the row in a write; without it, each property is an argument | `issue` |

The fixed arguments go after `?`, as in a URL; `{id}` is the value of the key. Each value goes with the type the tool asks
for. A fixed argument may be an object or a list (`filters={}`), and a name with dots goes inside an object
(`request.page`).

## What it answers

- The rows come from `structuredContent`, or from the JSON of the text. A text that isn't JSON is a row with `text`.
- A list has what the tool gives in one answer: another page is asked with its arguments (`page`, `limit`), in `params`.
  A count or a sort is of that page.
- A row that doesn't exist is an **error**, the one the tool says: MCP doesn't tell "not found" from another failure.
- A text that starts with `Error:` is an error too, even when the server doesn't mark it.

## Connection

| Key | Description |
| --- | --- |
| `url` | The address of the server (Streamable HTTP). The old transport, HTTP+SSE with two addresses, isn't supported. |
| `headers` | The headers of every call, with the secrets in environment variables. |
| `timeout` | The deadline of a call, in milliseconds (default 30000). |
| `auth`, `forward` | As on an [Http source](HttpSource.md#authentication): OAuth2 client credentials, and headers of the [context](Context.md). There is a session for each identity. |
| `command`, `args`, `env` | A server by stdio, in the place of `url`: a program that the gateway starts. |

A program runs in the machine of the gateway, and whoever edits a schema could run any: it needs
**`LAMBDAORM_MCP_STDIO=true`** in the environment of the gateway. The program doesn't get the environment of the gateway,
which has the connections of the other sources: only `PATH`, `HOME` and what `env` says.

## Known products

Those with the suffix `_mcp` (`gitea_mcp`, `grafana_mcp`, `netbox_mcp`…) are read by the MCP server of the product, next to
the ones of its database (`gitea`) and of its API (`gitea_api`).
