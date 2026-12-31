# Accesos del lab TPC-H

Una sección por herramienta, con todos sus datos de conexión juntos.

**Es un lab local:** Postgres 17 con los datos de TPC-H, y las dos gateways (la de Node y `data-gateway`) y el IDE
desde el código de este repositorio.
Todo escucha solo en `127.0.0.1`. Las contraseñas y las keys de acá son fijas y públicas. **Todos los transportes de
la gateway piden credenciales** (REST, MCP, WebSocket y management) y cada usuario llega solo a lo que le dan sus
roles: ver [Usuarios](#usuarios).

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
| Reiniciar la gateway Rust (recompila lo que cambió en `packages/data-gateway`) | `docker compose -p lambdaorm-tpch restart data-gateway` |
| Reiniciar el IDE (después de cambiar `packages/ui` o `packages/ide`) | `docker compose -p lambdaorm-tpch restart data-gateway-ide` |
| Bajar las gateways y el IDE (Postgres y la observabilidad siguen) | `npm run ide:stop` |
| Bajar todo (los datos, las métricas, las trazas y los logs quedan) | `npm run down` |
| Bajar todo y borrar también las bases | `docker compose -f compose.yaml -p lambdaorm-tpch --profile ide down -v` |

- **Cuándo está lista la gateway:** cuando sus logs dicen `edge ready` y http://127.0.0.1:19890/schemas muestra
  `tpch` en `ready`.
- **Cuándo está lista la gateway Rust:** cuando sus logs dicen `management listening`. La primera vez compila
  (unos minutos); la compilación queda en los volúmenes `cargo` y `rust-target`. Las crates de λORM vienen de
  crates.io.
- **El IDE:** arranca recién cuando las dos gateways responden en `/health` (en `compose.yaml` depende de ellas);
  la primera vez espera a que compile la gateway Rust. Después tarda alrededor de un minuto más, porque compila
  `packages/ui` y `packages/ide`. `npm run ide` queda esperando mientras tanto.
- **Cambiar de base:** para pasar a otra con `TPCH_SF`, hay que volver a correr `TPCH_SF=… npm run ide`; recrea la
  gateway.
- **Las medidas:** no correr `npm run stress` mientras se usa la gateway. Las medidas comparan corridas con la máquina
  quieta.

---

## Con el vault y la configuración en un repositorio

Otra forma de levantar el lab: una sola gateway (la Rust, de esta rama) que arranca vacía. Solo recibe el acceso al
[vault de los labs](../vault/README.md); de ahí saca sus variables y dónde está su configuración.

| Para | Comando |
| --- | --- |
| Construir la gateway y el IDE desde el código | `./vault.sh build` |
| Levantar todo (abre el vault; también después de reiniciar la máquina) | `./vault.sh up` |
| Volver a leer el vault y el repositorio | `./vault.sh restart` |
| Ver los logs | `./vault.sh logs` |
| Bajar la gateway y el IDE | `./vault.sh stop` |

La primera vez, después de `../vault/vault.py up`, las variables se escriben en
`~/.config/data-gateway-lab/tpch.vault.yaml` y se cargan con `../vault/vault.py load tpch`: `CNN_TPCH`, `GRAFANA_URL`,
las `LAB_*` de los usuarios, el token del repositorio y `DATA_GATEWAY_REPOSITORY_*`
([SETTINGS.md](../../docs/SETTINGS.md#vault)).
El IDE queda en http://127.0.0.1:18398, con el management en `127.0.0.1:19896`.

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
| **Authentication** | `API key` (header `X-Api-Key`, la key de un usuario) o `Basic` (usuario y password) | lo mismo |

Pasos, para cada una: abrir la dirección → **New connection** → completar los campos de la tabla con un usuario de
[Usuarios](#usuarios) (para todo, `lab`) → **Test** → **Connect**. **Management address** va sin `http://`.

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
| **Autenticación** | en todos los transportes, cualquiera de los tres métodos: `X-Api-Key: <key>`, `Authorization: Bearer <key>` (en el WebSocket, también en el subprotocolo) o Basic (`<usuario>:<password>`) |
| **Sin credenciales** | solo `/health` y `/metrics` (Prometheus); el resto responde `401` |
| **Streams a la vez** | `server.maxStreams: 5` (la mitad del pool de 10); el sexto recibe `429` con `Retry-After` |
| **Configuración** | `data-gateway.config.yaml` |

### Usuarios

Los mismos en las dos gateways (`authorization.users` de `data-gateway.config.yaml`), uno por rol de las vistas del
schema. Cada uno tiene una key (API key o Bearer) y un password (Basic):

| Usuario | Key | Password | Rol | Vista | Qué puede |
| --- | --- | --- | --- | --- | --- |
| `lab` | `tpch-lab-key` | `tpch-lab` | `admin`, `tpch.default` | `default` | Todo: el schema entero (todos sus stages y acciones) y la administración de la gateway (usuarios, seguridad, sesiones, schemas…) |
| `owner` | `tpch-owner-key` | `tpch-owner` | `tpch.default.owner` | `default` (las 8 entidades) | Lee y escribe todo, todos los stages y todas las acciones del schema (modelo, push, scripts…); no la administración de la gateway |
| `reader` | `tpch-reader-key` | `tpch-reader` | `tpch.default.reader` | `default` (las 8 entidades) | Solo lee, en el stage `default` |
| `products-owner` | `tpch-products-owner-key` | `tpch-products-owner` | `tpch.products.owner` | `products` (solo `Parts`) | Lee y escribe `Parts`, en todos los stages, y corre scripts |
| `products-reader` | `tpch-products-reader-key` | `tpch-products-reader` | `tpch.products.reader` | `products` (solo `Parts`) | Solo lee `Parts`, en el stage `default` |

- **Las vistas** están en `workspace/tpch/lambdaORM.yaml` (`infrastructure.views`): `default` con todas las entidades
  y `products` solo con `Parts`, cada una con sus roles `owner` (lee y escribe) y `reader` (solo lee). Los stages y
  las acciones de cada rol, en `orm.schemas[tpch].authorization.roles` de `data-gateway.config.yaml`
  (`default.owner` es implícito: todo).
- **Lo que responde fuera de lo habilitado:** sin credenciales o con una key mala, `401`; `products-owner` pidiendo
  `Orders`, `403 ViewError` (`the entity Orders is not in the view products.owner`); un `reader` que escribe, `403`
  (error de autorización).

Las tres formas de autenticarse, con el mismo usuario:

```bash
curl -s http://127.0.0.1:19890/tpch/execute -H 'X-Api-Key: tpch-reader-key' -H 'Content-Type: application/json' -d '{"query":"Regions.map(p => p.name)"}'
curl -s http://127.0.0.1:19890/tpch/execute -H 'Authorization: Bearer tpch-reader-key' -H 'Content-Type: application/json' -d '{"query":"Regions.map(p => p.name)"}'
curl -s -u reader:tpch-reader http://127.0.0.1:19890/tpch/execute -H 'Content-Type: application/json' -d '{"query":"Regions.map(p => p.name)"}'
```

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
curl -s http://127.0.0.1:19890/tpch/execute -H 'X-Api-Key: tpch-reader-key' -H 'Content-Type: application/json' \
  -d '{"query":"Orders.filter(p => p.orderKey == 1).include(p => [p.customer.map(p => p.name), p.lineItems.map(p => [p.lineNumber, p.quantity, p.extendedPrice])])"}'
```

Una agregación:

```bash
curl -s http://127.0.0.1:19890/tpch/execute -H 'X-Api-Key: tpch-reader-key' -H 'Content-Type: application/json' \
  -d '{"query":"Orders.map(p => { status: p.orderStatus, orders: count(p.orderKey), total: sum(p.totalPrice) })"}'
```

Una lectura grande en streaming (NDJSON, comprimida): 100 000 pedidos con sus líneas, una fila por línea y al final
`{"@end":{"rows":100000}}`:

```bash
curl -s --compressed http://127.0.0.1:19890/tpch/execute -H 'Accept: application/x-ndjson' \
  -H 'X-Api-Key: tpch-reader-key' -H 'Content-Type: application/json' \
  -d '{"query":"Orders.include(p => p.lineItems).page(1, 100000)"}' | wc -l
```

MCP en Claude Code:

```bash
claude mcp add --transport http tpch http://127.0.0.1:19891/tpch/mcp --header "X-Api-Key: tpch-reader-key"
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

El dashboard:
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

## JPA contra Hibernate (T4)

En `jpa/`: el proveedor de JPA de la Data Gateway contra Hibernate sobre las mismas bases
([README.md](README.md#jpa-contra-hibernate-t4)). `jpa/run.sh` levanta **su propia gateway** (la de Rust, un
contenedor suelto, no de compose) sobre una copia de `workspace/tpch`, corre las medidas y la borra al terminar: no
queda nada arriba.

| Dato | Valor |
| --- | --- |
| **Necesita** | Postgres arriba (`npm run up`) y el proveedor instalado (`npm test` en `packages/client-java`) |
| **Correrlo** | `TPCH_SF=1 DATA_GATEWAY_IMAGE=flaviorita/data-gateway:latest jpa/run.sh --runs 5` |
| **Detenerlo** | termina solo; si se cortó a mitad, `docker rm -f tpch-jpa-lab-gateway` |
| **Contenedor** | `tpch-jpa-lab-gateway` (red del host) |
| **API REST** | http://127.0.0.1:19994/tpch/execute |
| **Usuario** | `jpa` (`tpch.default`: lee y escribe todo), key `tpch-jpa-key` en `X-Api-Key` o `Authorization: Bearer`; el proveedor la manda (`lambdaorm.gateway.apiKey`) |
| **WebSocket** | ws://127.0.0.1:19997/tpch (`--transport ws`) |
| **Configuración** | `jpa/data-gateway.config.yaml` (scripts habilitados: el commit de JPA es un script) |
| **Hibernate** | JDBC directo a `127.0.0.1:55440`, usuario `tpch` / `tpch-lab-postgres` |
| **Resultados** | `jpa/results/RESULT_<hora>.md` |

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
| `tpch-jpa-lab-gateway` | Solo mientras corre `jpa/run.sh` (T4): su gateway Rust | 19994 REST, 19997 WebSocket |

Todos menos Postgres están en la red del host (`network_mode: host`), así que `127.0.0.1` es el de esta máquina.
Postgres publica su puerto en `127.0.0.1:55440`. Un servicio solo:
`docker compose -f compose.yaml -p lambdaorm-tpch --profile ide up -d <servicio>`, `restart <servicio>` o
`stop <servicio>`, con el nombre del servicio (`data-gateway-node`, `grafana`…).

### Si algo no anda

| Síntoma | Qué revisar |
| --- | --- |
| La gateway no arranca | `docker logs lambdaorm-tpch-data-gateway-node-1` (Rust: `…-data-gateway-1`): un `invalid configuration` o un `SchemaError` dice qué línea del YAML. ¿Está `healthy` Postgres? |
| `tpch` en `error`, `database "tpch_sfN" does not exist`, o en el IDE `ConnectionError: PostgreSQL tpch: … db error` | Esa base no está cargada: `npm run setup:tpch -- --sf N` ([README.md](README.md#correrlo)) |
| `address already in use` al levantar un contenedor | Otro proceso tomó ese puerto por un momento (como puerto efímero de un cliente): esperar unos segundos y volver a correr `npm run ide` |
| `429 TooManyRequestsError` en una lectura | Ya hay 5 streams abiertos (`server.maxStreams`): esperar o subirlo en `data-gateway.config.yaml` (por debajo del `max` del pool) |
| El IDE no carga | Espera a las gateways (`docker compose -p lambdaorm-tpch ps`: ¿`healthy`?) o está compilando (1 minuto): `docker logs -f lambdaorm-tpch-data-gateway-ide-1` |
| En el IDE, `the IDE can't reach http://127.0.0.1:19896: ECONNREFUSED` | La gateway Rust no escucha todavía (compila) o se cayó: `docker logs lambdaorm-tpch-data-gateway-1` |
| El dashboard está vacío | Todavía no se usó la gateway, o el rango de tiempo es otro (arriba a la derecha) |
