# An MCP server as a source {#mcp-source}

The dialect **`Mcp`** makes the tools of an [MCP](https://modelcontextprotocol.io) server the operations of the entities
of the domain: a tool lists the rows, another gives one by its key, others write. Use it for a product that has an MCP
server and no API or database at hand: its data is queried and related with the same expressions as your tables.

It works as [a REST API](HttpSource.md): what the tool can't filter, sort or group is done in memory. It needs
data-gateway ≥ 9.38.0.

!!! note
    This is a source λORM reads **from**. The MCP the gateway **serves** to the AI agents is another thing:
    [MCP](../data-gateway/Mcp.md).

```yaml
infrastructure:
  mappings:
    - name: gitea
      entities:
        - name: Repos
          mapping: repo_read                        # the tool that lists its rows
          mcp:
            list: "repo_read?method=list_my_repos"  # with a fixed argument
            params: [page, perPage]                 # the arguments of the list that are not a field
          properties:
            - { name: fullName, mapping: full_name }
            - { name: perPage, mapping: per_page }
        - name: Issues
          mapping: list_issues
          mcp:
            get: "issue_read?method=get&number={id}"   # the tool of one, with its key
            filters: [state]                           # the fields the tool filters by
            insert: none                               # it has none: an insert is an error
  sources:
    - name: gitea
      dialect: Mcp
      mapping: gitea
      connection: { url: https://gitea.example.com/mcp, headers: { Authorization: 'Bearer ${GITEA_TOKEN}' } }
```

16 [known products](KnownSchemas.md#kinds) come with this mapping done (`gitea_mcp`, `grafana_mcp`, `netbox_mcp`…).

## The tools of an entity {#tools}

The `mapping` of the entity is the tool that lists its rows. The key `mcp` of the entity mapping says the rest:

| Key | Description |
| --- | --- |
| `list` | the tool of the list, when it needs fixed arguments: `tool?argument=value` |
| `get` | the tool of one row, with its key: `issue_read?method=get&number={id}`. Without it, the row is looked for in the list |
| `insert`, `update`, `delete` | the tools that write. What is not declared doesn't exist: writing is an error |
| `items` | where the rows are in the answer, when they are inside an object (`data.items`) |
| `filters` | the properties the tool filters by, as arguments; the rest of the filter runs in memory |
| `params` | the properties that are arguments of the list and not fields of the answer (`page`, `perPage`): they are given in the filter, by equality, joined with `&&` |
| `none` (as the value of `list`, `get`, `insert`, `update` or `delete`) | the server doesn't have it |

## The connection {#connection}

By HTTP (Streamable HTTP):

| Key | Description |
| --- | --- |
| `url` | the address of the server |
| `headers` | its headers, with the token in a [variable](SchemaDefinition-EnvironmentVariables.md) |
| `auth` | OAuth2 client credentials, as [an API](HttpSource.md#authentication) |
| `forward` | headers taken from the [context](Context.md) of who runs the query, as [an API](HttpSource.md#authentication) |
| `timeout` | ms to wait for a tool |

As a program (stdio), started by the gateway in its own container:

```yaml
connection: { command: gitea-mcp, args: [-t, stdio], env: { GITEA_ACCESS_TOKEN: '${GITEA_TOKEN}' } }
```

Whoever edits a schema could run any program of the machine this way, so it is off: the gateway needs
`LAMBDAORM_MCP_STDIO=true` in its environment, and the program in its image. `forward` needs a `url`.

## What it can't do {#limits}

- There is no rollback: inside a transaction its writes wait for the commit, as [those of an
  API](HttpSource.md#transactions).
- `push`, `pull`, `drop` and `fetch` have nothing to compare: it has no tables.
- A list that comes in pages gives one page: a `count` or a `sum` is of that page.
