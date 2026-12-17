# dgw: la línea de comandos de λORM sobre una Data Gateway

> 2026-12-10. Diseño. Lo que falta hacer y en qué orden: [`pending/CLI_PLAN.md`](pending/CLI_PLAN.md).

`@lambdaorm/cli` (`lambdaorm`, en `core/packages/cli`) está deprecado, como `@lambdaorm/lib` (`npm deprecate`,
2026-12-10; lambda-orm/core queda congelado). Su lugar lo toma **`dgw`** (`packages/cli`, Go):
todo lo que se hacía con `lambdaorm` se hace con `dgw`, **contra una Data Gateway desplegada**. `dgw` no abre una base
ni lee un workspace local: le pide a la gateway, y la gateway lo hace con su λORM, sus conexiones y sus permisos.

**La gateway es la de Rust** (`packages/data-gateway`, sobre λORM en Rust). La de Node (`packages/data-gateway-node`)
queda archivada (2026-12-10): no se le agrega nada ni se publican más imágenes (la última es la 8.3.0), y las rutas de `DATA_GATEWAY.md` (su documento) son la referencia de
lo que la de Rust tiene que responder.

## 1. El cambio de modelo

| | `lambdaorm` (se depreca) | `dgw` |
| --- | --- | --- |
| Dónde corre λORM | en la CLI (Node, `@lambdaorm/lib` y los drivers de cada base) | en la gateway |
| El esquema | `lambdaORM.yaml` de un workspace local (`-w`) | un workspace de la gateway (`orm.workspacePath`), por su ruta |
| Las conexiones | `.env` local (`-e`) | las variables del workspace en la gateway (`.env` del volumen, o su entorno); `dgw` las define, nunca las lee |
| Quién puede qué | quien tiene el archivo y la cadena de conexión | la credencial y sus acciones (`DATA_GATEWAY_AUTHORIZATION.md`), auditado |
| Instalación | Node ≥ 20 y `npm i -g` | un binario estático, o `go install` |

Consecuencias:

- **Los datos** (consultas, scripts, `plan`…) van por los transportes de datos (`http`, `webSocket`, MCP), como hoy.
- **La administración** (crear un esquema, editar su `lambdaORM.yaml`, `push`, `pull`, `build`…) va por el transporte
  **`management`** (las rutas de `DATA_GATEWAY.md` §11 y §12): otro puerto, y **solo con sesión**
  (`DATA_GATEWAY_SESSIONS_PLAN.md`; la gateway en Rust ya las tiene).
  De ahí `dgw login` / `dgw logout`.
- Lo que `lambdaorm` hacía sobre archivos locales y la gateway no hace (generar código en una carpeta propia, leer un
  JSON local para `introspect`), `dgw` lo hace con lo que la gateway devuelve o recibe: el `.zip` de `build` se
  descomprime en la carpeta que se diga; el archivo de datos se manda en el cuerpo.

## 2. La conexión: dos URLs, una sesión

Un perfil (`~/.config/dgw/config.yaml`) gana la URL de `management` y cómo se hace login:

```sh
# --url: los datos (como hoy); --admin-url: management (nuevo); --user: el del login (la password se pide)
dgw profile set prod --url https://api.example.com/data/northwind --admin-url https://admin.example.com --user modeler
dgw login -p prod
```

| Flag | Entorno | |
| --- | --- | --- |
| `--admin-url` | `DATA_GATEWAY_ADMIN_URL` | la base de `management` (`http(s)://host:puerto[/basePath]`). Sin ella, los comandos de administración responden uso (2) con el mensaje de qué falta |
| `--schema`, `-s` | `DATA_GATEWAY_SCHEMA` | la ruta del workspace en la gateway (`northwind`, `iot/v1`; `~` el de la raíz). Por defecto, la del `--url` |
| `--session` | `DATA_GATEWAY_SESSION` | el token de una sesión ya abierta (CI). Nunca en el historial: se prefiere el entorno |

### 2.1 `dgw login` / `dgw logout`

`login` abre una sesión en `management` (`POST /sessions`) con una credencial y guarda su **token** (nunca la
credencial) en `~/.config/dgw/sessions.yaml` (`0600`), por perfil y URL de `management`. La sesión es de la gateway:
la guarda en su schema de sistema (`GATEWAY_STATE.md`), así que sobrevive un reinicio y vale en cualquier réplica que
comparta esa base (un PostgreSQL en `state.source`), y desde el IDE se ve y se revoca.

| Cómo | Comando | Lo que recibe la gateway |
| --- | --- | --- |
| Usuario y password | `dgw login --user modeler` (la pide sin eco; `--password-stdin` para un script) | `Authorization: Basic` |
| API key | `dgw login --api-key-env NORTHWIND_ADMIN_KEY` | `X-Api-Key` |
| Un token ya obtenido (JWT) | `dgw login --token-env CI_JWT` | `Authorization: Bearer` |
| OpenID Connect | `dgw login --oidc` (el navegador del sistema y PKCE con *loopback*, RFC 8252, como el IDE de escritorio); `--device` sin navegador (RFC 8628) | el JWT del IdP como `Bearer`; el refresh token renueva el acceso antes de que venza |

- El perfil guarda **cómo** (el usuario, el nombre de la variable, el `issuer` y el `clientId` de OIDC), nunca la
  password ni la key: la regla de los perfiles de hoy.
- `dgw logout` cierra la sesión en la gateway (`DELETE /sessions/current`) y borra el token; `--all` cierra todas las
  de la credencial (`DELETE /sessions?credential=…`).
- `dgw whoami` (ya existe, sobre los datos) suma, con sesión, lo de `GET /admin/me`: sus roles de Administración y, por
  schema, su rol, sus stages y sus acciones.
- `dgw session list [--all]`, `dgw session revoke <id>`: las sesiones (`--all` y las de otros con `session.admin`).
- **En CI, sin `login`:** si no hay sesión pero sí una credencial (`DATA_GATEWAY_API_KEY`, `DATA_GATEWAY_TOKEN`), un
  comando de administración abre una sesión para esa corrida y la cierra al terminar. Un job que corre varios hace
  `dgw login` una vez y exporta `DATA_GATEWAY_SESSION`.
- Una sesión vencida o revocada (`SessionExpiredError`, `SessionRevokedError`) sale con 1 y el mensaje de volver a
  hacer `dgw login`; con OIDC y refresh token, se renueva sola.

## 3. Los comandos

Los grupos de hoy siguen igual. Se suman los de administración (`management`, con sesión):

### 3.1 Esquemas (workspaces)

| Comando | Ruta de la gateway | Acción |
| --- | --- | --- |
| `dgw schema list` | `GET /admin/workspaces` (su estado y la versión de su `lambdaORM.yaml`) | algún `.read` de sección |
| `dgw schema create <ruta> [--template empty \| --copy-of <ruta>] [--name] [--description]` | `POST /admin/workspaces` | `schema.admin` |
| `dgw schema delete <ruta> --confirm <ruta>` | `DELETE /admin/workspaces/{ruta}?confirm=` (a `.trash`, no borra) | `schema.admin` |
| `dgw schema file get [-f lambdaORM.yaml]` | `GET …/schema`: el texto y su versión | `config.read` (sin él, las secciones que puede leer) |
| `dgw schema file put -f lambdaORM.yaml [--if-version <v>]` | `PUT …/schema` con `If-Match` | `config.write` |
| `dgw schema file validate -f lambdaORM.yaml` | `POST /admin/validate`: los errores con su línea; sale con 1 si hay alguno | `config.read` |
| `dgw schema set\|add\|remove <at> [valor]`, `dgw schema rename <at> <nombre>` | `PATCH …/schema` (un elemento, con sus referencias) | el `.write` de la sección de `at` |
| `dgw schema references <at>` | `POST …/references` | el `.read` de la sección |
| `dgw schema variables [set NOMBRE=valor…] [remove NOMBRE…]` | `GET`/`PUT …/variables` (nunca un valor) | `infrastructure.read` / `.write` |
| `dgw schema get\|version\|domain\|entities…` | (hoy) el esquema **cargado**, por los datos | `read` |

- **`put` y la versión.** `file get` escribe la versión en stderr (y en `-o json`); `file put` la manda como
  `If-Match`: con `--if-version`, la dada; sin ella, la del último `file get` de ese esquema que `dgw` recuerda. Un `412`
  sale con 1 y el diff contra lo que hay; `--force` lee la versión actual y pisa.
- **`set` y el `at`.** `at` es el camino por nombres de `DATA_GATEWAY.md` §11.4, escrito con puntos:
  `domain.entities.Products.properties.price`; el valor, JSON, `@archivo` o `-`.
- **`init`** de `lambdaorm` es `schema create` + `schema variables set` (la conexión) + `schema add
  infrastructure.sources …` (el source con su dialecto); `dgw schema create --dialect PostgreSQL --connection-var
  CNX_NORTHWIND` lo hace en uno.

### 3.2 Los comandos de λORM sobre un stage

Corren en la gateway como **jobs** (`DATA_GATEWAY.md` §11.3), con las vistas previas de λORM en Rust (`push_plan`,
`drop_plan`, `pull_preview`, `introspect_preview`): `dgw` muestra su salida a medida que sale (el WebSocket
de eventos de `management`, o preguntando por el job) y sale con el código del resultado.

| `lambdaorm` | `dgw` | Vista previa | Acción |
| --- | --- | --- | --- |
| `push [-o] [--allow-destructive] [--seed]` | `dgw push [--allow-destructive] [--source] [--entities]` | las sentencias por source | `ddl` (+ `destructive`) |
| `pull [--keep]` | `dgw pull [--source] [--entities] [--keep]` | el diff del `lambdaORM.yaml` | `config.write` |
| `fetch [--sources] [--entities]` | `dgw fetch [--source] [--entities]` (sale con 1 si hay diferencias) | — | `read` |
| `drop` | `dgw drop` (pide escribir el stage, o `--confirm <stage>`) | las sentencias | `ddl` |
| `import -d <archivo>` | `dgw import -d @datos.json` (o `stage import`, que ya existe) | las filas por entidad | `stage.import` |
| `export -t <archivo>` | `dgw export > datos.json` (o `stage export`); `--save` además en `data/` del workspace | — | `stage.export` |
| `introspect -d <archivo> -n <entidad>` | `dgw introspect -d @datos.json -n Countries` | el diff y las filas | `config.write` |
| `incorporate -d <archivo> -n <entidad>` | `dgw incorporate -d @datos.json -n Countries` | el diff y las filas | `config.write` + `ddl` + `stage.import` |
| `migrate [--list] [--to] [--allow-destructive]` | `dgw migrate [--list] [--to <versión>] [--allow-destructive]` | las sentencias | `ddl` (`--list`: `read`) |
| `seed` | `dgw seed` | las filas | `stage.import` |
| `test [-f] [-s]` | `dgw test [-f Crm.fullName,Crm] [--stage]` | — | `config.write` |
| `read [--sources] [--entities]` | `dgw read [--source]` (`GET …/sources/{source}/structure`) | — | `infrastructure.read` |
| `build -l node [-m] [-r] [--view] [--all-roles]` | `dgw build -l node --out ./src [--model] [--repositories]` (el `.zip`, descomprimido); `--write` lo deja además en `src/` del workspace | — | `sourceCode.write` |
| `version` | `dgw version` (ya existe; con `--admin`, la del esquema en el workspace) | — | `read` |
| `schema` | `dgw schema get` (ya existe) | — | `read` |
| `execute`, `script`, `plan`, `metadata`, `parameters`, `model`, `constraints` | ya existen | — | `read` / `write` / `script` |

- **Vista previa y confirmación.** Lo que cambia las bases o el esquema se ve antes (`…/preview`) y se confirma con
  su `previewId`, que vale una vez, 10 minutos y con el mismo `lambdaORM.yaml`. `dgw` muestra la vista previa y
  pregunta; `--yes` confirma sin preguntar (un pipeline); `--dry-run` muestra la vista previa y no corre nada (el `-o` de
  `push` de `lambdaorm`). Sin terminal y sin `--yes`, sale con 2.
- **Un comando a la vez por esquema:** otro responde `409 BusyError`; `dgw` sale con 1 y dice cuál corre (`--wait`
  espera a que termine).
- `dgw jobs [id]`: los últimos jobs del esquema y el resultado de uno.

### 3.3 La salida y los códigos

Como hoy (`-o json|yaml|table|ndjson|raw`; 0, 1, 2, 3). Se suma: una vista previa en `table` es legible (las
sentencias por source, el diff con colores en una terminal); en `json`, lo que responde la gateway.

## 4. Los permisos

Cada comando de administración pide una acción de las que ya tiene la autorización de la gateway (los nombres de
`DATA_GATEWAY_AUTHORIZATION.md`: `config.write`, `ddl`, `schema.admin`…, en la §3 al lado de cada comando). La gateway
en Rust ya los usa para lo que tiene (`session.admin`, las secciones del `lambdaORM.yaml`); **cada ruta nueva que sume
el plan comprueba la suya**, con su prueba de que sin ella responde `403`. Decidido: `test` pide `config.write` (su
resultado decide qué funciones se pueden usar) y `build`, también como `.zip`, `sourceCode.write`.

Lo que hace falta para usar `dgw`:

1. **Que el usuario de `dgw` tenga esas acciones.** Las de administración se dan solo si se listan, nunca por defecto:
   en el rol de cada schema las de ese schema, y en un rol de Administración `schema.admin` (crear y borrar esquemas)
   y `session.admin` (las sesiones de otros). Un ejemplo, en `data-gateway.config.yaml`:

   ```yaml
   authorization:
     roles:                                   # de Administración: de la gateway, no de un schema
       platform:
         actions: [schema.admin, session.admin]
     users:
       modeler:
         roles: [northwind.default, platform]   # su vista.rol de λORM en northwind, y el de Administración
         password: '${MODELER_PASSWORD_HASH}'
         keys:
           - { name: modeler-ci, value: '${MODELER_KEY}' }
   orm:
     schemas:
       - path: northwind
         authorization:
           roles:
             default:                         # lo que el gateway le agrega a ese rol de λORM
               stages: ['*']
               actions: [config.write, domain.write, infrastructure.write, application.write, state.read,
                         sourceCode.write, ddl, stage.import, stage.export, workbench.write]
   authentication:
     methods:
       - { adapter: local, type: basic }      # dgw login --user
       - { adapter: local, type: apikey }     # dgw login --api-key-env
   ```

   (La forma es la de `DATA_GATEWAY_AUTHORIZATION.md` §3; esta plantilla va en la documentación de `dgw`.)
2. **`management` encendido**, con la autenticación que `dgw login` va a usar.

## 5. Lo que tiene la gateway en Rust y lo que le falta

| Para | Tiene (9.1.0) | Falta |
| --- | --- | --- |
| `login`, `logout`, `session`, `whoami` | `/sessions` (login, `current`, logout, listar, revocar), `/admin/me`; `apikey`, `bearer`, `basic`; las sesiones en el schema de sistema (compartidas por las réplicas) y passwords scrypt (C1) | `expiresAt` de las keys; `jwt` (para OIDC) |
| `schema list`, `file get\|put\|validate` | `GET /admin/workspaces`, `GET`/`PUT …/schema` con versión, `POST /admin/validate` | — |
| `schema create\|delete` | `POST`/`DELETE /admin/workspaces` (C2) | el rol del creador, persistido (hoy en memoria hasta un reinicio) |
| `schema set\|add\|remove\|rename`, `references` | `PATCH …/schema` sobre el YAML conservando comentarios, `references` (C2) | — |
| `schema variables` | `GET`/`PUT …/variables` (C2) | — |
| `push`, `pull`, `fetch`, `drop`, `import`, `export`, `introspect`, `incorporate`, `migrate`, `seed`, `test`, `jobs` | `…/commands` (resumen, vista previa, correr), `…/jobs`; uno a la vez por esquema, `job.started`/`job.finished` en los eventos; `pull`/`introspect`/`incorporate` escriben el YAML con lo que cambió (C3) | la salida de un job mientras corre (`job.output`); la auditoría |
| `read` | `GET …/sources/{source}/structure` y `GET …/structure` (todos los sources del stage), con `stage_read` de λORM (C4) | — |
| `build` | `POST …/build` (con `content`, `write`), `GET …/build.zip`: el `NodeLanguage` de `lambdaorm-cli` sobre archivos en memoria (C4) | `-l rust` (el metamodelo que `lambdaorm-cli` también genera) |

Todo esto está también en `pending/DATA_GATEWAY.md`; el orden lo da `pending/CLI_PLAN.md`.

## 6. Lo que no

- `dgw` no corre λORM local ni abre bases: sin una gateway no hay CLI (la decisión de este diseño).
- No guarda credenciales, solo el token de la sesión, que vence (`management.sessions.idleTimeout` / `maxLifetime`).
- No edita el `lambdaORM.yaml` con un editor propio: `file get`, el editor que se quiera, `file put`.
