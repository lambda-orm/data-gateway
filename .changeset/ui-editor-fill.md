---
'@lambdaorm/ui': patch
---

`CodeEditor` takes `height="fill"`: down to the bottom of the window, as it changes. The editors that fill a view (the
lambdaORM.yaml, the file of a project, a file of data/ or src/, the domain, the application, the Config of a mapping, a
view or a role) use it, so that only the editor scrolls and not the page with it.
