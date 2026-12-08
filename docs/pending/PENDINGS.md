# Pendientes de la Data Gateway

Lo que sigue abierto en este repositorio (revisado el 2026-12-02, con `develop` en el merge de #75: la vista de
sources y el cliente de Node). Lo hecho está en los CHANGELOG de cada paquete, en la wiki y en el documento de cada
feature (`SOURCE.md`, `JWT.md`, `SUBSCRIPTIONS.md`…); las listas de pendientes anteriores están en el historial de git
de este archivo (antes `docs/PENDINGS.md`). Lo que λORM tiene que resolver está, para core, en core
`docs/pending/`.

## 1. Releases

| # | Qué | Notas |
| --- | --- | --- |
| R1 | El secret `NPM_TOKEN` del repo | El release de 7.0.0 (2026-12-03: imágenes 7.0.0 y 1.8.0, `ide-v1.8.0`, `@lambdaorm/ui` 0.8.0, `@lambdaorm/data-gateway-client-node` 0.3.0) falló con E404 al publicar `client-node`: el token no tiene permiso de escritura sobre el paquete, y `ui` y `client-node` se publicaron a mano. Cambiarlo por un token Automation, o por uno granular con escritura sobre los dos paquetes |
| R2 | Publicar la página de sources de la wiki | `ide/Sources.md` (en, es, pt, de) en la rama `feature/ide-sources` de lambda-orm/wiki. Le faltan las capturas |
| R3 | Publicar los clientes desde un workflow | 2026-12-04: todos publicados a mano en 0.4.0 (Rust en crates.io, C# en NuGet, Java en Maven Central por un bundle firmado subido al Central Portal; Go 0.4.0 y `dgw` 0.1.1 en sus espejos). Lo que falta es un workflow que los publique al llegar su versión a `main`: secrets de crates.io y NuGet (o la política de Trusted Publishing de NuGet ya creada para `lambda-orm/data-gateway`), y para Maven Central un token del Portal y la clave GPG en secrets |

## 2. Lo que faltaba en λORM

G1–G8 y C10 se resolvieron en core (`@lambdaorm/base` 5.1.0, `@lambdaorm/lib` 6.1.0; core `docs/info/FEATURES.md`
§31) y la gateway dejó sus apaños (rama `feature/core-gateway-fixes`): sus pruebas en `lambdaormGateway.test.ts` y
`lambdaormSource.test.ts` son pruebas comunes. Queda de G7: el estado en SQLite sigue en `node:sqlite` hasta que core
tenga un SQLite nativo ([GATEWAY_STATE.md](../GATEWAY_STATE.md)).

## 3. Por decidir o rever

| # | Qué | Notas |
| --- | --- | --- |
| D1 | La generación de código para los clientes de la gateway | El build tiene solo `node` (`@lambdaorm/lib`); `client-node` generaba para `@lambdaorm/client`, que ya no existe. Rever con los clientes de este repo (el de Node tiene `Repository`, `ReadRepository`, `WriteRepository` y los tipos de un modelo) |
| D2 | Los scripts de los proyectos (λORM 7) en REST, WebSocket y MCP, como las consultas | `orm.executeQuery(nombre)` los corre, pero cada `orm.execute` de un script puede llevar sus propias opciones (la vista…): exponerlos necesita decidir con qué permiso y en qué vista corren, y qué se audita (no se pueden clasificar por su texto como una consulta). Hoy la gateway solo los guarda si pasan sus tests y los prueba (`function-tests`) |
| D3 | Completar el namespace en la firma (IDE) | El editor de la firma completa los tipos; podría sugerir los namespaces que ya usa la aplicación |
| D4 | `__` en un namespace | El nombre de la herramienta MCP de una consulta cambia `.` por `__` (`query_geo__near`): un namespace o un nombre con `__` podría dar el mismo nombre de herramienta que otro. Ver si λORM lo prohíbe en el namespace |

## 4. En curso

| # | Qué | Notas |
| --- | --- | --- |
| E1 | La consulta con nombre `companiesByLikeName` del lab ilusor (`lab/ilusor/workspace/ilusor/lambdaORM.yaml`) | Un borrador: `queries` quedó fuera de `application`, no es una lista, y su nombre lleva la firma. Con λORM 7 es un elemento `type: query` de un proyecto (el `base`, en `projects/base.yaml`) con `signature: [namespace.]companiesByLikeName(name:string)`. Arreglarlo y probarlo con el gateway del lab (REST, WebSocket, MCP) |
| E4 | Performance del gateway (core `docs/roadmap/PERFORMANCE.md`), rama `feature/gateway-performance` | Hechos, sin PR ni release: PF2, PF3 (`runtime.workers`), PF7, PF11, PF12, el framing de `process`, las suscripciones compartidas, los clientes Rust, C# y Java pidiendo compresión; λORM 7.1 (`maxRows` de los roles en toda lectura: 422 `TooManyRowsError`), PF8 en el gateway (el `maxRows` de las consultas con nombre en λORM, `maxResponseBytes` mientras se serializa), PF9 (`PF9_STREAM_PLAN.md`: el gateway, la suite de conformidad, los clientes Node, Go, Rust, C#, Java, `dgw` y el IDE). Medido en `lab/neondatabase/bench/RESULT_2026-12-05_*` y `RESULT_2026-12-06_gateway-lib-7.1.0.md`. PF15 medido y no hecho (el edge satura en ~10 mil req/s). Versión 8.2.0 / IDE 1.11.0 en la rama; lo medido, en el `PERFORMANCE.md` de core (rama `feature/perf-gateway-measurements`). Falta: los PR a `develop` (aquí y en core) |
| E5 | Un connect trabado de `pg.Pool` cuelga el schema | **Hecho**: `@lambdaorm/lib` 7.1.1 (core #336) pone `connectionTimeoutMillis` 10 s cuando el source no lo dice (`0` = sin límite); el gateway 8.2.0 la usa |
| E6 | Streams con includes a la vez (lab TPC-H, `lab/tpch`) | Con lib 7.1.1, unos pocos NDJSON con includes a la vez bloqueaban el pool del schema (cada stream retenía la conexión de su cursor esperando otra para sus includes): arreglado en core (PF19, rama `bugfix/stream-pool-deadlock`, sin publicar). Cuando salga: subir `@lambdaorm/lib` aquí. Queda en la gateway: con más streams que conexiones, los que sobran fallan a los 10 s del `connectionTimeoutMillis`; poner un límite de streams a la vez por schema (por debajo del `max` del pool) que espere o conteste 503, o documentar que el pool se dimensiona con eso |
| E3 | La página de sources de la wiki | El ajuste de C9 (los cuatro idiomas) sin commit en la rama `feature/ide-sources` de lambda-orm/wiki |

## 5. Ilusor

Lo que hay que llevar a Ilusor está en [ILUSOR_PENDINGS.md](ILUSOR_PENDINGS.md) (al 2026-11-27: desactualizado). Además:
el modelo real de Ilusor no carga en λORM 5 (sus vistas listan entidades para excluirlas: *a view lists the entities
it includes*), y por eso fallan las dos L34 de `model.spec.ts` en el lab ilusor-cloud.

## 6. Cómo trabajar acá

- `CLAUDE.md`, `DEPLOY.md` y `docs/HANDOFF.md`: comandos, ramas, releases, el entorno con Ilusor.
- Antes de cada push: `scripts/ci-local.sh check` (y `clients`, `lab` cuando toque la gateway o λORM). Las pruebas de
  integración sobre PostgreSQL: `DATA_GATEWAY_TEST_POSTGRES` (el JSON de la conexión, o una URL en las que la aceptan).
- Git Flow: `feature/…`, `bugfix/…`, `release/…` desde `develop`; PRs a `develop`; nunca push directo a `main` ni a
  `develop`. Commits Conventional, con el número de ticket.
- Las imágenes las publica el workflow cuando una versión nueva llega a `main`; npm, Changesets. Nada se publica sin
  el OK del dueño.
- Un cambio que necesita λORM se hace y se libera primero en `lambda-orm/core` (anotado con su prueba que falla), y
  después se sube la versión acá.
- En pruebas con navegador o con el gateway de desarrollo: nunca borrar ni pisar la sesión del usuario
  (`/admin/session`, `.data-gateway/state.sqlite`); usar un workspace y puertos propios, y detener procesos por PID.
