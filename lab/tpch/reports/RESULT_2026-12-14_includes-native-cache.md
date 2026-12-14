# Lab TPC-H: los includes (native-cache)

Las medidas de [docs/pending/PERFORMANCE_PLAN.md](../../../docs/pending/PERFORMANCE_PLAN.md) (§3), con `npm run perf:includes`. La mediana de cada caso; cada corrida en `results/2026-12-14T15-17-09_includes.json`.

|  |  |
| --- | --- |
| Gateway | data-gateway 9.7.0 (λORM `lambdaorm` feature/include-cache), http://127.0.0.1:19994 |
| Opciones | ninguna |
| Base | tpch_sf1 (SF=1) |
| Máquina | Intel(R) Core(TM) i7-14700HX, 28 hilos, 31 GB, linux 7.0.0-29-generic |
| Corridas | 3 por caso, commit 5733668+changes, 2026-12-14T15:17:09.239Z |

## Lectura

P1 + P2 (rama `feature/include-cache` de lambdaorm-rust, commit 1af5404) contra λORM 0.1.1, las dos gateways fuera
de un contenedor en el puerto 19994 ([RESULT_2026-12-14_includes-native-0.1.1.md](RESULT_2026-12-14_includes-native-0.1.1.md));
solo P1 con `includeCacheSize: 0` en [RESULT_2026-12-14_includes-native-p1.md](RESULT_2026-12-14_includes-native-p1.md).

| # | 0.1.1 | Solo P1 | P1 + P2 | Include de uno: sentencias (filas) 0.1.1 → P1 + P2 | RSS pico 0.1.1 → P1 + P2 |
| --- | ---: | ---: | ---: | --- | ---: |
| C1 | 14,93 s | 14,79 s | **12,68 s** | part 322 (1 965 440) → 109 (318 703), nation 8 → 1 | 4 080 → 3 478 MB |
| C2 | 9,62 s | 10,25 s | 8,99 s | part 320 (1 966 229) → 113 (200 004), nation 50 → 1 | 559 → 677 MB |
| C3 | 1,30 s | 0,96 s | **1,07 s** | customer 72 (481 187) → 15 (98 167) | 767 → 671 MB |
| C4 | 3,59 s | 2,43 s | **2,26 s** | supplier 286 (1 439 485) → 2 (10 000) | 1 668 → 1 742 MB |
| C5 | 1,22 s | 1,24 s | 1,18 s | part 115 (200 000) → 29 (200 000) | 1 033 → 1 156 MB |
| C6 | 6,52 s | 6,99 s | 6,47 s | — | 2 127 → 2 189 MB |
| C7 | 11,67 s | 12,18 s | **8,92 s** | part 2 000 (1 995 004) → 1 484 (199 988) | 237 → 304 MB |
| C8 | 0,04 s | 0,04 s | 0,04 s | part 1 → 1 | 249 → 289 MB |
| C9 | 0,19 s | 0,17 s | 0,18 s | nation 22 (550) → 1 (25) | 463 → 395 MB |

1. **Los cuerpos son los mismos byte a byte** en los 9 casos: 0.1.1 en el contenedor (la línea base), 0.1.1 fuera,
   solo P1 y P1 + P2 dan el mismo SHA-256.
2. **Ningún caso empeora** más que el ruido (±10 %). Solo P1 da C2, C6 y C7 entre 4 y 7 % arriba; C6 no tiene
   includes de uno, así que es ruido. Con P1 + P2 todos quedan iguales o mejor.
3. **Mejoran** C1 (−15 %), C2 (−7 %), C3 (−18 %), C4 (−37 %) y C7 (−24 %); C9 pasa de 22 sentencias a 1 (su tiempo ya
   era de décimas).
4. **La memoria en NDJSON sube lo que guarda la caché** (C2 +118 MB, C7 +67 MB), por debajo de lo que bajaba sin
   streaming (C1 −600 MB).
5. **En C1 el tope de 200 000 se llena** (25 naciones y 200 000 parts): con 1 000 000 baja a ~12,2 s. No vale subir el
   default por eso.
6. **Lo que queda en C1 no es la base:** `LineItems.include(part)` de 2 M filas, con las 200 000 parts leídas en 29
   sentencias, tarda ~9 s contra ~5 s sin el include. Es trabajo en memoria (unir, quitar claves, serializar 2 M
   objetos anidados): pendiente 7 de `lambdaorm-rust/docs/pending/INCLUDES_PERFORMANCE.md`.

| # | Caso | Qué muestra | Tiempo | Primeras filas | Tamaño | Sentencias (filas) | En la base | RSS antes → pico |
| --- | --- | --- | ---: | ---: | ---: | --- | ---: | ---: |
| C1 | Customers → nation, orders → lineItems → part, 50 000, JSON | the case | 12,68 s | 12,01 s | 521,7 MB | nation 1 (25), orders 8 (500 262), part 109 (318 703), lineitem 77 (1 999 728), customer 1 (50 000) | 4,57 s | 1195 → 3478 MB |
| C2 | C1 in NDJSON | the streaming and its memory | 8,99 s | 0,31 s | 521,7 MB | (fetch) 51 (50 000), nation 1 (25), orders 50 (500 262), part 113 (200 004), customer 1 (0), lineitem 100 (1 999 728) | 4,11 s | 595 → 677 MB |
| C3 | Orders → customer, 500 000 | to-one with repetitions across parts (100 000 customers) | 1,07 s | 1,00 s | 52,4 MB | orders 1 (500 000), customer 15 (98 167) | 0,27 s | 410 → 671 MB |
| C4 | LineItems → supplier, 2 000 000 | to-one with very many repetitions (10 000 suppliers) | 2,26 s | 2,06 s | 145,8 MB | lineitem 1 (2 000 000), supplier 2 (10 000) | 0,48 s | 641 → 1742 MB |
| C5 | PartSupps → part, 800 000 | to-one with repetitions only inside each part (ordered by part) | 1,18 s | 1,07 s | 77,0 MB | partsupp 1 (800 000), part 29 (200 000) | 0,29 s | 1131 → 1156 MB |
| C6 | Customers → orders → lineItems, 50 000 | to-many only | 6,47 s | 5,99 s | 327,0 MB | orders 8 (500 262), lineitem 77 (1 999 728), customer 1 (50 000) | 3,99 s | 1378 → 2189 MB |
| C7 | LineItems → part, 2 000 000, NDJSON | the limit of the cache: memory against time | 8,92 s | 0,02 s | 459,5 MB | (fetch) 2 001 (2 000 000), part 1 484 (199 988), lineitem 1 (0) | 1,24 s | 304 → 304 MB |
| C8 | C1 with .page(1, 100) | a small read (one part) | 0,04 s | 0,04 s | 1,0 MB | nation 1 (24), orders 1 (999), lineitem 1 (4 025), customer 1 (100), part 1 (3 986) | 0,01 s | 289 → 289 MB |
| C9 | Customers → nation, 150 000 | the smallest dimension (25 nations) | 0,18 s | 0,17 s | 10,6 MB | nation 1 (25), customer 1 (150 000) | 0,04 s | 386 → 395 MB |

## El SHA-256 de cada cuerpo

Con la caché (P2) tienen que ser los mismos: el resultado idéntico byte a byte.

| # | SHA-256 |
| --- | --- |
| C1 | `4c7784928001f4b8266d8bfd504acff3f07271129e8fd6123d17fbce84bc023c` |
| C2 | `260f2dc6477cd6a51555c1f3c64e9b7cb77fcc294a53407b6c05bdec8f4839de` |
| C3 | `14aa349391b566d85a44f11a89546352d0781c9888a00695eed56a42e9f6e41c` |
| C4 | `436996a6b00246387813ec6960db4e1b51cc79f735c99840db1526476b126e35` |
| C5 | `4966468c3ac7d23d16e38953e2f52a9603b22cdc08eb0a21496f69e303a1c269` |
| C6 | `a5342e8d87953c70fb65ddce5ecff0a955990a808e826f7145191bc3a4823612` |
| C7 | `4809919fd3a179e9167d9ca5cd5bf81048f4a5fb711bb271ae9af01ba2f7b07f` |
| C8 | `6e5cab94d91e5cd20f9fa339756b935bd32ac1d2d7173a5b7e6ddf60613d75da` |
| C9 | `24c9c60467d3feb327c9563af60843597dbc6eb9966e96e9954d21070f88c231` |

## Las consultas

- **C1**: `Customers.include(p => [p.nation.map(q => ({ name: q.name })), p.orders.include(q => q.lineItems.include(r => r.part.map(s => ({ name: s.name, brand: s.brand, type: s.type }))).map(r => ({ orderKey: r.orderKey, lineNumber: r.lineNumber, quantity: r.quantity, extendedPrice: r.extendedPrice, discount: r.discount, tax: r.tax, comment: r.comment })).sort(r => r.lineNumber)).map(q => ({ orderKey: q.orderKey, orderStatus: q.orderStatus, totalPrice: q.totalPrice, orderDate: q.orderDate })).sort(q => desc(q.orderDate))]).map(p => ({ custKey: p.custKey, name: p.name, address: p.address, phone: p.phone })).page(1, 50000)`
- **C2** (NDJSON): `Customers.include(p => [p.nation.map(q => ({ name: q.name })), p.orders.include(q => q.lineItems.include(r => r.part.map(s => ({ name: s.name, brand: s.brand, type: s.type }))).map(r => ({ orderKey: r.orderKey, lineNumber: r.lineNumber, quantity: r.quantity, extendedPrice: r.extendedPrice, discount: r.discount, tax: r.tax, comment: r.comment })).sort(r => r.lineNumber)).map(q => ({ orderKey: q.orderKey, orderStatus: q.orderStatus, totalPrice: q.totalPrice, orderDate: q.orderDate })).sort(q => desc(q.orderDate))]).map(p => ({ custKey: p.custKey, name: p.name, address: p.address, phone: p.phone })).page(1, 50000)`
- **C3**: `Orders.include(p => p.customer.map(q => ({ name: q.name, phone: q.phone }))).map(p => ({ orderKey: p.orderKey, totalPrice: p.totalPrice })).page(1, 500000)`
- **C4**: `LineItems.include(r => r.supplier.map(s => ({ name: s.name }))).map(r => ({ orderKey: r.orderKey, lineNumber: r.lineNumber })).page(1, 2000000)`
- **C5**: `PartSupps.include(p => p.part.map(q => ({ name: q.name }))).map(p => ({ partKey: p.partKey, suppKey: p.suppKey, availQty: p.availQty })).page(1, 800000)`
- **C6**: `Customers.include(p => p.orders.include(q => q.lineItems.map(r => ({ orderKey: r.orderKey, lineNumber: r.lineNumber, quantity: r.quantity, extendedPrice: r.extendedPrice, discount: r.discount, tax: r.tax, comment: r.comment })).sort(r => r.lineNumber)).map(q => ({ orderKey: q.orderKey, orderStatus: q.orderStatus, totalPrice: q.totalPrice, orderDate: q.orderDate })).sort(q => q.orderKey)).map(p => ({ custKey: p.custKey, name: p.name, address: p.address, phone: p.phone })).page(1, 50000)`
- **C7** (NDJSON): `LineItems.include(r => r.part.map(s => ({ name: s.name, brand: s.brand, type: s.type }))).map(r => ({ orderKey: r.orderKey, lineNumber: r.lineNumber, quantity: r.quantity, extendedPrice: r.extendedPrice, discount: r.discount, tax: r.tax, comment: r.comment })).page(1, 2000000)`
- **C8**: `Customers.include(p => [p.nation.map(q => ({ name: q.name })), p.orders.include(q => q.lineItems.include(r => r.part.map(s => ({ name: s.name, brand: s.brand, type: s.type }))).map(r => ({ orderKey: r.orderKey, lineNumber: r.lineNumber, quantity: r.quantity, extendedPrice: r.extendedPrice, discount: r.discount, tax: r.tax, comment: r.comment })).sort(r => r.lineNumber)).map(q => ({ orderKey: q.orderKey, orderStatus: q.orderStatus, totalPrice: q.totalPrice, orderDate: q.orderDate })).sort(q => desc(q.orderDate))]).map(p => ({ custKey: p.custKey, name: p.name, address: p.address, phone: p.phone })).page(1, 100)`
- **C9**: `Customers.include(p => p.nation.map(q => ({ name: q.name }))).map(p => ({ custKey: p.custKey, name: p.name })).page(1, 150000)`
