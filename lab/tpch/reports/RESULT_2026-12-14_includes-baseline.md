# Lab TPC-H: los includes (baseline)

Las medidas de [docs/pending/PERFORMANCE_PLAN.md](../../../docs/pending/PERFORMANCE_PLAN.md) (§3), con `npm run perf:includes`. La mediana de cada caso; cada corrida en `results/2026-12-14T14-37-36_includes.json`.

|  |  |
| --- | --- |
| Gateway | data-gateway 9.7.0 (λORM `lambdaorm` 0.1.1), http://127.0.0.1:19894 |
| Opciones | ninguna |
| Base | tpch_sf1 (SF=1) |
| Máquina | Intel(R) Core(TM) i7-14700HX, 28 hilos, 31 GB, linux 7.0.0-29-generic |
| Corridas | 3 por caso, commit 86e7f64+changes, 2026-12-14T14:37:36.480Z |

## Lectura

La línea base de la Fase 0, antes de P1 y P2 (λORM 0.1.1). Lo que P2 tendría que mejorar se ve en las filas que
la base devuelve de más en los includes de uno, frente a las distintas:

| # | Include de uno | Filas leídas | Distintas | Veces de más | Sentencias |
| --- | --- | ---: | ---: | ---: | ---: |
| C1 | lineItem → part | 1 965 440 | 200 000 | ~10× | 322 |
| C2 | lineItem → part (NDJSON) | 1 966 229 | 200 000 | ~10× | 320 |
| C3 | order → customer | 481 187 | ~100 000 | ~4,8× | 72 |
| C4 | lineItem → supplier | 1 439 485 | 10 000 | ~144× | 286 |
| C5 | partSupp → part | 200 000 | 200 000 | 1× | 115 |
| C7 | lineItem → part (NDJSON) | 1 995 004 | 200 000 | ~10× | **2 000** |
| C9 | customer → nation | 550 | 25 | 22× | 22 |

1. **C5 es el caso neutro:** cada part se lee una sola vez, porque las repeticiones caen dentro de cada parte de
   ids. Con P2 tiene que quedar igual (mide el costo de la caché sin aciertos).
2. **En streaming el include va por lote, no por parte de 7 000:** C7 lee 2 M lineItems en lotes de 1 000, y cada
   lote hace su sentencia de part: 2 000 sentencias. Es donde la caché que sobrevive entre lotes (y su tope) más se
   nota; también C2 (320).
3. **La memoria:** en JSON C1 llega a ~4 GB de RSS (el resultado entero en memoria y su texto); en NDJSON C2 queda en
   ~580 MB y C7 en ~180 MB. El tope de P2 tiene que mantener a C2 y C7 cerca de eso.
4. **C6 (solo includes de muchos) lleva `sort`**: sin él, el orden de los hijos lo elige Postgres y los cuerpos
   cambiaban entre corridas (pendiente 3 de `lambdaorm-rust/docs/pending/INCLUDES_PERFORMANCE.md`). Con el `sort`
   los 9 casos dan el mismo SHA-256 en sus 3 corridas: es la referencia para comparar con P1 y P2.
5. **El RSS "antes"** depende del caso anterior (el allocator no devuelve toda la memoria): cuenta el pico.

| # | Caso | Qué muestra | Tiempo | Primeras filas | Tamaño | Sentencias (filas) | En la base | RSS antes → pico |
| --- | --- | --- | ---: | ---: | ---: | --- | ---: | ---: |
| C1 | Customers → nation, orders → lineItems → part, 50 000, JSON | the case | 13,55 s | 12,91 s | 521,7 MB | nation 8 (200), orders 8 (500 262), lineitem 77 (1 999 728), customer 1 (50 000), part 322 (1 965 440) | 7,00 s | 1650 → 4078 MB |
| C2 | C1 in NDJSON | the streaming and its memory | 9,51 s | 0,26 s | 521,7 MB | nation 50 (1 250), (fetch) 51 (50 000), orders 50 (500 262), customer 1 (0), lineitem 100 (1 999 728), part 320 (1 966 229) | 6,32 s | 485 → 581 MB |
| C3 | Orders → customer, 500 000 | to-one with repetitions across parts (100 000 customers) | 1,30 s | 1,24 s | 52,4 MB | orders 1 (500 000), customer 72 (481 187) | 0,68 s | 580 → 765 MB |
| C4 | LineItems → supplier, 2 000 000 | to-one with very many repetitions (10 000 suppliers) | 3,60 s | 3,39 s | 145,8 MB | lineitem 1 (2 000 000), supplier 286 (1 439 485) | 1,30 s | 1118 → 1706 MB |
| C5 | PartSupps → part, 800 000 | to-one with repetitions only inside each part (ordered by part) | 1,16 s | 1,08 s | 77,0 MB | partsupp 1 (800 000), part 115 (200 000) | 0,32 s | 972 → 972 MB |
| C6 | Customers → orders → lineItems, 50 000 | to-many only | 5,67 s | 5,27 s | 327,0 MB | orders 8 (500 262), lineitem 77 (1 999 728), customer 1 (50 000) | 3,71 s | 612 → 2105 MB |
| C7 | LineItems → part, 2 000 000, NDJSON | the limit of the cache: memory against time | 11,34 s | 0,02 s | 459,5 MB | lineitem 1 (0), (fetch) 2 001 (2 000 000), part 2 000 (1 995 004) | 4,19 s | 178 → 183 MB |
| C8 | C1 with .page(1, 100) | a small read (one part) | 0,04 s | 0,04 s | 1,0 MB | nation 1 (24), orders 1 (999), lineitem 1 (4 025), customer 1 (100), part 1 (3 986) | 0,01 s | 190 → 194 MB |
| C9 | Customers → nation, 150 000 | the smallest dimension (25 nations) | 0,17 s | 0,16 s | 10,6 MB | nation 22 (550), customer 1 (150 000) | 0,04 s | 330 → 377 MB |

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
