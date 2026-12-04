---
'@lambdaorm/ui': minor
---

The tree of a schema: application, domain and infrastructure right under the schema (no Metadata folder); infrastructure holds config (the lambdaORM.yaml, and the file of each project of the application,
`application.projects[].file`), its sections, state and source code (before, they were in Metadata and state and source code
next to it). `ProjectFileView` edits the file of a project with the version read (a conflict shows both), and
`AdminApiPort` has `projectFile` and `writeProjectFile` (data-gateway ≥ 8.0).
