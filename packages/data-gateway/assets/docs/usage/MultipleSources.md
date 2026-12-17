# Multiple sources {#multiple-sources}

The same domain, its entities in three databases of different engines. The queries and the code of the application
don't change: the gateway sends each part of a query to the source that has its entity.

## Schema {#schema}

- `Categories` and `Products` are in the `Catalog` source, a MariaDB database that uses the default mapping.
- `Customers` is in the `Crm` source, a PostgreSQL database that uses the default mapping.
- `Orders` is in the `Ordering` source, a MongoDB database that uses the `mongoDb` mapping.

The `condition` of each source in the stage decides which entities it stores.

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
  stages:
  - name: default
    sources:
    - name: Catalog
      condition: entity.in(["Categories","Products"])
    - name: Crm
      condition: entity.in(["Address","Customers"])
    - name: Ordering
      condition: entity.in(["Orders","Orders.details"])
```

## Query {#query}

The query of [Single source](SingleSource.md#query), unchanged: the same `curl`, the same `dgw execute`, the same code of
each client. The result is the same too, although the data now comes from three databases.

```sh
dgw execute "Orders.filter(p => p.customerId == customerId).include(p => [p.customer.map(p => p.name), p.details.include(p => p.product.include(p => p.category.map(p => p.name)).map(p => p.name)).map(p => [p.quantity, p.unitPrice])]).page(1,1)" --var customerId=CENTC
```

## Where each part runs {#plan}

The plan of a query says, without running it, which source and dialect run each part, and the sentence of each one:

```sh
dgw plan "Orders.filter(p => p.customerId == customerId).include(p => [p.customer.map(p => p.name), p.details.include(p => p.product.include(p => p.category.map(p => p.name)).map(p => p.name)).map(p => [p.quantity, p.unitPrice])]).page(1,1)"
```

Here the orders and their details are read from MongoDB (`Ordering`), their products and categories from MariaDB
(`Catalog`) and their customers from PostgreSQL (`Crm`). The same with REST is `POST /lab/plan` with the same body as
`/execute` ([plan](../data-gateway/Rest.md#plan)), and with a client its `plan(query)`.

## Result {#result}

The same as with a [single source](SingleSource.md#result).

## Labs {#labs}

- [cli/04-two-datasource-same-query](https://github.com/lambda-orm/data-gateway-labs/tree/main/labs/cli/04-two-datasource-same-query):
  a stage whose entities are in two databases.
- [cli/06-northwind-multiples-datasources](https://github.com/lambda-orm/data-gateway-labs/tree/main/labs/cli/06-northwind-multiples-datasources):
  this schema, on MariaDB, PostgreSQL and MongoDB.
- [cli/07-northwind-multiples-stages](https://github.com/lambda-orm/data-gateway-labs/tree/main/labs/cli/07-northwind-multiples-stages):
  several sources and several stages, the same result.
