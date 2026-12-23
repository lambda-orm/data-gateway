# Query wizard

The query wizard writes a [query](Queries.md) for you from a diagram: you add the tables, then choose for each one what
it reads (its fields and their labels, columns of its own, its filter and its order) and the page. It shows the query
as it is written, and puts it in a query tab, ready to run, edit and save. It writes only λORM's query language: what
it writes is what you would write by hand, and the [Query Language](../queries/Query-Language.md) explains every part of
it.

It is meant for:

- **reading related data**: an order with its customer, its lines and the part of each line, in one query;
- **learning the language**: the query changes as you tick a field or add a table;
- **starting a query** that you then finish by hand (a `groupBy`, a `first`…).

![The query wizard](images/ide-wizard.png)

## Opening it

The **wizard** button of the [bar](index.md#the-bar), on a query, opens it in a tab of its own, next to its query (`Query wizard · Query 3`; one
for each query: opened again, its tab is shown), on the schema of that tab. It always opens on what the tab has:

| The tab has | The wizard opens |
| --- | --- |
| nothing, or a query that doesn't start from an entity | on the first entity of the schema |
| a query written by hand | **with what that query reads**: its tables and what each one reads ([below](#a-query-written-by-hand)) |
| a query the wizard wrote | as it was left: the same tables, what each one reads, the page, and the boxes where they were |
| a query the wizard wrote, edited by hand since | with what the query has now (as for one written by hand), the boxes where they were |

The tab needs a schema; the wizard reads its domain from the gateway.

## The parts of the wizard

The wizard works **table by table**: a click on a box of its diagram opens, on the right, the form
of that table.

| Part | Where | What it does |
| --- | --- | --- |
| **start from** | top left | the entity the query starts from (the root): every row of the result is one of its rows |
| **the diagram** | left | the tables of the query; each box shows only what its table reads, its filter, its order and (the root) the page; **+** adds related tables, **×** takes one out |
| **query** | the bar of the diagram | shows, under the diagram, the query as it is written, read only, updated with every change |
| **the form of a table** | right | the table chosen (the root at first) and the path that reaches it (`p.lineItems`): its **fields**, **columns**, **filter**, **order** and, only for the root, **page** |
| **cancel** / **create the query** | bottom right | close its tab without changes, back to the query / write the query (**update the query** on a query it wrote) |

Left empty, what a table reads is not narrowed: with nothing chosen, the query is only the name of the entity, and reads
all its rows with all their fields.

## Step by step

An example on the TPC-H schema: the orders of customers of the segment `BUILDING`, the last ones first, 20 per page, with
the name and segment of their customer, and the lines of 40 units or more of each order, with a net price and the name
of their part.

### 1. The entity to start from

Choose `Orders` in **start from**. The diagram shows its box, and the form its fields.

![Start from Orders](images/ide-wizard-start.png)

Changing **start from** starts the wizard again from that entity: what was chosen is cleared.

### 2. The related tables: the +

The **+** of a box (it shows when the pointer is over the box) lists the tables related to it that are not in the
diagram, with the relations that join them. Tick `Customers` and `LineItems`, then **add (2)**.

![The related tables of Orders](images/ide-wizard-related.png)

Then the **+** of `LineItems` adds `Parts`, the part of each line.

**How a table joins.** Each table added is reached through a relation of a table already in the wizard: first of the
table whose **+** was used, else of any other. Each relation becomes an **include** of its own, whether it reads one row
(the `customer` of an order) or many (the `lineItems` of an order):

```ts
Orders.include(p => [p.customer, p.lineItems.include(q => q.part)])
```

The result keeps the shape of the domain: each order has its `customer` inside it, and its `lineItems`, each one with
its `part`. Nothing is flattened into columns of the order.

**A table that can't join.** The **+** also lists the tables that point to this one. When no table of the wizard has a
relation to the table chosen, it is not added, and the wizard says so (`<Entity> can’t join: no table of the wizard has
a relation to it`): add first the table that has that relation.

**An entity more than once.** An entity already in the query can join again through another relation, also a relation to
itself: the **+** offers it as `relation/Entity` (`customer/Customers`), and it is a box of its own, with its own fields,
labels, filter and order.

**Taking a table out.** The **×** of a box takes that table out, together with every table reached through it and what
was chosen of them. The entity the query starts from has no ×: to start from another one, change **start from**.
Several boxes can be selected (Shift or Ctrl and click, or Shift and drag the background) and taken out at once with
Delete.

### 3. A table: its fields and their labels

A click on a box chooses its table. Its form starts with **fields**: a check for each field of the table, with the icon
of its type, and the **label** it has in the result (empty: its name).

- A table comes with **all the fields** ticked: it reads all of them, and has no `map`.
- **Unticking a field** leaves the others: the table gets a `map` with the fields still ticked, in the order of the
  domain.
- **all the fields** unticked leaves only the primary key, to tick then only the fields you want; ticked again, it reads
  them all.
- The fields come alphabetically, or in the order the entity declares them: **View** → **Order of the fields**.
- A **label** renames the field in the result (`segment: q.mktSegment`): a name (letters, digits and `_`, not first a
  digit) that no other field or column of the table has.

Choose `Orders` and leave `orderKey`, `totalPrice` and `orderDate`; choose `Customers` and leave `custKey`, `name` and
`mktSegment`, labelled `segment`; choose `Parts` and leave `partKey` and `name`; choose `LineItems` and leave its key,
`quantity` and `extendedPrice`.

λORM reads the keys that join each include by itself, even when they are not ticked: `custKey` doesn't need to be in
the map of `Orders` for its customer to be read.

### 4. Columns of its own

**+ add a column** adds a column to the table: a **label** and an **expression** on the variable of the table (`p` the
root, `q` what it includes, `r` what those include…), with the suggestions of the query editor. It goes in the map of
the table, after its fields. On `LineItems`: label `net`, expression `q.extendedPrice * (1 - q.discount)`.

### 5. The filter of each table

The filter is the body of a lambda on the variable of the table: over the editor, `Orders.filter(p =>` for the root,
`p.lineItems.filter(q =>` for an include. It has the suggestions of the query editor: `p.` lists the fields and
relations of `Orders`, `p.customer.` those of `Customers`, and after a field, its functions (Ctrl+Space opens them
anywhere).

![The suggestions of the filter](images/ide-wizard-filter.png)

- On the root it chooses the rows of the result: on `Orders`, `p.customer.mktSegment == 'BUILDING'`.
- On an include it chooses the rows it includes of each one: on `LineItems`, `q.quantity >= 40` (an order without such
  lines comes without `lineItems`).

| Filter of Orders | The rows |
| --- | --- |
| `p.customer.mktSegment == 'BUILDING'` | the orders of customers of that segment |
| `p.orderDate.year() == 1997` | the orders of 1997 |
| `p.orderPriority.in(['1-URGENT', '2-HIGH'])` | the orders of two priorities |
| `p.custKey == customer` | the orders of the customer given in the data of the tab (`{ "customer": 31448 }`) |

A name that is not a field (`customer` above) is a parameter: its value goes in the **data** of the query tab. The
filter is not checked inside the wizard: the query tab marks its errors once it is written.

### 6. The order of each table

**+ add an order** adds a row: a column and **ascending** or **descending**. The columns are what the table gives to the
result: its fields ticked (by their label) and its columns. Each one can be used once; the first row sorts first; ×
takes a row out. A field unticked takes its order with it.

On `Orders`, `orderDate` **descending**: `.sort(p => desc(p.orderDate))`. On `LineItems`, `lineNumber`:
`.sort(q => q.lineNumber)`. Two rows give a list: `.sort(p => [desc(p.orderDate), p.orderKey])`.

### 7. The page

Only in the form of the root: **page** and **rows per page**, whole numbers greater than 0. Without rows per page, every
row is read and the page is not applied; without a page, it is the first one. `1` and `20` give `.page(1, 20)`.

The boxes now show what each table reads: its fields (`segment ← mktSegment` for a label), its columns
(`net = q.extendedPrice * …`), its filter, its order and, in the root, the page. **query** shows the query under the
diagram.

### 8. Create the query

**create the query** closes the tab of the wizard and writes the query in the query tab it was opened from, with its
name, its data and its options (a new query tab only when that one was closed):

```ts
Orders
	.filter(p => p.customer.mktSegment == 'BUILDING')
	.include(p => [p.customer.map(q => ({ custKey: q.custKey, name: q.name, segment: q.mktSegment })), p.lineItems.filter(q => q.quantity >= 40).include(q => q.part.map(r => ({ partKey: r.partKey, name: r.name }))).map(q => ({ orderKey: q.orderKey, lineNumber: q.lineNumber, quantity: q.quantity, extendedPrice: q.extendedPrice, net: q.extendedPrice * (1 - q.discount) })).sort(q => q.lineNumber)])
	.map(p => ({ orderKey: p.orderKey, totalPrice: p.totalPrice, orderDate: p.orderDate }))
	.sort(p => desc(p.orderDate))
	.page(1, 20)
```

**run** (Ctrl+Enter) executes it. Each order comes with its `customer` and, when it has lines of 40 units or more, its
`lineItems`:

![The query of the wizard, executed](images/ide-wizard-result.png)

```json
[
  {
    "orderKey": 5668226,
    "totalPrice": 244456.43,
    "orderDate": "1998-08-02T00:00:00.000Z",
    "customer": { "custKey": 136564, "name": "Customer#000136564", "segment": "BUILDING" },
    "lineItems": [
      {
        "orderKey": 5668226, "lineNumber": 1, "quantity": 45, "extendedPrice": 78603.3, "net": 73101.069,
        "part": { "partKey": 102744, "name": "cornflower saddle sienna hot chartreuse" }
      }
    ]
  }
]
```

## Going back to it

The tab keeps the wizard with the query. The **wizard** button opens it again as it was left, the boxes where they
were, and **update the query** rewrites the query of that tab (a new tab is not opened; the data, the options and the
script of the tab stay).

**Saved with the query.** **Save** keeps the wizard with the [saved query](Projects.md): opening it later, even in
another browser when it is saved in the workspace, its **wizard** opens as it was left.

**Edited by hand.** A query the wizard wrote can be changed by hand: the next time the wizard opens, it reads the query
as it is now, keeping the boxes where they were, and says that updating it replaces it. What it can't show is listed
(below), and updating the query leaves it out: copy it before, or finish the query by hand.

## A query written by hand

The wizard reads any query of the tab, as far as it can show it, table by table:

| The query has | The wizard |
| --- | --- |
| `Entity` at its start | starts from that entity |
| `.filter(x => …)` | takes it as the filter of that table (the root or an include), on its variable whatever the name used |
| `.include(x => …)` | adds the table of each relation, with its own filter, includes, map and order |
| `.map(x => ({ a: x.a, b: x.c, d: … }))` | ticks the fields (`a`), labels the ones renamed (`b` for `c`) and makes the rest columns of the table (`d`) |
| `.sort(x => …)` with `x.a`, `desc(x.a)`, `asc(x.a)`, `x.a.desc()` | adds those orders (by what the table gives to the result) |
| `.page(n, size)` on the root | takes the page and the rows per page |

What it can't show is listed above the form, in orange, and left out of the query it writes:

- a page of an include: `p.orders.page(1, 3)`;
- a clause it doesn't write: `groupBy`, `having`, `distinct`, `first`, `last`, an `insert` or `update`…;
- a map that is not an object, or an order by something the table doesn't give to the result;
- a relation whose entity is already in the wizard, through another relation.

![A query written by hand, read by the wizard](images/ide-wizard-read.png)

A query that doesn't start from an entity of the schema (empty, a script, an entity of another schema) opens the wizard
on the first entity, without reading it.

**create the query** writes the query back in the same tab, also for a query written by hand or a new one: what the
wizard couldn't show is left out, so copy it before if you need it.

## What the wizard writes, and what it doesn't

The wizard writes queries that **read**: a root, its includes, and for each table its filter, fields, labels, columns
and order; the page of the root. For the rest, write the query by hand or finish the one it wrote:

| You need | Write |
| --- | --- |
| totals by a field | `.map(p => ({ segment: p.mktSegment, count: count(1) }))`, a [grouping](../queries/Grouping.md) |
| the first row | `.first(p => p)` |
| to write | `insert`, `update`, `delete`…: see [Queries](../queries/Query-Language.md) |

## Its diagram

The diagram of the wizard is that of [Diagrams](Diagrams.md), with what each table reads in its box:

- the wheel zooms, dragging the background moves it, **fit** shows it all, the outline shows where you are,
  **Arrange** lays the boxes out again, **Find an entity** goes to a box;
- a box or a line is dragged to place it, and the place is kept with the wizard;
- **Options** shows the names of the relations on their lines;
- **export** saves the diagram as PDF, PNG or SVG.

## Keyboard

| Key | Where | Does |
| --- | --- | --- |
| Ctrl+Space | filter, column | opens the suggestions |
| Escape | filter, column, with its suggestions open | closes the suggestions |
| Delete | diagram, boxes selected | takes them out |
| Ctrl+A / Esc | diagram | selects every box / none |
