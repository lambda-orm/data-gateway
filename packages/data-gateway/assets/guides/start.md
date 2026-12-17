# Start here

You are connected to a **λORM data gateway**, through the MCP of **one schema**. This page says what that is, what to do
first and where to read the rest. Read it once; it takes a minute.

## What you have in front of you

- **λORM** is an ORM: a **domain** (entities, their properties and relations, enums) written in a `lambdaORM.yaml`, and
  **mappings** that put that domain on one or more databases (**sources**: PostgreSQL, MySQL, MongoDB, …). You never see
  the tables: you query **the entities of the domain**, and λORM writes the SQL of each database.
- A **stage** says which mapping and which sources are used (`default`, …). A **view** says what each role may read and
  write, and may mask personal data.
- The **gateway** serves that schema to clients: REST, WebSocket and this MCP. **Your credential has roles**, and the
  roles decide which tools you see, what you may read and write, and how many rows you get. If a tool isn't in your list,
  your role doesn't have it: don't look for a way around it.

## The first five calls

1. `gateway_whoami`: who you are here (your roles, permissions, view and stage). It tells you what you can do.
2. `schema_search` with a word of the task (`customer`, `invoice`, `status`): the entities, properties and relations
   whose names have it. Names you don't find **don't exist**: never guess them.
3. `schema_describe` of the 2–5 entities you need: their properties (type, primary key, required, enum) and relations
   (`relation → Target[]` when it is a list).
4. `orm_plan` with your first query: the SQL it would run, without running it. It is the cheapest way to see a mistake.
5. `orm_execute` with the query, a `map` of the fields you need and a `page(1, 20)`.

In a small schema `schema_entities` gives everything at once; in a large one it is big, so search and describe instead.

## The query language in one box

It is **not SQL**: JavaScript-like lambdas over the entities. Values go in `data` and are used by name.

```js
Customers.filter(p => p.country == country).map(p => ({ id: p.id, name: p.name })).sort(p => p.name).page(1, 20)
Orders.filter(p => p.customer.name == name).map(p => ({ id: p.id, date: p.orderDate, customer: p.customer.name }))
Orders.filter(p => p.id == id).include(p => [p.customer, p.details.include(d => d.product)])
Products.map(p => ({ category: p.category.name, products: count(1), avgPrice: avg(p.price) }))
Products.having(p => max(p.price) > 50).map(p => ({ category: p.category.name, top: max(p.price) })).sort(p => desc(p.top))
Customers.filter(p => in(p.id, ids) && isNotNull(p.email) && like(p.name, 'A%'))
Orders.map(p => ({ total: count(1) }))
```

| You would write in SQL | In λORM |
| --- | --- |
| `SELECT a, b` | `.map(p => ({ a: p.a, b: p.b }))`; without `map`, every field |
| `WHERE` | `.filter(p => …)` with `== != > >= < <= && \|\| !` |
| `JOIN` | nothing: a relation with dots, `p.customer.name`, or `.include(p => p.customer)` for nested rows |
| `GROUP BY` | nothing: aggregates (`count(1)`, `sum`, `avg`, `max`, `min`) in `map` group by its other fields |
| `HAVING` | `.having(p => …)` |
| `ORDER BY x DESC` | `.sort(p => desc(p.x))`; several: `.sort(p => [p.a, desc(p.b)])` |
| `LIMIT 20 OFFSET 20` | `.page(2, 20)` (pages start at 1) |
| `IN (…)`, `LIKE`, `IS NULL` | `in(p.id, ids)`, `like(p.name, 'A%')`, `isNull(p.x)` |
| `INSERT` / `UPDATE` / `DELETE` | `.insert()`, `.update(p => ({ … })).filter(…)`, `.delete().filter(…)` (if your role writes) |

Common mistakes: SQL keywords, table or column names (use the domain's), `groupBy` (doesn't exist), the name of a
relation where a property is expected (`p.customer` is an entity, `p.customer.name` a value), forgetting `page` and
reading thousands of rows. The whole language, with functions for dates, text, numbers, JSON, vectors and places:
`lambdaorm://guide/expressions`.

## Where everything else is

| To… | Read |
| --- | --- |
| write any query: every clause and function | `lambdaorm://guide/expressions` |
| run several queries and logic in one call, in a transaction | `lambdaorm://guide/scripts` |
| work as a person in the IDE: evaluate the model, save queries, scripts and diagrams in the workbench, change the model, run `push` with a preview, projects | `lambdaorm://guide/work` |
| understand or change the `lambdaORM.yaml` (domain, mappings, sources, stages, views) | `lambdaorm://guide/schema` |
| what your role allows, the roles of the agents, personal data | `lambdaorm://docs/ai/Roles` |
| examples of whole tasks (answer a question, evaluate a model, tune a query) | `lambdaorm://docs/ai/Workflows` |
| anything else (a function, a database, a section of the yaml) | `docs_search` with a few words, then `docs_read` of the URI it gives |

Read a page with `docs_read` (or `resources/read` if your client has resources). `docs_search` gives the lines where the
words are: often that is enough.

## Rules

- **Find, don't guess**: entities and properties come from `schema_search` / `schema_describe`, functions from the guides.
- **Small first**: `orm_plan` before a heavy query; `map` only the fields you need; aggregate in the query; `page`.
- **Read the error**: it names the entity, property or function that doesn't exist, or the permission you lack.
  An entity your view doesn't give can't be read (`may not read`); `401` = your key is wrong or disabled; a missing
  tool = your role, or the gateway doesn't offer it (`gateway_whoami` shows your permissions).
- **Writes are deliberate**: a change to the data or the model only when the task asks for it. Commands on the databases
  (`push`, `migrate`, …) go through `command_preview` first; show the preview before `command_run`, and never run
  what loses data unless a person asked for exactly that.
- **Personal data stays masked**: don't try to unmask it or rebuild it from other fields.
- **Say what you did**: the queries you ran and what you saved or changed, so a person can check it.
