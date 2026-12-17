# CQRS {#cqrs}

[CQRS (Command Query Responsibility Segregation)](https://microservices.io/patterns/data/cqrs.html) separates the
model used to write data from the model used to read it. With λORM it is a matter of configuration: a stage whose
sources say which actions they take. The Data Gateway serves it as any other schema; the application only chooses the
stage of its queries.

## Schema {#schema}

This schema defines three stages for the same domain:

- `default`: data is read from and written to the `Catalog`, `Crm` and `Ordering` sources.
- `insights`: data is read from and written to the `Insights` source.
- `cqrs`: data is read from the `Insights` source but written to the `Catalog`, `Crm` and `Ordering` sources.

To keep `Insights` in step with `Catalog`, `Crm` and `Ordering`, a [listener](../schema/SchemaExample-Listener.md) runs
after each insert, upsert, update or delete on the `default` and `cqrs` stages, and applies the same operation on the
`insights` stage. The gateway runs the listener inside the write that fires it.

```yaml
domain:
  entities:
  - name: Categories
  - name: Customers
  - name: Products
  - name: Orders
  - name: Orders.details
infrastructure:
  mappings:
  - name: default
  - name: mongoDb
    extends: default
  sources:
  - name: Catalog
    dialect: MariaDB
    mapping: default
    connection: ${CNN_MARIADB}
  - name: Crm
    dialect: PostgreSQL
    mapping: default
    connection: ${CNN_POSTGRES}
  - name: Ordering
    dialect: MongoDB
    mapping: mongoDb
    connection: ${CNN_MONGODB}
  - name: Insights
    dialect: PostgreSQL
    mapping: default
    connection: ${CNN_INSIGHTS}
  stages:
  - name: default
    sources:
    - name: Catalog
      condition: entity.in(["Categories","Products"])
    - name: Crm
      condition: entity.in(["Address","Customers"])
    - name: Ordering
      condition: entity.in(["Orders","Orders.details"])
  - name: insights
    sources:
    - name: Insights
  - name: cqrs
    sources:
    - name: Insights
      condition: action == "select"
    - name: Catalog
      condition: entity.in(["Categories","Products"])
    - name: Crm
      condition: entity.in(["Address","Customers"])
    - name: Ordering
      condition: entity.in(["Orders","Orders.details"])
application:
  projects:
    - name: Shop
      content:
        - name: syncInsights
          type: listener
          on: [insert, upsert, update, delete]
          condition: options.stage.in(["default", "cqrs"])
          after: 'orm.execute(query, data, { stage: "insights" })'
```

## Query {#query}

The stage is an option of the query: `--stage` in `dgw`, `options.stage` in REST and in the clients. Without it, the
query runs on the first stage, `default`.

```sh
dgw execute "Orders.filter(p => p.customerId == customerId).include(p => p.customer.map(p => p.name)).sort(p => p.id).page(1,1)" --var customerId=HANAR --stage cqrs
```

```sh
curl -s -X POST http://localhost:9291/lab/execute -H "Content-Type: application/json" -H "X-Api-Key: $LAB_API_KEY" \
  -d '{"query": "Orders.filter(p => p.customerId == customerId).include(p => p.customer.map(p => p.name)).sort(p => p.id).page(1,1)", "data": {"customerId": "HANAR"}, "options": {"stage": "cqrs"}}'
```

In Node.js, the stage of one query, or of every query of the connection:

```typescript
const orders = await gateway.execute(query, { customerId: 'HANAR' }, { stage: 'cqrs' })
const cqrs = await connect('http://localhost:9291/lab', { apiKey: process.env.LAB_API_KEY, stage: 'cqrs' })
```

In Java:

```java
JsonNode orders = gateway.execute(query, Map.of("customerId", "HANAR"), new QueryOptions().stage("cqrs"));
```

The other clients have the same option: see [Clients](../clients/index.md#options).

## Where reads and writes go {#plan}

`dgw plan` shows it without running the query:

```sh
dgw plan "Orders.filter(p => p.customerId == customerId).include(p => p.customer.map(p => p.name)).sort(p => p.id).page(1,1)"
dgw plan "Orders.filter(p => p.customerId == customerId).include(p => p.customer.map(p => p.name)).sort(p => p.id).page(1,1)" --stage cqrs
dgw plan "Orders.bulkInsert().include(p => p.details)" --stage cqrs
```

- On `default`, the read goes to three databases: the orders to MongoDB (`Ordering`), the customers to PostgreSQL (`Crm`).
- On `cqrs`, the same read goes to a single database, `Insights`.
- On `cqrs`, a write goes to the source of its entity (`Ordering` for the orders), and the listener writes it on
  `insights` too.

Both stages give the same result.

```sh
dgw execute "Categories.insert()" -d '{"name": "Lab"}' --stage cqrs           # written in Catalog, and by the listener in Insights
dgw execute "Categories.filter(p => p.name == name)" --var name=Lab --stage cqrs   # read from Insights
```

## Labs {#labs}

- [cli/08-northwind-cqrs](https://github.com/lambda-orm/data-gateway-labs/tree/main/labs/cli/08-northwind-cqrs): this
  schema on MariaDB, PostgreSQL, MongoDB and a PostgreSQL for `insights`, with `dgw`.
- [CQRS with Kafka](CqrsKafka.md): the synchronization through a queue.
