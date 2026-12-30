# Views

The idea, with an example and graphics: [Views and roles](../data-gateway/ViewsAndRoles.md). This page is the reference.

A **view** is a way of seeing the domain: the same schema, sources and stages, with only the entities it lists, only
some of their properties, new properties computed by an expression and properties read through a mask. A view can
have [roles](Roles.md): what each one reads and writes, and which rows. An expression with `options.view` is compiled
against **the domain of its view** (or of its role), as if it were the only one. The database doesn't change.

Use a view to give each kind of user (support, analytics, a partner, a public API) only the data it should see,
without a second model and without views of the database. The keys of `infrastructure.views` are in the
[Definition](SchemaDefinition-Infrastructure.md#view).

**A large domain, a small view for each one.** The domain of an organization can have hundreds of entities; whoever
consumes it doesn't need to see them all. Each view shows only the entities and properties that matter to its business:
sales sees orders and customers, the warehouse sees products and stock, and an AI agent reads only what it needs for
its task. There is still one model to maintain.

```yaml
infrastructure:
  views:
    - name: support
      entities:
        - { name: Companies, childs: true }        # Companies and its children (CompanyBranches...)
        - { name: Order* }                         # Orders, OrderDetails...
        - name: Customers
          properties:
            - { name: "*" }                                                 # all its properties...
            - { name: email, readExp: 'maskEmail(email)' }                  # ...with email masked
            - { name: taxId, exclude: true }                                # ...except taxId
            - { name: segment, exclude: true, default: '"retail"' }        # hidden, an insert writes it
            - { name: label, type: string, readExp: 'name + " <" + email + ">"' }   # new, read only
```

```ts
await gateway.execute('Customers.map(p => [p.label, p.email])', {}, { view: 'support' })
await gateway.execute('Invoices', {}, { view: 'support' })   // ViewError: the entity Invoices is not in the view support
```

## The view `default` and its role `owner`

Every schema has the view `default` with all the entities and, inside it, the role `owner` that reads and writes
everything:

```yaml
infrastructure:
  views:
    - name: default
      entities:
        - { name: "*" }
      roles:
        - name: owner
          entities:
            - { name: "*", read: true, write: true }
```

- A `pull` that writes a new schema writes it like this.
- When the schema doesn't have it (or writes `- name: default` without roles), λORM **assumes** it, or completes it,
  when it loads the schema.
- A query without `options.view`, or with `view: 'default'`, uses `default.owner`: the whole domain, without
  restrictions.
- It can be written differently (narrowed, or with more roles); written with roles, one of them must be `owner`.

## A file of its own {#file}

A view with its roles can be long. With `file`, it is kept in a file of the workspace, as a project of the
application is (data-gateway ≥ 9.38.0):

```yaml
infrastructure:
  views:
    - { name: crm, file: views/crm.yaml }
```

```yaml
# views/crm.yaml
name: crm
description: What the applications of the CRM see
entities:
  - { name: Customers }
  - { name: Order* }
roles:
  - name: company
    entities:
      - { name: "*", read: true }
```

A schema whose view names a file that isn't there, or a wrong one, doesn't load. A file is of one view only. In the
[IDE](../ide/Administration.md#views-and-roles), **File of its own** in the form of the view moves it there, or back.

## Entities

`entities` lists **the entities the view includes**. An entity that isn't listed (by name, by pattern or by `childs`)
**doesn't exist** in the view: any sentence on it, an `include` of it or a relation to it is a `ViewError`.

```yaml
entities:
  - { name: Countries }                 # an entity
  - { name: AreaType* }                 # a pattern: AreaTypes, AreaTypeCases, AreaTypeScenes...
  - { name: "*Files" }                  # a pattern: AreaFiles, DeviceFiles...
  - { name: Properties, childs: true }  # Properties and its child entities
```

| Key | Description |
| --- | --- |
| `name` | An entity of the domain, or a pattern with `*` anywhere (`*`, `Area*`, `*Files`). A lone `*` is the whole domain. |
| `childs` | `true`: also the **child entities** of the ones it names. |
| `properties` | The properties it includes, masks, hides or adds. Without `properties`, all those of the domain. |
| `filter` | The rows of the entity for every role of the view: a condition on its properties and the [context](Context.md). |

A child entity is the target of a `manyToOne` relation of the entity (the collection: `Companies.branches` →
`CompanyBranches`). Through a **`composite`** relation it is followed **recursively** (the composite children of a
composite child come too); through a relation that isn't composite, **only that entity** (one level). To include the
children of a child that isn't composite, name it with `childs: true` too.

On a **pattern**, `childs` includes the children of **each** entity the pattern finds: `{ name: "Case*", childs: true }`
brings `Cases`, `CaseScenes`... and the children of each one (with the same rules).

- Several entries for the same entity (by name and by pattern) add up; its `properties` and `filter` are given by the
  most specific one (the exact name wins over a pattern).
- A pattern that finds no entity, or a name that doesn't exist, is a `SchemaError`. A lone `*` on a domain without
  entities isn't: a schema without entities loads.
- Abstract entities aren't queried and don't need to be listed: the entity that extends one has its inherited
  properties.
- A view without `entities` (one that only has `pii` or roles) has all the entities of the domain.

## Properties

Without `properties`, the entity has all the properties of the domain in the view. With `properties`, **only the ones
it lists** (by name or pattern), each in one of these cases:

| In the view | Effect |
| --- | --- |
| Included: a property of the domain, or a pattern (`{ name: "*" }` for all) | The property as it is |
| Not listed | It doesn't exist: out of "all the fields"; naming it is the error of a property that doesn't exist |
| `exclude: true` | It doesn't exist, even if a pattern includes it (`"*"` except `taxId`) |
| `exclude: true` and `default` | Hidden, and every insert in the view writes it with that value (or the default of the domain), whatever the data brings |
| A property of the domain with `readExp` | **Masked**: read through the expression, also in filters and sorts ("what is seen is what is filtered"); written with its real value |
| A new property with `readExp` (and `type`) | Computed in the source; read only |

The primary key and the keys of the relations the view keeps are there even if they aren't listed, unless the view
excludes them by their name (`{ name: id, exclude: true }`). λORM still uses an excluded key inside, to join the
includes, but doesn't return it, not even the one an insert generates, and a query can't name it. In that view, the
writes that find a row by its key (`update()` or `delete()` without a filter, `upsert`, `bulkMerge`, `bulkDelete`) and
those that include a relation joined by it are an error. If a key is personal data, exclude also the keys that point to
it. To hide a relation, don't include the entity it goes to.

Excluding a key needs the gateway 9.50.0 (λORM 0.3.9) or later: an earlier one doesn't load the schema. Who [subscribes](../data-gateway/Changes.md) to
an entity whose primary key is excluded gets no notice of the writes that carry keys.

A hidden property that is `required` and has
no `default` makes every insert in the view fail in the database: give it a `default`. A view that names what doesn't
exist, a `readExp` that doesn't compile or an invalid `type` is a `SchemaError` when the schema loads.

## Descriptions

Enums and their values, entities, properties and relations have `description` in the domain (see
[Definition](SchemaDefinition-Domain.md#domain)). A view can give its own to an entity, a property (by its name) or a
relation (`relations: [{ name, description }]` of the entity); what it doesn't say keeps the one of the domain.

```yaml
domain:
  entities:
    - name: Customers
      description: A company that buys from us
      properties:
        - { name: segment, description: retail, wholesale or partner }
      relations:
        - { name: orders, from: id, entity: Orders, to: customerId, type: manyToOne, description: Its orders, newest first }
infrastructure:
  views:
    - name: support
      description: What the support team sees
      entities:
        - name: Customers
          description: A customer that may call the support team
          properties:
            - { name: "*" }
            - { name: segment, description: Decides the queue of its calls }
          relations:
            - { name: orders, description: The orders it may ask about }
```

The domain of a view has them, and so do the typings of the gateway (as JSDoc) and the code of `dgw build`. A
description changes nothing of a query: a view that only describes reads and writes as the domain, and a property
with `pii` stays masked. A view itself and a role have `description` too, but a role doesn't describe its
entities or properties: that is a `SchemaError`, as is the description of a pattern or of a relation that doesn't
exist.

## Personal data (PII)

A property of the domain says what kind of personal data it is, and a view masks, hashes or excludes **all of them**
without naming them:

```yaml
domain:
  entities:
    - name: Customers
      properties:
        - { name: email, pii: email }      # maskEmail
        - { name: cardNumber, pii: card }  # maskLeft(x, 4)
        - { name: lastname, pii: name }    # maskRight(x, 1)
infrastructure:
  views:
    - { name: support, pii: mask }
    - { name: analytics, pii: hash }       # with LAMBDAORM_HASH_KEY when it is defined
    - { name: public, pii: exclude }
```

| `pii` of the property | Mask of `pii: mask` |
| --- | --- |
| `email` | `maskEmail` |
| `phone`, `card`, `id` | `maskLeft(x, 4)` |
| `name` | `maskRight(x, 1)` |
| another one | `mask` |

What the view says of a property wins over its `pii`; the keys stay. The view `default` sees the personal data as it
is.

## Mask functions

They are functions of the query language, translated to each engine with the result they give in memory:

| Function | Result |
| --- | --- |
| `mask(x)` | A quarter of each side visible (3 at most), the rest `*`; less than 4 characters, all `*` |
| `maskLeft(x, n)` / `maskRight(x, n)` | All but the last / the first `n` |
| `maskEmail(x)` | The first character of the user and the domain: `f*****@x.com` |
| `hash(x, key?)` | SHA-256 in hexadecimal; with a key, HMAC-SHA256. Without a key it is translated on PostgreSQL, MySQL, MariaDB, SQL Server and Oracle; with a key, only on PostgreSQL (`pgcrypto`). On MongoDB and SQLite it is an error when the query is compiled |

## Roles

A view can have [roles](Roles.md). Then a query names the view **and** the role, `options.view: 'view.role'`, and is
compiled against the domain of the role: only the entities and properties it can access, with the filters of its rows.

```yaml
views:
  - name: crm
    entities:
      - { name: Companies, childs: true }
      - { name: Customers }
    roles:
      - name: admin
        entities:
          - { name: "*", read: true, write: true }
      - name: company
        entities:
          - { name: Customers, readExp: 'companyId == context.companyId' }
```

```ts
await gateway.execute('Customers', {}, { view: 'crm.company', context: { companyId: 12 } })
await gateway.execute('Customers', {}, { view: 'crm' })   // ViewError: the view crm requires a role (admin, company)
```

## The whole API

`options.view` is the name of a view (`support`) or of a view and a role (`crm.company`):

| Where | View |
| --- | --- |
| A query (`execute`, `stream`, `plan`…), with REST, a client or dgw | `options.view` (`--view` in dgw), among those the credential can use; without it, the first one it has |
| A transaction | the one of its `options`; what runs inside **inherits it** (like the stage and the context) |
| A script | the one of the script, inherited by its queries |
| A listener | **`default.owner`**, with the stage, context and transaction of the sentence that fires it: what it writes is the schema's, not the role's (an audit listener writes `AuditLogs` even if the role can't) |
| A repository | the one of its options when created (`new CustomersRepository(gateway, { view: 'crm.company' })`) |

`metadata`, `model`, `parameters`, `constraints` and `plan` take `options.view`; `dgw build --view` generates the model
and repositories of a view or of a role (`--view crm.company`, or `--view crm --all-roles` for all of them; see
[Roles](Roles.md#generated-code)). Every view and role is computed when the schema loads, not the first time it is used.

The views a credential can use, and the one it uses by default, are given by the gateway:

```sh
dgw schema views     # GET /views: the views the credential can use
dgw whoami           # GET /whoami: its view, its views, stage and roles
```

## What a view does not restrict

- **Who chooses the view and the role:** the [Data Gateway](../index.md), from the credential or the claims: a client
  can only ask, in `options.view`, for one of those its credential has.
- **The actions of a view without roles:** `insert`, `update` and `delete` on its entities are allowed. To limit them,
  give the view [roles](Roles.md).
- **The stage commands** (`push`, `pull`, `import`, `export`, `drop`) work on the whole schema: they are
  administration, not for whoever uses a view.
- **The rows:** a view sees all of them unless its [filter](Context.md) or the `readExp` of its role limits them.

## From the views of exclusion

Up to λORM 3, a view listed what **changed**: an entity that wasn't listed was there, and
`exclude: true` took it out. From 4.0.0:

| Before | Now |
| --- | --- |
| An entity not listed: it is there | An entity not listed: **it isn't**. For all of them: `{ name: "*" }` |
| `{ name: Invoices, exclude: true }` | Not listed (or `"*"` and list the ones that are). `exclude` on an entity is a `SchemaError` that explains it |
| `properties` with only the changes (masks, `exclude`, new ones): the other properties were there | `properties` is the list of the included ones: add `{ name: "*" }` to keep the others |
| `options.view: 'support'` | The same, if the view has no roles; with roles, `'support.role'` |
| `- name: default` alone, or no view `default` | The same: λORM assumes it (or completes it) with `"*"` and the role `owner` |
| `options.view: 'default'` | The same: it is `default.owner` |
