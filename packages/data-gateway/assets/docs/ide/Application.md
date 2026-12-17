# Application

The [application](../schema/SchemaDefinition-Application.md) of a schema has projects, and each project its folders
and its elements: queries, scripts, listeners, tasks and functions. In the [explorer](Explorer.md), **application**
unfolds into its projects, each one into its folders and elements; each element opens in a form of its own, in a tab,
where it is written, tested, renamed and deleted.

Since IDE 1.8.0 (data-gateway 7, λORM 6) the projects are in the tree; since IDE 1.9.0 (data-gateway 8.0, λORM 7) their
elements have forms, the scripts are elements too, and a query, a script or a function is called by the name its
signature says. Reading needs `application.read`; creating, saving, renaming and deleting, `application.write`.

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
| **application** | opens the application as YAML, read only until **Edit**: with data-gateway 8.0 it completes the projects (`projects`, their elements by type), and its **Help** opens the [page of the application](../schema/SchemaDefinition-Application.md) in this wiki | **New project**: its **Name**, its **File** (`projects/<name>.yaml` when empty) and its **Description**; it is created in its own file |
| a project | opens its file, in YAML, edited as the `lambdaORM.yaml` is (with the version read; it needs data-gateway 8.0); a project written in the `lambdaORM.yaml` opens the application | a folder or an element |
| a folder | unfolds it | a folder or an element |
| an element | opens its [form](#forms) | |

The **+** of a project or of a folder lists **folder**, **query**, **script**, **listener**, **task** and the three
kinds of function, each with its icon: **expressionFunction** (ƒ), **dialectFunction** (a database) and
**transformationFunction**. It asks for a **Name** and a **Description** (`New query in crm / geo`): a folder is created
at once; any other element opens its form in a tab, with what its kind needs, and is created by its **Create**.

A query, a script and a function show in the tree by the name they are called ([below](#names)), a function with the
icon of its kind. The file of each project is also under **infrastructure → out → config**
([Administration](Administration.md#the-yaml)).

## Names {#names}

With data-gateway 8.0 (λORM 7), the **signature** of a query, a script or a function says the name it is called by:
with a namespace, `geo.distance(a:number, b:number):number` is called `geo.distance`; without one,
`distance(a:number, b:number):number` is global, `distance`. A query without a signature is global, by its name. The
tests run by that name, and the placeholder of a test says it (`geo.distance(a, b)`). Before λORM 7 every element was
called `<project>.<name>`.

## Forms {#forms}

The header of a form has the project and the name of the element (`crm.customersOf`), its kind and, inside folders,
where it is (`In crm / geo`). It opens read only; **Edit** makes it editable, then **Save** or **Cancel** (a new one has
**Create**). Next to **Edit**, **Rename** and **Delete** ([below](#rename-and-delete)). The description has a larger
box.

| Kind | Its form |
| --- | --- |
| **query** | **Signature (optional)** (`[namespace.]name(param:type, …)`) and **Body**, the query of λORM, which fills the window down to its bottom |
| **script** | **Definition**: its **Signature** and its **Body**, a script of 3xpr with `orm.execute`. **Tests**: each one with its **Name**, its **Data** (its parameters, as JSON; the placeholder lists them) and what it is **Expected** to give, with a **Tolerance** |
| **listener** | **On** (the kinds of sentence, separated by commas: insert, update, delete), **Condition** (`entity == "Customers"`), **Before**, **After** and **Error** (3xpr), and **In the transaction of the sentence** |
| **task** | **On** (start or end), **Condition** and **Expression** (3xpr) |
| **expressionFunction**, **transformationFunction** | **Definition**: its **Signature**, **Deterministic** on its right, and its **Body** (3xpr), which fills the window down to its bottom. **Tests**: each one with its **Name**, what it **Executes** (`geo.distance(1, 2)`), what it is **Expected** to give and a **Tolerance** |
| **dialectFunction** | **Definition**: its **Signature** and **Deterministic**; its **Base** (3xpr of existing functions, checked, its parameters as variables: what it does on every dialect) and a card for each **Dialect** with its **Template**, which suggests `{param}` and `{param.property}`; **Add a dialect**, and × removes one. **Tests**, as an expression function's |

**A query** (IDE 1.10.0, data-gateway 8.1): its **Body** completes as the [query editor](Queries.md#the-editor) does
(the entities, their properties and relations, the clauses and the functions) and also the parameters of its
signature. Its form has two tabs, **Definition** (the signature and the body) and **Run**: its **Data** (its parameters,
as JSON), the **View** it runs with (the one of the session, or another of the credential's) and **Run**, which calls it
by the name its signature says (`POST /{schema}/queries/{name}`, a [named query](../data-gateway/Rest.md#named-queries))
and shows the result as the query editor does. It runs as saved: a new or changed query says `Save it to run it`.
Before it is saved, its signature warns of what λORM 7 refuses: a result type that is not an entity of the domain, a
namespace that is the name of an entity, an enum or `orm`, and types that are none of λORM's, the entities' or the
enums'.

![The tab Run of a query of a project](images/ide-app-query-run.png)

The **signature** suggests the types of λORM, the entities, the abstract entities and the enums of the domain; one that
can't be read says `Not a signature: [namespace.]name(param:type, …):type`.

**A schema with an error** (IDE 1.9.0): when the schema didn't start because of an element, the element and the nodes
above it are marked with ⚠ in the tree, and its form says `The schema did not start because of this element`, with what
λORM found, under the part where it is (its signature, its body, a dialect, its tests), to fix it from there.

## Tests {#tests}

A function or a script is saved only if its tests pass. When one fails, or the schema doesn't start with it, the tab
**Tests** shows what failed and the element stays as it was. The tests of a script run in a transaction that is rolled
back: their data change nothing.

**Run the tests** runs them as saved (a new or changed element says `Save it to run its tests`). The result is grouped
by test: its name, then a line for each engine (dialect) with ✓ or ✗ and its result or its error. The command **test**
of the [schema tab](Administration.md#the-schema-tab) runs the tests of every function of the projects.

## Rename and delete {#rename-and-delete}

Since IDE 1.9.0, with data-gateway 8.0, next to **Edit**:

- **Rename** asks for the new name in a dialog. The name of its signature changes too (its namespace kept), and so do
  the calls of its own tests; the tab takes the new name.
- **Delete** asks first: the element leaves its project (a folder, with what it has) and its tab closes.

The schema reloads with the change. When it doesn't start (something uses what was deleted, a function renamed fails its
tests), the project is put back as it was and the form says why.

## The help of the editor {#the-help-of-the-editor}

Since IDE 1.9.0 the editors help as VSCode does: over a name, a tooltip with its signature and what it does; while the
arguments of a call are written, its parameters, with the one being written marked. They do it in every editor with
suggestions: the bodies of 3xpr, the expressions of the forms, the YAML of the schema and the signatures.

In a body of 3xpr (a function, a script, a task, a listener), the suggestions (also with Ctrl+Space):

| After | It suggests |
| --- | --- |
| nothing | the parameters of the signature, the functions of the application by the name they are called, and the functions, variables and constants of 3xpr |
| a namespace, `geo.` | the functions of the application in it |
| a parameter that is an entity or an abstract entity, `person.` | its properties, with their type, and its relations, with the entity they reach; through a relation too: `person.firstName`, `order.customer.name` |
| another value, `name.` | the functions of 3xpr, as methods |
