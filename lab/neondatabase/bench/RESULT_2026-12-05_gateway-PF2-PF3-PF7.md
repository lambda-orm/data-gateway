# Gateway: PF2, PF3, PF7 (2026-12-05)

`bench.mjs` (README.md) con el gateway desde el fuente, `@lambdaorm/lib` 7.0.1 de npm (sin PF1: una conexión nueva por
ejecución), Node 24, 28 núcleos, Postgres 17 del lab de core en Docker. `develop` (8.1.1) contra la rama
`feature/gateway-performance`; una corrida de cada uno, las grandes con la mediana de tres.

| Medición | develop | rama, 1 worker | rama, 1 worker, `br` | rama, `runtime.workers: 4` |
| --- | --- | --- | --- | --- |
| La grande (10 000, 15,3 MB) | 759 ms | 659 ms | 713 ms (1,9 MB) | 665 ms |
| La muy grande (50 000, 76,6 MB) | 4 046 ms | 3 301 ms | 3 431 ms (9,3 MB) | 3 394 ms |
| La chica de a una | 96 req/s, p50 10,4 ms | 100 req/s, p50 9,9 ms | 100 req/s | 98 req/s |
| La chica, 10 a la vez | 634 req/s, p50 15,6 ms | 647 req/s, p50 15,2 ms | 651 req/s | 875 req/s, p50 11,1 ms |
| La chica, 50 a la vez | 973 req/s, p50 50 ms, p99 78 ms | 1 019 req/s, p50 45 ms | 1 020 req/s | 1 790 req/s, p50 27 ms, p99 51 ms |
| Chicas durante la muy grande | 11, p50 87 ms, **máx 2 729 ms** | 13, máx 1 894 ms | 26, máx 2 001 ms | **363, p50 10 ms, máx 52 ms** |

- **PF2** (el edge manda los bytes del worker): la de 50 000 −18 % (4,0 → 3,3 s), la de 10 000 −13 %. En el edge solo,
  70 MB pasaron de 644 a 30 ms (microbenchmark).
- **PF7** (`br` nivel 1 cuando el cliente lo acepta): 76,6 → 9,3 MB (8×) por ~130 ms más en local; en una red real
  gana el tiempo de transferencia.
- **PF3** (`runtime.workers: 4`): una consulta pesada ya no frena a las chicas del mismo schema (máximo 2,7 s → 52 ms,
  33× más completadas) y con concurrencia el schema usa más núcleos (50 a la vez: 973 → 1 790 req/s).
- La chica de a una sigue en ~10 ms: es abrir una conexión por ejecución (PF1, en core sin publicar). Con lib y PF1 se
  espera ~0,3 ms por el lado de λORM.
