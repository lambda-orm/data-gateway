# Single source {#single-source}

The simplest infrastructure: the whole domain in one database, served by a Data Gateway.

## Schema {#schema}

The domain has five entities: `Categories`, `Customers`, `Products`, `Orders` and `Orders.details`, where `Orders` is a
composite entity made of the orders and their details. The infrastructure has a single stage with a single source,
`Ordering`, a MySQL database that uses the default mapping.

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
  sources:
    - name: Ordering
      mapping: default
      dialect: MySQL
      connection: ${CNN_MYSQL}
  stages:
  - name: default
    sources:
      - name: Ordering
```

The gateway serves this schema as in [Usage](Usage.md#run-the-gateway): the examples call the schema `lab` on
`http://localhost:9291/lab`, with the API key of `LAB_API_KEY`.

## Query {#query}

The query gets an order of a customer, with its details. The query is the same text of λORM wherever it comes from;
only the call changes.

With the [REST API](../data-gateway/Rest.md#execute):

```sh
curl -s -X POST http://localhost:9291/lab/execute -H "Content-Type: application/json" -H "X-Api-Key: $LAB_API_KEY" \
  -d '{"query": "Orders.filter(p => p.customerId == customerId).include(p => [p.customer.map(p => p.name), p.details.include(p => p.product.include(p => p.category.map(p => p.name)).map(p => p.name)).map(p => [p.quantity, p.unitPrice])]).page(1,1)", "data": {"customerId": "CENTC"}}'
```

With [dgw](../clients/cli/index.md):

```sh
dgw execute "Orders.filter(p => p.customerId == customerId).include(p => [p.customer.map(p => p.name), p.details.include(p => p.product.include(p => p.category.map(p => p.name)).map(p => p.name)).map(p => [p.quantity, p.unitPrice])]).page(1,1)" --var customerId=CENTC
```

With the [Node.js client](../clients/node/index.md):

```typescript
import { connect } from '@lambdaorm/data-gateway-client-node'

const query = `Orders.filter(p => p.customerId == customerId)
  .include(p => [
    p.customer.map(p => p.name),
    p.details
      .include(p => p.product
        .include(p => p.category.map(p => p.name))
        .map(p => p.name))
      .map(p => [p.quantity, p.unitPrice])
  ])
  .page(1, 1)`

const gateway = await connect('http://localhost:9291/lab', { apiKey: process.env.LAB_API_KEY })
try {
  const result = await gateway.execute(query, { customerId: 'CENTC' })
  console.log(JSON.stringify(result, null, 2))
} finally {
  await gateway.close()
}
```

With the [Java client](../clients/java/index.md):

```java
String query = "Orders.filter(p => p.customerId == customerId)"
	+ ".include(p => [p.customer.map(p => p.name), p.details.include(p => p.product.include(p => p.category.map(p => p.name))"
	+ ".map(p => p.name)).map(p => [p.quantity, p.unitPrice])]).page(1, 1)";
GatewayOptions options = GatewayOptions.builder().apiKey(System.getenv("LAB_API_KEY")).build();
try (GatewayClient gateway = GatewayClient.connect("http://localhost:9291/lab", options)) {
	JsonNode result = gateway.execute(query, Map.of("customerId", "CENTC"), null);
	System.out.println(result.toPrettyString());
}
```

The [C#](../clients/csharp/index.md), [Python](../clients/python/index.md), [Go](../clients/go/index.md) and [Rust](../clients/rust/index.md)
clients do the same with their `execute`.

## Result {#result}

```json
[
  {
    "id": 12,
    "customerId": "CENTC",
    "orderDate": "1996-07-18T00:00:00.000Z",
    "customer": {
      "name": "Centro comercial Moctezuma"
    },
    "details": [
      {
        "quantity": 10,
        "unitPrice": 8,
        "product": {
          "name": "Sir Rodney's Scones",
          "category": {
            "name": "Confections"
          }
        }
      },
      {
        "quantity": 1,
        "unitPrice": 20.8,
        "product": {
          "name": "Gravad lax",
          "category": {
            "name": "Seafood"
          }
        }
      }
    ]
  }
]
```

## Labs {#labs}

- [cli/05-northwind](https://github.com/lambda-orm/data-gateway-labs/tree/main/labs/cli/05-northwind): Northwind in
  one database, with queries from `dgw`.
- The labs `01-basic` and `02-queries` of each client, for example
  [node/02-queries](https://github.com/lambda-orm/data-gateway-labs/tree/main/labs/node/02-queries) and
  [java/02-queries](https://github.com/lambda-orm/data-gateway-labs/tree/main/labs/java/02-queries). See [Labs](../labs/index.md).
