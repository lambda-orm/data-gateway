# Pendientes de la Data Gateway

Lo que sigue abierto en este repositorio (revisado el 2026-12-03, con la rama `feature/projects`: λORM lib 6.1 / base
5.1 y las consultas de los proyectos). Lo hecho está en los CHANGELOG de cada paquete, en la wiki y en el documento de cada
feature (`SOURCE.md`, `JWT.md`, `SUBSCRIPTIONS.md`…); las listas de pendientes anteriores están en el historial de git
de este archivo (antes `docs/PENDINGS.md`). Lo que λORM tiene que resolver está, para core, en core
`docs/pending/`.

## 1. Releases

| # | Qué | Notas |
| --- | --- | --- |
| R1 | Liberar data-gateway **7.0.0** (rompe: λORM 6, las consultas de los proyectos), el IDE 1.8.0, `@lambdaorm/ui` y `@lambdaorm/data-gateway-client-node` | Lo de `Unreleased` y los changesets: los proyectos de λORM 6, la vista de un source, los comandos de un source, el cliente de Node con repositorios, el build solo `node`. Ramas `release/data-gateway-7.0.0` y `release/ide-1.8.0` ([DEPLOY.md](../../DEPLOY.md)); se esperan más cambios antes |
| R2 | Publicar la página de sources de la wiki | `ide/Sources.md` (en, es, pt, de) en la rama `feature/ide-sources` de lambda-orm/wiki, con la release (dice IDE 1.8.0 y data-gateway 6.1.0: va a ser 7.0.0). Le faltan las capturas |
| R3 | Publicar los clientes de Rust, C# y Java (y el de Go con su `Unreleased`: `query_<project>__<query>`) | Nunca publicados (crates.io, NuGet y Maven Central no los tienen): los tokens, el namespace de Maven Central y la firma GPG, en DEPLOY.md, *The clients of other languages*. El de Go necesita su espejo público `lambda-orm/data-gateway-client-go` (no comprobado) |

## 2. Lo que falta en λORM

Nada abierto (2026-12-03): G1–G8 y C10 salieron en lib 6.1 / base 5.1 (core, `docs/info/FEATURES.md` §31), y la
gateway ya no hace nada mientras tanto; sus pruebas quedan en `lambdaormGateway.test.ts` y `lambdaormSource.test.ts`.

## 3. Por decidir o rever

| # | Qué | Notas |
| --- | --- | --- |
| D1 | La generación de código para los clientes de la gateway | El build tiene solo `node` (`@lambdaorm/lib`); `client-node` generaba para `@lambdaorm/client`, que ya no existe. Rever con los clientes de este repo (el de Node tiene `Repository`, `ReadRepository`, `WriteRepository` y los tipos de un modelo). λORM 6 genera además `queries.ts`, una clase por proyecto con un método por consulta (`orm.executeQuery`): en un cliente, sería `client.query('<project>.<query>')` |
| D2 | Los proyectos en archivos, desde la administración y el IDE | Un proyecto puede estar en su archivo (`application.projects: [{ name, file }]`) o escrito en el schema (`content`). Los workspaces de este repo los tienen en el schema. La administración edita el `lambdaORM.yaml` (y la sección Application como YAML): editar el archivo de un proyecto, crearlo y validarlo, en el IDE (y su árbol: proyectos, carpetas, consultas, listeners, funciones) |
| D3 | El estado de la gateway en SQLite por λORM | Con G7 resuelto (SQLjs con `{ file }` escribe en cada escritura), el estado en SQLite podría ir por λORM en vez de `node:sqlite` ([GATEWAY_STATE.md](../GATEWAY_STATE.md)): decidir si conviene (hoy `node:sqlite` es durable y seguro entre procesos) |
| D4 | Las funciones de los proyectos y sus tests | λORM 6 tiene funciones de expresión, de dialecto y de transformación, bloqueadas hasta que pasan sus tests (`orm.executeTests`). Decidir si la gateway corre los tests al cargar un schema (y dice cuáles fallan), y si la administración los muestra |

## 4. En curso

| # | Qué | Notas |
| --- | --- | --- |
| E1 | La consulta con nombre `companiesByLikeName` del lab ilusor (`packages/lab-ilusor/workspace/ilusor/lambdaORM.yaml`) | Un borrador, que con λORM 6 va en un proyecto: `application.projects: [{ name, content: [{ name: companiesByLikeName, type: query, signature: companiesByLikeName(name:string), body }] }]` (el nombre del proyecto no puede ser el de una entidad, un enum ni una vista). Hoy `queries` quedó fuera de `application`. Arreglarlo y probarlo con el gateway del lab (REST, WebSocket, MCP `query_<project>__companiesByLikeName`) |
| E2 | La rama `feature/projects` | Sin push: λORM 6.1, las consultas de los proyectos, los apaños de G1–G8 y C10 quitados (sobre `bugfix/gateway-pendings`, que va con ella). Su PR a `develop` |
| E4 | La wiki del gateway con los proyectos | Las páginas que dicen `application.queries` o `query_<name>` (REST, MCP, WebSocket, los clientes, la configuración: `orm.schemas[].queries`): al final del día |
| E3 | La página de sources de la wiki | El ajuste de C9 (los cuatro idiomas) sin commit en la rama `feature/ide-sources` de lambda-orm/wiki |

## 5. Ilusor

Lo que hay que llevar a Ilusor está en [ILUSOR_PENDINGS.md](ILUSOR_PENDINGS.md) (al 2026-11-27: desactualizado). Además:
el modelo real de Ilusor no carga en λORM 5 ni 6 (comprobado en 5) (sus vistas listan entidades para excluirlas: *a view lists the entities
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
