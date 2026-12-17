# Changes of the data and outbox {#changes-of-the-data-and-outbox}

Every write that goes through λORM can be announced as a **change of the data**: which entity changed, how, and the
keys of the rows. Use it to invalidate a cache, notify other services or feed a search index. There are three ways, and
not all of them are available yet:

| Way | In the Data Gateway 9.x |
| --- | --- |
| [Listeners](#listeners) of the schema | yes |
| [Outbox](#outbox): the events written in `LambdaOrmOutbox` | yes, written |
| The delivery of the outbox (webhook, Kafka) | not available yet: the `outbox` section of the configuration is ignored with a warning |
| [Subscriptions](#subscriptions) (WebSocket, SSE) | not available yet: refused with `501` |

[Data changes](../data-gateway/Changes.md) describes how the subscriptions and the delivery of the outbox are meant to
work ([Not available yet](../data-gateway/Comparison.md#not-yet)).

## Listeners {#listeners}

A [listener](../schema/SchemaExample-Listener.md) of the schema runs before or after the writes it names, inside their
transaction. It is what keeps the stage `insights` in step in [CQRS](Cqrs.md), and it works on any gateway:

```yaml
application:
  projects:
    - name: Shop
      content:
        - name: auditOrders
          type: listener
          on: [insert, update, delete]
          condition: entity == "Orders"
          after: orm.execute("AuditLogs.insert()", { entityName: "Orders", refId: data.id })
```

## Outbox {#outbox}

When the changes must be delivered even if the process stops, declare an **outbox** in the schema: each change is
written, **before the commit and in the same transaction**, in the entity `LambdaOrmOutbox`.

```yaml
infrastructure:
  outbox:
    entities: [Orders, Customers]                            # without entities: all of them
    actions: [insert, update, delete]                        # without actions: all of them
    condition: 'action != "delete" || entity == "Orders"'    # an expression over the change
    maxAttempts: 10                                          # default: 10
```

`LambdaOrmOutbox` is added to the domain and created by `dgw push`; it is routed by the stage like any other entity.
An event has the content of a change (without the values written) plus its delivery: `status` (`pending`, `done` or
`dead`), `attempts`, `nextAttempt` and `error`.

| Field | Description |
| :-- | :-- |
| `id` | Id of the change (a ULID). |
| `entity` | The entity written, for example `Orders`. |
| `action` | `insert`, `update`, `delete`, `upsert`, `bulkInsert`, `bulkMerge` or `bulkDelete`. |
| `keys` | The primary keys of the rows, when they are known. |
| `count` | The rows affected, when the engine reports them. |
| `source`, `stage`, `view` | Where it was written, and with which [view](../schema/Views.md). |
| `actor` | Who did it (see [Context](../schema/Context.md)). |
| `transaction` | The id of the transaction: the changes of one commit share it. |
| `time` | When, in ISO 8601. |

- **One change per sentence that writes**: an insert of an order with its details is a change of `Orders` and one of
  `Orders.details`.
- **The keys, never the values written** (they may be personal data; whoever needs them reads them, with their view).
- A rollback writes nothing: the events are in the same transaction as the data.

The gateway writes the events but doesn't deliver them yet; their delivery to webhooks or Kafka (`outbox` in its
configuration) is described in [Data changes](../data-gateway/Changes.md#the-outbox).

!!! note
    With a single database, the change and its event are atomic. With several sources, they commit as any λORM
    transaction across sources: one after the other.

## Subscriptions {#subscriptions}

A client connected by WebSocket can subscribe to the writes of an entity, or to the result of a query, and is told
when they change: `subscribe` in the [Node.js](../clients/node/index.md), [Java](../clients/java/index.md),
[Python](../clients/python/index.md) and [Rust](../clients/rust/index.md) clients, and `dgw subscribe`:

```typescript
const gateway = await connect('ws://localhost:8083/northwind', { apiKey: process.env.GATEWAY_KEY })   // transports.webSocket
const { unsubscribe } = await gateway.subscribe({ entity: 'Orders' }, event => console.log(event.action, event.keys))
```

```sh
dgw subscribe --entity Orders
```

The subscriptions are **not available yet**: the gateway answers them with `501` (not implemented). Until they are, use a
listener or the outbox, or read again what changed.
