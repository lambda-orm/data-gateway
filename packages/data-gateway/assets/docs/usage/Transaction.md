# Transaction {#transaction}

A transaction groups several executions so that they are all committed together or all rolled back. Through a Data
Gateway there are two ways:

- an **interactive transaction** (gateway 9.6 or later): the application begins it, runs queries in it one request at a
  time, with its own code between them, and commits or rolls it back;
- a **[script](Script.md)**: the whole use case in one call, which the gateway runs in one transaction.

A script holds nothing between requests and is the choice when the logic fits in it; an interactive transaction is for
logic that must stay in the application.

## Enabling them {#enabling}

The interactive transactions are off by default: they hold connections and locks of the database between requests.
They are enabled in the configuration of the gateway, and the role of the credential needs the action `transaction`
(the role `<schema>.<stage>.owner` has it):

```yaml
# data-gateway.config.yaml
transactions:
  enabled: true
  idleTimeout: 30s        # without a request, it is rolled back
  maxLifetime: 5m         # its whole life: then it is rolled back
  maxPerCredential: 5     # open at once by a credential
  maxTotal: 100           # open at once in the schema
```

## Usage {#usage}

In Node.js, `transaction(options, work)` runs `work(tx)` in a transaction: committed when `work` ends, rolled back when
it throws. `tx.execute()` and `tx.executeScript()` see what the transaction wrote.

```typescript
import { connect } from '@lambdaorm/data-gateway-client-node'

const gateway = await connect('http://localhost:9291/lab', { apiKey: process.env.LAB_API_KEY })
const country = { name: 'Argentina', iso3: 'ARG', states: [{ id: 1, name: 'Bs As' }, { id: 2, name: 'Cordoba' }] }
await gateway.transaction({ stage: 'default' }, async tx => {
	await tx.execute('Countries.insert().include(p => p.states)', country)
	const [inserted] = await tx.execute('Countries.filter(p => p.iso3 == iso3).include(p => p.states)', { iso3: 'ARG' })
	if (inserted.states.length !== 2) throw new Error('the states are not there')   // rolls back the insert
	await tx.execute('Countries.update(p => ({ name: name })).filter(p => p.iso3 == iso3)', { iso3: 'ARG', name: 'Argentina!' })
})
```

`begin(options?)` gives the `Transaction` to `commit()` or `rollback()` yourself.

In Java, `begin` gives a `Transaction`; closing it without a commit rolls it back:

```java
try (Transaction tx = client.begin(null)) {
	tx.execute("Countries.insert().include(p => p.states)", country);
	JsonNode inserted = tx.execute("Countries.filter(p => p.iso3 == iso3).include(p => p.states)", Map.of("iso3", "ARG"));
	tx.execute("Countries.update(p => ({ name: name })).filter(p => p.iso3 == iso3)", Map.of("iso3", "ARG", "name", "Argentina!"));
	tx.commit();
}
```

The other clients have the same: `TransactionAsync` and `BeginAsync` in [C#](../clients/csharp/index.md), `transaction(work)`
and `with gw.begin() as tx` in [Python](../clients/python/index.md), `Transaction(ctx, opts, func)` and `Begin` in
[Go](../clients/go/index.md), `transaction(options, |tx| …)` and `begin` in [Rust](../clients/rust/index.md).

With REST, `POST /transactions` begins it and answers its `id`; each `execute` or `script` of the transaction carries
it in the header `X-Data-Gateway-Transaction`, and `POST /transactions/{id}/commit` or `/rollback` ends it:

```sh
TX=$(curl -s -X POST http://localhost:9291/lab/transactions -H "Content-Type: application/json" -H "X-Api-Key: $LAB_API_KEY" \
  -d '{"stage": "default"}' | jq -r .id)
curl -s -X POST http://localhost:9291/lab/execute -H "Content-Type: application/json" -H "X-Api-Key: $LAB_API_KEY" \
  -H "X-Data-Gateway-Transaction: $TX" -d '{"query": "Countries.insert()", "data": {"name": "Brazil", "iso3": "BRA"}}'
curl -s -X POST http://localhost:9291/lab/transactions/$TX/commit -H "X-Api-Key: $LAB_API_KEY"
```

Over WebSocket the transaction is of the connection; over MCP, the tools `transaction_begin`, `transaction_commit` and
`transaction_rollback`.

## Behavior {#behavior}

- What runs in the transaction sees what it wrote, before the commit.
- Its stage and view are those of its begin: a query with another one is refused (`400`).
- One statement at a time: another one while a statement runs is refused (`409`).
- Only the credential that began it can use it; for another one it doesn't exist (`404`).
- Without a request for `idleTimeout`, or older than `maxLifetime`, the gateway rolls it back. More than
  `maxPerCredential` or `maxTotal` open at once is refused (`429`).
- Over HTTP each request carries its id: a gateway with several replicas needs affinity by it.
- A transaction that ended refuses later executions.

!!! warning
    There is no two-phase commit: with several databases, the commit is done source by source. If a later commit
    fails, the earlier ones are kept.

## Labs {#labs}

- `05-transaction` of each client: several writes in one transaction with a script, and a script that fails leaves
  nothing written; for example [node/05-transaction](https://github.com/lambda-orm/data-gateway-labs/tree/main/labs/node/05-transaction)
  and [java/05-transaction](https://github.com/lambda-orm/data-gateway-labs/tree/main/labs/java/05-transaction).
- [java/21-spring-data-jpa](https://github.com/lambda-orm/data-gateway-labs/tree/main/labs/java/21-spring-data-jpa):
  `@Transactional` of Spring on the gateway.
