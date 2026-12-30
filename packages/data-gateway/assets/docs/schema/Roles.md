# Roles

The idea, with an example and graphics: [Views and roles](../data-gateway/ViewsAndRoles.md). This page is the reference.

A [view](Views.md) defines **what exists** for whoever uses it. A **role** of the view defines **what they can do**
with it:

1. **which entities** of the view they can read (`read`) and write (`write`);
2. **which rows**: a filter of the rows they read (`readExp`) and one of the rows they write (`writeExp`), with the
   [context](Context.md) of who runs the query;
3. **which properties** of each entity, and whether each one is read, written or both.

What the role doesn't name **doesn't exist for the role**, like an entity that isn't in the view. The keys are in the
[Definition](SchemaDefinition-Infrastructure.md#role).

The same domain, seen by three roles of three views:

![The same domain for three roles: sales.clerk writes Orders and only sees the rows of its country; support.agent sees the emails masked and no Products; reports.reader has no Customers](images/views-roles.svg)

- **`sales.clerk`**: its view has the whole domain; the role writes `Orders`, reads the rest and only reaches the
  `Customers` and `Orders` of its country (`readExp: 'country == context.country'`).
- **`support.agent`**: its view doesn't have `Products` and masks the email; the role only reads.
- **`reports.reader`**: its view doesn't have `Customers`; the role only reads.

The views and roles of the image:

```yaml
infrastructure:
  views:
    - name: sales
      entities:
        - { name: "*" }                                        # the whole domain
      roles:
        - name: clerk
          entities:
            - { name: Customers, readExp: 'country == context.country' }
            - { name: Orders, write: true, readExp: 'country == context.country' }
            - { name: Products, read: true }
    - name: support
      entities:                                                # no Products
        - name: Customers
          properties:
            - { name: "*" }
            - { name: email, readExp: 'maskEmail(email)' }
        - { name: Orders }
      roles:
        - name: agent
          entities:
            - { name: "*", read: true }
    - name: reports
      entities:                                                # no Customers
        - { name: Orders }
        - { name: Products }
      roles:
        - name: reader
          entities:
            - { name: "*", read: true }
```

The country is in the [context](Context.md) of the user. As `clerk` has no `writeExp`, the `readExp` also filters what it
writes: an order of another country is an `AuthorizationError`.

It is the most common split, not the only one: a view can also [filter rows](Views.md#entities), and a role can also
leave out or [mask properties](#the-properties-of-a-role).

A schema with more roles, one that extends another and one that only sees some properties:

```yaml
infrastructure:
  views:
    - name: crm
      entities:
        - { name: Companies, childs: true }
        - { name: Customers, childs: true }
        - { name: Locations }
      roles:
        - name: admin
          entities:
            - { name: "*", read: true, write: true }          # everything in the view
        - name: auditor
          entities:
            - { name: Company*, read: true }
        - name: operator
          extends: auditor                                    # the auditor's, and it also writes
          entities:
            - { name: Companies, write: true }
        - name: company
          entities:
            - { name: Customers, readExp: 'companyId == context.companyId' }
            - { name: Locations, readExp: 'companyId == context.companyId' }
        - name: customer
          entities:
            - name: Companies
              readExp: 'id == context.companyId'
              properties:
                - { name: id, read: true }
                - { name: name, read: true }
            - name: Locations
              readExp: 'customerId == context.customerId'
              writeExp: 'customerId == context.customerId'
```

## Choosing the view and the role

A query names both, `options.view: 'view.role'`:

```ts
await gateway.execute('Customers.map(p => [p.id, p.name])', {}, { view: 'crm.company', context: { companyId: 12 } })
// SELECT ... FROM crm_customers c WHERE c.company_id = $1      ($1 = 12)
await gateway.execute('Customers.delete()', {}, { view: 'crm.company', context: { companyId: 12 } })
// AuthorizationError: the role company of the view crm can't write Customers
```

| `options.view` | What is used |
| --- | --- |
| no `view`, or `default` | `default.owner`: the whole domain, without restrictions |
| `support` (a view without roles) | the domain of the view, with read and write on all its entities |
| `crm` (a view with roles) | `ViewError: the view crm requires a role (admin, auditor, operator, company, customer)` |
| `crm.company` | the domain of the role `company` of the view `crm` |
| `crm.nobody` | `SchemaError: Role: nobody not found in the view crm` |

- A view with roles **requires** a role (except `default`, which is `default.owner`): there is no access "without a
  role" that skips the authorization. Whoever needs everything uses a role like `admin` with `"*"`.
- The names of views and roles can't have a `.`.
- `dgw schema views` (`GET /views`) gives the views and roles the credential can use: the full name of each role
  (`crm.company`), the name of the view for a view without roles.
- Transactions and scripts inherit the view and the role; listeners run with `default.owner` ([Views](Views.md#the-whole-api)).
- The [Data Gateway](../index.md) chooses `view.role` from the credential or the claims; a client can only ask, in
  `options.view`, for one of those its credential has.

## The domain of a role

When the schema loads, λORM computes **the domain of each `view.role`**: the domain of the view narrowed to what the
role allows. A query with `view: 'crm.company'` is compiled against it:

- an entity the role doesn't list isn't there: naming it (as the root, in an `include`, in a filter by a relation) is
  the error of an entity that isn't in the view, with suggestions among the role's;
- the relations to an entity the role doesn't list don't exist for the role;
- an entity with `properties` in the role has only those: "all the fields" (`Companies`, an `include` without `map`)
  are those;
- the metadata, the types and the generated code are the role's.

## The entities of a role

| Key | Description |
| --- | --- |
| `name` | An entity **of the view**, or a pattern with `*` (`*`, `Area*`, `*Files`), compared with the entities of the view. |
| `read` | `true`: it can read the entity (`select`, and as an `include` or a join of another one). |
| `write` | `true`: it can write it (`insert`, `update`, `delete`, `upsert`, `merge`, `bulkInsert`, `bulkMerge`). |
| `readExp` | The filter of the rows it reads. It implies `read: true`. |
| `writeExp` | The filter of the rows it writes. It implies `write: true`. |
| `properties` | The properties the role accesses, each with its `read` and `write` (and its [`readExp` and `writeExp`](#readexp-and-writeexp-of-a-property)). Without `properties`, all those of the view. |

- **`read` and `write` are independent:** `write` doesn't give `read`. A role that writes without reading can insert,
  but an `update`/`delete` with a filter on other properties, or an `upsert`, needs `read` too.
- **Several entries for the same entity** (`AreaType*` with `read` and `AreaTypes` with `write`): `read` and `write`
  add up; `readExp`, `writeExp` and `properties` are given by the most specific entry (the exact name wins over a
  pattern; between patterns, the longest). Two entries equally specific with different expressions are a
  `SchemaError`.
- A pattern that finds no entity of the view is a `SchemaError`: a misspelled name doesn't stay as a silent
  permission. The role can't give more than the view.

## The filters of the rows: `readExp` and `writeExp`

They are conditions on the properties **of the domain** of the entity (also those the view or the role hides) and the
context (`context.x`). They are validated when the schema loads, and they use only properties of the entity and
`context` (not relations: the filter is a condition on the row, in the `WHERE`, without joins).

| Filter | Applied to | How |
| --- | --- | --- |
| `readExp` | `select` and every read of the entity: `include`, joins by a relation, filters by a relation, subqueries | Added with `&&` to the filter of the sentence |
| `writeExp` | `update`, `delete` | Added with `&&` to the filter: only rows that meet it are touched |
| `writeExp` | the new values of an `update` | A second condition in the sentence, with the values of the `set`: a row that would leave it isn't updated |
| `writeExp` | `insert`, `bulkInsert` | **In memory**, on each row to insert (after the `default` and `writeValue`); one that doesn't meet it is an `AuthorizationError` and nothing is sent (like `WITH CHECK` in PostgreSQL) |

- **`write` without `writeExp`, with `readExp`:** the filter of the writes is the `readExp`, so a role that only sees
  its rows can't write the others' by forgetting the `writeExp`. To write without a filter: `writeExp: 'true'`.
- They add up with the `filter` of the view and of the mapping ([Context](Context.md)).
- A value of the context the filter needs and the execution doesn't bring is a `ContextError`, not zero rows.
- They travel as **parameters**: the compiled sentence serves everyone who uses the role, and the plan (`dgw plan`, `POST /plan`) shows it with
  the filters already added. What is seen in the plan is exactly what is sent.
- With a role, an `update` **by key** that touches no row is an `AuthorizationError` (`can't write that row of Orders
  (or it doesn't exist)`), not a silent success. **By key** is a filter that compares each property of the primary key
  with `==`, with a parameter (`p.id == id`) or a literal (`p.id == 2`, `p.id == "o2"`): both give the same error.
  Another filter (`p.status == "new"`, `p.id != id`) isn't by key: 0 rows, without an error.

## The properties of a role

```yaml
- name: Companies
  readExp: 'id == context.companyId'
  properties:
    - { name: id, read: true }
    - { name: name, read: true, write: true }
    - { name: address*, read: true }                # a pattern, as in the entities
```

- With `properties`, the role accesses **only** those (among the ones the view has). The others don't exist for the
  role: naming them in `map`, `filter`, `sort`, `insert` or `update` is the error of a property that doesn't exist.
- Each property has its `read` and `write`; without them, it takes the entity's. A property with `read` and without
  `write`, in an entity the role writes, is **read only**: naming it in an `insert`/`update` is an `AuthorizationError`.
- The primary key is there (to read) even if it isn't listed, unless the view excludes it.
- The properties the role doesn't see still get their `default` and `writeValue` of the domain on an insert (for
  example `createdBy: context.username`).

### `readExp` and `writeExp` of a property

```yaml
- name: Customers
  read: true
  write: true
  properties:
    - { name: name }
    - { name: email, readExp: 'lower(email)', writeExp: 'id == context.customer' }
```

- **`readExp`** of a property in a role is **the mask of that role**: the value it reads, an expression of the row
  (like the `readExp` of a property in the [view](Views.md#properties)). It wins over the mask of the view for that
  role; the other roles read the view's (or the value). It implies `read: true`.
- **`writeExp`** of a property in a role is **the rows in which the role writes that property**: a condition, like the
  `writeExp` of the entity, added only to the writes that name the property. An `update` that writes `email` also has
  `id == context.customer` (on the current row and on the new values); one that only writes `name` doesn't. An `insert`
  that writes `email` checks the condition in memory with the new row. It implies `write: true`.
- As with the `writeExp` of the entity: an `update` by key that the filter leaves without rows is an
  `AuthorizationError`, and an `upsert`, `merge` or `bulkMerge` that writes the property is an `AuthorizationError`
  (their sentence can't apply the filter).
- `readExp` with `read: false`, or `writeExp` with `write: false`, is an error when the schema loads. Adding new
  properties or hiding them is still the view's.

## `extends`

```yaml
- name: auditor
  entities:
    - { name: Customers, read: true }
- name: operator
  extends: auditor
  entities:
    - { name: Customers, write: true }         # Customers: read (from auditor) + write
```

- A role extends another **of the same view**: first the parent, whole; then the entries of the child. For each
  entity, `read` and `write` add up, and the child's `readExp`, `writeExp` and `properties`, when it has them, replace
  the parent's.
- `read: false` / `write: false` in the child **remove** a permission the parent gives.
- An `extends` to a role that doesn't exist, or a cycle (`a → b → a`), is a `SchemaError`.

## The permission of each operation

| Operation | Permission on the entity | Filter |
| --- | --- | --- |
| `select` (and `first`, `distinct`, aggregates) | `read` | `readExp` |
| `include`, join or filter by a relation to another entity | `read` of the other one | `readExp` of the other one |
| `insert`, `bulkInsert` | `write` | `writeExp` in memory, on the rows |
| `update` by key or with a filter | `write`; also `read` if the filter names other properties than the key, or the new values use the current ones (`p.count + 1`) | `writeExp` in the filter and on the new values |
| `delete` by key or with a filter | `write`; also `read` if the filter names other properties than the key | `writeExp` in the filter |
| `upsert`, `merge`, `bulkMerge` | `read` and `write` | With a filter of the writes (`writeExp`, the `readExp` that replaces it, or the `filter` of the view) they **aren't allowed** (`AuthorizationError`): their update by key would overwrite another's row. Use `insert` and `update` |
| `bulkDelete`, `insertConditional` | `write` | The `writeExp` in the filter: `bulkDelete` deletes only the rows the role may write, and answers how many. `insertConditional` isn't allowed with a filter of the writes: its sentence can't apply it |
| `include` in a write (the children of a composite) | `write` of each included entity | the `writeExp` of each one |
| Stage commands (`push`, `pull`, `import`, `export`, `drop`, `truncate`) | not with a role: they are administration | — |

## Errors

| Situation | Error |
| --- | --- |
| A view with roles, without a role | `ViewError: the view crm requires a role (...)` |
| A role that doesn't exist in the view | `SchemaError: Role: x not found in the view crm` |
| An entity that isn't in the view or in the role | `ViewError: the entity Devices is not in the view crm` |
| An action, a row or a property the role doesn't allow | `AuthorizationError`, with `view`, `role`, `entity`, `action` and, if it is a property, `property` |
| A value of the context a filter needs | `ContextError: context.companyId is required by ...` |
| A role badly written (an entity, pattern or property that finds nothing, an expression that doesn't compile or uses a relation, an `extends` that doesn't exist or a cycle, a `.` in a name) | `SchemaError` when the schema loads |

The gateway answers `ViewError` and `AuthorizationError` with a 403.

## Generated code

[`dgw build --view crm.customer`](../clients/cli/index.md) generates the `model.ts` and the repositories **of
the role**: only its entities, properties and relations, with the read-only properties as `readonly`. Each repository
uses the view and the role (`constructor (client, options = { view: 'crm.customer' })`) and has the methods the role allows:

| The role with the entity | The repository extends | Methods |
| --- | --- | --- |
| reads and writes | `Repository` | all of them (with a filter of the writes, `upsert`, `merge` and `bulkMerge` are an `AuthorizationError`) |
| only reads | `ReadRepository` | `list`, `distinct`, `first`, `last`, `query` |
| only writes | `WriteRepository` | `insert`, `bulkInsert`, `update`, `delete` (by its key) |

`dgw build --view crm --all-roles` generates the model and repositories of each role of the view, each in its
folder (`domain/admin/`, `domain/customer/`…). Without `--view`, or with `--view default`, it is `default.owner`: the
domain. `--view crm` on a view with roles is an error, like `options.view`.

## Performance

Every view and role is computed **when the schema loads** (and reloads): its domain, permissions and filters, with
`extends`, patterns and `childs` resolved. Each `view.role` has its own compilation and cache, and the cached sentence
already has its filters and is already authorized: building it and checking it run once per expression and role, not
on every execution. A role that can do everything without filters (`default.owner`, an `admin` with `"*"`) isn't
checked, so a query without a view costs the same as before.

The filter of a role is in every sentence of its entity: its properties (`companyId`, `customerId`…) need an index in
the large tables.
