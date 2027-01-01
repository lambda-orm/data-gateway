---
'@lambdaorm/ui': minor
'@lambdaorm/data-gateway-ide': minor
---

The IDE starts sooner, answers sooner and uses the whole window.

- **Start**: its server sends the app compressed (brotli or gzip, made by the build) and answers 304 when the page is the same; the pages of the administration, the AI, the dashboards and the console are loaded when they are opened, or while nothing is done.
- **Typing**: a key in the editor of a query draws its tab, not the whole workspace.
- **Large diagrams**: of more than 30 entities, only what is in sight is drawn, and from far without the text of the rows; an export has all of it.
- **The whole window**: what a tab shows takes all its height; the result of a query, all the room of its panel; the tables and the forms, all the width, in as many columns as it gives.
