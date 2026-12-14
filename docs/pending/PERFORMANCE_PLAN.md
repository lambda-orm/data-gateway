# Plan de rendimiento: los includes "de uno" leídos una sola vez por consulta

Origen: una consulta del lab tpch (`lab/tpch`, SF=1) sobre la gateway en Rust (9.7.0, λORM `lambdaorm` 0.1.1) que tarda
~10 s en el IDE (NDJSON) y ~14 s en JSON. El objetivo es bajar su tiempo **sin empeorar ningún otro caso**: cada paso
se mide antes y después, y no se publica si un caso de la batería (§3) empeora más que el ruido (±10 %).

## 1. El caso y lo medido (2026-12-14)

```js
Customers
    .include(p => [
        p.nation.map(q => ({ name: q.name })),
        p.orders.include(q => q.lineItems
            .include(r => r.part.map(s => ({ name: s.name, brand: s.brand, type: s.type })))
            .map(r => ({ orderKey: r.orderKey, lineNumber: r.lineNumber, quantity: r.quantity,
                extendedPrice: r.extendedPrice, discount: r.discount, tax: r.tax, comment: r.comment }))
            .sort(r => r.lineNumber))
            .map(q => ({ orderKey: q.orderKey, orderStatus: q.orderStatus, totalPrice: q.totalPrice, orderDate: q.orderDate }))
            .sort(q => desc(q.orderDate))
    ])
    .map(p => ({ custKey: p.custKey, name: p.name, address: p.address, phone: p.phone }))
    .page(1, 50000)
```

El resultado: 50 000 customers, 500 262 orders, 1 999 728 lineItems con su part, 547 MB de JSON; la gateway llega
a ~4,3 GB de RSS.

| Variante (gateway Rust, REST en 127.0.0.1:19894) | Tiempo | Tamaño |
| --- | ---: | ---: |
| La consulta, JSON | 13,6–14,6 s | 547 MB |
| La consulta, NDJSON | 11,2 s (primeras filas 0,4 s) | 547 MB |
| Sin el include de `part` | 5,4 s | 344 MB |
| Sin los dos `sort` | 12,1 s | 547 MB |
| `part` leído en el `map` de lineItems (`r.part.name`…: join deducido) | 8,9 s | 553 MB |
| `LineItems` planos, 2 M filas | 4,3 s | 279 MB |
| `LineItems.include(part)`, 2 M filas | 10,5 s | 482 MB |
| `Parts` planos, 200 000 filas | 0,7 s | 19 MB |

Lo que llegó a Postgres (`log_min_duration_statement=0` durante una corrida):

| Tabla | Sentencias | Tiempo en la base |
| --- | ---: | ---: |
| customer | 1 | 0,02 s |
| nation | 8 | 0,00 s |
| orders | 8 | 0,61 s |
| lineitem | 77 | 3,71 s |
| part | **322** | 2,80 s |

La SQL cubre ~4,8 s de reloj (9 conexiones en paralelo, `select_includes_spread`); el resto es la gateway: decodificar
las filas, unir los hijos, armar ~4,5 M objetos y serializarlos.

### La causa

λORM resuelve cada include por partes de 7 000 ids (`max_chunk_size_ids_on_select` de Postgres) **de las filas del
padre**, y cada nivel anidado se resuelve dentro de cada lectura de su padre (`complete` → `select_includes_spread` /
`select_include`, en `crates/lambdaorm/src/execution/application/mod.rs`). Para un include de uno (lineItem → part)
eso significa:

- Cada parte de 7 000 lineItems pide ~6 900 parts distintas; las 77 lecturas de lineItems (~26 000 filas cada una)
  piden ~2 M filas de part en total, cuando hay **200 000 distintas**: cada part se lee, se decodifica y se arma unas
  10 veces.
- Juntar los ids solo dentro de una lectura no alcanza: en ~26 000 lineItems hay ~24 400 parts distintas (26 000
  sorteos sobre 200 000). Las repeticiones están **entre** lecturas.

Lo mismo pasa con cualquier include de uno sobre una tabla de dimensión: `supplier` (10 000), `nation` (25: 8
sentencias donde basta una), `customer` desde orders (100 000 con pedidos).

## 2. El cambio propuesto (en `lambdaorm-rust`)

### P1. Los ids distintos de toda la lectura, no de cada parte de filas

En `complete`, para un include de uno (`is_many(include) == false`, sin `composite`): juntar los ids distintos de
**todas** las filas de la lectura y partir esa lista en partes de `ids_chunk`, en lugar de partir las filas y juntar
los distintos de cada parte. Después `add_include_result` con el índice de todos los hijos sobre todas las filas.

- Nunca hace más sentencias que hoy (a lo sumo las mismas) y no guarda nada más allá de la lectura.
- En el caso de §1 gana poco (~6 %: 26 000 → 24 400 ids por lectura), pero es la base de P2 y gana mucho cuando las
  repeticiones están dentro de una lectura grande.
- Los includes de muchos no cambian: cada hijo tiene un solo padre.

### P2. Una caché de hijos de uno por ejecución, con límite

Una `IncludeCache` que dura lo que dura **una** ejecución de consulta (o un `RowStream` entero) y que comparten todos
los executors de esa ejecución:

| Aspecto | Decisión |
| --- | --- |
| Dónde vive | `Arc<IncludeCache>` en `QueryExecutor`, pasado a los executors de más que crean `select_includes_spread` y `select_includes_parallel`, y al de `RowStream` |
| Clave | El include (su lugar en el plan, p. ej. `Customers.orders.lineItems.part`: su `filter`, `map` e includes lo hacen otra consulta) + la clave del padre como `Vec<Key>` (la de `add_include_result`: el campo `from` y los de `extra_keys`, L34) |
| Valor | El hijo ya completo (con sus propios includes, sin `LambdaOrmParentId` ni los `__<from>` de su nivel), como `Value`: los objetos son `Arc`, guardarlo y reusarlo no copia |
| Ausentes | Un id que la base no devolvió (clave colgada) se guarda como ausente, para no volver a pedirlo |
| Uso | Antes de leer: los ids de P1 se separan en los que están (se toman de la caché) y los que faltan (solo esos van a la base, en partes de `ids_chunk`). Después: los hijos nuevos entran en la caché y el índice de `add_include_result` se arma con los dos |
| Concurrencia | Un `parking_lot::Mutex` (o `RwLock`) por caché; las lecturas en paralelo pueden pedir el mismo id a la vez: es redundante, no da otro resultado |
| Alcance | Solo lecturas (`select`). No las escrituras con includes. Dentro de una transacción también (una sola consulta no escribe entre sus lecturas). Un script con varias sentencias: una caché por sentencia, nunca compartida entre sentencias |
| Includes de muchos | No usan la caché |

#### El límite

Fuera del streaming, los hijos guardados ya están en el resultado (el mismo `Arc`): la caché solo agrega su índice
(~60–80 B por entrada). En **streaming** (NDJSON, `RowStream`) cada lote se emite y se libera, pero los hijos de la
caché quedan vivos hasta el final: contra una dimensión de millones de filas la memoria crecería sin tope. Por eso:

| Aspecto | Decisión |
| --- | --- |
| Opción | `QueryOptions.include_cache_size` (`includeCacheSize` en JSON): las entradas de todas las cachés de una ejecución, sumadas |
| Por defecto | 200 000 entradas (a confirmar con C7 de §3: la memoria por entrada en la batería). Una part del caso son ~300 B: el tope son ~60 MB |
| `0` | Sin caché: queda P1 y el comportamiento de hoy. Es también el interruptor para comparar y para volver atrás sin otra versión |
| Al llegar al tope | Deja de guardar: los que están se siguen sirviendo, los que faltan se leen como hoy (con P1). El peor caso es el comportamiento actual, nunca uno peor |
| No LRU | Desalojar cuesta en cada acceso y no cambia el peor caso; si C7 muestra que hace falta, se evalúa después |
| Gateway | Pasa `options.includeCacheSize` del cuerpo como pasa `chunkSize`; un valor por defecto por schema en `data-gateway.config.yaml` queda para después de medir |

#### Lo que debe quedar igual

- El resultado, byte a byte, con `includeCacheSize: 0` y con la caché (el orden de los padres y de los hijos de muchos
  no cambia; un hijo de uno es un solo objeto).
- Si los datos cambian entre las sentencias de una lectura (fuera de una transacción), hoy dos partes pueden ver
  versiones distintas de la misma part. Con la caché, un id da el mismo objeto en toda la respuesta: más consistente,
  no menos.

### Descartado

| Alternativa | Por qué no |
| --- | --- |
| Pasar los includes de uno a un JOIN automático | Cambia la semántica (un include sin hijo da `null`; un INNER JOIN pierde el padre, un LEFT cambia el plan); en Postgres cuesta más (lineitem con part: 1,7 s → 4,8 s en `psql`: 2 M búsquedas en el índice de part); repite los datos del hijo en cada fila. Ya está a mano de quien lo quiera: leer `r.part.name` en el `map` (§1: 8,9 s). No se agrega lenguaje |
| Ejecutar por niveles (todo lineItems, después todo part) | Da la misma deduplicación que P2 sin caché, pero cambia el modelo de ejecución y el streaming por lotes; P2 consigue lo mismo con un cambio acotado |

## 3. La batería de medidas (en `lab/tpch`)

Cada caso contra la gateway en Rust desde el fuente (`npm run ide`, `TPCH_SF=1`), tres corridas, la mediana. Por caso:
tiempo total y hasta las primeras filas, tamaño, sentencias por tabla y tiempo en la base, RSS pico de
`lambdaorm-tpch-data-gateway-1`.

| # | Caso | Qué muestra | Esperado con P1+P2 |
| --- | --- | --- | --- |
| C1 | La consulta de §1, JSON | El caso | part: ≤ ~30 sentencias, ≤ 200 000 filas; tiempo cerca de "sin part" (5,4 s) + ~1 s |
| C2 | C1 en NDJSON | El streaming y su memoria | Igual que C1 en tiempo; RSS pico ≤ hoy + el tope |
| C3 | `Orders.include(customer)`, `.page(1, 500000)` | Uno con repeticiones entre partes (100 000 customers) | Mejora |
| C4 | `LineItems.include(supplier)`, `.page(1, 2000000)` | Uno con muchísimas repeticiones (10 000 suppliers) | Mejora fuerte |
| C5 | `PartSupps.include(part)`, `.page(1, 800000)` | Uno con repeticiones solo dentro de cada parte (ordenado por part: sin repeticiones entre partes) | Igual (±10 %): la caché casi no acierta, mide su costo |
| C6 | `Customers.include(orders.include(lineItems))`, 50 000 | Solo includes de muchos | Igual (±10 %) |
| C7 | `LineItems.include(part)` en NDJSON, 2 M, con `includeCacheSize` 0, 10 000, 200 000 y sin tope práctico | El límite: memoria contra tiempo | RSS crece con el tope y se detiene en él; con 0, igual que hoy |
| C8 | C1 con `.page(1, 100)` | Una consulta chica (una sola parte) | Igual (±10 %) |
| C9 | `Customers.include(nation)`, 150 000 | Dimensión mínima (25 nations) | 1 sentencia de nation en lugar de ~22 |

Para contar sentencias sin tocar la configuración en cada corrida: `pg_stat_statements` en el Postgres del lab
(`shared_preload_libraries` en `compose.yaml`) y `pg_stat_statements_reset()` antes de cada caso. Un script
`lab/tpch/perf/includes.ts` (`npm run perf:includes -- --label <nombre> [--options '{"includeCacheSize":0}']`) corre la batería y escribe `lab/tpch/reports/RESULT_<fecha>_includes-<nombre>.md` (cada corrida en `results/`, ignorado por git), con el SHA-256 de cada cuerpo para comparar byte a byte.

## 4. Las tareas, en orden

### Fase 0. La línea base (data-gateway, `feat/labs` o una rama `feature/includes-cache-perf`)

Hecha el 2026-12-14: [lab/tpch/reports/RESULT_2026-12-14_includes-baseline.md](../../lab/tpch/reports/RESULT_2026-12-14_includes-baseline.md).
Además de lo de §1, mostró que en streaming el include de uno va por lote de 1 000 filas (C7: 2 000 sentencias de part)
y que C6 necesita `sort` para dar el mismo cuerpo en cada corrida.

1. `pg_stat_statements` en `lab/tpch/compose.yaml`.
2. El script de la batería (§3) y su resultado con la gateway actual (λORM 0.1.1): `reports/RESULT_<fecha>_includes-baseline.md`.

### Fase 1. P1 en `lambdaorm-rust` (rama `feature/include-cache`)

Fases 1, 2 y 3 hechas el 2026-12-14 en la rama `feature/include-cache` de lambdaorm-rust (commit 1af5404, en un
worktree `lambdaorm-rust-include-cache`, sin push): P1 y P2 juntos (`includeCacheSize: 0` deja solo P1), 7 tests nuevos
(`tests/include_cache.rs`, sobre SQLite con una fuente que cuenta las lecturas) y 307 en verde, F9 en
`docs/BENCHMARKS.md`. La medida: [RESULT_2026-12-14_includes-native-cache.md](../../lab/tpch/reports/RESULT_2026-12-14_includes-native-cache.md)
(cuerpos idénticos, ningún caso peor, C1 −15 %, C4 −37 %, C7 −24 %). Dos diferencias con lo planeado: las relaciones
de más de un campo (L34) siguen como antes, sin caché; el bench `criterion` del merge (tarea 5) no se hizo. Queda lo que
la caché no resuelve (pendiente 7 de `INCLUDES_PERFORMANCE.md`).

3. `complete`, `select_include` y `select_includes_spread`: para los includes de uno, los ids distintos de todas las
   filas partidos en `ids_chunk`, y `add_include_result` sobre todas.
4. Tests: el mismo resultado que antes en `tests/include_merge.rs`, `tests/views.rs`, `tests/postgres.rs`; uno nuevo con
   un include de uno cuyos ids se repiten entre partes (`chunkSize` chico) que cuenta las sentencias (`fake_source`).
5. Bench `criterion` del merge (`add_include_result`) con P1, contra el de hoy.

### Fase 2. P2 en `lambdaorm-rust`

6. `IncludeCache` (dominio: la clave, el tope, los ausentes) y su uso en `complete`; compartida por los executors de
   `select_includes_spread`, `select_includes_parallel` y `RowStream`.
7. `QueryOptions.include_cache_size` (default 200 000; `0` la apaga) y su documentación (`docs/info/`, la guía de
   includes).
8. Tests:
   - el resultado idéntico con `includeCacheSize: 0` y con caché, en todos los tests de includes;
   - dos includes de la misma entidad con distinto `filter` en una consulta (no comparten);
   - clave compuesta (L34);
   - un hijo de uno con sus propios includes (se reusa completo);
   - una clave colgada (ausente, pedida una vez);
   - dentro de una transacción;
   - la caché llena (deja de guardar, el resultado igual);
   - un `RowStream` de varios lotes (la caché sobrevive entre lotes y respeta el tope);
   - las lecturas en paralelo de `select_includes_spread` sobre la misma caché.
9. `docs/BENCHMARKS.md` (una sección nueva con C1–C9) y `docs/pending/INCLUDES_PERFORMANCE.md` (lo hecho fuera, lo que
   quede).

### Fase 3. Medir con la gateway desde el fuente, antes del release

10. La gateway del lab sobre la rama de `lambdaorm-rust` (un `[patch.crates-io]` local, sin commitearlo) y la batería
    completa. Criterio: **ningún caso peor que la línea base más que el ruido**; C1, C3, C4 y C9 mejoran; C7 elige el
    default del tope. Si un caso empeora, se corrige o se baja el default antes de seguir.

### Fase 3b. Menos copias en memoria (hecho)

Medido con `examples/tpch_includes.rs` de `lambdaorm-rust` (`LAMBDAORM_PHASES=1`: tiempo por fase), lo que quedaba era
decodificar las filas, unir los hijos y serializar:

- h3lp: `Map::from_unique` (una fila sin buscar claves repetidas) y `LINEAR_MAX` 8 → 16 (sin índice hash por fila).
- λORM: los textos de PostgreSQL copiados una vez; el nombre del include armado una vez por include; foldhash en los
  índices de hijos y en la caché (commits 3627664, 9989e4b de `feature/include-cache`).
- Gateway (`answer_rows`): el JSON se escribe en trozos de 1 MB (no un `Vec` de cientos de MB que se realoca), el ETag
  se calcula mientras se escribe y el resultado se suelta después de responder.

La medida: [RESULT_2026-12-14_includes-native-opt.md](../../lab/tpch/reports/RESULT_2026-12-14_includes-native-opt.md),
cuerpos iguales por SHA-256 en los nueve casos.

| Caso | 0.1.1 | P1+P2 | + menos copias |
| --- | ---: | ---: | ---: |
| C1 | 14,93 s | 12,68 s | 10,01 s |
| C2 | 9,62 s | 8,99 s | 7,83 s |
| C3 | 1,30 s | 1,07 s | 0,88 s |
| C4 | 3,59 s | 2,26 s | 2,12 s |
| C6 | 6,52 s | 6,47 s | 4,67 s |
| C7 | 11,67 s | 8,92 s | 7,88 s |

### Fase 4. Paridad en el λORM de Node: no se hace

Las mejoras de rendimiento van solo en el código Rust (decisión del 2026-12-14): sin espejo en `core/packages/lib`.

### Fase 5. Release y gateway

12. ~~PR de `lambdaorm-rust` a `main`; release en crates.io.~~ Hecho: PRs #28–#30, los crates 0.1.3 publicados
    (tag `v0.1.3`). Salió como 0.1.3 y no como versión menor, para que todos los crates queden en la misma versión.
    `cargo deny` falla por dependencias que ya estaban en 0.1.2 (SQLite, licencias de `unix-odbc` y `webpki-roots`):
    pendiente en `lambdaorm-rust/docs/pending/DEPENDENCIES_PENDING.md`.
13. ~~data-gateway: subir los crates, CHANGELOG, la batería con la versión publicada.~~ Hecho (b7c8f92):
    `options.includeCacheSize` llega sin cambios, porque las opciones del cliente se deserializan en `QueryOptions`. La
    medida: [RESULT_2026-12-14_includes-native-0.1.3.md](../../lab/tpch/reports/RESULT_2026-12-14_includes-native-0.1.3.md)
    (C1 9,16 s, C7 7,01 s, las respuestas iguales a las de 0.1.1). Falta el release de la gateway.
14. La wiki: `includeCacheSize` en la página de opciones de consulta, y en la de includes por qué leer los campos de una
    relación de uno en el `map` (join) puede convenir.

### Mientras tanto (sin código)

15. `lab/tpch/DEPLOY.md`: para lecturas grandes con includes de uno, leer sus campos en el `map` (C1: 13,6 → 8,9 s), una
    página chica para mirar y **Save to file…** para bajar todo.

## 5. Fuera de este plan

- Lo que ya está en `lambdaorm-rust/docs/pending/INCLUDES_PERFORMANCE.md`: unir los hijos en otros núcleos
  (`tokio::spawn`), decodificar las filas de Postgres más barato, liberar el resultado en otro hilo, leer el lote
  siguiente de un `RowStream` mientras se procesa el actual. Se miden con la misma batería.
- La gateway de Node respondió C1 con `503 SchemaUnavailableError: the schema worker went away` (el worker sin
  memoria). Está archivada: no se corrige.
