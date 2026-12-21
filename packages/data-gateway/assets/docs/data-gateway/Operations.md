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

`GET /metrics` answers the metrics in the text of Prometheus (`GET /{schema}/metrics` too, the same text: the
gateway and its schemas share one OpenTelemetry SDK), with the names of the OpenTelemetry → Prometheus compatibility
(as the Collector and Prometheus 3 name them), so a dashboard serves for what is scraped and for what goes by OTLP:

| Metric | Attributes (labels) |
| --- | --- |
| `http_server_request_duration_seconds` | `http_request_method`, `http_route` (the template: `/{schema}/execute`), `http_response_status_code`, `url_scheme`, `error_type` (a 5xx) |
| `db_client_operation_duration_seconds` | `db_system_name`, `db_operation_name`, `db_collection_name`, `db_namespace`, `server_address`, `lambdaorm_dialect`, `lambdaorm_source`, `lambdaorm_stage`, `error_type` (each sentence of λORM) |
| `db_client_response_returned_rows` | the same (the rows of a read) |
| `db_client_connection_wait_time_seconds`, `db_client_connection_count` | `db_client_connection_pool_name`, `db_client_connection_state` (the pools of λORM) |
| `lambdaorm_query_duration_seconds`, `lambdaorm_query_compile_duration_seconds` | `lambdaorm_entity`, `lambdaorm_action`, `lambdaorm_category` (a whole expression; its compilation) |
| `lambdaorm_transaction_duration_seconds`, `lambdaorm_stage_operation_duration_seconds`, `lambdaorm_constraint_violations_total`, `lambdaorm_schema_load_duration_seconds`, `lambdaorm_schema_changes_total` | their stage, action, entity, constraint |

`observability.metrics.enabled: false` or `OTEL_SDK_DISABLED=true` turns them off (`/metrics` answers empty).

## Logs

The gateway writes one line per event: its start, the transports it serves, the warnings of the configuration (a
section not available yet is ignored with a warning) and the states of the schemas. `logger.level`: `error`, `warn`,
`info`, `debug` (with `debug`, a line per request with its status and its time).

- `logger.format: text` (the default): a line on the standard error with its time, its level and, for a request,
  `trace=<id>`.
- `logger.format: json`: the [log data model of OpenTelemetry](https://opentelemetry.io/docs/specs/otel/logs/data-model/)
  on the standard output, one JSON per line, for a collector that reads the output of the containers:

```json
{ "Timestamp": "1797847200000000000", "TraceId": "4bf92f3577b34da6a3ce929d0e0e4736", "SpanId": "53995c3f42cd8ad8",
  "TraceFlags": "01", "SeverityText": "WARN", "SeverityNumber": 13, "Body": "…",
  "Resource": { "service.name": "data-gateway" },
  "InstrumentationScope": { "Name": "lambdaorm-data-gateway", "Version": "9.37.0" } }
```

With an OTLP endpoint each line also goes as a log record, linked to the span of its request.

The [audit](Security.md#audit) of the writes is a JSON line of its own on the standard output (`"type": "audit"`) and, with
an endpoint, a log record `audit` linked to the trace of its request.

## OpenTelemetry {#opentelemetry}

To see what λORM did for one query (its compilation, the connections, each sentence and its includes, with their
times), ask for it in the request: [`options.trace`](Rest.md#trace). It needs no `observability`.

For a collector (Tempo, Jaeger, Grafana Alloy, an OpenTelemetry Collector), the gateway exports traces, metrics and logs
by OTLP. It is configured by the standard variables, as any service with OpenTelemetry, and the section
[`observability`](Configuration.md#observability) is optional (the variables win over it):

| Variable | |
| --- | --- |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | where they go (`http://collector:4318`: `/v1/traces`, `/v1/metrics`, `/v1/logs`); without it, and without the one of a signal, **nothing is exported** |
| `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT`, `…_METRICS_ENDPOINT`, `…_LOGS_ENDPOINT` | the URL of one signal, whole; a signal without an endpoint is not exported |
| `OTEL_EXPORTER_OTLP_PROTOCOL` | `http/protobuf` (the default), `http/json`, `grpc` |
| `OTEL_EXPORTER_OTLP_HEADERS` (and `…_TRACES_HEADERS`…) | the headers of the exporter (tokens): only here, never in a file |
| `OTEL_SERVICE_NAME`, `OTEL_RESOURCE_ATTRIBUTES` | the resource (`data-gateway` by default) |
| `OTEL_TRACES_SAMPLER`, `OTEL_TRACES_SAMPLER_ARG` | `parentbased_always_on` by default: the caller's decision wins (if it sampled, the gateway samples too) |
| `OTEL_METRIC_EXPORT_INTERVAL` | ms between two exports of the metrics (60000) |
| `OTEL_BSP_*`, `OTEL_BLRP_*` | the queues and batches of the spans and of the log records (the SDK's defaults) |
| `OTEL_TRACES_EXPORTER`, `OTEL_METRICS_EXPORTER`, `OTEL_LOGS_EXPORTER` | `none` turns one signal off |
| `OTEL_SDK_DISABLED=true` | no SDK: nothing is exported nor measured |

```bash
docker run -e OTEL_EXPORTER_OTLP_ENDPOINT=http://alloy:4318 -e OTEL_SERVICE_NAME=data-gateway … flaviorita/data-gateway
```

- **Traces:** a `SERVER` span per HTTP request, named by its route template (`POST /{schema}/execute`, with
  `http.request.method`, `http.route`, `http.response.status_code`), per WebSocket message (`query.execute`, with
  `rpc.system: jsonrpc`, `rpc.method`) and per MCP call (`tools/call orm_execute`, with `mcp.method.name`,
  `gen_ai.tool.name`). It is the child of the caller's `traceparent`: the HTTP header, or `params._meta.traceparent`
  of a JSON-RPC message (WebSocket, MCP), as the [clients](../clients/index.md) send it. `traceresponse` answers it.
- **λORM's spans** are under it: `lambdaorm.execute` (the expression, without the values written in it), and a `CLIENT`
  span per sentence sent to a database (`SELECT Orders`), with `db.system.name`, `db.namespace`,
  `db.operation.name`, `db.collection.name`, `db.query.summary` and `db.query.text` with its parameters as
  placeholders: **never the values of the parameters**. The includes that run at once, and the reads in streaming, stay
  in the same trace. A schema with its own `infrastructure.observability` keeps its own rules (which expressions are
  traced); one without it is traced as the gateway says.
- **The actor:** the credential (and on `management` the session, the IDE and the address) reaches λORM
  (`enduser.id`, the variable `user` of its rules); an `options.actor` sent by a client is replaced.
- **Metrics** by OTLP, the same as [`/metrics`](#metrics), by their names of OpenTelemetry
  (`http.server.request.duration`, `db.client.operation.duration`, …).
- **Logs** by OTLP: every line of the [log](#logs) and the [audit](Security.md#audit) (`event: audit`), linked to the
  trace of its request.
- **Exporting never holds a query:** the spans and the records go in batches from threads of their own, through
  bounded queues (2048 spans by default, `OTEL_BSP_MAX_QUEUE_SIZE`); when a queue is full they are dropped and
  counted, and a collector that is down doesn't slow the requests.
