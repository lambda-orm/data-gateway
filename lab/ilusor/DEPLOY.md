# Accesos del lab ilusor

Una sección por herramienta, con todos sus datos de conexión juntos.

**Es un lab local**: la gateway y el IDE desde el código de este repositorio, sobre las bases de **Ilusor Cloud**, que
tiene que estar corriendo (`cloud-postgres` en `127.0.0.1:5432`, `cloud-ferretdb` en `127.0.0.1:27017`). Todo escucha
solo en `127.0.0.1`. Las API keys de los usuarios son **de desarrollo y públicas**; las contraseñas de las bases salen
del `.env` de Ilusor Cloud (`~/ilusor/dev/cloud/.env`, o `ILUSOR_CLOUD_ENV`) y nunca se copian acá.

Todos los comandos se corren desde `lab/ilusor`. La primera vez, o si cambió el lockfile: `pnpm install` en la raíz del
repositorio. Para levantar el lab: `npm start`. Para bajarlo: `npm stop`. El detalle está en [README.md](README.md).

| Para | Comando |
| --- | --- |
| Levantar todo (gateway, IDE, observabilidad) | `npm start` |
| Ver los logs | `npm run logs` (Ctrl+C para salir) |
| Ver qué está corriendo | `docker compose -p ilusor-lab ps` |
| Reiniciar la gateway (después de cambiar `src/` o `data-gateway.config.yaml`) | `docker compose -p ilusor-lab restart data-gateway` |
| Reiniciar el IDE (después de cambiar `packages/ui` o `packages/ide`) | `docker compose -p ilusor-lab restart data-gateway-ide` |
| Bajar todo | `npm stop` |
| Bajar todo y borrar métricas, trazas y logs | `docker compose -p ilusor-lab down -v` |

La gateway está lista cuando `npm run logs` dice `schema "ilusor" ready`. El IDE tarda alrededor de un minuto más,
porque compila `packages/ui` y `packages/ide` al arrancar.

---

## Data Gateway IDE

| Dato | Valor |
| --- | --- |
| **Dirección** | http://127.0.0.1:18298/ |
| **Name** | `ilusor-lab` (cualquier nombre) |
| **Protocol** | `REST · http` |
| **Management address** | `127.0.0.1:19792` |
| **Authentication** | `API key` |
| **Header** | `X-Api-Key` |
| **Key** | la de un usuario de [Data Gateway](#data-gateway); para ver todo, la de `owner` |

Pasos: abrir la dirección → **New connection** → completar los campos de la tabla → **Test** → **Connect**.

- **Management address** va sin `http://`.
- Un usuario con varios roles elige con cuál trabaja en la pestaña del schema (los combos **View** y **Stage**).
- En `iot`, la location va en las **Options** de la query: `{ "context": { "locationId": "4c10087f-1324-4729-b9b0-da31c316473f" } }`.
- **Save to file…** guarda el resultado en JSONL, y **History** muestra lo ejecutado con sus tiempos.

---

## Data Gateway

| Dato | Valor |
| --- | --- |
| **API REST** | http://127.0.0.1:19790/ilusor/execute |
| **Swagger** | http://127.0.0.1:19790/doc/ (botón **Authorize** → la key) |
| **MCP** (Streamable HTTP) | http://127.0.0.1:19791/ilusor/mcp |
| **WebSocket** (JSON-RPC, los clientes) | ws://127.0.0.1:19793/ilusor |
| **Management** (solo para el IDE) | `127.0.0.1:19792` |
| **Métricas** (sin key) | http://127.0.0.1:19790/metrics |
| **Schema** | `ilusor` |
| **Header** | `X-Api-Key` |

### Usuarios

| Usuario | Qué puede | Key |
| --- | --- | --- |
| `owner` | Todo: todas las vistas (`default.owner` es el schema entero) y la administración | `5a0731a647d983960e96532c1610daae3fddf68d2efa7959` |
| `admin` | `catalog.admin`, `crm.admin`, `iot.supervisor` y la administración | `5a6521afda1912251399c5cf9c81c55d722f88106b1026af` |
| `guest` | `catalog.auditor`: solo lectura del catálogo | `38754264d90b588fcf211a0741699bbd156167a87ee7d3ec` |
| `company` | `crm.company`: los clientes de su empresa (Reformas Cantábrico SL) | `0825e56ac97f8e4aac323bd4ac054cdc211e224fa25290f3` |
| `installator` | `crm.installator`: lo de su empresa instaladora | `5da81000210155c078415ee16fe38dc5725fcd69e22623fc` |
| `customer` | `crm.customer`: lo suyo (Andrés López) | `0b6ec28bc9b45692f0fd326127163d66ffa43e33d6e4ab6b` |
| `iot-customer` | `iot.customer`: sus locations; manda `locationId` en cada pedido | `7c3e9a41d05b28f6e1a4c97d3b2f80e5a6d1c4b9e7f20a38` |

- **Qué vista usa:** si no se dice, la primera por nombre. `owner` arranca en `catalog.admin`. Para elegir otra, en
  cada pedido `"options": { "view": "default.owner" }`. `curl … /ilusor/whoami` dice la vista actual y las que tiene.
- **Los roles de los usuarios:** salen del estado de la gateway (`workspace/.data-gateway/state.sqlite`), que
  prevalece sobre `data-gateway.config.yaml`. Lo que se cambia desde la administración queda ahí. Para volver al
  YAML: `npm stop`, borrar `workspace/.data-gateway/` y `npm start`.

Una consulta:

```bash
curl -s http://127.0.0.1:19790/ilusor/execute \
  -H 'X-Api-Key: 5a0731a647d983960e96532c1610daae3fddf68d2efa7959' -H 'Content-Type: application/json' \
  -d '{"query":"Companies.map(p => p.legalName).page(1, 10)","options":{"view":"default.owner"}}'
```

Una lectura grande en streaming (NDJSON, comprimida):

```bash
curl -s --compressed http://127.0.0.1:19790/ilusor/execute -H 'Accept: application/x-ndjson' \
  -H 'X-Api-Key: 5a0731a647d983960e96532c1610daae3fddf68d2efa7959' -H 'Content-Type: application/json' \
  -d '{"query":"Tasks.include(p => p.steps)","options":{"view":"default.owner"}}' | wc -l
```

MCP en Claude Code:

```bash
claude mcp add --transport http ilusor http://127.0.0.1:19791/ilusor/mcp --header "X-Api-Key: 5a0731a647d983960e96532c1610daae3fddf68d2efa7959"
```

---

## Grafana

| Dato | Valor |
| --- | --- |
| **Dirección** | http://127.0.0.1:19300/ |
| **Usuario** | sin login (entra como administrador) |
| **Dashboard del lab** | **ilusor lab** (es el inicio): http://127.0.0.1:19300/d/ilusor-lab |
| **Trazas** | **Explore → Tempo → Search**, `service.name = ilusor-lab-data-gateway` |
| **Logs** | **Explore → Loki**, `{service_name="ilusor-lab-data-gateway"}` |

El dashboard tiene:
- **The gateway:** pedidos/s, p50/p95/p99 por método, 4xx/5xx, rechazos, conexiones y sesiones del IDE.
- **λORM:** cada query por entidad y acción, el compilado, las filas por tabla.
- **The databases:** el SQL por tabla y cada pool (conexiones en uso, espera por una).
- **Node.js:** el event loop, el heap y el GC de cada worker, y la CPU y la memoria del proceso.
- **Postgres:** transacciones, conexiones, cache hit, filas leídas y escritas, locks.

- Muestra datos cuando se usa la gateway: unas consultas desde el IDE alcanzan.
- **Cuál worker está ocupado:** lo dice su *event loop lag*. La CPU y la memoria son del proceso entero, iguales en
  cada worker (`runtime.mode: threads`).
- **Una traza:** es un pedido (`POST /{schema}/execute`), con su `lambdaorm.execute` y cada sentencia SQL, su texto y
  sus filas. Desde la traza se llega a sus logs y a sus métricas.
- **Loki:** recibe la auditoría (las escrituras) y los cambios del schema. Las lecturas no dejan logs.

---

## Prometheus

| Dato | Valor |
| --- | --- |
| **Dirección** | http://127.0.0.1:19390/ |
| **Usuario** | sin usuario |
| **Targets** | `data-gateway` (127.0.0.1:19790), `postgres` (postgres_exporter, 127.0.0.1:19387), `prometheus`: en **Status → Target health** tienen que estar `UP` |
| **Intervalo** | 5 s; guarda 7 días |

---

## Tempo, Loki y el colector

Grafana ya los tiene configurados. Solo hacen falta para mirar algo a mano.

| Qué | Dirección |
| --- | --- |
| **Colector OTLP** (donde manda la gateway) | http://127.0.0.1:19318 (http), `127.0.0.1:19317` (gRPC) |
| **Tempo** (API) | http://127.0.0.1:19320 (por ejemplo `/api/search?limit=10`) |
| **Loki** (API) | http://127.0.0.1:19310 (por ejemplo `/loki/api/v1/labels`) |

Trazas y logs se guardan 48 h.

---

## Postgres

Es el de Ilusor Cloud (`cloud-postgres`), no uno del lab. **Las pruebas leen y escriben datos reales de desarrollo**:
para escribir, mejor un usuario y una entidad que no importen.

| Dato | Valor |
| --- | --- |
| **Host** | `127.0.0.1` |
| **Puerto** | `5432` |
| **Base** | `ilusor` |
| **Schemas** | `common`, `iot_catalog`, `crm`, `iam`, `sales`, `perception`, `iot_location` |
| **Usuario administrador** | `ilusor`, contraseña `POSTGRES_PASSWORD` del `.env` de Ilusor Cloud |
| **Usuarios de la gateway** | `catalog`, `customers`, `location`, `perception` (`*_DB_PASSWORD` del mismo `.env`) |

`psql` dentro del contenedor (no pide contraseña):

```bash
docker exec -it cloud-postgres psql -U ilusor -d ilusor
```

---

## Pruebas de performance

| Dato | Valor |
| --- | --- |
| **Comando** | `npm run perf -- --mix small` |
| **Escenarios** | `perf/scenarios.json`: una query, su usuario y su vista. `small` son las consultas chicas, `big` las lecturas de 10 000 Tasks |
| **Resultados** | Cada corrida queda en `perf/results/<fecha>_<label>.json` (no se versiona); las que valen la pena, en `perf/RESULT_<fecha>_<qué>.md` |
| **Línea base** | [perf/RESULT_2026-12-07_baseline.md](perf/RESULT_2026-12-07_baseline.md) |

```bash
npm run perf -- --mix small                                  # las chicas con 1, 5, 10, 25 y 50 a la vez (20 s cada escalón)
npm run perf -- --mix small --during tasks-10000             # lo mismo con una lectura grande a la par
npm run perf -- --mix tasks-all --steps 1 --encoding br      # las 78 000 Tasks con sus pasos, comprimidas
npm run perf -- --mix catalog,crm-company --steps 10,100 --seconds 30 --label "mi cambio"
```

Para medir un cambio:
1. Correr la prueba y anotar el resultado.
2. Hacer el cambio en `packages/data-gateway-node/src/`.
3. `docker compose -p ilusor-lab restart data-gateway`.
4. Correr la misma prueba.
5. Comparar, mirando en Grafana qué se saturó: el event loop del worker, la espera del pool, Postgres.

---

## Docker

| Contenedor | Qué es | Puerto |
| --- | --- | --- |
| `ilusor-lab-data-gateway` | La gateway, desde `packages/data-gateway-node/src` (tsx) | 19790 REST, 19791 MCP, 19792 management, 19793 WebSocket |
| `ilusor-lab-data-gateway-ide` | El IDE, compilado de `packages/ui` y `packages/ide` al arrancar | 18298 |
| `ilusor-lab-grafana` | Grafana | 19300 |
| `ilusor-lab-prometheus` | Prometheus | 19390 |
| `ilusor-lab-postgres-exporter` | Las métricas de `cloud-postgres` | 19387 |
| `ilusor-lab-otel-collector` | El colector OTLP: trazas a Tempo, logs a Loki | 19318, 19317 |
| `ilusor-lab-tempo` | Las trazas | 19320 |
| `ilusor-lab-loki` | Los logs | 19310 |

Todos están en la red del host (`network_mode: host`), así que `127.0.0.1` es el de esta máquina. Uno solo:
`docker compose -p ilusor-lab up -d <servicio>`, `restart <servicio>` o `stop <servicio>`, con el nombre del servicio
sin el prefijo `ilusor-lab-`.

### Si algo no anda

| Síntoma | Qué revisar |
| --- | --- |
| La gateway no arranca | `npm run logs`: un `invalid configuration` o un `SchemaError` dice qué línea del YAML. ¿Está corriendo `cloud-postgres`? |
| `Customers`, `Locations` o `Installations` dan un error de SQL | Faltan las migraciones de la base: `sql/38_views_roles.sql` y `sql/39_entities_abstracts.sql` ([README.md](README.md#lo-que-necesita)) |
| `403 ViewError` | La entidad no está en la vista del usuario: elegir otra con `options.view` |
| El IDE no carga | Está compilando (1 minuto): `docker logs -f ilusor-lab-data-gateway-ide` |
| En Prometheus, `postgres` está `DOWN` | El `.env` de Ilusor Cloud no tiene `POSTGRES_PASSWORD`, o `ILUSOR_CLOUD_ENV` apunta a otro lado |
| El dashboard está vacío | Todavía no se usó la gateway, o el rango de tiempo es otro (arriba a la derecha) |
