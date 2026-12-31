# Getting started

From nothing to a query, a query written by the wizard and a diagram, on Northwind. About 10 minutes, with Docker and
a browser (or the [desktop app](Download.md)).

## 1. A gateway with Northwind

Follow steps 1 to 4 of the Data Gateway's [Getting started](../data-gateway/GettingStarted.md): its compose starts
Postgres, a gateway with Northwind and the web IDE, creates the tables and imports the data. The gateway has its
`management` port, the port of the IDE, on 9090, reached only by the IDE in the compose.

With the [desktop app](Download.md) instead of the web IDE, publish that port on your machine only, in the
`data-gateway` service of the compose:

```yaml
    ports:
      - "127.0.0.1:9090:9090"   # management, for the desktop IDE
```

## 2. The connection

Open the IDE: the web one at `http://localhost:8090`, or the desktop app. The first time it opens on a **New
connection**:

| Field | Value |
| --- | --- |
| **Name** | `northwind` |
| **Protocol** | `REST · http` |
| **Management address** | `data-gateway:9090` in the web IDE (as the IDE reaches it in the compose); `localhost:9090` in the desktop app |
| **Authentication** | **API key**, **Header** `X-Api-Key`, **Key** `reader-demo-key` |
| **Remember the key in this browser** | ticked, so it is not asked again |

The address is the first step, **Gateway**, and the key the second, **Access**: **Test** says who the key is and the version of the gateway. **Next** goes on to the summary, where
**Add the connection** keeps it. A key that administers the gateway has [more steps](Connections.md#a-new-connection).

![New connection](images/ide-new-connection.png)

The page of the connection opens. **Who I am here** shows what `reader` may do: `read`, nothing else. With it you read
and query; what you save stays in your browser ([Workbench](Projects.md#where-it-is-saved)).

## 3. The explorer

On the left, the connection and its schema (`/`, the only one of this gateway). A click on it opens its
**Information**: what it has, and the view, the role and the stage you work with. Unfold **domain →
Entities**: the entities of Northwind. A click on `Orders` opens its view: its properties, its relations, its keys, its
rows and its diagram ([Entities](Entities.md)).

![The view of Orders](images/ide-entity-properties.png)

## 4. A query

The **Query** button of `Orders` opens a query tab with `Orders.page(1, 10)`. Replace it with:

```ts
Customers
	.filter(p => p.country == 'Germany')
	.map(p => ({ id: p.id, name: p.name, city: p.city, country: p.country }))
	.sort(p => p.name)
	.page(1, 10)
```

The editor suggests while you type: after `Customers.` the clauses, after `p.` the fields and relations. **run**
(Ctrl+Enter) executes it; **table** shows the rows as a table.

![A query and its result](images/ide-query.png)

## 5. A query of the wizard

The **+** of the bar → **New query**, a name and **Create**; then **wizard**, in the bar:

1. **start from** `Orders`;
2. the **+** of `Orders`: tick `Customers` and `Orders.details`, **add (2)**; the **+** of `Orders.details`: `Products`;
3. a click on the box of `Orders` opens its form: untick **all the fields** (only its key, `id`, stays) and tick
   `orderDate`; **filter:** `p.customer.country == 'Germany'`; **+ add an order:** `orderDate`, **descending**;
   **page** `1`, **rows per page** `20`;
4. a click on `Customers`: untick **all the fields** and tick `name` and `country`; on `Products`: the same, and tick
   `name`. Leave the lines (`Orders.details`) with all their fields;
5. **create the query**, then **run**.

Each order comes with its customer and its lines, each line with its product. The [Query wizard](QueryWizard.md) page
explains every step (its pictures are of the same steps on the TPC-H lab).

![The wizard](images/ide-wizard.png)

## 6. Save it

**save** (Ctrl+S) keeps it. The query of `Orders`, which has no name yet, asks for one, with a description and a folder. A
folder is created first with the **+** → **New folder**. The saved query keeps its wizard: its **wizard** button opens it as it was left.

![Save the query](images/ide-save-query.png)

## 7. A diagram

The **+** → **New diagram**: a name, tick `Orders` and **Add their neighbours** (its customer and its
lines), **Create**. The boxes are laid out by themselves; drag them and **Save** keeps them where they were left
([Diagrams](Diagrams.md)).

![A diagram](images/ide-diagram.png)

## Next

- The administration of the connection: its users, roles and sessions, the tools of its MCP and its endpoints
  ([Connections](Connections.md#administration)).
- A source from a database you already have, or from a product λORM knows ([New source](SourceWizard.md)).
- Administering the schemas from the IDE needs a credential with the permissions of their sections (`config.read`,
  `domain.write`…) ([Administration](Administration.md)).
- A web IDE for a team, next to the gateways ([Deploying](Deploying.md)).
