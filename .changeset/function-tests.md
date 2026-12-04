---
'@lambdaorm/ui': minor
---

The tests of the functions of the projects (λORM ≥ 6), run from the administration: `AdminApiPort.functionTests`
(`POST /admin/workspaces/:schema/function-tests` of data-gateway ≥ 7.0) answers their results by dialect. The form of a function has a "Run the tests" button (as saved: not while it has changes) with the results of each
dialect under its tests, which take the whole width.

The signature of a function and of a query are a Monaco editor that suggests λORM's types, the entities, the abstract
entities and the enums of the domain (`fullName(person:PersonName):string`). A parameter of an abstract entity is as
one of an entity: its properties are what the base and the templates use, and the base, checked with the signature,
says of a property that isn't one of its type (`nick: not a property of PersonName (title, firstname, lastname)`).
