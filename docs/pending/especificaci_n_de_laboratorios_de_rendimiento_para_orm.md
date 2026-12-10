# Especificación Técnica: Laboratorios de Rendimiento y Estrés para λORM

> **Objetivo para el agente de desarrollo (Claude Code):** Implementar dos laboratorios automatizados y reproducibles en Node.js/TypeScript para evaluar el rendimiento de **λORM** frente a otros ORMs/query builders del ecosistema (`Drizzle`, `Prisma`, `TypeORM`) y someter su motor de *streaming* y resolución de relaciones a escenarios de millones de registros.

---

## 1. Arquitectura General del Repositorio de Pruebas

Crea un espacio de trabajo aislado (por ejemplo, `benchmarks/` o un repositorio independiente) con la siguiente estructura:

```text
lambdaorm-benchmarks/
├── docker-compose.yml               # PostgreSQL afinado para benchmarks y volumen alto
├── package.json                     # Dependencias: lambdaorm, drizzle-orm, prisma, @prisma/client, typeorm, pg, duckdb
├── tsconfig.json
├── data/
│   ├── scripts/
│   │   ├── generate-tpch.ts         # Generación de datos TPC-H con DuckDB (SF=1, SF=10, SF=50)
│   │   └── load-postgres.ts         # Carga masiva con COPY, creación de índices y ANALYZE
│   └── sql/
│       └── tpch-schema.sql          # DDL estándar TPC-H adaptado a PostgreSQL
├── lab1-orm-comparison/             # Laboratorio 1: Comparativa justa contra otros ORMs
│   ├── schemas/                     # Definición de modelos en λORM, Drizzle, Prisma y TypeORM
│   ├── cases/
│   │   ├── 01-point-lookup.ts       # Búsqueda puntual por PK
│   │   ├── 02-filtered-list.ts      # Filtros + ordenación + paginación
│   │   ├── 03-nested-graph.ts       # Grafo 1:N y N:1 profundo (ej. Customer -> Orders -> LineItem -> Part)
│   │   ├── 04-aggregations.ts       # Consultas con filtros de fecha y agregaciones
│   │   └── 05-bulk-export.ts        # Volcado grande en memoria vs streaming JSONL.gz
│   └── run-lab1.ts                  # Runner con warmup, iteraciones, métricas p50/p95 y memoria
├── lab2-million-scale-stress/       # Laboratorio 2: Estrés a millones de filas y límites de λORM
│   ├── scenarios/
│   │   ├── s1-flat-stream.ts        # Lectura plana en streaming (1M -> 10M -> 60M filas)
│   │   ├── s2-nested-stream.ts      # Grafo complejo con includes en streaming hacia JSONL.gz
│   │   ├── s3-concurrency.ts        # Múltiples streams simultáneos (2, 4, 8, 16 workers/requests)
│   │   └── s4-backpressure.ts       # Consumidor lento (throttled stream) para validar presión de memoria
│   └── run-lab2.ts                  # Runner de estrés con monitoreo continuo de RSS, Heap y GC
└── reports/                         # Salida automática en JSON y Markdown con tablas comparativas
```

---

## 2. Infraestructura y Dataset Base (TPC-H en PostgreSQL)

### 2.1. Configuración de PostgreSQL (`docker-compose.yml`)
Levanta una instancia de **PostgreSQL 16+** con recursos explícitos y reproducibles:
- `shared_buffers = 2GB` (o 25% de RAM asignada al contenedor)
- `work_mem = 64MB`
- `maintenance_work_mem = 512MB`
- `max_connections = 100`
- Volumen persistente para no regenerar datos en cada ejecución.

### 2.2. Esquema TPC-H (`data/sql/tpch-schema.sql`)
Implementa las 8 tablas estándar de TPC-H con claves primarias, claves foráneas e índices en las columnas de relación (`c_nationkey`, `o_custkey`, `l_orderkey`, `l_partkey`, `l_suppkey`, `ps_partkey`, `ps_suppkey`):
- `region` ($5$ filas)
- `nation` ($25$ filas)
- `supplier` ($10.000 \times SF$)
- `part` ($200.000 \times SF$)
- `partsupp` ($800.000 \times SF$)
- `customer` ($150.000 \times SF$)
- `orders` ($1.500.000 \times SF$)
- `lineitem` ($\approx 6.000.000 \times SF$)

### 2.3. Generación y Carga Rápida (`generate-tpch.ts` y `load-postgres.ts`)
1. Usa **DuckDB** (`INSTALL tpch; LOAD tpch; CALL dbgen(sf = <SF>);`) para exportar las tablas a CSV sin encabezado o con delimitador limpio.
2. En PostgreSQL, crea primero las tablas **sin índices secundarios ni FKs**.
3. Importa cada archivo usando `COPY` / `pg-copy-streams` en el orden: `region`, `nation`, `part`, `supplier`, `customer`, `partsupp`, `orders`, `lineitem`.
4. Crea PKs, FKs e índices al finalizar la carga.
5. Ejecuta `VACUUM ANALYZE;` antes de iniciar cualquier medición.
6. Soporta al menos dos perfiles de datos:
   - **`SF=1`** ($\approx 1\text{ GB}$, $6\text{M}$ de `lineitem`): para el **Laboratorio 1**.
   - **`SF=10`** ($\approx 10\text{ GB}$, $60\text{M}$ de `lineitem` y $15\text{M}$ de `orders`): para el **Laboratorio 2**.

---

## 3. Laboratorio 1: Comparativa Justa contra Otros ORMs de Node.js

### 3.1. Herramientas a Comparar
Configura exactamente el mismo `pg.Pool` (mismo `max` de conexiones y timeouts) para todas las herramientas:
1. **λORM** (usando su sintaxis de lambdas tipadas con IntelliSense y soporte nativo de streaming).
2. **Drizzle ORM** (relational queries y query builder).
3. **Prisma** (con adapter de PostgreSQL / configuración estándar).
4. **TypeORM** (usando `createQueryBuilder` y `relations`).
5. **Baseline (`pg` nativo):** consulta SQL directa como línea base teórica del driver.

### 3.2. Escenarios de Prueba (`lab1-orm-comparison/cases/`)
Cada caso debe devolver **exactamente la misma estructura JSON** y el **mismo número de registros** en todas las herramientas:

1. **Caso 01 — Point Lookup (`01-point-lookup.ts`):**
   - Buscar 1 cliente por `c_custkey` (ejecutado $1.000$ veces secuenciales y en lotes concurrentes de $20$).
2. **Caso 02 — Filtered & Paginated List (`02-filtered-list.ts`):**
   - Filtrar `orders` por `o_orderstatus = 'F'` y rango de `o_orderdate`, ordenado por `o_totalprice DESC`, `LIMIT 500`.
3. **Caso 03 — Grafo Anidado Profundo (`03-nested-graph.ts`):**
   - Consultar $1.000$ clientes (y escalar a $10.000$ clientes) incluyendo:
     - `nation` $\rightarrow$ `region`
     - `orders` $\rightarrow$ `lineitem` $\rightarrow$ `part` + `supplier`
   - *Objetivo:* Medir cómo resuelve cada ORM los `include` multinivel (evitando `N+1` y explosiones cartesianas).
4. **Caso 04 — Consultas Analíticas / Agregaciones (`04-aggregations.ts`):**
   - Agrupar ventas de `lineitem` por `l_returnflag` y `l_linestatus` en un rango de fechas (`SUM`, `AVG`, `COUNT`).
5. **Caso 05 — Volcado Masivo (`05-bulk-export.ts`):**
   - Exportar $100.000$ y $300.000$ pedidos con sus `lineitem` asociados:
     - **Modo A (Buffered / Array en memoria):** Todos los ORMs devuelven el array hidratado y se serializa a JSON.
     - **Modo B (Streaming directo a `jsonl.gz`):** **λORM** ejecuta el flujo directo a archivo `.jsonl.gz`; los demás ORMs usan su mecanismo disponible (o paginación por cursor/lotes + `zlib.createGzip()`) para lograr exactamente el mismo archivo de salida.

### 3.3. Protocolo de Medición del Laboratorio 1
- Ejecutar cada escenario en **procesos Node.js aislados** (`child_process.fork`) para evitar contaminación de memoria o caché de V8 entre ORMs.
- Realizar **3 corridas de calentamiento (*warmup*)** seguidas de **10 corridas medidas** (excepto en el Caso 05 de 300k filas, donde se harán 1 warmup + 5 corridas medidas).
- Registrar por cada herramienta y caso:
  - `firstRowsMs` (TTFB hasta recibir el primer registro/chunk)
  - `totalTimeP50Ms` y `totalTimeP95Ms`
  - `peakRssMb` (`process.memoryUsage().rss` muestreado cada $25\text{ ms}$)
  - `peakHeapUsedMb` (`process.memoryUsage().heapUsed`)
  - `rowCount` y `outputBytes` (verificación de integridad entre herramientas)

---

## 4. Laboratorio 2: Escenario de Millones de Registros y Límites de λORM

### 4.1. Objetivo
Someter a **λORM** sobre el dataset **`TPC-H SF=10`** ($15\text{M}$ de pedidos, $60\text{M}$ de líneas de detalle) para identificar:
1. Hasta qué volumen de filas el consumo de memoria (`RSS` y `Heap`) permanece plano ($O(1)$ respecto al total de filas).
2. Dónde aparecen los cuellos de botella reales: driver PostgreSQL, motor de traducción/merge de **λORM**, serialización JSON, compresión `gzip` o I/O de disco.
3. Cómo responde el sistema bajo **concurrencia** y **backpressure**.

### 4.2. Escenarios de Estrés (`lab2-million-scale-stress/scenarios/`)

1. **Escenario S1 — Escalado Lineal de Streaming Plano (`s1-flat-stream.ts`):**
   - Consultar `lineitem` en streaming directo a `/dev/null` y a `.jsonl.gz` escalando progresivamente:
     - $500.000$ filas
     - $1.000.000$ filas
     - $5.000.000$ filas
     - $15.000.000$ filas
     - $60.000.000$ filas (tabla completa en `SF=10`)
   - *Métrica clave:* Throughput ($\text{filas/s}$ y $\text{MB/s}$), `firstRowsMs` y estabilidad de `heapUsed` a lo largo del tiempo.

2. **Escenario S2 — Grafo Relacional Masivo en Streaming (`s2-nested-stream.ts`):**
   - Consultar `orders` con `.include(o => [o.customer.include(c => c.nation), o.lineitem.include(l => l.part)])` escribiendo directamente a `.jsonl.gz` escalando:
     - $100.000$ pedidos ($\approx 400\text{k}$ líneas)
     - $500.000$ pedidos ($\approx 2\text{M}$ líneas)
     - $1.500.000$ pedidos ($\approx 6\text{M}$ líneas)
     - $5.000.000$ pedidos ($\approx 20\text{M}$ líneas)
   - *Métrica clave:* Detectar si el *merge* de relaciones `1:N` mantiene memoria acotada o en qué punto crece el *heap*.

3. **Escenario S3 — Concurrencia de Streams Pesados (`s3-concurrency.ts`):**
   - Lanzar en paralelo $N \in \{1, 2, 4, 8, 16\}$ exportaciones simultáneas de $300.000$ pedidos con sus `lineitem` hacia `.jsonl.gz`.
   - *Métrica clave:* Degradación de `firstRowsMs`, tiempo total por petición, saturación de CPU / Event Loop Lag (`monitorEventLoopDelay` de `perf_hooks`) y pico máximo de `RSS`.

4. **Escenario S4 — Prueba de Backpressure (`s4-backpressure.ts`):**
   - Conectar el stream de **λORM** (sobre $1.000.000$ de filas con relaciones) a un `Writable` lento simulado (ej. limitado a $5\text{ MB/s}$ o pausas artificiales de $20\text{ ms}$ cada $64\text{ KB}$).
   - *Métrica clave:* Verificar que el pausado del stream detiene la lectura de PostgreSQL y evita que la memoria crezca sin control mientras el consumidor está lento.

### 4.3. Telemetría Avanzada Obligatoria en el Laboratorio 2
Instrumenta el proceso con `node:perf_hooks` y `node:v8`:
- **Muestreo temporal (cada $200\text{ ms}$):** guardar serie temporal (`timeseries.json`) con `timestamp`, `rowsProcessed`, `rssMb`, `heapUsedMb`, `externalMb` y `eventLoopDelayP99Ms`.
- **Eventos de Garbage Collection (`PerformanceObserver` sobre `gc`):** contar número de ciclos Major/Minor GC y tiempo total acumulado en pausas de GC.
- **Desglose de etapas:** medir por separado:
  1. Tiempo de consulta + lectura en flujo
  2. Tiempo de serialización JSONL
  3. Tiempo de compresión `gzip` (comparando `level: 1`, `level: 4` y `level: 6`)

---

## 5. Criterios de Aceptación y Entregables Esperados

Al finalizar la implementación y ejecución de ambos laboratorios, el agente debe generar:

1. **Scripts reproducibles** (`npm run setup:tpch`, `npm run bench:lab1`, `npm run bench:lab2`) que funcionen sin intervención manual.
2. **Validación de equivalencia funcional:** antes de registrar tiempos en el Laboratorio 1, un test automático debe verificar que todos los ORMs devuelven exactamente el mismo conjunto de datos (mismo conteo de filas, mismos IDs y misma estructura JSON).
3. **Reporte automático en `reports/summary.md`:**
   - **Tabla comparativa del Laboratorio 1:** λORM vs Drizzle vs Prisma vs TypeORM vs `pg` (latencia `firstRows`, `p50`, `p95`, pico `RSS`, pico `Heap`).
   - **Curva de escalado y límites del Laboratorio 2:** tabla y análisis de cómo escala λORM de $500\text{k}$ a $60\text{M}$ de filas, punto exacto de saturación en concurrencia y comportamiento bajo *backpressure*.