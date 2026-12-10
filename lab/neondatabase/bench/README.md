# Benchmark del gateway desde el fuente

Las consultas de §0 del `docs/roadmap/PERFORMANCE.md` de core, contra un gateway corriendo desde el fuente (`tsx`) con
el schema `employees` de este lab sobre el Postgres del lab de core (`127.0.0.1:55434`,
`npm run lab:neondatabase:up` en `packages/lib` de core). Sirve para medir un cambio del gateway antes de publicarlo,
como el lab de core lo hace con λORM.

`config.yaml` de ejemplo (sin autenticación, solo en 127.0.0.1):

```yaml
orm:
  workspacePath: <este repo>/lab/neondatabase/workspace
  watch: false
  schemas:
    - path: employees
      env:
        ORM_EMPLOYEES_CNX: '{"host":"127.0.0.1","port":55434,"user":"neon","password":"neon-lab-postgres","database":"neon","options":"-c search_path=employees"}'
logger: { level: error }
audit: { enabled: false }
rateLimit: { max: 0 }
runtime: { maxMemoryMb: 2048, workers: 1 }
transports:
  http: { port: 18080, host: 127.0.0.1 }
```

```bash
cd packages/data-gateway-node
DATA_GATEWAY_CONFIG_PATH=<config.yaml> npx tsx src/lib/index.ts &
node ../../lab/neondatabase/bench/bench.mjs http://127.0.0.1:18080 "mi cambio"            # sin compresión
node ../../lab/neondatabase/bench/bench.mjs http://127.0.0.1:18080 "mi cambio" br         # el cliente acepta br
```

Escribe una línea JSON: `big10000` / `big50000` (mediana de tres, ms y MB recibidos), `small_c1|c10|c50` (req/s, p50,
p99) y `smallDuringBig` (cuántas chicas de a una se completaron mientras corría la de 50 000, su p50 y su máximo).
Los resultados, en `RESULT_<fecha>_<qué>.md` de esta carpeta.
