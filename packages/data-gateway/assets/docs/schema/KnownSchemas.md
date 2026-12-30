# Known products {#known-schemas}

λORM comes with the schemas of **411 known products**, in 73 categories: identity (Keycloak), observability (Grafana),
ERP (Odoo), e-learning (Moodle), e-commerce, billing, DevOps, AI… With one of them you query the data of a product you
already have installed, relate it with your own entities and give it views and roles, without modelling its tables.

Each one has, by version, its entities with their relations, the mapping of each database it runs on, and a project of
example queries, all of them reads.

## How a product is read {#kinds}

The same product can be there up to three times, with different entities and queries:

| Its name | It is read | How many |
| --- | --- | --- |
| `keycloak` | from its **database** (PostgreSQL, MySQL, SQLite, MongoDB…: those the product supports) | 212 |
| `keycloak_api` | by its **REST API**: a [source `Http`](HttpSource.md) | 181 |
| `gitea_mcp` | by the tools of its **MCP server**: a [source `Mcp`](McpSource.md) | 18 |

Those with an MCP server: `aws_knowledge`, `clickhouse`, `directus`, `gitea`, `grafana`, `kubernetes`, `microsoft_learn`,
`mlflow`, `mongodb`, `n8n`, `netbox`, `sonarqube`, `superset`, `tempo`, `temporal`, `twenty`, `umami` and `victoriametrics`.

A product may have several versions (`keycloak` has 14): counting them, there are 431 schemas. Some are not of a
product but a generic model of a business (access control, a clinic, a fleet), to start from.

The whole list, with what each one has, is in the wizard of the IDE (below), by category and with a search, and in the
answer of `GET /admin/known-schemas` of the administration.

## Public sources {#public}

22 of them are not of a product you install but of a public service with its own data: 8 databases (Ensembl, Rfam,
RNAcentral, FlyBase, the UCSC Genome Browser…), 12 APIs (World Bank, USGS, GBIF, UniProt, openFDA, ClinicalTrials.gov…) and 2
MCP servers (Microsoft Learn and AWS Knowledge). Their schema has the connection that whoever runs them publishes: nothing is
to be filled in, and their example queries run as they are. They have no sample data, as they have their own.

They are shared servers that only read: bound each query, keep few connections, and read the terms of each one.

## Adding one to a schema {#adding}

**From the IDE:** the **+** → **source** → **Known**. The wizard asks for the version, the entities and properties, the
queries and the connection, step by step: [New source](../ide/SourceWizard.md#known).

![The catalogue in the IDE](../ide/images/ide-source-wizard-catalog.png)

**From the API** of the administration, the same steps ([Administration](../data-gateway/Admin.md#schema-wizard)):

```sh
curl http://data-gateway:9090/admin/known-schemas -H "X-Data-Gateway-Session: $TOKEN"
curl "http://data-gateway:9090/admin/known-schemas/keycloak?version=26.4.6" -H "X-Data-Gateway-Session: $TOKEN"
```

A complete example, with a masked view and a role that only reads: [An agent on Keycloak](../ai/Keycloak.md).

## Before connecting it {#care}

- **Choose the version you have installed.** The tables of a product change between versions; when yours is not there,
  take the nearest one and use **Compare** in its [source](../ide/Sources.md#compare).
- **Its structure belongs to the product.** Don't run `push`, `drop` nor `migrate` on its database: they would change
  its tables.
- **Use a user of its database that only reads.** The example queries only read, but the entities can be written by
  whoever has a role that writes.
- **Narrow it with views and roles.** A schema has every table of the product, those that keep passwords, sessions and
  tokens too: leave them out when adding it, or out of the [views](Views.md).
- **Write through its API**, not in its tables, when you have to change something: the product has rules its
  database doesn't know.
