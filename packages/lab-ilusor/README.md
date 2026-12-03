# El laboratorio de Ilusor

La Data Gateway y su IDE **desde el código de este repositorio** (montado en los contenedores, sin construir una
imagen) sobre las bases de **Ilusor Cloud**, con su schema (sus vistas y sus roles de λORM) y sus usuarios
([`docs/DATA_GATEWAY_AUTHORIZATION.md`](../../docs/DATA_GATEWAY_AUTHORIZATION.md)).

| Archivo | Qué es |
| --- | --- |
| `docker-compose.yaml` | La gateway (`src/` con tsx) y el IDE (construido al arrancar), en la red del host |
| `workspace/ilusor/lambdaORM.yaml` | El schema de Ilusor Cloud, con sus vistas y sus roles (`catalog`, `crm`, `iot`), copia de la de core |
| `data-gateway.config.yaml` | Las conexiones de Ilusor, lo que la gateway agrega a los roles de λORM (stages, acciones), los usuarios y sus API keys |
| `sql/38_views_roles.sql` | Las columnas que leen los roles (`company_id`, `installator_id`), para la base de Ilusor Cloud |
| `sql/39_entities_abstracts.sql`, `.mongo.js` | Las columnas de las entidades abstractas (renombres y nuevas: [`docs/pending/ILUSOR_ENTITIES_ABSTRACTS_PLAN.md`](../../docs/pending/ILUSOR_ENTITIES_ABSTRACTS_PLAN.md)), para la base y el FerretDB de Ilusor Cloud |
| `tests-lab/` | El lab de pruebas de λORM (los specs L<n> de core): su Postgres, su schema reducido y sus tests |

## Lo que necesita

- **Ilusor Cloud corriendo**: `cloud-postgres` en `127.0.0.1:5432` y `cloud-ferretdb` en `127.0.0.1:27017`.
- **El `.env` de Ilusor Cloud**: de ahí salen las contraseñas de las bases (`CATALOG_DB_PASSWORD`,
  `CUSTOMERS_DB_PASSWORD`, `LOCATION_DB_PASSWORD`, `PERCEPTION_DB_PASSWORD`, `DOCUMENTS_POSTGRES_PASSWORD`) y
  `DATA_SECRET_KEY`. Nunca se copian acá. Por defecto es `~/ilusor/dev/cloud/.env`, si el repositorio está en
  `~/personal/lambdaorm/data-gateway`; si no, se dice con `ILUSOR_CLOUD_ENV=/ruta/al/.env`.
- **Las dependencias instaladas** (`pnpm install` en la raíz del repositorio): los contenedores usan su `node_modules`.
- **La base de Ilusor con las columnas de los roles**, una sola vez: `crm_customers.company_id` (antes
  `managed_by_company_id`) e `installator_id` en `crm_locations` y `sal_installations`. Sin ellas, toda consulta sobre
  `Customers`, `Locations` o `Installations` es un error de SQL:

  ```bash
  # ¿ya está? (company_id en crm_customers)
  docker exec cloud-postgres psql -U ilusor -d ilusor -At -c "select column_name from information_schema.columns where table_name = 'crm_customers' and column_name in ('company_id', 'managed_by_company_id')"
  # si dice managed_by_company_id: un backup de las tres tablas y la migración
  docker exec cloud-postgres pg_dump -U ilusor -d ilusor -t crm.crm_customers -t crm.crm_locations -t sales.sal_installations > /tmp/ilusor-before-views-roles.sql
  docker exec -i cloud-postgres psql -U ilusor -d ilusor -v ON_ERROR_STOP=1 < sql/38_views_roles.sql
  ```

  Los servicios de Ilusor que todavía nombran `managed_by_company_id` (su `cloud-data-gateway`, con el schema de antes)
  dejan de leer `Customers` hasta que tomen el schema nuevo.
- **La base de Ilusor con las columnas de las entidades abstractas**, una sola vez (renombra `position_latitude` →
  `position_lat`, `address_province` → `address_state`… y agrega las de PersonName, Contact, Schedule): sin ellas,
  `CompanyBranches`, `Locations`, `Invitations`, `Customers`, `Identities`, `Files`, `Installations`… dan error de SQL:

  ```bash
  # ¿ya está? (position_lat en crm_locations)
  docker exec cloud-postgres psql -U ilusor -d ilusor -At -c "select column_name from information_schema.columns where table_name = 'crm_locations' and column_name in ('position_lat', 'position_latitude')"
  # si dice position_latitude: un backup de las tablas y la migración
  docker exec cloud-postgres pg_dump -U ilusor -d ilusor -t crm.crm_companies -t crm.crm_company_branches -t crm.crm_locations -t crm.crm_invitations -t crm.crm_customers -t crm.crm_company_prices -t crm.crm_company_documents -t iam.iam_identities -t sales.sal_installations -t sales.sal_installation_files -t iot_location.loc_files > /tmp/ilusor-before-abstracts.sql
  docker exec -i cloud-postgres psql -U ilusor -d ilusor -v ON_ERROR_STOP=1 < sql/39_entities_abstracts.sql
  # FerretDB (installation_reports): con el usuario y la contraseña del .env de Ilusor Cloud
  mongosh "mongodb://<user>:<password>@127.0.0.1:27017/" --file sql/39_entities_abstracts.mongo.js
  ```

## Start y stop

Desde esta carpeta (`packages/lab-ilusor`):

```bash
cd ~/personal/lambdaorm/data-gateway && pnpm install && cd packages/lab-ilusor   # la primera vez, o si cambió el lockfile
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
- Lista: `npm run logs` dice `schema "ilusor" ready` y `management listening on 127.0.0.1:19792`. Si en cambio dice
  `invalid configuration` o un `SchemaError`, el error dice qué línea del YAML.
- Lo que se cambia desde la administración (usuarios, roles) queda en `workspace/.data-gateway/state.sqlite` y prevalece
  sobre `data-gateway.config.yaml`. Para volver a lo del YAML: `npm stop`, borrar `workspace/.data-gateway/` y
  `npm start`.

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

| Usuario | Roles en `ilusor` (`vista.rol` de λORM) | Contexto | API key |
| --- | --- | --- | --- |
| `owner` | `default.owner` (todo: el schema entero, todas las acciones y los stages) + `gateway_admin` (toda la Administración) | — | `5a0731a647d983960e96532c1610daae3fddf68d2efa7959` |
| `admin` | `catalog.admin`, `crm.admin`, `iot.supervisor` + `gateway_admin` | — | `5a6521afda1912251399c5cf9c81c55d722f88106b1026af` |
| `guest` | `ilusor.catalog.auditor` (solo lectura) | — | `38754264d90b588fcf211a0741699bbd156167a87ee7d3ec` |
| `company` | `catalog.auditor`, `crm.company` | `companyId` de Reformas Cantábrico SL | `0825e56ac97f8e4aac323bd4ac054cdc211e224fa25290f3` |
| `installator` | `ilusor.crm.installator` | `companyId`, `installatorId` (su empresa) | `5da81000210155c078415ee16fe38dc5725fcd69e22623fc` |
| `customer` | `ilusor.crm.customer` | `companyId`, `customerId` de Andrés López | `0b6ec28bc9b45692f0fd326127163d66ffa43e33d6e4ab6b` |
| `iot-customer` | `ilusor.iot.customer` | `customerId` de Andrés López; `locationId`, en cada pedido | `7c3e9a41d05b28f6e1a4c97d3b2f80e5a6d1c4b9e7f20a38` |

Con varios roles, trabaja con **el primero por nombre** (`company`: `catalog.auditor`) hasta que elige otro: en el
IDE, en la pestaña del schema (los combos **View** y **Stage**), y el árbol lo muestra al lado del nombre del schema
(`crm.company · default`); por REST, en cada pedido con `options.view` (`{"query": …, "options": {"view": "crm.company"}}`).

Qué ve cada uno con `crm` (`Customers.map(p => ({ n: count(1) }))`, con `options.view` del rol de `crm` de cada uno):

| Usuario | Respuesta |
| --- | --- |
| `owner` | `[{"n":14}]`: todos |
| `company` | `[{"n":6}]`: los de su empresa (el `readExp` de `crm.company`, `companyId == context.companyId`) |
| `customer`, `guest` | `403 ViewError`: `Customers` no está en su rol |

```bash
B=http://127.0.0.1:19790/ilusor
q () { curl -s $B/execute -H "X-Api-Key: $1" -H 'Content-Type: application/json' -d "$2"; echo; }
q 0825e56ac97f8e4aac323bd4ac054cdc211e224fa25290f3 '{"query":"Customers.map(p => ({ n: count(1) }))","options":{"view":"crm.company"}}'
# [{"n":6}]
curl -s $B/whoami -H 'X-Api-Key: 0825e56ac97f8e4aac323bd4ac054cdc211e224fa25290f3'
# su rol (view: crm.company), su stage, y lo que lee y escribe por entidad (access)
```

En `iot`, `iot-customer` manda la location en cada pedido; la gateway la acepta si es suya:

```bash
K=7c3e9a41d05b28f6e1a4c97d3b2f80e5a6d1c4b9e7f20a38
q $K '{"query":"Locations.map(p => p.name)","options":{"context":{"locationId":"4c10087f-1324-4729-b9b0-da31c316473f"}}}'
# [{"name":"Casa"}]: la de Andrés López
q $K '{"query":"Locations.map(p => p.name)","options":{"context":{"locationId":"01a1d05c-e607-75d9-8499-0566f77bef46"}}}'
# 403 ForbiddenError: "iot-customer" may not use the context locationId = …
q $K '{"query":"Locations.map(p => p.name)"}'
# 400 ContextError: context.locationId is required by the view iot.customer
```

Desde el IDE, la location va en las **Options** de la query: `{ "context": { "locationId": "4c10087f-…" } }`.

`installator` todavía no ve locations: ninguna tiene `installator_id` cargado. Para probarlo, cargárselo a una
(`update crm.crm_locations set installator_id = '01a1dcd6-9093-701b-94de-e93b923d6fb3' where id = '…'`).

## Los roles

Lo que lee y escribe cada rol (entidades, filas por `readExp`/`writeExp` con el contexto, propiedades) es de λORM: las
vistas `catalog`, `crm` e `iot` con sus roles en `workspace/ilusor/lambdaORM.yaml` (core `docs/VIEWS_AUTHORIZATION.md`
§12). El gateway les agrega los stages y las acciones (`orm.schemas[].authorization.roles` de `data-gateway.config.yaml`):

| Rol | Stages | Acciones |
| --- | --- | --- |
| `default` | todos | todas las del schema (no se configura) |
| `crm.admin`, `catalog.admin` | todos | `script`, `queue`, `stage.export`, `stage.import`, `config.write`, `domain.write`, `infrastructure.write`, `application.write`, `state.read`, `sourceCode.write`, `workbench.write`, `approve` |
| los demás de `catalog`, `crm`, `iot` | `default` | — |
| `gateway_admin` (de Administración) | — | `roles`, `observability`, `persist`, `schema.admin`, `session.admin` |

En `iot`, el cliente elige la location en cada pedido (`options.context.locationId`); el gateway la acepta solo si es
del usuario (`Locations` con su `customerId` o su `installatorId`), y si no, `403` (`DATA_GATEWAY_AUTHORIZATION.md` §3.6).

## El schema

`workspace/ilusor/lambdaORM.yaml` es una copia del de core (`packages/lib/src/dev/labs/ilusor/lambdaORM.yaml` de
lambda-orm/core), con las vistas `catalog`, `crm` e `iot` y sus roles. Si cambia allá, se copia de nuevo (la gateway lo
recarga sola):

```bash
cp ~/personal/lambdaorm/core/packages/lib/src/dev/labs/ilusor/lambdaORM.yaml workspace/ilusor/lambdaORM.yaml
```

## El lab de pruebas

Sigue en `tests-lab/` ([su README](tests-lab/README.md)), con los mismos scripts desde esta carpeta:
`npm run up && npm run setup && npm run lab` (y `npm run down`), o `scripts/ci-local.sh lab`.
