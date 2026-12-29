---
'@lambdaorm/data-gateway-client-node': minor
---

Less time in each call over `http(s)://`: they go by `node:http`, with its connections open, instead of `fetch`; and the data of a call is written as JSON once. It is still `fetch` for a stream, when the program changed `fetch` or its dispatcher (a proxy, its certificates, a mock of the tests), with `NODE_USE_ENV_PROXY`, and to follow a redirection. An instrumentation of OpenTelemetry sees these calls as the ones of `http`.
