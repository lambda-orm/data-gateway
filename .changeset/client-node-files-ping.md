---
'@lambdaorm/data-gateway-client-node': minor
---

What the Data Gateway 8 has and the client didn't: `general.ping()` (on MCP, MCP's own `ping`), `general.schemas()` (the
schemas of the gateway, on a connection to its root), `schema.typings()` (the TypeScript declarations of the domain) and
`files` (`list()`, `upload(entity, property, { name, type, size })`, `url(entity, property, key)`: the files of some
properties). Typings, schemas and the files are on REST and WebSocket; on MCP they fail with the code `unsupported`. The
status 415 (`FileTypeError`) is the code `invalid`.
