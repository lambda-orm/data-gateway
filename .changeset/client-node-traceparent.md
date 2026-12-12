---
"@lambdaorm/data-gateway-client-node": minor
---

`traceparent` (an option of `connect`): the context of the trace (W3C) of each request, a function asked on every
request in the context of the caller; over HTTP (REST, MCP) in the header `traceparent` (and the handshake of a
WebSocket), over a WebSocket (JSON-RPC, MCP) in the `params._meta.traceparent` of each message, a copy of the params.
When it gives none or throws, nothing is sent: a trace never fails a request. The gateway (≥ 9.6) continues it.
