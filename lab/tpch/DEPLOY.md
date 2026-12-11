# Accesos del lab TPC-H

Una sección por herramienta, con todos sus datos de conexión juntos.

**Es un lab local:** Postgres 17 con los datos de TPC-H, y las dos gateways (la de Node y `data-gateway`) y el IDE
desde el código de este repositorio.
Todo escucha solo en `127.0.0.1`. Las contraseñas de acá son fijas y públicas. La gateway no pide credenciales
(`authentication: { adapter: none }`).

Todos los comandos se corren desde `lab/tpch`. La primera vez, o si cambió el lockfile, `pnpm install` en la raíz del
repositorio. Cargar las bases (una vez) está en [README.md](README.md#correrlo).

| Para | Comando |
| --- | --- |
| Levantar solo Postgres (para las medidas) | `npm run up` |
| Levantar todo (Postgres, las dos gateways, IDE, observabilidad) sobre `tpch_sf1` | `npm run ide` |
| Lo mismo sobre otra base | `TPCH_SF=10 npm run ide` (o `TPCH_SF=0_1`) |
| Ver qué está corriendo | `docker compose -p lambdaorm-tpch ps` |
| Ver los logs de la gateway | `docker logs -f lambdaorm-tpch-data-gateway-node-1` (Rust: `…-data-gateway-1`) |
| Reiniciar la gateway (después de cambiar `src/` o `data-gateway.config.yaml`) | `docker compose -p lambdaorm-tpch restart data-gateway-node` |
| Reiniciar la gateway Rust (recompila lo que cambió en `packages/data-gateway` o `lambdaorm-rust`) | `docker compose -p lambdaorm-tpch restart data-gateway` |
| Reiniciar el IDE (después de cambiar `packages/ui` o `packages/ide`) | `docker compose -p lambdaorm-tpch restart data-gateway-ide` |
| Bajar las gateways y el IDE (Postgres y la observabilidad siguen) | `npm run ide:stop` |
| Bajar todo (los datos, las métricas, las trazas y los logs quedan) | `npm run down` |
| Bajar todo y borrar también las bases | `docker compose -f compose.yaml -p lambdaorm-tpch --profile ide down -v` |

- **Cuándo está lista la gateway:** cuando sus logs dicen `edge ready` y http://127.0.0.1:19890/schemas muestra
  `tpch` en `ready`.
- **Cuándo está lista la gateway Rust:** cuando sus logs dicen `management listening`. La primera vez compila
  (unos minutos); la compilación queda en los volúmenes `cargo` y `rust-target`. Necesita el repositorio
  `lambdaorm-rust` al lado de este (`../lambdaorm-rust`), de donde toma las crates de λORM.
- **El IDE:** tarda alrededor de un minuto más, porque compila `packages/ui` y `packages/ide` al arrancar.
- **Cambiar de base:** para pasar a otra con `TPCH_SF`, hay que volver a correr `TPCH_SF=… npm run ide`; recrea la
  gateway.
- **Las medidas:** no correr `npm run stress` mientras se usa la gateway. Las medidas comparan corridas con la máquina
  quieta.

---

## Data Gateway IDE

| Dato | Valor |
| --- | --- |
| **Dirección** | http://127.0.0.1:18398/ |

Dos conexiones, una por gateway, sobre la misma base:

| Campo | Gateway Node | Gateway Rust |
| --- | --- | --- |
| **Name** | `tpch-lab (node)` | `tpch-lab (rust)` |
| **Protocol** | `REST · http` | `REST · http` |
| **Management address** | `127.0.0.1:19892` | `127.0.0.1:19896` |
| **Authentication** | `Basic`: usuario `lab`, password `tpch-lab` | `Basic`: usuario `lab`, password `tpch-lab` |

Pasos, para cada una: abrir la dirección → **New connection** → completar los campos de la tabla → **Test** →
**Connect**. **Management address** va sin `http://`.

- **El usuario `lab`** (`authorization.users` de `data-gateway.config.yaml`) tiene todo: el rol de Administración
  `admin` (todas las acciones de la gateway: usuarios, seguridad, sesiones, schemas…) y `tpch.default` (el schema
  entero, todos sus stages y acciones). Solo `management` pide usuario; http, MCP y WebSocket siguen sin
  autenticación.
- **La gateway Rust en el IDE:** consultas, modelo, schema y su edición andan igual. Los comandos (push, migrate…), los
  proyectos, el workbench guardado y la administración de usuarios y roles todavía no: esos paneles muestran el `501`
  de la gateway
  ([docs/pending/DATA_GATEWAY.md](../../docs/pending/DATA_GATEWAY.md)).

- **Lecturas grandes:** una lectura sin `.page()` de `Orders` o `LineItems` son millones de filas. Para mirar, usar
  `.page(1, 100)`; para bajarlas, **Save to file…**, que las guarda en JSONL.
- **History:** muestra lo ejecutado con sus tiempos.

---

## Data Gateway

| Dato | Valor |
| --- | --- |
| **API REST** | http://127.0.0.1:19890/tpch/execute |
| **Swagger** | http://127.0.0.1:19890/doc/ |
| **MCP** (Streamable HTTP) | http://127.0.0.1:19891/tpch/mcp |
| **WebSocket** (JSON-RPC, los clientes) | ws://127.0.0.1:19893/tpch |
| **Management** (solo para el IDE) | `127.0.0.1:19892` |
| **Métricas** | http://127.0.0.1:19890/metrics |
| **Schema** | `tpch` (`workspace/tpch/lambdaORM.yaml`) |
| **Autenticación** | ninguna |
| **Streams a la vez** | `server.maxStreams: 5` (la mitad del pool de 10); el sexto recibe `429` con `Retry-After` |
| **Configuración** | `data-gateway.config.yaml` |

### La gateway Rust

La misma gateway sobre λORM en Rust (`packages/data-gateway`), con la misma configuración y sus propios puertos.
Lo que no hace todavía (la observabilidad, `rateLimit`, `server.maxStreams`) lo avisa al arrancar y sigue.

| Dato | Valor |
| --- | --- |
| **API REST** | http://127.0.0.1:19894/tpch/execute |
| **Swagger** | http://127.0.0.1:19894/doc/ |
| **MCP** (Streamable HTTP) | http://127.0.0.1:19895/tpch/mcp |
| **WebSocket** (JSON-RPC, los clientes) | ws://127.0.0.1:19897/tpch |
| **Management** (solo para el IDE) | `127.0.0.1:19896` |
| **Métricas** | no tiene todavía: no está en Prometheus ni en Grafana |
| **Streams a la vez** | sin límite (el pool de 10 de la base es el límite) |

Los puertos de las dos gateways están en `compose.yaml` (`DATA_GATEWAY_*_PORT` de cada servicio): la configuración los
toma de esas variables.

### El modelo

Las 8 tablas de TPC-H, con las entidades en camelCase y las relaciones en los dos sentidos:

| Entidad | Tabla | Relaciones |
| --- | --- | --- |
| `Regions` | `region` | `nations` |
| `Nations` | `nation` | `region`, `suppliers`, `customers` |
| `Parts` | `part` | `partSupps`, `lineItems` |
| `Suppliers` | `supplier` | `nation`, `partSupps`, `lineItems` |
| `PartSupps` | `partsupp` | `part`, `supplier` |
| `Customers` | `customer` | `nation`, `orders` |
| `Orders` | `orders` | `customer`, `lineItems` |
| `LineItems` | `lineitem` | `order`, `part`, `supplier` |

### Consultas

Un pedido con su cliente y sus líneas:

```bash
curl -s http://127.0.0.1:19890/tpch/execute -H 'Content-Type: application/json' \
  -d '{"query":"Orders.filter(p => p.orderKey == 1).include(p => [p.customer.map(p => p.name), p.lineItems.map(p => [p.lineNumber, p.quantity, p.extendedPrice])])"}'
```

Una agregación:

```bash
curl -s http://127.0.0.1:19890/tpch/execute -H 'Content-Type: application/json' \
  -d '{"query":"Orders.map(p => { status: p.orderStatus, orders: count(p.orderKey), total: sum(p.totalPrice) })"}'
```

Una lectura grande en streaming (NDJSON, comprimida): 100 000 pedidos con sus líneas, una fila por línea y al final
`{"@end":{"rows":100000}}`:

```bash
curl -s --compressed http://127.0.0.1:19890/tpch/execute -H 'Accept: application/x-ndjson' \
  -H 'Content-Type: application/json' \
  -d '{"query":"Orders.include(p => p.lineItems).page(1, 100000)"}' | wc -l
```

MCP en Claude Code:

```bash
claude mcp add --transport http tpch http://127.0.0.1:19891/tpch/mcp
```

---

## Grafana

| Dato | Valor |
| --- | --- |
| **Dirección** | http://127.0.0.1:19400/ |
| **Usuario** | sin login (entra como administrador) |
| **Dashboard del lab** | **tpch lab** (es el inicio): http://127.0.0.1:19400/d/tpch-lab |
| **Trazas** | **Explore → Tempo → Search**, `service.name = tpch-lab-data-gateway` |
| **Logs** | **Explore → Loki**, `{service_name="tpch-lab-data-gateway"}` |

El dashboard es el de `lab/ilusor`:
- **The gateway:** pedidos/s, p50/p95/p99 por método, 4xx/5xx, rechazos (`429` de `maxStreams`), conexiones.
- **λORM:** cada query por entidad y acción, el compilado, las filas por tabla.
- **The databases:** el SQL por tabla y el pool (conexiones en uso, espera por una).
- **Node.js:** el event loop, el heap y el GC de cada worker, y la CPU y la memoria del proceso.
- **Postgres:** transacciones, conexiones, cache hit, filas leídas y escritas, locks, por base (`tpch_sf0_1`,
  `tpch_sf1`, `tpch_sf10`).

Para leerlo:
- **Cuándo tiene datos:** muestra datos cuando se usa la gateway; unas consultas desde el IDE alcanzan.
- **Una traza:** es un pedido (`POST /{schema}/execute`) con su `lambdaorm.execute` o `lambdaorm.executeStream` y cada
  sentencia SQL. Desde la traza se llega a sus logs y a sus métricas.
- **Loki:** recibe la auditoría (las escrituras) y los cambios del schema. Las lecturas no dejan logs.

---

## Prometheus

| Dato | Valor |
| --- | --- |
| **Dirección** | http://127.0.0.1:19490/ |
| **Usuario** | sin usuario |
| **Targets** | `data-gateway` (la gateway de Node, 127.0.0.1:19890), `postgres` (postgres_exporter, 127.0.0.1:19487), `prometheus`. En **Status → Target health** tienen que estar `UP` |
| **Intervalo** | 5 s; guarda 7 días |

---

## Tempo, Loki y el colector

Grafana ya los tiene configurados. Solo hacen falta para mirar algo a mano.

| Qué | Dirección |
| --- | --- |
| **Colector OTLP** (donde manda la gateway) | http://127.0.0.1:19418 (http), `127.0.0.1:19417` (gRPC) |
| **Tempo** (API) | http://127.0.0.1:19420 (por ejemplo `/api/search?limit=10`) |
| **Loki** (API) | http://127.0.0.1:19410 (por ejemplo `/loki/api/v1/labels`) |

Trazas y logs se guardan 48 h. La configuración está en `observability/`.

---

## Postgres

El del lab: el contenedor `lambdaorm-tpch-postgres-1`, con los recursos fijos (8 CPU, 8 GB) y afinado para lecturas
grandes (`shared_buffers` 2 GB, `work_mem` 64 MB).

| Dato | Valor |
| --- | --- |
| **Host** | `127.0.0.1` |
| **Puerto** | `55440` |
| **Usuario** | `tpch` |
| **Contraseña** | `tpch-lab-postgres` |
| **Bases** | `tpch_sf0_1` (167 MB), `tpch_sf1` (1,6 GB), `tpch_sf10` (15 GB); `tpch` es la base vacía del contenedor |
| **URL** | `postgresql://tpch:tpch-lab-postgres@127.0.0.1:55440/tpch_sf1` |
| **Conexión de λORM** (`ORM_TPCH_CNX`) | `{"host":"127.0.0.1","port":55440,"user":"tpch","password":"tpch-lab-postgres","database":"tpch_sf1","max":10}` |
| **Volumen** | `lambdaorm-tpch_postgres` |

Las filas de cada base (SF = 1, las otras escalan: ×0,1 o ×10):

| Tabla | Filas (SF 1) |
| --- | --- |
| `region` / `nation` | 5 / 25 (fijas) |
| `supplier` | 10 000 |
| `customer` | 150 000 |
| `part` | 200 000 |
| `partsupp` | 800 000 |
| `orders` | 1 500 000 |
| `lineitem` | ~6 000 000 |

`psql` dentro del contenedor (no pide contraseña):

```bash
docker exec -it lambdaorm-tpch-postgres-1 psql -U tpch -d tpch_sf1
```

Las conexiones de la gateway se ven en `pg_stat_activity` con `application_name = 'tpch-lab-gateway'`; las de las
medidas, con `tpch-lab-lambdaorm`.

---

## Las medidas

| Dato | Valor |
| --- | --- |
| **Comando** | `npm run stress -- --sf 10 --profile full` (o `--profile quick`, `--only s1,s3`) |
| **Escenarios** | S1 lecturas grandes, S2 memoria en una lectura larga, S3 streams a la vez, S4 backpressure ([README.md](README.md#qué-mide)) |
| **Reporte** | `npm run report` → `reports/summary.md`; las corridas que valen la pena, en `reports/RESULT_<fecha>_<qué>.md` |
| **Últimas** | [RESULT_2026-12-08_lib-7.1.1.md](reports/RESULT_2026-12-08_lib-7.1.1.md) (completa), [RESULT_2026-12-09_lib-7.1.3.md](reports/RESULT_2026-12-09_lib-7.1.3.md) (S3) |
| **λORM del fuente** | `TPCH_LAMBDAORM_PATH=<core>/packages/lib npm run stress …` (después de `pnpm build` en core) |

Las medidas usan λORM directamente, no la gateway: para medir, `npm run ide:stop` antes.

---

## Docker

| Contenedor | Qué es | Puerto |
| --- | --- | --- |
| `lambdaorm-tpch-postgres-1` | Postgres 17 con las bases de TPC-H | 55440 |
| `lambdaorm-tpch-data-gateway-node-1` | La gateway, desde `packages/data-gateway-node/src` (tsx) | 19890 REST, 19891 MCP, 19892 management, 19893 WebSocket |
| `lambdaorm-tpch-data-gateway-1` | La gateway Rust, desde `packages/data-gateway` (`cargo run --release`) | 19894 REST, 19895 MCP, 19896 management, 19897 WebSocket |
| `lambdaorm-tpch-data-gateway-ide-1` | El IDE, compilado de `packages/ui` y `packages/ide` al arrancar | 18398 |
| `lambdaorm-tpch-grafana-1` | Grafana | 19400 |
| `lambdaorm-tpch-prometheus-1` | Prometheus | 19490 |
| `lambdaorm-tpch-postgres-exporter-1` | Las métricas de Postgres (todas las bases) | 19487 |
| `lambdaorm-tpch-otel-collector-1` | El colector OTLP: trazas a Tempo, logs a Loki | 19418, 19417 |
| `lambdaorm-tpch-tempo-1` | Las trazas | 19420 |
| `lambdaorm-tpch-loki-1` | Los logs | 19410 |

Todos menos Postgres están en la red del host (`network_mode: host`), así que `127.0.0.1` es el de esta máquina.
Postgres publica su puerto en `127.0.0.1:55440`. Un servicio solo:
`docker compose -f compose.yaml -p lambdaorm-tpch --profile ide up -d <servicio>`, `restart <servicio>` o
`stop <servicio>`, con el nombre del servicio (`data-gateway-node`, `grafana`…).

### Si algo no anda

| Síntoma | Qué revisar |
| --- | --- |
| La gateway no arranca | `docker logs lambdaorm-tpch-data-gateway-node-1` (Rust: `…-data-gateway-1`): un `invalid configuration` o un `SchemaError` dice qué línea del YAML. ¿Está `healthy` Postgres? |
| `tpch` en `error`, `database "tpch_sfN" does not exist` | Esa base no está cargada: `npm run setup:tpch -- --sf N` ([README.md](README.md#correrlo)) |
| `address already in use` al levantar un contenedor | Otro proceso tomó ese puerto por un momento (como puerto efímero de un cliente): esperar unos segundos y volver a correr `npm run ide` |
| `429 TooManyRequestsError` en una lectura | Ya hay 5 streams abiertos (`server.maxStreams`): esperar o subirlo en `data-gateway.config.yaml` (por debajo del `max` del pool) |
| El IDE no carga | Está compilando (1 minuto): `docker logs -f lambdaorm-tpch-data-gateway-ide-1` |
| El dashboard está vacío | Todavía no se usó la gateway, o el rango de tiempo es otro (arriba a la derecha) |
