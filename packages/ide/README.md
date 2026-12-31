# data-gateway-ide

The IDE of the λORM data-gateway: write and run queries, model the schemas (their `lambdaORM.yaml` as YAML and as forms),
draw their diagrams and run their commands — on the data-gateways it connects to.

Like a database IDE: the schemas, workspaces (`src/`, `data/`, `workbench/`) and projects are in each data-gateway; the
IDE only connects. Each connection has the URL of the gateway's `management` port (`http`/`https`, host, port and base
path) and its credential; what the credential may do (its roles) is shown in the page of the connection.

## Dashboards

**Dashboards**, a button of the bar next to the +, has the ones there are; each one opens in a tab. The first is the **Overview**: a diagram with the
connections, the schemas of each one, their stages and the sources of each stage. The one chosen in it has its summary in a
panel on the right, which is closed or made wider by its left border. **Roles** draws the views of each schema and the roles
of each view: a role says what it reads and writes (with what it extends, its rows and its properties), its permissions in
the gateway and the users that have it. A new one is added to `DASHBOARDS`, in `src/dashboards.tsx`.

## How it reaches the gateways

The browser talks only to the backend of the IDE (`server/server.mjs`, Node without dependencies): it serves the app
and is its proxy. A request to a gateway carries the gateway's URL in its path, `/gw/{base64url of the URL}/{path}`, so
REST, MCP and the upgrade of a WebSocket go the same way. The gateways answer no CORS: they never see the browser.

- The URL of a connection is the one **the backend** reaches (`http://data-gateway:9292` in a compose), not the
  browser. The REST, WebSocket and MCP tabs use the ports the gateway tells at `GET /transports`, on the same host, or
  the URLs the connection fixes.
- `DATA_GATEWAY_IDE_TARGETS`: the origins the proxy may reach, separated by commas, or `*` for any (a local IDE).
  With the ports of its REST, WebSocket and MCP, not only of its `management`. On the host of the connection, they are those of
  `transports.<t>.publicUrl` (a container with other ports published); without it, those the gateway listens on.
  Without this variable the proxy reaches none (`403` that says so): an open proxy would reach any host of its network.
- `DATA_GATEWAY_IDE_PERF_MAX_CONCURRENCY` (500): the most calls at once of a [performance test](#performance-tests); `0`, none is run.
- `OTEL_EXPORTER_OTLP_ENDPOINT`: where the [traces](#traces) of the IDE go; without it, none are sent.
- It keeps no connection and no credential: they stay in the browser (the key only if asked to be remembered). It
  forwards the credential headers and drops cookies, `Origin` and `Referer`.
- **Sessions:** a connection logs in to `management` (`POST /sessions`) and keeps the token in the tab; every request
  carries it. An expired session is renewed with the key at hand; a revoked one is not. The page of a connection lists
  its sessions and, with `session.admin`, all of them. The backend sends the browser's address in `X-Forwarded-For`:
  list the IDE in `transports.management.trustedProxies` of the gateway to see it.

## Run it

```bash
docker run -p 8098:8080 -e DATA_GATEWAY_IDE_TARGETS='*' flaviorita/data-gateway-ide
```

Open http://localhost:8098 and add a connection to the `management` of a gateway.

To debug it with VS Code, `.vscode/launch.json` has "IDE: all": a gateway from its sources
(`packages/data-gateway-node/dev`, management on `127.0.0.1:19199`, key `dev-modeler-key`), this backend and the IDE in
Chrome through vite. Next to the gateways, in the same
network, with the management ports published to nobody else:

```yaml
services:
  data-gateway:
    image: flaviorita/data-gateway
    environment: { MANAGEMENT_PORT: 9292 }     # transports.management.port: $MANAGEMENT_PORT
  ide:
    image: flaviorita/data-gateway-ide
    environment: { DATA_GATEWAY_IDE_TARGETS: "http://data-gateway:9292,http://data-gateway:9291" }
    ports: [ "127.0.0.1:8098:8080" ]
```

## Development

```bash
npm run build && DATA_GATEWAY_IDE_TARGETS='*' npm start   # the app and its backend on :8080
npm run dev                                               # vite, with /gw/ to the backend on :8080
npm test                                                  # the backend (node --test)
```

## Traces

With `OTEL_EXPORTER_OTLP_ENDPOINT` the backend sends a span (OpenTelemetry, OTLP `http/json`) for each request it takes to a
gateway. With the gateway sending its own to the same place, the trace of a query has the IDE, the gateway and its databases.

```yaml
  ide:
    environment:
      DATA_GATEWAY_IDE_TARGETS: "http://data-gateway:9292,http://data-gateway:9291"
      OTEL_EXPORTER_OTLP_ENDPOINT: http://collector:4318
```

- The standard variables, as in the gateway: `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT`, `OTEL_EXPORTER_OTLP_HEADERS`, `OTEL_SERVICE_NAME`
  (`data-gateway-ide`), `OTEL_RESOURCE_ATTRIBUTES`, `OTEL_TRACES_SAMPLER` and `OTEL_TRACES_SAMPLER_ARG` (all, by default),
  `OTEL_TRACES_EXPORTER=none`, `OTEL_SDK_DISABLED=true`. Only OTLP over HTTP with JSON is spoken.
- A span has the method, the gateway, the path and the status: never the query, the headers nor the body.
- Of a WebSocket or a stream of events, only how long it takes to open. The calls of a performance test have none, nor does the desktop app.
- A collector that doesn't answer never stops the IDE: those spans are lost, and its log says it.

## Performance tests

A performance test (the + of the bar, or a folder of the workbench) runs queries and scripts that already exist. Its text:

```yaml
stage: test                 # without it, the one by default
timeout: 10s                # of each call
limits: { p95: 200ms, errors: 1% }        # also p50, p99, perSecond (the least)
steps:
  - run: shop.productById                 # a query or a script of a project, by its name
    data: { id: 1 }
    times: 50
    warmup: true                          # it runs, but it is not measured
  - sleep: 500ms..2s                      # or 2s
  - name: load
    mode: cycle                           # each turn takes the next step, and starts again; or sequence, parallel
    concurrency: [1, 10, 50]              # a ramp: up to the first level that doesn't keep the limits; or a number
    duration: 30s                         # of each level; or times, shared by all
    steps:
      - saved: Reports/Sales              # one of the workbench, by its folder and name
        data: [{ id: 1 }, { id: 2 }]      # taken in turn
      - mode: parallel
        steps: [{ run: shop.byName, data: { name: a } }, { run: shop.productsOf, data: { id: 3 } }]
```

- The backend of the IDE makes the calls (`POST /perf/{gateway}`), with the session of who runs it: a browser sends only a
  few at once. The times are those from this backend to the `management` of the gateway, whose limits (rate limit,
  sessions) count too.
- The scripts need `scripts.enabled` in the gateway.
- What writes, or may, is asked before it runs; nothing is undone at the end.
- The tests and their reports (the last 50 of each one) are kept in the workbench of the schema, in the gateway (9.41.0 or later): everyone who
  uses it has them. With a gateway before, in the browser.