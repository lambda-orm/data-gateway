---
'@lambdaorm/ui': minor
---

The file a result was saved to, with a button that copies it, in the result and in the history tab (`FilePath`). A
`FileSink` may give its whole `path` (the desktop IDE does; a browser gives only the name, and the workbench says so);
the history keeps it in `ExecutionOutcome.file.path`.
