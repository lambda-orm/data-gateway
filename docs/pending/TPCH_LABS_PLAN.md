# Labs TPC-H: λORM contra otros ORMs y a millones de filas (plan)

> 2026-12-08. Cómo crear y llevar adelante los dos laboratorios de
> [especificaci_n_de_laboratorios_de_rendimiento_para_orm.md](especificaci_n_de_laboratorios_de_rendimiento_para_orm.md)
> (la especificación, en adelante **la spec**): **Lab 1**, λORM frente a Drizzle, Prisma, TypeORM y `pg` sobre TPC-H
> SF=1; **Lab 2**, `executeStream` de λORM a millones de filas sobre TPC-H SF=10. Sobre `@lambdaorm/lib` 7.1.x (PF1 pool,
> PF6 includes en paralelo, PF9 `executeStream`).

## Estado

- **Lab 2: en `lab/tpch` de este repo** (decidido el 2026-12-08), con λORM de npm (la versión de la gateway), no en
  core. F1 (la base, SF=0,1 / 1 / 10) y F4 (S1–S4, telemetría, reporte) están hechos; ver su
  [README](../../lab/tpch/README.md). La primera corrida completa en SF=10 (2026-12-08, lib 7.1.1, 54 min) está en
  [`lab/tpch/reports/RESULT_2026-12-08_lib-7.1.1.md`](../../lab/tpch/reports/RESULT_2026-12-08_lib-7.1.1.md), con su
  lectura. F6: los hallazgos están en core `docs/roadmap/PERFORMANCE.md` (§2.6, PF19, PF20); PF19 salió en
  `@lambdaorm/lib` 7.1.3. El lab puede usar λORM del fuente (`TPCH_LAMBDAORM_PATH`) para medir un cambio antes de
  publicarlo.
- **Lab 1:** sin empezar; la ubicación de §1 sigue abierta (con el Lab 2 acá, puede ir también en `lab/tpch`, sobre la
  misma base SF=1).
- **Hallazgos del Lab 2 para core** (detalle en el RESULT):
  1. **Bloqueo del pool en `executeStream` con includes:** el cursor toma una conexión y las includes de cada lote
     piden otra con un `acquire` que espera. Con 10 streams (el pool por defecto) se bloquean todos hasta el timeout;
     con 8 fallan 6. Afecta a la gateway: unos pocos NDJSON con includes bloquean el pool del schema. Es lo más
     urgente: correr las includes en la conexión del cursor en PostgreSQL, y no esperar una segunda conexión mientras
     se retiene la del cursor en los otros motores. **Hecho** en core (PF19, `@lambdaorm/lib` 7.1.3), medido con el
     lab desde el fuente y desde npm (`lab/tpch/reports/RESULT_2026-12-09_lib-7.1.3.md`). En la gateway, lib 7.1.3 y
     `server.maxStreams` (`PENDINGS.md` E6, hecho).
  2. `JSON.stringify` es la mitad del tiempo de un stream; las fechas `date` salen como `Date` (ISO con hora). Que
     salgan como `"YYYY-MM-DD"` sería más barato y más correcto.
  3. Un proceso se satura en ~18 000 pedidos/s con includes a partir de 4 streams (el hilo principal).
  4. `.page()` siempre agrega `ORDER BY` por la clave (un recorrido del índice, no secuencial).

## 1. Dónde vive

Es un lab de **λORM como librería** (la fase 2 de core `docs/roadmap/PERFORMANCE.md`: λORM en Node, lo más performante
usado directo). La regla vigente es que la performance de λORM se mide **en core, desde el fuente, antes de publicar
lib** (§6.1 de PERFORMANCE.md); el gateway se mide después, en `lab/neondatabase` de este repo.

**Propuesta:** un paquete privado del workspace de core, `packages/benchmarks` (`"private": true`, nombre
`@lambdaorm/benchmarks`), y no un lab dentro de `packages/lib/src/dev/labs/`:

- Drizzle, Prisma, TypeORM, DuckDB y `pg-cursor` quedan en las dependencias de ese paquete, no en las de `lib`.
- Depende de `@lambdaorm/lib: workspace:*` (el fuente). Con `LAMBDAORM_FROM=npm` el runner carga en cambio una versión
  publicada (`@lambdaorm/lib-published` como alias npm de la última versión): el antes y el después de un cambio en la
  misma máquina y la misma hora, como el A/B de la fase 2.
- Postgres en `127.0.0.1:55440` (55430–55439 ya los usan otros labs), proyecto compose `lambdaorm-tpch`.

Una extensión opcional (§8) lleva el Lab 2 al gateway (NDJSON) en este repo, sobre la misma base.

> **A decidir:** si el Lab 1 se publica (un benchmark contra otros ORMs suele querer ser público y core es privado),
> el paquete puede salir después a un repo público propio (`lambda-orm/benchmarks`) sin cambios: solo cambia
> `workspace:*` por la versión de npm.

## 2. Lo que la spec da por hecho y hay que ajustar

| La spec dice | Lo que hay | Cómo queda en el plan |
| --- | --- | --- |
| λORM "ejecuta el flujo directo a `.jsonl.gz`" | `orm.executeStream(query, data, { batchSize })` da un `AsyncGenerator` de lotes (cada lote con sus includes); no escribe archivos | El lab escribe JSONL + gzip con **el mismo pipeline para todas las herramientas** (`Readable.from` → serializador → `zlib.createGzip` → archivo). Es más justo: se compara la lectura, no el writer |
| "Exactamente el mismo `pg.Pool`" | λORM tiene su propio pool en el adapter (PF1); Prisma usa `pg` solo con `@prisma/adapter-pg`; TypeORM arma el suyo (`extra.max`) | El **mismo `max`** (10) y los mismos timeouts en cada uno, no la misma instancia. Prisma con `@prisma/adapter-pg` (sin el motor en Rust: mide lo mismo que los otros, el driver `pg`) y, aparte, una fila "Prisma (engine)" si se quiere |
| `o.customer.include(c => c.nation)` | Las includes anidadas existen (`p.details.include(…)`); las relaciones se declaran en el hijo con `target` | Modelo TPC-H en `lambdaORM.yaml` con las inversas (`Customers.orders`, `Orders.lineItems`) por `target` |
| "La misma estructura JSON" | Cada ORM hidrata distinto (Prisma `Decimal`, `Date`; `pg` da `numeric` como string) | **Nombres:** los cinco modelos usan los mismos nombres camelCase (`custKey`, `totalPrice`…) mapeados a las columnas TPC-H, así la forma coincide sin transformar. **Valores:** un `replacer` común del serializador (decimales a número con 2 decimales, fechas `YYYY-MM-DD`). Los hijos, en un orden fijo (`sort` por clave) |
| Streaming en los otros ORMs | Prisma y Drizzle no tienen cursor; TypeORM `.stream()` da filas crudas sin relaciones; `pg` tiene `pg-cursor` | Modo B: λORM `executeStream`; `pg` con `pg-cursor` + sus hijos por lote; Drizzle, Prisma y TypeORM con **paginación por clave** (`where key > last order by key limit 1000`) y sus includes por página. Se dice en el reporte qué hace cada uno |
| `lineitem` con FK a `partsupp` | Clave compuesta; λORM las soporta (`Titles`) | La relación `LineItems → PartSupps` queda fuera de los casos (no la pide ninguno) |
| Desglose consulta / JSONL / gzip por etapa | El gzip corre en el threadpool, en paralelo con la lectura: cronometrarlo dentro del pipeline no da su costo | **Por ablación:** la misma lectura a `/dev/null` (solo leer), + serializar a `/dev/null`, + gzip nivel 1, 4 y 6 a archivo. La diferencia entre corridas es el costo de cada etapa |
| S3 con 16 streams | Un stream de PostgreSQL es un `DECLARE … CURSOR` en una transacción: tiene su conexión mientras dura; sus includes pueden pedir otra | Con `max` 10 y N ≥ 10 se espera cola: es un hallazgo, no un error del lab. Correr S3 con `max` 10 y con `max` 2·N, y anotar `pg_stat_activity` |

## 3. Estructura

```text
core/packages/benchmarks/
├── package.json             # setup:tpch, bench:lab1, bench:lab2, bench:report, test (equivalencia)
├── docker-compose.yaml      # Postgres 17 afinado, 127.0.0.1:55440, volumen tpch-data; perfil seed con DuckDB
├── README.md                # cómo correrlo (como el del lab neondatabase)
├── data/
│   ├── sql/tpch-schema.sql      # 8 tablas sin índices; tpch-indexes.sql: PK, FK, índices de relación
│   └── scripts/
│       ├── generate-tpch.ts     # DuckDB dbgen(sf) → CSV en ./data/csv/sf<N>/ (no va a git)
│       ├── load-postgres.ts     # una base por SF (tpch_sf1, tpch_sf10): COPY, índices, VACUUM ANALYZE, conteos
│       └── verify.ts            # conteos esperados por tabla y SF; falla si no coinciden
├── src/
│   ├── harness/                 # común a los dos labs
│   │   ├── sampler.ts           # RSS/heap/external cada 25 ms (lab 1) o 200 ms (lab 2), event loop p99
│   │   ├── gc.ts                # PerformanceObserver('gc'): minor/major, pausa total
│   │   ├── fork.ts              # un proceso por (herramienta, caso): child_process.fork + IPC del resultado
│   │   ├── jsonl.ts             # serializador común (replacer) + pipeline gzip
│   │   ├── canonical.ts         # forma canónica para la equivalencia (orden, tipos) + hash
│   │   └── env.ts               # máquina, Node, versiones de cada ORM, commit de core (+changes), SF
│   ├── tools/                   # un adapter por herramienta, la misma interfaz
│   │   ├── tool.ts              # interface Tool { init, end, pointLookup, filteredList, nestedGraph, aggregate, bulk(mode) }
│   │   ├── lambdaorm/ (lambdaORM.yaml + index.ts)
│   │   ├── drizzle/   (schema.ts + index.ts)
│   │   ├── prisma/    (schema.prisma + index.ts)
│   │   ├── typeorm/   (entities/ + index.ts)
│   │   └── pg/        (index.ts: SQL a mano, la línea de base)
│   ├── lab1/ cases/01…05.ts, run-lab1.ts
│   └── lab2/ scenarios/s1…s4.ts, run-lab2.ts
├── tests/equivalence.spec.ts    # Jest: las cinco herramientas dan lo mismo en cada caso
├── results/                     # <fecha>_<lab>.json y timeseries (no van a git)
└── reports/                     # summary.md y RESULT_<fecha>_<qué>.md (sí van a git)
```

## 4. Fases

Cada fase termina con algo que corre. La rama en core: `feature/tpch-labs` desde `develop`, con su ticket.

### F0. Esqueleto y decisiones (½ día)

1. Confirmar la ubicación (§1) y abrir el ticket.
2. `packages/benchmarks` con `package.json` privado, `tsconfig` (strict, `tsx` para correr), ESLint del repo, Jest.
3. Fijar versiones exactas (sin `^`) de `drizzle-orm`, `prisma`/`@prisma/client`/`@prisma/adapter-pg`, `typeorm`,
   `pg`, `pg-cursor`, `@duckdb/node-api`: un benchmark con versiones flotantes no se puede repetir.

### F1. La base TPC-H (1–2 días)

1. **Compose:** `postgres:17` (como el lab neondatabase), `command` con `shared_buffers=2GB`, `work_mem=64MB`,
   `maintenance_work_mem=512MB`, `max_connections=100`, además `max_wal_size=8GB` y `checkpoint_timeout=30min` (para la
   carga), `shm_size: 2g`, `cpus`/`mem_limit` explícitos (por ejemplo 8 CPU, 8 GB: la máquina tiene 28 y 31 GB; el
   runner queda con el resto). Volumen `tpch-data`: no se regenera entre corridas.
2. **Generar:** `generate-tpch.ts --sf 1|10` con DuckDB (`INSTALL tpch; LOAD tpch; CALL dbgen(sf = N)`, luego
   `COPY <tabla> TO 'csv/sfN/<tabla>.csv' (HEADER false, DELIMITER '|')`). SF=10 son ~11 GB de CSV; hay 284 GB libres.
3. **Cargar:** `load-postgres.ts --sf N` crea la base `tpch_sfN` (SF=1 y SF=10 conviven en el mismo Postgres), las tablas
   **sin** índices ni FK, `COPY … FROM STDIN` con `pg-copy-streams` en el orden de la spec, después
   `tpch-indexes.sql` (PK, FK, índices de `c_nationkey`, `o_custkey`, `l_orderkey`, `l_partkey`, `l_suppkey`,
   `ps_partkey`, `ps_suppkey`, y `o_orderdate`, `l_shipdate` para los casos 02 y 04) y `VACUUM ANALYZE`.
4. **Verificar:** `verify.ts` compara los conteos con los de TPC-H (`orders` = 1 500 000·SF, `lineitem` ≈ 6 001 215 en
   SF=1 y 59 986 052 en SF=10, etc.) y anota el tamaño de la base (`pg_database_size`).
5. `npm run setup:tpch` = up + generate + load + verify para SF=1; `setup:tpch -- --sf 10` para el Lab 2. Si la base ya
   está cargada y verificada, no hace nada.

Hecho cuando: `setup:tpch` desde cero deja las dos bases verificadas, y una segunda corrida tarda segundos.

### F2. Los cinco modelos y la equivalencia (2–3 días)

1. **λORM:** `lambdaORM.yaml` con `Regions`, `Nations`, `Suppliers`, `Parts`, `PartSupps`, `Customers`, `Orders`,
   `LineItems` (PK compuesta `orderKey, lineNumber`), las relaciones en el hijo con `target` para las inversas, y el
   mapping a las columnas TPC-H (`c_custkey` → `custKey`…), como el `lambdaORM.yaml` del lab neondatabase. Read only:
   nunca `stage push`.
2. **Drizzle** (`pgTable` + `relations`, `db.query.*.findMany({ with })` para el grafo), **Prisma** (`schema.prisma` con
   `@map`/`@@map`, `prisma generate` en `postinstall`, sin `migrate`), **TypeORM** (entidades con `@Column({ name })`,
   `synchronize: false`), **pg** (SQL a mano; el grafo con una consulta por nivel y `= ANY($1)`, como lo haría alguien a
   mano: es la línea de base del driver, no una consulta "ideal").
3. **Interfaz común** `Tool` (§3): cada caso es un método; el runner no sabe qué herramienta corre.
4. **Equivalencia** (`tests/equivalence.spec.ts`, `npm test`): para cada caso y herramienta, el resultado pasa por
   `canonical.ts` (claves ordenadas, hijos por clave, decimales y fechas normalizados) y se compara el hash y el conteo de
   filas (y de hijos por nivel) con los de `pg`. Para el caso 05 modo B, se compara el JSONL descomprimido. **El runner
   del Lab 1 corre esta verificación antes de medir y no mide si falla** (criterio 2 de la spec).

Hecho cuando: `npm test` pasa con las cinco herramientas en los cinco casos (con los tamaños chicos: 1 000 clientes,
100 000 pedidos).

### F3. El Lab 1 (2–3 días)

1. **Casos** (`src/lab1/cases/`), lo que pide la spec, con los parámetros fijos y en el archivo del caso:
   - 01 por PK: 1 000 secuenciales y 1 000 en lotes de 20 concurrentes (`Promise.all`), claves de una lista fija
     (semilla), no aleatorias en cada corrida.
   - 02 `orders` por estado y rango de fechas, `order by totalPrice desc`, `limit 500`.
   - 03 el grafo: 1 000 y 10 000 clientes con `nation → region` y `orders → lineItems → part + supplier`. En λORM:
     `Customers.filter(p => p.custKey <= max).include(p => [p.nation.include(n => n.region),
     p.orders.include(o => o.lineItems.include(l => [l.part, l.supplier]))])`. Registrar además **cuántas consultas
     SQL** manda cada ORM (contadas envolviendo `pg.Client.prototype.query`, como lo hace el lab neondatabase para PF6):
     ahí se ve el N+1 o la explosión cartesiana.
   - 04 la Q1 de TPC-H reducida: `group by returnFlag, lineStatus` con `sum`, `avg`, `count` en un rango de
     `shipDate`.
   - 05 100 000 y 300 000 pedidos con sus líneas, modo A (array + `JSON.stringify` a archivo) y modo B (streaming, §2).
2. **Runner** `run-lab1.ts`: por cada (herramienta, caso, tamaño) un `fork` nuevo con `--max-old-space-size=4096` y
   `--expose-gc`; dentro, `init`, 3 calentamientos (1 en 05/300k), `gc()`, y 10 medidas (5 en 05/300k). Orden de las
   herramientas rotado en cada ronda (no siempre λORM primero). Mide `firstRowsMs` (en los casos sin stream, el tiempo
   hasta tener el resultado: se aclara en el reporte), p50/p95 del total, pico de RSS y heap (muestreo 25 ms),
   `rowCount`, `outputBytes`, `sqlQueries`.
3. Escribe `results/<fecha>_lab1.json` con `env.ts` (máquina, versiones, commit, SF).

Hecho cuando: `npm run bench:lab1` corre sin intervención y deja su JSON. Tiempo esperado de una corrida: ~30–60 min.

### F4. El Lab 2 (3–4 días)

Sobre `tpch_sf10`, solo λORM (y `pg` con `pg-cursor` como techo del driver en S1, para saber cuánto agrega λORM).

1. **Telemetría** (`harness/`): serie cada 200 ms a `results/<fecha>_<escenario>_timeseries.json` (`timestamp`,
   `rowsProcessed`, `rssMb`, `heapUsedMb`, `externalMb`, `eventLoopDelayP99Ms` con `monitorEventLoopDelay`), GC por
   tipo con su pausa total, y cada 1 s una fila de `pg_stat_activity` de la base (estado de la conexión del cursor:
   `active` o `idle in transaction`).
2. **S1 flat:** `LineItems` con `.page(1, n)` o un filtro por clave para 0,5 / 1 / 5 / 15 / 60 M, a `/dev/null` y a
   `.jsonl.gz`, con `batchSize` 1 000 y 10 000. La ablación de §2 (leer / + serializar / + gzip 1, 4, 6) se corre en
   5 M. Criterio de "memoria plana": el heap después del primer GC mayor no sube más de un margen (por ejemplo 20 %)
   entre el 10 % y el 100 % de las filas.
3. **S2 nested:** `Orders.include(o => [o.customer.include(c => c.nation), o.lineItems.include(l => l.part)])` con
   0,1 / 0,5 / 1,5 / 5 M pedidos a `.jsonl.gz`. Lo que importa: si el heap crece con el total (el merge de includes
   reteniendo algo entre lotes) o queda acotado al lote.
4. **S3 concurrencia:** N ∈ {1, 2, 4, 8, 16} streams de 300 000 pedidos con líneas, en el mismo proceso. Con `max` 10 y
   con `max` 2·N. Por N: `firstRowsMs` y total de cada uno (p50, máximo), event loop p99, pico de RSS, CPU del proceso
   (`process.cpuUsage`). El punto de saturación: donde el throughput total deja de subir.
5. **S4 backpressure:** 1 M pedidos con includes a un `Writable` lento (5 MB/s, o 20 ms cada 64 KB) con `pipeline`.
   Verificar con la serie que el heap queda plano mientras el consumidor frena y, en `pg_stat_activity`, que la
   conexión queda `idle in transaction` (λORM no hace `FETCH` mientras nadie pide el lote siguiente). Un control: el
   mismo consumidor lento con un productor que no espera `drain`, para que se vea la diferencia.
6. `run-lab2.ts`: un `fork` por escenario y tamaño; `results/<fecha>_lab2.json`.

Hecho cuando: `npm run bench:lab2` corre completo. Es largo (60 M filas, S2 con 5 M pedidos): `--only s1,s3` y
`--max-rows` para corridas parciales.

### F5. El reporte (1 día)

`npm run bench:report` (como `scripts/summary.mjs` del lab neondatabase) arma `reports/summary.md` desde los JSON:

- **Lab 1:** una tabla por caso: herramienta, `firstRows`, p50, p95, pico RSS, pico heap, consultas SQL, bytes. Con la
  máquina y las versiones arriba.
- **Lab 2:** la curva de S1 y S2 (filas → tiempo, filas/s, MB/s, heap estable), la tabla de S3 por N con el punto de
  saturación, el resultado de S4 (y su control), el desglose de etapas por ablación. Los gráficos, desde las series
  (SVG generados por el script, o una tabla si alcanza).
- Los números que importan se copian a `reports/RESULT_<fecha>_<qué>.md` (sí va a git), como en los otros labs.

### F6. Llevarlo adelante (siempre)

1. **Primera corrida completa** y lectura: cada cosa donde λORM sale peor que Drizzle/TypeORM o que la línea de base
   `pg` por más de lo que explica el trabajo extra (hidratación, includes) es un punto nuevo **PF19, PF20…** en core
   `docs/roadmap/PERFORMANCE.md`, con lo medido.
2. Cada PF se trabaja como §6.1: corrida antes, cambio, corrida después (A/B con `LAMBDAORM_FROM=npm` contra el fuente),
   `RESULT_<fecha>_despues-<PF>.md`, recién entonces el changeset y el release de lib.
3. Antes de cada release de lib: el lab neondatabase (como hasta ahora) + **Lab 1 con SF=1** (~1 h). El Lab 2 completo,
   antes de un release que toque `executeStream`, includes, el adapter de PostgreSQL o el pool.
4. Cuando una versión de lib se publica, subir las versiones de los otros ORMs solo a propósito (y anotarlo): si no, el
   reporte mezcla dos cambios.

## 5. Reglas para que sea justo y repetible

- Un proceso por medición; nada compartido entre herramientas salvo Postgres.
- Postgres caliente para todos: antes de cada ronda, una lectura completa de las tablas del caso
  (`pg_prewarm` o un `count(*)`), así la primera herramienta no paga el disco.
- Misma consulta lógica, mismos índices, mismo `max` del pool, mismo serializador y mismo gzip.
- Cada herramienta usada **como se usa normalmente** (su API idiomática), sin trucos que nadie escribiría; si hay dos
  formas comunes (Drizzle relational vs query builder), las dos, como filas aparte.
- Nada de umbrales de aprobación en el Lab 1: es una comparación. Los controles (como `test.failing` del lab
  neondatabase) quedan para el Lab 2: memoria plana en S1/S2/S4.
- El reporte lleva siempre la máquina, Node, Postgres, las versiones y el commit; los resultados en crudo quedan en
  `results/` aunque no vayan a git.

## 6. Riesgos

| Riesgo | Qué hacer |
| --- | --- |
| La carga de SF=10 tarda (60 M líneas + índices: del orden de 15–30 min) | Una vez, en el volumen; `verify.ts` evita recargar |
| 10 000 clientes con todo el grafo no entra en el heap de algún ORM | Es un resultado: se anota como "no completa" con su error, no se sube el heap para uno solo |
| Prisma con el motor y con `adapter-pg` dan números muy distintos | Las dos filas, cada una dicha |
| S3 bloquea el pool (cada stream tiene una conexión; las includes piden otra) | Es justo lo que hay que encontrar: anotar con qué N y `max` pasa, y si es un deadlock (nunca termina) abrir un PF |
| El ruido de la máquina (otros procesos, temperatura) | Mediana de rondas, orden rotado, A/B en la misma hora; anotar la carga de la máquina al empezar |

## 7. Entregables (los de la spec)

1. `npm run setup:tpch`, `npm run bench:lab1`, `npm run bench:lab2` sin intervención (y `bench:report`).
2. La equivalencia automática antes de medir (`npm test` y dentro de `bench:lab1`).
3. `reports/summary.md` con la tabla del Lab 1 y la curva, la saturación y el backpressure del Lab 2.
4. Además: los PF nuevos en core `PERFORMANCE.md` con lo medido, y el README del paquete.

## 8. Opcional: el Lab 2 por el gateway

Los mismos escenarios S1–S4 contra el gateway desde el fuente (como `lab/neondatabase/bench`), con
`Accept: application/x-ndjson` y `Accept-Encoding: gzip` (PF9 del gateway), el schema TPC-H del Lab 2 en un workspace
y Postgres de `127.0.0.1:55440`. Mide lo que agrega el gateway (edge, worker, canal con `pull`, compresión) sobre
λORM solo. Si se hace: `lab/tpch/` en este repo, después de F4.
