# Context and row filters

The **context** is who runs an expression: user, tenant, region, roles, claims. The [Data Gateway](../index.md) gives
it, from the identity of who calls (the `context` of its user, or the claims of its token), and the expressions of the
schema read it as `context`. Use it when the same schema serves several users, tenants or regions and its rules (which
rows each one sees, what an insert writes) depend on who calls.

```yaml
# data-gateway.config.yaml: the context of a user
authorization:
  users:
    ana:
      roles: [ shop.seller ]
      context: { region: north, tenant: t1 }
```

- The data of a query **can't replace it**: a `context` key in the data is not the context.
- It travels as a **parameter**: a compiled sentence serves every caller, and the cache keeps no one's values.
- A transaction, its scripts and listeners inherit it, as they inherit the view and the stage.
- `actor` stays apart: it is what observability records; `context` is what the rules decide with.

## Where it is read

| Expression | Reads the context |
| --- | --- |
| `filter` of a view and of a mapping | yes; a missing value is an error |
| `readExp` and `writeExp` of a [role](Roles.md) | yes; a missing value is an error |
| `default` of a property a view hides | yes |
| `default`, `writeValue` and `constraints` of the domain | yes; a missing value is `null` |
| `readExp` (domain and view) | yes, as a parameter |
| conditions of the listeners (`context`) | yes |
| `forward` headers of an [Http source](HttpSource.md) | yes |
| conditions of the sources of a stage | **no**: they decide the route when the query is compiled, and the route is cached |

`context` is a reserved name in the expressions of the schema (`context.region`, `context.roles.includes("admin")`).

A property of an entity named `context` is not the context: `context` alone, without a dot, is a value of the data, so an `insert` or an `update` writes it with its value. `context.<name>` is still the context of who runs the query.

## The filter of the rows of a view

```yaml
views:
  - name: seller
    entities:
      - name: Orders
        filter: 'regionId == context.region'                               # its rows
        properties:
          - { name: "*" }
          - { name: tenantId, exclude: true, default: 'context.tenant' }   # an insert writes its tenant
```

- It is added to every select, update and delete on the entity, to the joins by a relation and to the includes, and
  to the filter of the mapping when there are both.
- It uses the properties of the domain, also the ones the view hides (`tenantId` above).
- **A write can't leave it**: an insert, or an update that changes a property of the filter, out of it is a
  `ViewError` (like `WITH CHECK` in PostgreSQL). To make an insert meet it without the caller knowing, hide the
  property with a `default` from the context, as `tenantId` above.
- A value of the context a filter needs and the execution doesn't bring is a `ContextError`
  (`context.region is required by the view seller`), not zero rows in silence.
- It is validated when the schema loads: it must compile and use only properties of the entity and `context`.

The `filter` of a view is for all its roles; each [role](Roles.md) adds its own filters, one for the rows it reads
(`readExp`) and one for the rows it writes (`writeExp`). The view `default` is the domain and has no filter. The `filter` of a mapping (`mappings[].entities[].filter`) works
the same way, for every view, and can read `context` too:

```yaml
mappings:
  - name: keycloak
    entities:
      - name: Users
        mapping: user_entity
        filter: 'realmId == context.realm'
```

## Security

Like the view, the context is chosen by the [Data Gateway](../index.md), never by the query: it builds it from the
identity of the caller and drops the `context` a client sends in its options, and λORM guarantees that a query can't
change it or skip it. There it is a security boundary. See [Security](../data-gateway/Security.md#context),
[Views](Views.md) and [Roles](Roles.md).
