# Lab TPC-H: los includes (native-0.1.1)

Las medidas de [docs/pending/PERFORMANCE_PLAN.md](../../../docs/pending/PERFORMANCE_PLAN.md) (§3), con `npm run perf:includes`. La mediana de cada caso; cada corrida en `results/2026-12-14T15-14-30_includes.json`.

|  |  |
| --- | --- |
| Gateway | data-gateway 9.7.0 (λORM `lambdaorm` 0.1.1 (crates.io)), http://127.0.0.1:19994 |
| Opciones | ninguna |
| Base | tpch_sf1 (SF=1) |
| Máquina | Intel(R) Core(TM) i7-14700HX, 28 hilos, 31 GB, linux 7.0.0-29-generic |
| Corridas | 3 por caso, commit 5733668+changes, 2026-12-14T15:14:30.366Z |

| # | Caso | Qué muestra | Tiempo | Primeras filas | Tamaño | Sentencias (filas) | En la base | RSS antes → pico |
| --- | --- | --- | ---: | ---: | ---: | --- | ---: | ---: |
| C1 | Customers → nation, orders → lineItems → part, 50 000, JSON | the case | 14,93 s | 14,27 s | 521,7 MB | nation 8 (200), orders 8 (500 262), lineitem 77 (1 999 728), customer 1 (50 000), part 322 (1 965 440) | 7,34 s | 711 → 4080 MB |
| C2 | C1 in NDJSON | the streaming and its memory | 9,62 s | 0,27 s | 521,7 MB | (fetch) 51 (50 000), nation 50 (1 250), orders 50 (500 262), customer 1 (0), lineitem 100 (1 999 728), part 320 (1 966 229) | 6,52 s | 419 → 559 MB |
| C3 | Orders → customer, 500 000 | to-one with repetitions across parts (100 000 customers) | 1,30 s | 1,25 s | 52,4 MB | orders 1 (500 000), customer 72 (481 187) | 0,75 s | 609 → 767 MB |
| C4 | LineItems → supplier, 2 000 000 | to-one with very many repetitions (10 000 suppliers) | 3,59 s | 3,45 s | 145,8 MB | lineitem 1 (2 000 000), supplier 286 (1 439 485) | 1,29 s | 1608 → 1668 MB |
| C5 | PartSupps → part, 800 000 | to-one with repetitions only inside each part (ordered by part) | 1,22 s | 1,14 s | 77,0 MB | partsupp 1 (800 000), part 115 (200 000) | 0,31 s | 975 → 1033 MB |
| C6 | Customers → orders → lineItems, 50 000 | to-many only | 6,52 s | 5,96 s | 327,0 MB | orders 8 (500 262), lineitem 77 (1 999 728), customer 1 (50 000) | 3,91 s | 1059 → 2127 MB |
| C7 | LineItems → part, 2 000 000, NDJSON | the limit of the cache: memory against time | 11,67 s | 0,02 s | 459,5 MB | (fetch) 2 001 (2 000 000), lineitem 1 (0), part 2 000 (1 995 004) | 4,39 s | 231 → 237 MB |
| C8 | C1 with .page(1, 100) | a small read (one part) | 0,04 s | 0,04 s | 1,0 MB | nation 1 (24), orders 1 (999), lineitem 1 (4 025), customer 1 (100), part 1 (3 986) | 0,01 s | 237 → 249 MB |
| C9 | Customers → nation, 150 000 | the smallest dimension (25 nations) | 0,19 s | 0,17 s | 10,6 MB | nation 22 (550), customer 1 (150 000) | 0,04 s | 389 → 463 MB |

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
