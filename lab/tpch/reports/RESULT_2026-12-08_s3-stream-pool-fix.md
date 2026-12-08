# Lab TPC-H: λORM a millones de filas (2026-12-08T22-29-38_sf10_full)

> S3 con el arreglo del pool (core bugfix/stream-pool-deadlock)

|  |  |
| --- | --- |
| λORM | @lambdaorm/lib 7.1.1 from /home/flavio/personal/lambdaorm/core-stream-pool/packages/lib (c222cddd+changes), pg 8.23.1 |
| Base | tpch_sf10 (SF=10, 15.813 MB), PostgreSQL 17.12 (Debian 17.12-1.pgdg13+1) |
| Postgres | effective_cache_size 7864328kB, max_connections 100, shared_buffers 2621448kB, work_mem 65536kB |
| Máquina | Intel(R) Core(TM) i7-14700HX, 28 hilos, 31 GB, linux 7.0.0-29-generic |
| Node | v24.18.1, --max-old-space-size=4096, un proceso por medida |
| Perfil | full, commit df67a57+changes, 2026-12-08T22:29:38.960Z → 2026-12-08T22:45:25.736Z |
| Fallaron | ninguna |

## Lectura

S3 con el arreglo de core (rama `bugfix/stream-pool-deadlock`, λORM del fuente con `TPCH_LAMBDAORM_PATH`), contra la
primera corrida con lib 7.1.1 de npm ([RESULT_2026-12-08_lib-7.1.1.md](RESULT_2026-12-08_lib-7.1.1.md)). El arreglo:
en PostgreSQL las includes de un stream corren en la conexión del cursor (está libre entre un `FETCH` y el siguiente),
y en los motores cuyo cursor ocupa la conexión, el stream toma la segunda sin quedarse esperando mientras retiene la
primera.

| N | Pool | Fallaron antes | Fallaron después | Pedidos/s antes | Pedidos/s después | Conexiones antes | Conexiones después |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 10 | 0 | 0 | 14 211 | 12 794 | 3 | 2 |
| 4 | 10 | 0 | 0 | 18 229 | 17 577 | 10 | 8 |
| 8 | 10 | **6** | **0** | 16 433 (2 de 8) | 17 701 | 10 | 10 |
| 16 | 10 | **16** | **6** | 0 | 17 257 (10 de 16) | 10 | 10 |
| 16 | 48 | 0 | 0 | 18 515 | 18 094 | 43 | 25 |

1. **Ya no hay bloqueo.** Con 8 streams y el pool de 10 terminan los 8. Con 16, los 10 que consiguen conexión avanzan
   (`pg_stat_activity`: una conexión activa a la vez, ninguna esperando) y terminan en ~174 s. Los otros 6 esperan una
   conexión para su cursor y fallan cuando vence el `connectionTimeoutMillis` de 10 s del pool: es cola, no bloqueo.
   Con más streams que conexiones hace falta un pool más grande o un límite de streams a la vez (en la gateway).
2. **Cada stream usa una conexión menos** (2 en vez de 3 con dos includes): la del cursor también corre la primera
   include.
3. **Con 1 stream el arreglo es un 5 % más rápido, no más lento.** La diferencia de la tabla (14 211 contra 12 794) es de
   la máquina: esta corrida fue después de un reinicio. Un A/B alternado en la misma hora (3 rondas, 1 stream de 300 000
   pedidos) da 13 666 / 13 937 / 13 586 pedidos/s con npm y 14 837 / 14 494 / 14 428 con el arreglo.

## S3. Streams a la vez

N streams de 300.000 pedidos con sus includes (cada uno su página) a `.jsonl.gz`, en el mismo proceso. Cada stream tiene una conexión mientras vive su cursor y sus includes corren en paralelo en otras (PF6): con más de las que da el pool, los demás esperan (o vencen los 10 s de connectionTimeoutMillis).

| N | Pool | Fallaron | Primeras filas p50 / máx ms | Total por stream p50 / máx s | Pedidos/s (todos) | RSS pico MB | Event loop p99 máx ms | CPU % | Conexiones pg |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 10 | 0 | 448 / 448 | 23,4 / 23,4 | 12.794 | 428 | 51,9 | 115 | 2 |
| 2 | 10 | 0 | 172 / 172 | 37,5 / 37,5 | 15.975 | 467 | 94,8 | 145 | 4 |
| 4 | 10 | 0 | 225 / 304 | 68,2 / 68,3 | 17.577 | 547 | 98,8 | 158 | 8 |
| 4 | 12 | 0 | 266 / 362 | 76,0 / 76,0 | 15.780 | 544 | 542,6 | 151 | 8 |
| 8 | 10 | 0 | 530 / 861 | 135,5 / 135,6 | 17.701 | 603 | 137,9 | 162 | 10 |
| 8 | 24 | 0 | 584 / 894 | 162,5 / 162,6 | 14.762 | 605 | 343,7 | 154 | 15 |
| 16 | 10 | 6 | 903 / 1.216 | 173,8 / 173,8 | 17.257 | 639 | 209,6 | 164 | 10 |
| 16 | 48 | 0 | 1.184 / 2.119 | 265,1 / 265,3 | 18.094 | 752 | 162,3 | 169 | 25 |

Errores: `timeout exceeded when trying to connect`.

Saturación (pool 10): el total deja de subir más de 10 % después de **4 streams**.

## Los datos

Cada medida con su serie (cada 200 ms: filas, RSS, heap, external, event loop, CPU) y `pg_stat_activity` (cada 1 s) en `results/2026-12-08T22-29-38_sf10_full/<job>.result.json` (no va a git).
