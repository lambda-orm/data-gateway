---
'@lambdaorm/ui': minor
---

Large results: the workbench reads `execute` of a query in streaming (gateway ≥ 8.2, NDJSON) and shows its rows as they
come, with a button to stop it, up to 100 000 rows (`maxStreamRows`); an older gateway, a write or a query that can't be
streamed run as before. The table view draws only the rows in sight (all of them can be scrolled); the json and yaml
views are built only when chosen and not past `maxTextBytes` (10 MB). `QueryApiPort.stream` and `RestQueryApi.stream`.
The backoffice exports all rows in one read in streaming.
