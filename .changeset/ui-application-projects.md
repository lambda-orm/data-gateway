---
'@lambdaorm/ui': minor
---

The projects of the application in the tree (λORM ≥ 6): application unfolds into its projects (in their file or in the
lambdaORM.yaml), each one into its folders and elements. The + of the application creates a project
(`NewProjectDialog`); the + of a project or a folder adds a folder, a query, a listener, a task or a function by its kind
(`NewAppElementDialog`: its name and description), whose form opens in a tab (`AppElementView`, also for an element of
the tree), created by its Create and changed by Edit and Save. `AdminApiPort` has `createProject`, `addProjectElement` and `updateProjectElement` (data-gateway ≥ 7.0).

The form of a function in two tabs. Definition: its signature with suggestions (λORM's types, the entities, the abstract
entities and the enums of the domain) and deterministic on its right; a dialect function's base as a 3xpr checked by the
gateway with its parameters as variables, a card for each dialect whose template suggests `{param}` and
`{param.property}`, dialects added and removed. Tests: its tests and their run (`functionSignature.ts`: `parseSignature`,
`signatureCompletions`, `templateCompletions`). The description of an element in a textarea. `AppElementView` takes
`domain`; the domain the workspace gives it keeps the abstract entities. Its Save shows the results of the tests the gateway runs when
it saves a function (`ProjectElementSaved.tests`), and on a `422` what failed, in the tab Tests.

A session restored with the application or one of its projects unfolded reads them again (the lambdaORM.yaml, the file
of each project): they showed Loading… until folded and unfolded.
