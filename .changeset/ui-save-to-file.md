---
'@lambdaorm/ui': minor
---

Save to file and the history of executions. **save to file…** in the `QueryWorkbench` (and
`WorkbenchController.saveToFile(files, gzip)`) runs a query in streaming into a JSON Lines file (`.jsonl` or
`.jsonl.gz`), a row per line as the gateway sends them, never kept: written as the rows come with the File System
Access API (`BrowserFileSinks`; Chrome, Edge, Electron), else downloaded at the end up to `maxStreamRows`; `files` (a
`FileSinkPort`) writes elsewhere, `files={false}` hides it. The history keeps every execution (the last 100, failures
too) with its outcome (`ExecutionOutcome`: status or error, rows, bytes, total time, time to the first rows, the file),
never its rows, and the new **history** tab (`ExecutionHistory`) shows it. `QueryApiPort.stream` takes `lines` (the
rows as their text) and waits for an `onRows` that gives a promise before it reads on. `formatDuration`.
