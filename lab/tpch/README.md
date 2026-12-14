# El laboratorio TPC-H: λORM a millones de filas

El **Laboratorio 2** de [docs/pending/TPCH_LABS_PLAN.md](../../docs/pending/TPCH_LABS_PLAN.md): `orm.executeStream` de
λORM (`@lambdaorm/lib` de npm, la versión que usa la gateway) sobre **TPC-H SF=10** en Postgres 17 (15 M pedidos, 60 M
líneas), para ver hasta dónde la memoria queda plana, dónde está el cuello de botella (Postgres, λORM, `JSON.stringify`,
gzip) y cómo responde con varios streams a la vez y con un consumidor lento.

El Laboratorio 1 (λORM contra Drizzle, Prisma, TypeORM) no está acá: ver el plan.

## Correrlo

Desde `lab/tpch`, después de `pnpm install` en la raíz:

```bash
npm run up                              # Postgres 17 en 127.0.0.1:55440 (compose.yaml)
npm run setup:tpch -- --sf 10           # una vez: DuckDB genera TPC-H, COPY, índices, VACUUM ANALYZE (~10 min, ~25 GB)
npm run stress                          # todos los escenarios en SF=10 (perfil full: largo, ver abajo)
npm run report                          # reports/summary.md de la última corrida
npm run down                            # la base queda en el volumen: `down -v` la borra
```

Para probar el lab en minutos: `npm run setup:tpch -- --sf 0.1` y `npm run stress -- --sf 0.1` (perfil `quick`: las
mismas formas con tamaños chicos). SF=1 también se carga (`--sf 1`, 30 s). Cada scale factor es su base (`tpch_sf10`,
`tpch_sf1`, `tpch_sf0_1`), en el mismo Postgres; `setup:tpch` no recarga una base completa (`--force` sí).

Las opciones de `npm run stress --`:

| Opción | Qué |
| --- | --- |
| `--sf 10` | La base (por defecto 10, o `TPCH_SF`) |
| `--profile full\|quick` | Los tamaños: `full` los de la spec (por defecto con SF ≥ 10), `quick` chicos |
| `--only s1,s3` | Solo esos escenarios |
| `--max-rows 5000000` | Saltea las medidas de más filas (o pedidos) que eso: una corrida parcial |
| `--label "lib 7.1.1"` | Un texto para el reporte |

`npm run report -- <corrida> --out reports/RESULT_<fecha>_<qué>.md` escribe el reporte de otra corrida, o a otro archivo.

**λORM desde el fuente:** con `TPCH_LAMBDAORM_PATH=<core>/packages/lib` (después de `pnpm build` en core), las medidas
usan ese λORM en vez del de npm, y el reporte dice cuál (versión, ruta, commit). Sirve para medir un cambio de λORM antes
de publicarlo, contra la versión de npm en la misma máquina y la misma hora.

## El gateway, el IDE y la observabilidad

Para mirar los datos del lab con la Data Gateway y su IDE (desde el fuente de este repositorio, como `lab/ilusor`). Hay
dos gateways sobre la misma configuración, cada una con sus puertos: la de Node y `data-gateway` (λORM en Rust,
con las crates de crates.io; compila la primera vez). Todos los accesos (direcciones, puertos, la base, Grafana) están en [DEPLOY.md](DEPLOY.md):

```bash
npm run ide              # perfil ide de compose.yaml: Postgres, los dos gateways, el IDE y la observabilidad
TPCH_SF=10 npm run ide   # sobre tpch_sf10 (por defecto tpch_sf1; también 0_1)
npm run ide:stop         # baja el gateway y el IDE (Postgres y la observabilidad siguen)
npm run down             # baja todo (los datos quedan en los volúmenes)
```

| Qué | Dónde |
| --- | --- |
| IDE | http://127.0.0.1:18398, una conexión a cada gateway: management `127.0.0.1:19892` (Node) y `127.0.0.1:19896` (Rust) |
| Gateway (Node) | http `http://127.0.0.1:19890/tpch`, MCP `:19891/tpch/mcp`, WebSocket `ws://127.0.0.1:19893/tpch` |
| Gateway (Rust, `packages/data-gateway`) | http `http://127.0.0.1:19894/tpch`, MCP `:19895/tpch/mcp`, WebSocket `ws://127.0.0.1:19897/tpch` |
| Grafana | http://127.0.0.1:19400, dashboard `tpch lab`: el gateway, λORM, su pool y Postgres; trazas en Tempo y logs en Loki |
| Prometheus | http://127.0.0.1:19490 (el `/metrics` del gateway y `postgres_exporter` en 19487, todas las bases) |

Todos los transportes piden credenciales (API key, Bearer o Basic) y cada usuario llega solo a lo que le dan sus roles: `lab` (`tpch-lab-key`, o `lab` / `tpch-lab`) tiene todo; los demás usuarios, uno por rol de las vistas `default` y `products`, están en [DEPLOY.md](DEPLOY.md#usuarios). Es un lab local en 127.0.0.1. El schema `tpch` tiene `server.maxStreams: 5`
(la mitad del pool): una lectura de pedidos con sus líneas son millones de filas, va en streaming
(`Accept: application/x-ndjson`). La configuración está en `data-gateway.config.yaml` y la observabilidad en
`observability/` (la de `lab/ilusor` con otros puertos). No correr `npm run stress` con el gateway en uso: las medidas
comparan corridas con la máquina quieta.

## Qué mide

Cada medida corre en un **proceso propio** (`stress/worker.ts`, `--max-old-space-size=4096 --expose-gc`): calienta la
consulta (la compila y abre la conexión), hace un GC y mide. Las filas las escribe el lab con el mismo código para
todos (`stress/harness/sinks.ts`): `executeStream` da lotes, no escribe archivos.

| Escenario | Consulta | Qué controla |
| --- | --- | --- |
| **S1** streaming plano | `LineItems.page(1, n)`, n de 500 000 a 60 M, a `/dev/null` (JSONL) y a `.jsonl.gz` (gzip 1) | Filas/s y MB/s, primeras filas, que el heap no crezca con n |
| S1 etapas | 5 M filas: solo contar, JSONL, gzip 1, 4 y 6 | El costo de leer, de serializar y de cada nivel de gzip, por diferencia |
| S1 lote | 5 M filas con lotes de 10 000 | Lotes más grandes: ¿más rápido?, ¿cuánta memoria? |
| S1 pg solo | El mismo SQL con el mismo cursor en `pg`, sin parsers | El techo del driver: lo que agrega λORM |
| **S2** grafo | `Orders.include(p => [p.customer.include(c => c.nation), p.lineItems.include(l => l.part)])`, de 100 000 a 5 M pedidos, a `.jsonl.gz` | Que el merge de las includes no retenga nada entre lotes |
| **S3** concurrencia | 1, 2, 4, 8, 16 streams de 300 000 pedidos con includes a la vez, pool 10 y pool 3·N | Primeras filas y total por stream, throughput total, event loop, conexiones; el punto de saturación |
| **S4** backpressure | 100 000 pedidos con includes a un consumidor de 5 MB/s, con `pipeline` y sin esperar `drain` (control) | Que λORM no lea (no haga `FETCH`) mientras el consumidor no pide: la conexión `idle in transaction` y la memoria plana |

La telemetría (`stress/harness/telemetry.ts`), cada 200 ms: filas, RSS, heap, external, `arrayBuffers`, p99 del event
loop (`monitorEventLoopDelay`) y CPU; cada GC (minor, major, …) con su pausa (`PerformanceObserver`); cada segundo el
estado de las conexiones de λORM en `pg_stat_activity` (`application_name` `tpch-lab-lambdaorm`).

"Memoria plana": la mediana del heap del último cuarto de la medida menos la del segundo cuarto; el reporte marca ⚠
si sube más de 20 MB o 20 %. En medidas de pocos segundos es ruido (el GC): mirar las grandes.

## JPA contra Hibernate (T4)

En `jpa/`: el proveedor de JPA de la Data Gateway (`packages/client-java/jpa`) contra Hibernate, con **las mismas
clases** (`@Table`/`@Column` sobre las tablas de TPC-H: el proveedor las asocia por el mapping de λORM) y la misma base.
`jpa/run.sh` levanta su propia gateway (la de Rust, `DATA_GATEWAY_IMAGE`; `jpa/data-gateway.config.yaml`, con scripts,
en 19994: la del lab es de solo lectura) sobre una copia de `workspace/tpch`, corre `tpch.Main` con Maven en Docker y
la borra al final. Necesita el Postgres del lab (`npm run up`) y el proveedor instalado (`npm test` de `client-java`).

```bash
TPCH_SF=1 DATA_GATEWAY_IMAGE=flaviorita/data-gateway:latest jpa/run.sh --runs 5   # la tabla, y jpa/results/RESULT_<hora>.md
jpa/run.sh --transport ws --only find,toOne                                     # por WebSocket, solo esas
```

Cada operación en un `EntityManager` nuevo, después de un calentamiento: `find` uno por uno, una consulta de JPQL, la
relación a uno y la colección LAZY de cada resultado (el N+1), `JOIN FETCH`, y las escrituras (200 pedidos con 4 líneas
en una transacción, su update por dirty checking y su delete; quedan en claves más allá de las de TPC-H y se borran).
La medida clave son **los viajes**: las peticiones a la gateway (las cuenta el `traceparent` que el proveedor pide en
cada una) contra las sentencias que Hibernate prepara (sus estadísticas). La lectura de la corrida que se guarda:
[jpa/RESULT_2026-12-12.md](jpa/RESULT_2026-12-12.md).

## Lo que hay que saber

- `.page()` de λORM agrega `ORDER BY` por la clave: las lecturas de S1 son un recorrido del índice de `lineitem`, no
  uno secuencial. Es lo que escribe quien usa λORM; está dicho en el reporte.
- Un stream de PostgreSQL es un `DECLARE … CURSOR` en una transacción: tiene su conexión mientras dura. Con lib 7.1.1,
  las includes de cada lote piden otras conexiones al pool y, con tantos streams como conexiones, se bloquean todos
  ([RESULT_2026-12-08_lib-7.1.1.md](reports/RESULT_2026-12-08_lib-7.1.1.md)). Con el arreglo de core, la primera
  include corre en la conexión del cursor
  ([RESULT_2026-12-08_s3-stream-pool-fix.md](reports/RESULT_2026-12-08_s3-stream-pool-fix.md)): con más streams que
  conexiones, los que sobran esperan y fallan a los 10 s del `connectionTimeoutMillis` del pool. S3 lo mide con pool 10
  y con 3·N. El arreglo salió en lib 7.1.3, la del lab
  ([RESULT_2026-12-09_lib-7.1.3.md](reports/RESULT_2026-12-09_lib-7.1.3.md)); la gateway limita los streams a la vez
  con `server.maxStreams`.
- Las fechas `date` salen como `"1996-03-13T00:00:00.000Z"` y `numeric` como número (los parsers de λORM).
- Los resultados en crudo (`results/`) y las salidas (`out/`, se borran después de medirlas) no van a git; los CSV de
  DuckDB (`data/csv/`) se borran después de la carga (`--keep-csv` los deja).
- Postgres tiene 8 CPU y 8 GB fijos (compose.yaml) para que las corridas se comparen; no correr otra cosa pesada a la vez.

## Estructura

| Archivo | Qué es |
| --- | --- |
| `compose.yaml` | Postgres 17 afinado (`shared_buffers` 2 GB, `work_mem` 64 MB, …), `data/csv` montado en `/tpch`; con el perfil `ide`, el gateway, el IDE y la observabilidad |
| `data-gateway.config.yaml`, `observability/` | El gateway sobre el lab y su observabilidad (Prometheus, el collector OTLP, Tempo, Loki, Grafana) |
| `data/sql/schema.sql`, `indexes.sql` | Las 8 tablas de TPC-H sin claves; las claves, FK e índices después de la carga |
| `data/scripts/setup.ts` | DuckDB `dbgen` → CSV → `COPY` del servidor → índices → `VACUUM ANALYZE` → verificar → marca `lab_tpch` |
| `data/scripts/verify.ts` | Las filas de cada tabla contra las de TPC-H (`npm run verify -- --sf 10`) |
| `data/scripts/db.ts` | Postgres, la base de cada SF, la conexión de λORM (`ORM_TPCH_CNX`, con el `max` del pool) |
| `workspace/tpch/lambdaORM.yaml` | El modelo de λORM: entidades en camelCase sobre las columnas de TPC-H, relaciones con sus inversas |
| `stress/scenarios.ts` | S1–S4 de los perfiles `full` y `quick`, como jobs |
| `stress/run.ts`, `worker.ts` | El runner (un proceso por job) y la medida |
| `stress/harness/` | La telemetría y las salidas (JSONL, gzip, consumidor lento) |
| `stress/report.ts` | `reports/summary.md` |
| `jpa/` | T4: el proveedor de JPA contra Hibernate (`run.sh`, `src/main/java/tpch/`, `RESULT_<fecha>.md`) |
| `reports/` | Los `RESULT_<fecha>_<qué>.md` que se guardan (con su lectura); `summary.md`, el de la última corrida, no va a git |
