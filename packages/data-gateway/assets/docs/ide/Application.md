# Application

The [application](../schema/SchemaDefinition-Application.md) of a schema has projects, and each project its folders
and its elements: queries, scripts, dashboards, listeners, tasks and functions. In the [explorer](Explorer.md), **application**
unfolds into its projects, each one into its folders and elements; each element opens in a form of its own, in a tab,
where it is written, tested, renamed and deleted.

A query, a script or a function is called by the name its signature says. Reading needs `application.read`; creating, saving, renaming and deleting, `application.write`.

## In the explorer

```text
application  +                    its YAML; its projects
└─ crm  +                         a project: its file, its folders and elements
   ├─ geo  +                      a folder
   │  ├─ ƒ geo.distance           an expression function, by the name it is called
   │  └─ geo.near                 a script
   ├─ customersOf                 a query without a namespace
   ├─ onOrder                     a listener
   └─ seed                        a task
```

| Row | A click | Its **+** |
| --- | --- | --- |
| **application** | opens the application: **Information** and **Config**, its YAML, read only until **Edit**: it completes the projects (`projects`, their elements by type) | **New project**: its **Name**, its **File** (`projects/<name>.yaml` when empty) and its **Description**; it is created in its own file |
| a project | opens its file: **Information** and **Config**, in YAML, edited as the `lambdaORM.yaml` is; a project written in the `lambdaORM.yaml` opens the application | a folder or an element |
| a folder | unfolds it | a folder or an element |
| an element | opens its [form](#forms) | |

The **+** of a project or of a folder lists **folder**, **query**, **script**, **dashboard**, **listener**, **task** and the three
kinds of function, each with its icon: **expressionFunction** (ƒ), **dialectFunction** (a database) and
**transformationFunction**. It asks for a **Name** and a **Description** (`New query in crm / geo`): a folder is created
at once; any other element opens its form in a tab, with what its kind needs, and is created by its **Create**. The **+** of the [bar](index.md#the-bar) has them too, under **application**.

A query, a script and a function show in the tree by the name they are called ([below](#names)), a function with the
icon of its kind. The file of each project is also under **infrastructure → out → config**
([Administration](Administration.md#the-yaml)).

## Names {#names}

The **signature** of a query, a script or a function says the name it is called by:
with a namespace, `geo.distance(a:number, b:number):number` is called `geo.distance`; without one,
`distance(a:number, b:number):number` is global, `distance`. A query without a signature is global, by its name. The
tests run by that name, and the placeholder of a test says it (`geo.distance(a, b)`).

## Forms {#forms}

The header of a form has the project and the name of the element (`crm.customersOf`), its kind and, inside folders,
where it is (`In crm / geo`). **Information** is its first tab: its name, its description
and what is worth knowing of it. It opens read only; the [bar](index.md#the-bar) has **Edit**, then **Save** or **Cancel** (a
new one has **Create**), undo and redo, and **Rename** and **Delete** ([below](#rename-and-delete)).

| Kind | Its form |
| --- | --- |
| **query** | **Signature (optional)** (`[namespace.]name(param:type, …)`) and **Body**, the query of λORM, which fills the window down to its bottom |
| **script** | **Definition**: its **Signature** and its **Body**, a script of 3xpr with `orm.execute`. **Tests**: each one with its **Name**, its **Data** (its parameters, as JSON; the placeholder lists them) and what it is **Expected** to give, with a **Tolerance** |
| **dashboard** | **Dashboard**, its first tab: its page of 12 columns, its cards and its filters, as one of the workbench ([Dashboards](Projects.md#dashboards)) |
| **listener** | **On** (the kinds of sentence, separated by commas: insert, update, delete), **Condition** (`entity == "Customers"`), **Before**, **After** and **Error** (3xpr), and **In the transaction of the sentence** |
| **task** | **On** (start or end), **Condition** and **Expression** (3xpr) |
| **expressionFunction**, **transformationFunction** | **Definition**: its **Signature**, **Deterministic** on its right, and its **Body** (3xpr), which fills the window down to its bottom. **Tests**: each one with its **Name**, what it **Executes** (`geo.distance(1, 2)`), what it is **Expected** to give and a **Tolerance** |
| **dialectFunction** | **Definition**: its **Signature** and **Deterministic**; its **Base** (3xpr of existing functions, checked, its parameters as variables: what it does on every dialect) and a card for each **Dialect** with its **Template**, which suggests `{param}` and `{param.property}`; **Add a dialect**, and × removes one. **Tests**, as an expression function's |

**A query**: its **Body** completes as the [query editor](Queries.md#the-editor) does
(the entities, their properties and relations, the clauses and the functions) and also the parameters of its
signature; format and the wizard are in the bar. Its form has three tabs, **Information**, **Definition** (the signature and
the body) and **Test**, which runs it with what the [workbench](Queries.md#the-tabs) has: **data** (its parameters, as
JSON), **options**, **execute**, **plan** and **history**. **run** calls it by the name its signature says
(`POST /{schema}/queries/{name}`, a [named query](../data-gateway/Rest.md#named-queries)), as it is saved; one with changes not saved runs the text as it is now, and says so.
Before it is saved, its signature warns of what λORM refuses: a result type that is not an entity of the domain, a
namespace that is the name of an entity, an enum or `orm`, and types that are none of λORM's, the entities' or the
enums'.

![The tab Test of a query of a project](images/ide-app-query-run.png)

The **signature** suggests the types of λORM, the entities, the abstract entities and the enums of the domain; one that
can't be read says `Not a signature: [namespace.]name(param:type, …):type`.

**A schema with an error**: when the schema didn't start because of an element, the element and the nodes
above it are marked with ⚠ in the tree, and its form says `The schema did not start because of this element`, with what
λORM found, under the part where it is (its signature, its body, a dialect, its tests), to fix it from there.

## Tests {#tests}

A function or a script is saved only if its tests pass. When one fails, or the schema doesn't start with it, the tab
**Tests** shows what failed and the element stays as it was. The tests of a script run in a transaction that is rolled
back: their data change nothing.

**Run the tests** runs them as saved (a new or changed element says `Save it to run its tests`). The result is grouped
by test: its name, then a line for each engine (dialect) with ✓ or ✗ and its result or its error.

**test**, in the **Actions** of the [schema](Administration.md#the-schema-tab), runs the tests of every function of the
projects and checks that every query can be planned on the stage, without running it: an entity renamed or a property
removed shows there which queries it broke.

## Rename and delete {#rename-and-delete}

In the bar:

- **Rename** asks for the new name in a dialog. The name of its signature changes too (its namespace kept), and so do
  the calls of its own tests; the tab takes the new name.
- **Delete** asks first: the element leaves its project (a folder, with what it has) and its tab closes.

The schema reloads with the change. When it doesn't start (something uses what was deleted, a function renamed fails its
tests), the project is put back as it was and the form says why.

## The help of the editor {#the-help-of-the-editor}

The editors help as VSCode does: over a name, a tooltip with its signature and what it does; while the
arguments of a call are written, its parameters, with the one being written marked. They do it in every editor with
suggestions: the bodies of 3xpr, the expressions of the forms, the YAML of the schema and the signatures.

In a body of 3xpr (a function, a script, a task, a listener), the suggestions (also with Ctrl+Space):

| After | It suggests |
| --- | --- |
| nothing | the parameters of the signature, the functions of the application by the name they are called, and the functions, variables and constants of 3xpr |
| a namespace, `geo.` | the functions of the application in it |
| a parameter that is an entity or an abstract entity, `person.` | its properties, with their type, and its relations, with the entity they reach; through a relation too: `person.firstName`, `order.customer.name` |
| another value, `name.` | the functions of 3xpr, as methods |
