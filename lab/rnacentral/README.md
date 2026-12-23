# The RNAcentral lab

The Data Gateway and its IDE on a real database that is not ours: the public Postgres of
[RNAcentral](https://rnacentral.org) (non-coding RNA, EMBL-EBI), read only. It is to try the wizard of the IDE that
takes the entities of a schema from a database ([docs/SOURCE.md](../../docs/SOURCE.md) §11).

## Start

```bash
lab/rnacentral/lab.sh start           # the first time it builds the image of the gateway (some minutes)
lab/rnacentral/lab.sh start --build   # after changing packages/data-gateway
lab/rnacentral/lab.sh logs
```

It needs Docker, `pnpm install` done in the repository (the IDE is built from its source each time it starts) and access
to `hh-pgsql-public.ebi.ac.uk:5432`. With `DATA_GATEWAY_IMAGE=<image>` it runs that image: the wizard needs a gateway
with `/admin/schema-wizard`.

## Stop

```bash
lab/rnacentral/lab.sh stop
```

What the wizard wrote stays in `workspace/`. To put the schema of the lab back as it was:
`git checkout lab/rnacentral/workspace/rnacentral/lambdaORM.yaml` (this loses the changes made to it), and start again.

## Endpoints

All of them listen on `127.0.0.1` only.

| What | Where |
| --- | --- |
| **IDE** | http://127.0.0.1:19898 |
| **REST** | `POST` http://127.0.0.1:19890/rnacentral/execute |
| **Swagger** | http://127.0.0.1:19890/doc/ |
| **Health** | http://127.0.0.1:19890/health |
| **MCP** (HTTP) | http://127.0.0.1:19891/rnacentral/mcp |
| **Management** (what the IDE connects to) | http://127.0.0.1:19892 |

## Users

One for each role; **the password is the name of the user** (HTTP Basic). They are public, only for this lab.

| User | Password | Role | What it can do |
| --- | --- | --- | --- |
| `administrator` | `administrator` | `administrator`, `rnacentral.default.owner` | everything: creates and removes schemas, users and roles |
| `operator` | `operator` | `operator` | the observability and the sessions of the gateway; no data |
| `curator` | `curator` | `rnacentral.science.curator` | reads every entity and changes the schema `rnacentral` (the wizard included); doesn't create schemas |
| `researcher` | `researcher` | `rnacentral.science.researcher` | queries every entity, up to 1000 rows |
| `visitor` | `visitor` | `rnacentral.science.visitor` | reads only `Databases` and `Taxonomies`, up to 100 rows |

The roles of `rnacentral` are in the view `science` of `workspace/rnacentral/lambdaORM.yaml`; what the gateway adds to
them, and the users, in `data-gateway.config.yaml`.

```bash
curl -u researcher:researcher -H 'content-type: application/json' http://127.0.0.1:19890/rnacentral/execute \
  -d '{"query":"Databases.map(p => { name: p.displayName, sequences: p.numSequences }).page(1, 5)"}'
```

### Connect the IDE

In http://127.0.0.1:19898, a new connection: `http`, `127.0.0.1:19892`, user and password, and one of the users above.

## The database

| Field | Value |
| --- | --- |
| Dialect | PostgreSQL |
| Host | `hh-pgsql-public.ebi.ac.uk` |
| Port | `5432` |
| Database | `pfmegrnargs` |
| User | `reader` |
| Password | `NWDMCE5xdipIjRrp` |
| Options | `-c search_path=rnacen` |

RNAcentral publishes them for everyone ([its page](https://rnacentral.org/help/public-database)). It is a shared server:
always `.page()`, and filter by an indexed property (`Sequences` has tens of millions of rows).

In the schema `rnacentral` the connection is written field by field, with its password as `${RNACENTRAL_PASSWORD}`. That
variable is in `data-gateway.config.yaml` (`orm.schemas[].env`). A variable is looked for in the environment of the
gateway (its container's, then `orm.schemas[].env`) and then in the `.env` of the folder of the schema, where the IDE
and the wizard keep theirs.

To see it: `infrastructure` → `out` → `sources` → `rnacentral` → **Edit**. The button `${ }` of a field takes its value from a
variable; **Variable** keeps the whole connection in one.

## Try the wizard

It is in the **sources** of a schema (`infrastructure` → `out` → `sources`), and opens in a tab: source → entities →
properties → review.

**More tables of a source** (as `curator` or `administrator`): the magic wand of the source `rnacentral` → the tables the
schema doesn't have (`rnc_genes`, `rnc_gene_members`), or the columns that `rnc_accessions` lacks → **Apply**.

**A new connection** (as `administrator`): create a schema (**Schemas** → new, `rfam`), then the magic wand of its
`sources` → the connection above → the tables (filter `rfam*`) → their columns → **Apply**. The password goes to a
variable of the `.env` of the schema (`ORM_RFAM_PASSWORD`), not to its `lambdaORM.yaml`.
