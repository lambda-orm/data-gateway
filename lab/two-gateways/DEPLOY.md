# Accesos del lab two-gateways

Una sección por herramienta, con todos sus datos de conexión juntos.

**Es un lab local:** las dos gateways (la de Node, `data-gateway-node`, y la de Rust, `data-gateway`) sobre el mismo
northwind en Postgres (los datos de la suite de conformidad), y un IDE con una conexión a cada una. Usa las imágenes
publicadas (`.env`). Todo se publica solo en `127.0.0.1`. Las keys y la contraseña de acá son **fijas y públicas**.

Todos los comandos se corren desde `lab/two-gateways`. Los puertos y las imágenes están en [`.env`](.env).

| Para | Comando |
| --- | --- |
| Levantar todo (Postgres, las tablas, los datos, las dos gateways, el IDE) | `docker compose up -d` |
| Levantarlo con la gateway Rust del código fuente | `../../packages/data-gateway/scripts/docker-build.sh flaviorita/data-gateway:dev` y `DATA_GATEWAY_IMAGE=flaviorita/data-gateway:dev docker compose up -d` |
| Ver qué está corriendo | `docker compose ps` |
| Ver los logs | `docker compose logs -f data-gateway-node data-gateway` |
| Ver si cargó los datos | `docker compose logs seed` (`northwind is ready` o `northwind has data`) |
| Reiniciar una gateway (después de cambiar `data-gateway.config.yaml`) | `docker compose restart data-gateway` (o `data-gateway-node`) |
| Bajar todo (los datos quedan en el volumen) | `docker compose down` |
| Bajar todo y borrar la base (la próxima subida la crea y la carga de nuevo) | `docker compose down -v` |

- **El orden:** `setup` crea las tablas (`lambdaorm push`, con la CLI de la imagen de Node) y termina; después arrancan
  las gateways; `seed` importa los datos por la API REST de la gateway de Node, solo si la base no tiene categorías.
- **Cuándo está lista:** cuando `docker compose logs seed` dice `northwind is ready` (o `has data`).

---

## Data Gateway IDE

| Dato | Valor |
| --- | --- |
| **Dirección** | http://127.0.0.1:19560/ |

Dos conexiones, una por gateway, sobre la misma base. **Address** es la del management de la gateway como lo alcanza el
backend del IDE: el nombre del servicio, no `127.0.0.1`.

| Campo | Gateway Node | Gateway Rust |
| --- | --- | --- |
| **Name** | `northwind (node)` | `northwind (rust)` |
| **Protocol** | `http` | `http` |
| **Address** | `data-gateway-node:19549` | `data-gateway:19559` |
| **Authentication** | `API key` | `API key` |
| **Header** | `X-Api-Key` | `X-Api-Key` |
| **Key** | la de un usuario de [Data Gateway](#data-gateway); para todo, `lab-modeler-key` | la misma |

Pasos, para cada una: abrir la dirección → **New connection** → completar los campos de la tabla → **Test** →
**Connect**.

- El IDE encuentra solo el REST, el WebSocket y el MCP de cada gateway (por `/transports`): ya están entre sus targets
  (`DATA_GATEWAY_IDE_TARGETS`).
- **La gateway Rust en el IDE:** lo que todavía no hace (aprobaciones, cola, los comandos del IDE…) aparece en esos
  paneles con el `501` de la gateway ([docs/pending/DATA_GATEWAY.md](../../docs/pending/DATA_GATEWAY.md)).

---

## Data Gateway

Las dos leen el mismo `data-gateway.config.yaml`: mismos usuarios, mismas keys, cada una en sus puertos.

| Dato | Gateway Node | Gateway Rust |
| --- | --- | --- |
| **API REST** | http://127.0.0.1:19540/northwind/execute | http://127.0.0.1:19550/northwind/execute |
| **Swagger** | http://127.0.0.1:19540/doc/ | http://127.0.0.1:19550/doc/ |
| **MCP** (Streamable HTTP) | http://127.0.0.1:19542/northwind/mcp | http://127.0.0.1:19552/northwind/mcp |
| **WebSocket** (JSON-RPC, los clientes) | ws://127.0.0.1:19541/northwind | ws://127.0.0.1:19551/northwind |
| **Management** (el IDE) | `127.0.0.1:19549` (en la red de compose, `data-gateway-node:19549`) | `127.0.0.1:19559` (`data-gateway:19559`) |
| **Imagen** | `flaviorita/data-gateway-node:8.3.0` | `flaviorita/data-gateway:9.39.0` |
| **Schema** | `northwind` (`workspace/northwind/lambdaORM.yaml`) | el mismo |
| **Header** | `X-Api-Key` | `X-Api-Key` |

### Usuarios

| Usuario | Roles | Qué puede | Key |
| --- | --- | --- | --- |
| `modeler` | `admin`, `northwind.default` | Todo northwind (lee, escribe, el modelo, los stages) y administra la gateway: usuarios y roles, observabilidad, schemas, sesiones | `lab-modeler-key` |
| `reader` | `northwind.shop.reader` | Solo lee: todas las entidades de la vista `shop` | `lab-reader-key` |

- **Los otros roles del schema** (`shop.backend`, `shop.seller`, `shop.customer`, `sales.reader`) están en
  `lambdaORM.yaml` pero ningún usuario del lab los tiene: para probarlos, agregar un usuario en
  `authorization.users` de `data-gateway.config.yaml` y reiniciar las gateways. `seller`, `customer` y `sales.reader`
  filtran por `context.country` / `context.customerId`, que vienen del `context` del usuario.

Una consulta, a cada gateway:

```bash
curl -s http://127.0.0.1:19540/northwind/execute -H 'X-Api-Key: lab-reader-key' -H 'Content-Type: application/json' \
  -d '{"query":"Categories.map(p => p.name)"}'   # node
curl -s http://127.0.0.1:19550/northwind/execute -H 'X-Api-Key: lab-reader-key' -H 'Content-Type: application/json' \
  -d '{"query":"Categories.map(p => p.name)"}'   # rust
```

MCP en Claude Code:

```bash
claude mcp add --transport http northwind-rust http://127.0.0.1:19552/northwind/mcp --header "X-Api-Key: lab-modeler-key"
```

---

## Postgres

| Dato | Valor |
| --- | --- |
| **Host** | `127.0.0.1` |
| **Puerto** | `19532` |
| **Base** | `northwind` |
| **Usuario** | `northwind` |
| **Contraseña** | `northwind` |
| **URL** | `postgresql://northwind:northwind@127.0.0.1:19532/northwind` |
| **Conexión de λORM** (`NORTHWIND_DB`, en la red de compose) | `{"host":"postgres","port":5432,"user":"northwind","password":"northwind","database":"northwind"}` |
| **Volumen** | `two-gateways_postgres` |

`psql` dentro del contenedor (no pide contraseña):

```bash
docker compose exec postgres psql -U northwind -d northwind
```

---

## Docker

| Contenedor | Qué es | Puerto |
| --- | --- | --- |
| `two-gateways-postgres-1` | Postgres 16 con northwind | 19532 |
| `two-gateways-setup-1` | Una vez: crea las tablas (`lambdaorm push`) y termina | — |
| `two-gateways-seed-1` | Una vez: importa los datos y termina | — |
| `two-gateways-data-gateway-node-1` | La gateway de Node | 19540 REST, 19541 WebSocket, 19542 MCP, 19549 management |
| `two-gateways-data-gateway-1` | La gateway de Rust | 19550 REST, 19551 WebSocket, 19552 MCP, 19559 management |
| `two-gateways-data-gateway-ide-1` | El IDE | 19560 |

### Si algo no anda

| Síntoma | Qué revisar |
| --- | --- |
| Una gateway no arranca | `docker compose logs data-gateway` (o `data-gateway-node`): un `invalid configuration` o un `SchemaError` dice qué línea del YAML |
| Las gateways no arrancan nunca | `setup` falló: `docker compose logs setup` |
| `503` en las consultas | Postgres está parado: `docker compose ps -a`; levantarlo con `docker compose up -d` |
| Las consultas no devuelven filas | `seed` falló: `docker compose logs seed`; para empezar de cero, `docker compose down -v` y `docker compose up -d` |
| El IDE no conecta | **Address** con el nombre del servicio (`data-gateway:19559`), no `127.0.0.1` |
| `501` en un panel del IDE (Rust) | Lo que la gateway Rust todavía no hace ([docs/pending/DATA_GATEWAY.md](../../docs/pending/DATA_GATEWAY.md)) |
