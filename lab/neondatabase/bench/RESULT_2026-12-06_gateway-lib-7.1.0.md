# Gateway con λORM 7.1.0 (2026-12-06)

`bench.mjs` (README.md) con el gateway desde el fuente (la rama `feature/gateway-performance`: PF2, PF3, PF7, PF11,
PF12), Node 24, 28 núcleos, Postgres 17 del lab de core en Docker. **Antes:** `@lambdaorm/lib` 7.0.1 / `base` 6.0.0
(una conexión nueva por ejecución). **Después:** `lib` 7.1.0 / `base` 6.1.0 (PF1: `pg.Pool` con `max` 10; PF4–PF6,
PF10, PF13, PF14). El mismo código del gateway de los dos lados: solo cambia el λORM que carga.

A/B alternado en la misma hora (7.0.1 w1, 7.0.1 w4, 7.1.0 w1, 7.1.0 w4; tres rondas), load de la máquina entre 2 y
4,4. Mediana de las tres rondas; en 7.1.0 con 4 workers, de dos (la tercera se colgó: ver abajo). Sin compresión.

| Medición | lib 7.0.1, 1 worker | lib 7.1.0, 1 worker | lib 7.0.1, `workers: 4` | lib 7.1.0, `workers: 4` |
| --- | --- | --- | --- | --- |
| La grande (10 000, 15,3 MB) | 616 ms | **485 ms** (−21 %) | 671 ms | **495 ms** |
| La muy grande (50 000, 76,6 MB) | 3 043 ms | **2 313 ms** (−24 %) | 3 019 ms | **2 277 ms** |
| La chica de a una | 106 req/s, p50 9,3 ms | **795 req/s, p50 1,1 ms** (7,5×) | 106 req/s | 716 req/s, p50 1,1 ms |
| La chica, 10 a la vez | 708 req/s, p50 14 ms | **3 276 req/s**, p50 2,7 ms | 931 req/s | 3 427 req/s, p50 2,5 ms |
| La chica, 50 a la vez | 1 086 req/s, p50 44 ms, p99 77 ms | **4 376 req/s**, p50 11 ms, p99 23 ms | 1 817 req/s | 4 480 req/s (5 746 en la 3.ª), p50 7 ms |
| Chicas durante la muy grande | 10, p50 84 ms, máx 1 869 ms | 20, p50 3 ms, máx 1 516 ms | 371, máx 50 ms | **2 538, p50 0,9 ms, máx 42 ms** |

- **PF1** es lo que más se ve: la chica pasa de ~9 ms a ~1 ms por el gateway entero (HTTP, edge, canal, worker, λORM,
  Postgres). Con 50 a la vez, 4× más pedidos por segundo.
- Las grandes, −21/−24 %: PF4–PF6 (parsers, includes en paralelo) de λORM.
- `runtime.workers: 4` ya no suma pedidos por segundo con 7.1.0 (4 376 → 4 480 con 50 a la vez): el worker dejó de
  ser el cuello. Sí sigue sirviendo para que una consulta pesada no frene a las otras (máx 1,5 s → 42 ms).
- **Con 50 a la vez y 4 workers, ¿quién satura?** ~4 500 req/s con un cliente de un solo hilo (`bench.mjs`) y un
  edge de un hilo: PF15 se decide midiendo el CPU del edge (abajo).

## El cuelgue (lib 7.1.0, 4 workers, ronda 2)

En la corrida 7.1.0 con `workers: 4` de la ronda 2, el primer pedido que va a la base no terminó nunca (el edge dio
`server.timeout` a los 120 s) y desde entonces ninguna `execute` terminaba; `plan`, `metadata` y `/metrics` sí. En
Postgres no había ninguna sesión del gateway ni el proceso tenía sockets al puerto 55434, y los workers casi sin CPU:
λORM esperaba algo que no era la base.

No se reprodujo: 8 arranques más con la misma configuración y la misma carga, sin problema. Esa corrida tardó ~45 s en
quedar `ready` (las otras, ~2,5 s), y Postgres registró tres `invalid length of startup packet` justo antes; coincide
con un corte de red de la máquina. Lo que explica que no se recuperara: `pg.Pool` no tiene timeout para conectar por
defecto (`connectionTimeoutMillis: 0`), así que una conexión que se traba al abrirse puede dejar esperando a cada
pedido que viene detrás. Se puede poner `connectionTimeoutMillis` en la `connection` del source (λORM se la pasa a
`pg.Pool` tal cual). Queda en `docs/pending/PENDINGS.md` (E5) para proponerle a core un valor por defecto.

## PF15: ¿satura el edge?

`load.mjs` (consultas chicas) desde 4 procesos de 50 pedidos simultáneos cada uno, 15 s, `server.maxConcurrent: 0`
(con el default, 64, lo que pasa de ahí es 429). El CPU por hilo del proceso del gateway, con `top -H`:

| `runtime.workers` | req/s | El hilo del edge | Cada worker |
| --- | --- | --- | --- |
| 1 | 5 058 | 56 % | 99,5 % (el cuello) |
| 4 | 10 330 | 96 % | 87–91 % |
| 8 | 11 294 | **99,8 %** | 72–80 % |

El edge satura un núcleo en **~10–11 mil req/s** de consultas chicas (~0,1 ms de edge por pedido): pasados 4 workers,
más workers casi no suman. **PF15 no se hace ahora:** solo pagaría a más de ~10 mil req/s por instancia, y ahí también
sirve tener más réplicas del gateway (Kubernetes, `docs/REPLICAS.md`). Hay que volver a medirlo si un caso real se
acerca a ese número.

## PF9: lecturas en streaming (NDJSON)

La misma consulta del bench, con `Accept: application/x-ndjson` y `batchSize` 1 000 (un cursor de Postgres), contra
`execute`; 1 worker, `curl`, tres corridas:

| | Primer byte | Total | Bytes | Memoria del proceso (RSS) |
| --- | --- | --- | --- | --- |
| `execute`, 50 000 empleados con sus includes | 2 284–2 354 ms | 2,30–2,37 s | 76,6 MB | ~923 MB |
| NDJSON, los mismos | **53–61 ms** | 2,26–2,36 s | 76,6 MB | ~848 MB |
| NDJSON, **la tabla entera** (300 024 empleados) | 59 ms | 13,8 s | **461,6 MB** | ~852 MB (no crece) |
| `execute`, la tabla entera | — | 10,9 s | `413` (`maxResponseBytes`, 256 MiB) | **pico ~2,4 GB** |

- El primer byte llega 40× antes; el total es el mismo (el cuello es leer y armar las filas en λORM).
- La tabla entera, imposible con `execute` (λORM junta las 300 024 filas antes de que el gateway pueda cortar), sale en
  streaming con la memoria de un par de lotes.
