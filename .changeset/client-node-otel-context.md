---
"@lambdaorm/data-gateway-client-node": minor
---

The trace of OpenTelemetry without writing it: without the option `traceparent`, each request sends the `traceparent` of the active span when `@opentelemetry/api` is installed (`activeTraceparent`, an optional peer dependency).
