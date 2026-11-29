# El laboratorio de Ilusor

La Data Gateway y su IDE **desde el código de este repositorio** (montado en los contenedores, sin construir una
imagen) sobre las bases de **Ilusor Cloud**, con su schema, sus permisos, sus roles y sus usuarios
([`docs/DATA_GATEWAY_AUTHORIZATION.md`](../../docs/DATA_GATEWAY_AUTHORIZATION.md)).

| Archivo | Qué es |
| --- | --- |
| `docker-compose.yaml` | La gateway (`src/` con tsx) y el IDE (construido al arrancar), en la red del host |
| `workspace/ilusor/lambdaORM.yaml` | El schema de Ilusor Cloud, con sus vistas (`catalog`, `crm`, `company`, `installator`, `customer`) |
| `data-gateway.config.yaml` | Las conexiones de Ilusor, los permisos y roles del schema, los usuarios y sus API keys |
| `tests-lab/` | El lab de pruebas de λORM (los specs L<n> de core): su Postgres, su schema reducido y sus tests |

## Lo que necesita

- **Ilusor Cloud corriendo**: `cloud-postgres` en `127.0.0.1:5432` y `cloud-ferretdb` en `127.0.0.1:27017`.
- **El `.env` de Ilusor Cloud**: de ahí salen las contraseñas de las bases (`CATALOG_DB_PASSWORD`,
  `CUSTOMERS_DB_PASSWORD`, `LOCATION_DB_PASSWORD`, `PERCEPTION_DB_PASSWORD`, `DOCUMENTS_POSTGRES_PASSWORD`) y
  `DATA_SECRET_KEY`. Nunca se copian acá. Por defecto es `~/ilusor/dev/cloud/.env`, si el repositorio está en
  `~/personal/lambdaorm/data-gateway`; si no, se dice con `ILUSOR_CLOUD_ENV=/ruta/al/.env`.
- **Las dependencias instaladas** (`pnpm install` en la raíz del repositorio): los contenedores usan su `node_modules`.

## Start y stop

Desde esta carpeta (`packages/lab-ilusor`):

```bash
npm start          # docker compose -p ilusor-lab up -d: la gateway y el IDE
npm run logs       # sus logs (Ctrl+C para salir)
npm stop           # docker compose -p ilusor-lab down
```

Uno solo:

```bash
docker compose -p ilusor-lab up -d data-gateway        # la gateway
docker compose -p ilusor-lab up -d data-gateway-ide    # el IDE
docker compose -p ilusor-lab restart data-gateway      # después de cambiar src/ o data-gateway.config.yaml
docker compose -p ilusor-lab stop data-gateway-ide
```

- La gateway arranca en unos segundos. Un cambio en `workspace/ilusor/lambdaORM.yaml` lo toma sola (recarga el
  schema); uno en `src/` o en `data-gateway.config.yaml` necesita `restart data-gateway`.
- El IDE construye `packages/ui` y `packages/ide` al arrancar (alrededor de un minuto) y después sirve. Un cambio en su
  código necesita `restart data-gateway-ide`.
- Lo que escriben (el estado de la gateway en `workspace/.data-gateway/`, el build del IDE en `dist/`) queda del
  usuario `1000`; otro, con `LAB_UID` y `LAB_GID`.

## Conectarse a la Data Gateway

| Para | URL |
| --- | --- |
| **El IDE** (en el navegador) | **http://127.0.0.1:18298/** |
| **La connection del IDE** (Management address) | **`127.0.0.1:19792`** |
| REST (curl, Postman, un cliente HTTP) | `http://127.0.0.1:19790/ilusor` |
| Swagger de REST | http://127.0.0.1:19790/doc/ |
| MCP (Streamable HTTP, un agente) | `http://127.0.0.1:19791/ilusor/mcp` |
| WebSocket (JSON-RPC, los clientes) | `ws://127.0.0.1:19793/ilusor` |

En todas se manda la API key de un usuario en el header **`X-Api-Key`** (ver [Los usuarios](#los-usuarios)).

**Desde el IDE:** abrir http://127.0.0.1:18298/, **New connection** y completar:

| Campo | Valor |
| --- | --- |
| Name | `ilusor-lab` (cualquiera) |
| Protocol | REST · http |
| Management address | `127.0.0.1:19792` |
| Authentication | API key |
| Header | `X-Api-Key` |
| Key | la de un usuario, por ejemplo la de `owner` |

**Desde REST:**

```bash
curl -s http://127.0.0.1:19790/ilusor/whoami -H 'X-Api-Key: 5a0731a647d983960e96532c1610daae3fddf68d2efa7959'
curl -s http://127.0.0.1:19790/ilusor/execute -H 'X-Api-Key: 5a0731a647d983960e96532c1610daae3fddf68d2efa7959' \
  -H 'Content-Type: application/json' -d '{"query":"Companies.map(p => p.legalName)"}'
```

**Desde un agente (MCP):**

```bash
claude mcp add --transport http ilusor http://127.0.0.1:19791/ilusor/mcp --header "X-Api-Key: 5a0731a647d983960e96532c1610daae3fddf68d2efa7959"
```

**Desde un cliente** (por ejemplo `@lambdaorm/data-gateway-client-node`): la URL de REST o de WebSocket de arriba y
la API key.

## Los usuarios

Una API key por usuario (`X-Api-Key`), de desarrollo: públicas.

| Usuario | Vista | Roles | Contexto | API key |
| --- | --- | --- | --- | --- |
| `owner` | `ilusor.default` | `ilusor.owner` (todo) + `gateway_admin` | — | `5a0731a647d983960e96532c1610daae3fddf68d2efa7959` |
| `admin` | `ilusor.default` | `ilusor.admin` + `gateway_admin` | — | `5a6521afda1912251399c5cf9c81c55d722f88106b1026af` |
| `guest` | `ilusor.default` | `ilusor.guest` (solo lectura) | — | `38754264d90b588fcf211a0741699bbd156167a87ee7d3ec` |
| `company` | `ilusor.company` | `ilusor.company` | `companyId` de Reformas Cantábrico SL | `0825e56ac97f8e4aac323bd4ac054cdc211e224fa25290f3` |
| `installator` | `ilusor.installator` | `ilusor.installator` | `companyId` de Reformas Cantábrico SL | `5da81000210155c078415ee16fe38dc5725fcd69e22623fc` |
| `customer` | `ilusor.customer` | `ilusor.customer` | `customerId` de Andrés López | `0b6ec28bc9b45692f0fd326127163d66ffa43e33d6e4ab6b` |

```bash
curl -s http://127.0.0.1:19790/ilusor/execute -H 'X-Api-Key: 0825e56ac97f8e4aac323bd4ac054cdc211e224fa25290f3' \
  -H 'Content-Type: application/json' -d '{"query":"Customers.map(p => ({ n: count(1) }))"}'
# [{"n":6}]: los clientes que gestiona su empresa (el owner ve los 14)
```

## Los permisos y los roles

Por área, de los mappings del schema:

| Permiso | Entidades |
| --- | --- |
| `catalog_admin`, `catalog_operator` / `catalog_guest` | `iotCatalog` + `common`: lectura y escritura / lectura |
| `crm_admin`, `crm_operator` / `crm_guest` | `crm`: lectura y escritura / lectura |
| `sales_admin`, `sales_operator` / `sales_guest` | `sales` + `Quotes`, `InstallationReports`: lectura y escritura / lectura |
| `site` | `iotLocation` (y `Processes`), `iam`, `perception`: lectura y escritura |
| `company` | catálogo para leer; `crm` y ventas para leer y escribir |
| `installator` | las instalaciones para leer y escribir; catálogo, `crm` y ventas para leer |
| `customer` | catálogo, `crm` y ventas, solo lectura |

| Rol | Permisos | Acciones |
| --- | --- | --- |
| `owner` | todo (el de todo schema, no se define) | todas las del schema |
| `admin` | `catalog_admin`, `crm_admin`, `sales_admin`, `site` | `script`, `queue`, `stageImport`, `schemaRead`, `schemaWrite`, `workbenchWrite`, `approve`, `build` |
| `guest` | `catalog_guest`, `crm_guest`, `sales_guest` | — |
| `company`, `installator`, `customer` | el permiso del mismo nombre | — |
| `gateway_admin` (de Administración) | — | `roles`, `observability`, `persist`, `schemaAdmin`, `sessionAdmin` |

Las filas de `company`, `installator` y `customer` las limitan sus vistas por el `context` del usuario (`companyId`,
`customerId`); las entidades sin esas columnas se ven sin filtro.

## El schema

`workspace/ilusor/lambdaORM.yaml` es una copia del de Ilusor Cloud
(`~/ilusor/dev/cloud/data-gateway/workspace/ilusor/lambdaORM.yaml`). Si cambia allá, se copia de nuevo:

```bash
cp ~/ilusor/dev/cloud/data-gateway/workspace/ilusor/lambdaORM.yaml workspace/ilusor/lambdaORM.yaml
```

## El lab de pruebas

Sigue en `tests-lab/` ([su README](tests-lab/README.md)), con los mismos scripts desde esta carpeta:
`npm run up && npm run setup && npm run lab` (y `npm run down`), o `scripts/ci-local.sh lab`.
