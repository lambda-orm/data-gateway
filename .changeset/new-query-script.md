---
"@lambdaorm/ui": minor
---

Workspace: a query and a script are created apart (New query, New script), each asking its name first (and its description and folder), as the other items; its tab no longer has the selector of the schema nor the choice of query or script. `Explorer` takes `onNewScript`, `QueryWorkbench` takes `decided`. The + of the bar lists everything that can be created in the schema of the active tab, by where it goes (application, domain, infrastructure, workbench); an element of a project asks which one, a role its view. `Workspace` takes `newItems`: what the application creates too (a connection).
