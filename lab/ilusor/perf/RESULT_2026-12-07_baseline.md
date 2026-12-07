# Línea base: gateway 8.2.0 (desde el fuente), lib 7.1.1

2026-12-07. La gateway del lab (`runtime.mode: threads`, un worker por schema, pools de 10) sobre Ilusor Cloud local
(Postgres 127.0.0.1:5432), con su observabilidad. El cliente en la misma máquina, sin compresión salvo donde se dice.

## Las chicas (`--mix small`, 15 s por escalón)

`catalog`, `capabilities`, `crm-company`, `companies`, `tasks-page`, por turno.

| Concurrencia | req/s | p50 ms | p95 ms | p99 ms | máx ms |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 108 | 6 | 26 | 30 | 48 |
| 5 | 266 | 15 | 40 | 47 | 102 |
| 10 | 286 | 34 | 54 | 65 | 134 |
| 25 | 292 | 77 | 143 | 168 | 314 |
| 50 | 281 | 211 | 303 | 338 | 537 |

El techo es ~290 req/s desde 10 a la vez: más concurrencia solo agrega espera.

## Las chicas con una lectura grande a la par (`--during tasks-10000`)

| Concurrencia | req/s | p50 ms | p95 ms | `tasks-10000` p50 ms |
| ---: | ---: | ---: | ---: | ---: |
| 1 | 14 | 45 | 190 | 270 |
| 10 | 85 | 83 | 229 | 354 |
| 25 | 122 | 176 | 393 | 457 |

Una lectura de 10 000 Tasks con sus pasos (~14 MB) repetida baja las chicas de 108 a 14 req/s con una a la vez (p50 de
6 a 45 ms).

## Todas las Tasks (`tasks-all`, 78 136 con sus pasos)

| Compresión | p50 ms | MB recibidos |
| --- | ---: | ---: |
| ninguna | 2 363 | 111 |
| br | 2 413 | 5 |

## Qué saturó (Prometheus, el máximo de las corridas)

- **El worker del schema**: su event loop llegó a 1,18 s de lag p99 (el edge, 18 ms). Arma y serializa las respuestas
  en un solo hilo: es el techo de las chicas y lo que frena a todas mientras corre una grande.
- **El pool de `crm`**: sus 10 conexiones en uso, y la espera por una con p95 de 0,45 s.
- La CPU del proceso, 1,9 cores; su memoria, 1,4 GB durante `tasks-all`.

Para probar: `runtime.workers` (más workers por schema), `poolConfig.max` de `crm`, y medir de nuevo.
