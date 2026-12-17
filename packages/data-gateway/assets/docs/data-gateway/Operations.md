# Operations

How to run the gateway in production: its image, Kubernetes, its health, its metrics and its logs.

## Docker

The image is [`flaviorita/data-gateway`](https://hub.docker.com/r/flaviorita/data-gateway): one binary written in Rust, `data-gateway`
([λORM](LambdaOrm.md) inside), and the Oracle Instant Client. It runs as the user 1000, reads the configuration from
`/config/data-gateway.config.yaml` (`DATA_GATEWAY_CONFIG_PATH`) and the workspaces from where the configuration says
(`/workspace` by convention). It has no `EXPOSE`: the ports are only in the configuration.

```yaml
# docker-compose.yml
services:
  data-gateway:
    image: flaviorita/data-gateway:9.15.0
    environment:
      DATA_GATEWAY_HTTP_PORT: "8080"
      DATA_GATEWAY_MCP_PORT: "8081"
      READER_KEY: ${READER_KEY}
      BACKEND_KEY: ${BACKEND_KEY}
      NORTHWIND_DB: ${NORTHWIND_DB}
    volumes:
      - ./data-gateway.config.yaml:/config/data-gateway.config.yaml:ro
      - ./workspace:/workspace:ro
    ports: [ "8080:8080", "8081:8081" ]
```

The image has no tool for a healthcheck of Docker (no `curl`, no `node`): check `GET /health` from outside, as the
probes of Kubernetes do.

The workspace is mounted read only: without `management`, the gateway doesn't write in it. With `management` (the
IDE, the administration) it must be writable by the user 1000 (or the one given in `user:`): it keeps there the
sessions and the state of the IDE (`.data-gateway/`) and the files it edits.

The versions `3.0.0-rc.*` are prereleases: they don't move `latest`.

### With the IDE

The [IDE](../ide/index.md) is another image, `flaviorita/data-gateway-ide`, next to the gateway: the browser talks to
it, and it reaches the `management` port, which is published to nobody else.

```yaml
services:
  data-gateway:
    image: flaviorita/data-gateway:9.15.0
    # … as above, with transports.management.port: 9090 in its configuration, and no port 9090 published
  ide:
    image: flaviorita/data-gateway-ide:1.20.0
    environment:
      DATA_GATEWAY_IDE_TARGETS: "http://data-gateway:9090,http://data-gateway:8080,http://data-gateway:8081"
    ports: [ "127.0.0.1:8090:8080" ]
```

`DATA_GATEWAY_IDE_TARGETS` lists what the IDE may reach (`*`: anything, only for an IDE on your machine).

## Kubernetes

- **Probes:** `livenessProbe` on `GET /ping` (the gateway answers). `GET /health` answers `200` while the gateway
  answers, with `DEGRADED` when some schema is not `ready`; to keep a pod out of the service until a schema is ready,
  the `readinessProbe` goes on `GET /{schema}/health` (`503` while it is not `ready`). With a single schema at the root,
  `GET /health` is that schema's.
- **`management`:** an internal `Service` without an ingress, reached only by the IDE; or left out.
- **Configuration** in a `ConfigMap` mounted at `/config`, secrets as environment variables from a `Secret`
  (`value: $READER_KEY` in the file).
- **Replicas:** REST, WebSocket and stateless MCP (`stateful: false`) need no session affinity. With a
  [`state.source`](Configuration.md#state), the replicas share the sessions of `management`, the state of the IDE and
  the users and roles of the administration. The [subscriptions](Changes.md#subscriptions) of a replica hear the
  writes made through it. The [cache](Configuration.md#cache), the delivery of the [outbox](Changes.md#the-outbox) and
  [`cluster.valkey`](Configuration.md#cluster) are not available yet.
- **Behind an ingress with a path:** `transports.<t>.basePath: /data-gateway`.
- **Behind a balancer:** `trustedProxies` and the rate limits are not available yet: the gateway sees the address of
  the balancer.
- **Shutdown:** `SIGTERM` stops the transports, waits up to 10 s for them to close, closes the pools and exits. Give
  `terminationGracePeriodSeconds` more than that.

## Health

| Route | Answers |
| --- | --- |
| `GET /ping` | `{ "message": "pong", "time" }`: the gateway answers |
| `GET /health` | `200`, `{ "message": "OK" }` when every schema is `ready`, `"DEGRADED"` if not, with the state of each one |
| `GET /schemas` | each schema with `status` (`starting`, `ready`, `error`), `reason`, `since` and `restarts` |
| `GET /{schema}/health` | `200` when that schema is `ready`, `503` if not |
| `GET /status` | in `mcpHttp` and `mcpWebSocket`: the state of the transport |

A schema in `error` stays there until it is loaded again: a change of its schema through the
[administration](Admin.md) reloads it. A reload that fails keeps the version in service, and gives its error as
`pending`.

## Metrics

!!! note
    Not available yet: `/metrics` answers an empty text. This section describes the metrics as they are meant to be ([Not available yet](Comparison.md#not-yet)).

`GET /metrics` answers the metrics of every worker in Prometheus format (`GET /{schema}/metrics`, those of one schema),
each with the label `worker` (`edge`, `schema:iot/v1`):

| Metric | Labels |
| --- | --- |
| `data_gateway_requests_total` | `transport`, `schema`, `method`, `status`, `credential` |
| `data_gateway_request_duration_seconds` | `transport`, `schema`, `method` |
| `data_gateway_forbidden_total` | `credential`, `permission` |
| `data_gateway_throttled_total` | `schema`, `transport` (answers `429` by `maxConcurrent`) |
| `data_gateway_connections` | `transport` (open WebSocket connections, SSE streams, stateful MCP sessions) |
| `data_gateway_schema_status` | `schema`, `status` |
| `data_gateway_schema_restarts` | `schema` |
| `data_gateway_management_sessions` | `state` (the sessions of `management`, and those with the IDE connected) |
| `data_gateway_cache_requests` | `schema`, `result` (`hit`, `miss`: the [cache](Configuration.md#cache), 4.2.0) |
| `data_gateway_cache_invalidations` / `data_gateway_cache_entries` | `schema` |
| `data_gateway_outbox_events` | `schema`, `result` (`delivered`, `failed`: the [outbox](Changes.md#the-outbox), 4.2.0) |
| `data_gateway_cluster_connected` | `schema` (1: it reaches the [Valkey](Configuration.md#cluster) of the replicas, 4.3.0) |
| `data_gateway_outbox_leader` | `schema` (1: this replica dispatches the outbox, 4.3.0) |
| `http_request_duration_seconds` | `method`, `route`, `code`, `credential` (the HTTP requests) |

`metrics.enabled: false` turns them off.

## Logs

The gateway writes one line per event on the standard error, with its time, its level and, for a request,
`trace=<id>`: the start, the transports it serves, the warnings of the configuration (a section not available yet is
ignored with a warning) and the states of the schemas. `logger.level`: `error`, `warn`, `info`, `debug`.

The [audit](Security.md#audit) of the writes is not available yet.

## OpenTelemetry {#opentelemetry}

!!! note
    The gateway continues the context of a W3C trace (`traceparent`, `traceresponse`, `trace=<id>` in its log
    lines), but exporting the spans is not available yet: this section describes how it is meant to work.

To see what λORM did for one query (its compilation, the connections, each sentence and its includes, with their
times), ask for it in the request: [`options.trace`](Rest.md#trace). It needs no `observability`.

With the section [`observability`](Configuration.md#observability)
(or the `OTEL_*` variables):

- **Traces:** a `SERVER` span per HTTP request (named by its route template, `POST /{schema}/execute`), WebSocket
  message and MCP call, child of the caller's `traceparent`; the trace goes on in the worker of the schema and in the
  spans of λORM (`lambdaorm.execute`, its sentences).
- **The actor:** the credential (and on `management` the session, the IDE and the address) reaches λORM, for its
  rules and its events; an `options.actor` sent by a client is replaced.
- **λORM's metrics in `/metrics`**, with the names of the OpenTelemetry → Prometheus compatibility
  (`db_client_operation_duration_seconds`, `lambdaorm_query_duration_seconds`, …), and
  `http_server_request_duration_seconds` (`http_request_method`, `http_route`, `http_response_status_code`); the same
  names by OTLP.
- **The audit** also goes as an OpenTelemetry log record, linked to the trace of its request, and every change of the
  administration as a `schema.change` event (the [history](Admin.md#since-4-1-0)).
