---
"@lambdaorm/ui": minor
---

**Save to file** opens a dialog: JSON Lines, gzip, and **split into several files** by rows per file or by MB per file
(before gzip). The files are named after the entity the query starts from and the date (`Orders_20261213-093005.jsonl`,
`Orders_20261213-093005_1.jsonl`, `_2`…: `rootEntityOf`, `saveBaseName`, `partFileName`, `splitLines`). Several files
go to a folder chosen once (`FileSinkPort.openFolder`, `FileFolder`; `BrowserFileSinks` with `showDirectoryPicker`, or
one download each without the File System Access API, so a browser that keeps each file in memory has no total limit);
`saveToFile(files, { gzip, split })`, a boolean is still gzip. **A large result shows its first rows**: the tree, the
table, JSON and YAML show the first `FIRST_ROWS` (1 000, `maxRows` of `ResultViewer`, `maxViewRows` of
`QueryWorkbench`) under a banner "First 1,000 rows of 25,340" with **download all** and **save to file(s)…**
(`onSaveAll`).
