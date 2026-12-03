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
| R3 | Publicar los clientes de Go, Rust, C# y Java 0.3.0 | Nunca publicados (crates.io, NuGet y Maven Central no los tienen): los tokens, el namespace de Maven Central y la firma GPG, en DEPLOY.md, *The clients of other languages*. El de Go necesita su espejo público `lambda-orm/data-gateway-client-go` (no comprobado). Después del IDE |

## 2. Lo que falta en λORM

Descrito para core, con la causa y lo que se espera, en core `docs/pending/GATEWAY_PENDINGS.md`. Cada uno es un
`test.failing` en `packages/data-gateway/tests/integration/lambdaormGateway.test.ts` (G1–G7) o
`lambdaormSource.test.ts` (C10); cuando core lo publique, se sube λORM y se quita lo que la gateway hace mientras tanto
(cada lugar cita `GATEWAY_PENDINGS.md G<n>`).

| # | Qué | La gateway mientras tanto |
| --- | --- | --- |
| G1 | PostgreSQL: `bulkInsert` de un `text` escribe el valor sin comillas (inyección SQL) | no hace `bulkInsert` de `text` |
| G2 | un `text` con una fecha adentro se lee como fecha | sus JSON van en `string` sin largo (`ormState.ts`) |
| G3 | `.page()` no toma variables | escribe los números en la consulta (`ormState.ts`, `outboxDestinations.ts`) |
| G4 | `p.x == null` no encuentra los nulos | `isNull()` (`ormState.ts`) |
| G5 | una propiedad `context` no llega en un `insert` | ninguna propiedad se llama así |
| G6 | `year()` en un `map` agrupa por la columna | — |
| G7 | SQLjs con `{ file }` escribe solo en `end()` | el estado en SQLite va por `node:sqlite` ([GATEWAY_STATE.md](../GATEWAY_STATE.md)) |
| G8 | `IOrm` sin `onDataChange`, `outbox` ni prueba de conexiones | castea a `Orm` (`lambdaOrmAdapter.ts`, `schemaComposer.ts`) |
| C10 | `read()` no dice qué schema de la base leyó | la estructura de un source no tiene `dbSchema` ([SOURCE_PLAN.md](../SOURCE_PLAN.md), F1) |

## 3. Por decidir o rever

| # | Qué | Notas |
| --- | --- | --- |
| D1 | La generación de código para los clientes de la gateway | El build tiene solo `node` (`@lambdaorm/lib`); `client-node` generaba para `@lambdaorm/client`, que ya no existe. Rever con los clientes de este repo (el de Node tiene `Repository`, `ReadRepository`, `WriteRepository` y los tipos de un modelo) |

## 4. En curso

| # | Qué | Notas |
| --- | --- | --- |
| E1 | La consulta con nombre `companiesByLikeName` del lab ilusor (`packages/lab-ilusor/workspace/ilusor/lambdaORM.yaml`) | Un borrador: `queries` quedó fuera de `application` (que quedó vacío), no es una lista, usa `body` en vez de `query` y su nombre lleva la firma. Arreglarlo y probarlo con el gateway del lab (REST, WebSocket, MCP) |
| E2 | La rama `bugfix/gateway-pendings` | Sin push: las pruebas de G1–G8 y C10 y los apaños que citan core. Su PR a `develop` cuando core publique, junto con la subida de λORM |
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
