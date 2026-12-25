# Lab: two gateways, one IDE

The two implementations of the λORM Data Gateway side by side, on the same northwind (Postgres, the data of the
conformance suite), each on its own ports, and one **data-gateway-ide** with a connection to each:

| Service | Image | Ports (`.env`) |
| --- | --- | --- |
| `data-gateway-node` (Node) | `flaviorita/data-gateway-node:8.3.0` | http 19540, webSocket 19541, mcpHttp 19542, management 19549 |
| `data-gateway` (Rust) | `flaviorita/data-gateway:9.39.0` | http 19550, webSocket 19551, mcpHttp 19552, management 19559 |
| `data-gateway-ide` | `flaviorita/data-gateway-ide:1.39.0` | 19560 |
| `postgres` | `postgres:16-alpine` | 19532 |

Every port is a variable of [`.env`](.env). Both gateways read the same
[`data-gateway.config.yaml`](data-gateway.config.yaml): its transports take their ports from
`DATA_GATEWAY_HTTP_PORT`, `DATA_GATEWAY_WEBSOCKET_PORT`, `DATA_GATEWAY_MCP_HTTP_PORT` and
`DATA_GATEWAY_MANAGEMENT_PORT`, which each container gets from its own `.env` values. A transport whose variable is
not defined is not exposed, in both implementations. Each port is published on 127.0.0.1 with the same number, and the
IDE reaches every port of both gateways by service name (`DATA_GATEWAY_IDE_TARGETS`).

How to start and stop it, and every access (addresses, users, keys, Postgres), is in [DEPLOY.md](DEPLOY.md).

## Start

```bash
docker compose up -d
# to try a change of data-gateway, its image from the source
../../packages/data-gateway/scripts/docker-build.sh flaviorita/data-gateway:dev
DATA_GATEWAY_IMAGE=flaviorita/data-gateway:dev docker compose up -d
```

On a fresh volume, `setup` creates the tables of northwind (`lambdaorm push`, with the CLI of the Node image), then
`seed` imports its data through the REST API of the Node gateway. To start from scratch: `docker compose down -v`.

## The two connections of the IDE

Open http://127.0.0.1:19560 and add two connections. The address is the address of the gateway's management as the
IDE's backend reaches it, so use the service name, not 127.0.0.1:

| Field | Node | Rust |
| --- | --- | --- |
| Name | `northwind (node)` | `northwind (rust)` |
| Protocol | `http` | `http` |
| Address | `data-gateway-node:19549` | `data-gateway:19559` |
| Authentication | API key, header `X-Api-Key` | API key, header `X-Api-Key` |
| Key | `lab-modeler-key` | `lab-modeler-key` |

`lab-modeler-key` administers the gateway and owns northwind. `lab-reader-key` only reads it (role
`northwind.shop.reader`). These keys are only for this lab.

The IDE finds the gateway's REST, WebSocket and MCP at the ports that `/transports` reports. Those ports are already
among its targets, so a connection needs nothing more.

## Clients

Both gateways also answer on 127.0.0.1:

```bash
curl -H 'X-Api-Key: lab-reader-key' -H 'Content-Type: application/json' \
  -d '{"query":"Categories.map(p => p.name)"}' http://127.0.0.1:19540/northwind/execute   # node
curl -H 'X-Api-Key: lab-reader-key' -H 'Content-Type: application/json' \
  -d '{"query":"Categories.map(p => p.name)"}' http://127.0.0.1:19550/northwind/execute   # rust
```

What data-gateway doesn't do yet (approvals, queue, files, the IDE's commands…) is listed in
[docs/pending/DATA_GATEWAY.md](../../docs/pending/DATA_GATEWAY.md). The IDE shows those panels with the
error the gateway answers (501).
