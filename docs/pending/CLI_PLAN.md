# Plan: dgw en el lugar de `@lambdaorm/cli`

> 2026-12-10. El diseño: [`../CLI.md`](../CLI.md). Lo que hay que hacer, en qué orden; lo hecho sale de acá (queda en la
> historia de git). Decidido por el usuario: **solo la gateway en Rust** (`packages/data-gateway`); la de Node
> (`packages/data-gateway-node`) queda archivada. Las decisiones de la §3, las recomendadas.

## 0. Punto de partida

- **`dgw` 0.3.1** (`packages/cli`, sobre `client-go` 0.6.0): los datos por los cinco transportes, el esquema cargado,
  `stage exists|export|import`, `files`, `version`, `health`, `ping`, `schemas`, `whoami`, perfiles. Nada de
  `management`.
- **`@lambdaorm/cli` 5.0.6** (`core/packages/cli`): `version`, `init`, `build`, `schema`, `push`, `pull`, `fetch`,
  `read`, `introspect`, `incorporate`, `drop`, `import`, `export`, `migrate`, `seed`, `test`, `execute`, `script`,
  `plan`, `metadata`, `parameters`, `model`, `constraints`, sobre un workspace local.
- **La gateway en Rust 9.0.1**: en `management`, `/sessions` completo (en memoria; C1 lo pasa al schema de sistema), `/admin/me`, `GET /admin/workspaces`, el
  `lambdaORM.yaml` (`GET`/`PUT` con versión), `validate`, `files`, `GET variables`, `workbench` (lectura); `GET
  commands` sin comandos y `GET jobs` vacío; el resto de `/admin`, `501` (`CLI.md` §5).
- **λORM en Rust** (`lambdaorm-rust`, crate `lambdaorm`) ya tiene lo que los comandos necesitan: `push`, `push_plan`,
  `drop`, `drop_plan`, `pull`, `pull_preview`, `introspect`, `introspect_preview`, `incorporate`, `migrate`,
  `migrations`, `stage_fetch`, `stage_read`, `stage_export`, `stage_import`, `stage_seed`, `execute_tests`. El
  generador de código (`build`) está en `lambdaorm-cli`, no en una crate de biblioteca.

## 1. Fases

Cada fase es un PR contra `develop` (`feature/dgw-<fase>`) con **las dos partes**: la gateway en Rust (`cargo fmt`,
`clippy -D warnings`, `cargo test`) y `dgw` (sus tests con `httptest`). Sale una versión menor de cada uno
(`release/data-gateway-<v>` y la etiqueta `packages/cli/v<v>`), y de `client-go` si cambia su API.

| Fase | La gateway en Rust | `dgw` (y `client-go`) | Resultado |
| --- | --- | --- | --- |
| **C1 Sesiones** | **Hecho en la gateway** (rama `feature/dgw-c1-sessions`): el **schema de sistema** (`state.source`, `GATEWAY_STATE.md`; SQLite en `<workspacePath>/.data-gateway/state.sqlite` por defecto, PostgreSQL para varias réplicas) con `Sessions` y `SessionConnections`: las sesiones sobreviven un reinicio y las comparten las réplicas (Valkey no hace falta; queda opcional para avisos al instante); passwords con hash scrypt (el formato de Node); un `authentication` con `methods:` sin `adapter` ya no entra como anónimo. Falta: el `expiresAt` de las keys (va con la administración de usuarios) | **Hecho** (misma rama): `client-go/admin`: `Login`, `Logout`, `Current`, `Sessions`, `Revoke`, `RevokeCredential`, `Me`, `Do`, la sesión en `X-Data-Gateway-Session`. `--admin-url`, `--session` y sus variables (`--schema` pasa a C2, donde están los comandos de un workspace); el perfil con `admin-url`, `user`, `api-key-env`/`token-env`; `login` (`--user` sin eco, `--password-stdin`, `--api-key-env`, `--token-env`), `logout [--all]`, `session list [--all]`, `session revoke`, `whoami` con `/admin/me`; `~/.config/dgw/sessions.yaml` (`0600`); la sesión implícita de CI | `dgw login` / `whoami` / `logout` |
| **C2 Esquemas** | **Hecho** (misma rama): `yaml_merge` (el YAML reescrito solo donde cambió: idéntico byte a byte si no cambia nada, probado con los 7600 renglones de Ilusor), el directorio de esquemas cambia en caliente; el creador tiene las secciones de su esquema hasta un reinicio (persistirlo va con la administración de roles). Lo pedido: `POST`/`DELETE /admin/workspaces` (plantilla `empty`, `copyOf`, a `.trash`), `PUT …/variables`, `PATCH …/schema` (`set`, `add`, `remove`, `rename` con sus referencias, concurrencia por elemento) sobre el YAML **conservando comentarios y estilo**, `POST …/references`; cada una con su acción (`schema.admin`, el `.write` de la sección) | **Hecho**: `schema list\|create\|delete`, `schema file get\|put\|validate` (la versión recordada, `--if-version`, `--force`, el diff de un `412`), `schema set\|add\|remove\|rename` (el `at` con puntos), `references`, `variables`; `create --dialect --connection-var` (el `init` de `lambdaorm`) | un esquema de cero, editado y validado desde la terminal |
| **C3 Jobs** | **Hecho** (misma rama), salvo `job.output` y la auditoría: `…/commands` y `…/jobs`; los que cambian las bases o el YAML corren solo su vista previa (una vez, 10 min, mismo YAML); `pull`, `introspect`, `incorporate` corren sobre un λORM propio y escriben el YAML con `yaml_merge`; `migrate` muestra los `undo` de las migraciones posteriores. Lo pedido: Los jobs (uno a la vez por esquema, `BusyError`; su registro en `orm_state/jobs/`), las vistas previas (`previewId`, una vez, 10 min, atada a la versión del YAML), su salida por el WebSocket de eventos (`job.output`, `job.finished`), la auditoría; los comandos sobre λORM en Rust: `version`, `fetch`, `export`, `import`, `push`, `drop`, `migrations`, `migrate`, `seed`, `test`, `pull`, `introspect`, `incorporate` (los tres últimos escriben el YAML con lo que cambió, conservando el resto); `source`/`entities`; `destructive` | **Hecho**: dgw pregunta por el job (`jobs/{id}`); `--yes`, `--dry-run`, `--wait`, sin vista previa no corre nada vacío. Lo pedido: El seguimiento de un job (eventos o `jobs/{id}`), la vista previa y su confirmación (`--yes`, `--dry-run`, sin terminal → 2), `--wait`, `jobs [id]`; `push`, `pull`, `fetch` (1 si hay diferencias), `drop --confirm`, `migrate [--list] [--to]`, `seed`, `import`, `export [--save]`, `introspect`, `incorporate`, `test` | los comandos de λORM sobre un stage |
| **C4 Código y estructura** | **Hecho** (misma rama): no hizo falta mover nada en lambdaorm-rust: la gateway usa `lambdaorm-cli` como biblioteca (`NodeLanguage::build_domain` con un `FileStore` en memoria y sin npm); `POST …/build` (`content`, `write`: el modelo reescrito, un repositorio que está queda), `GET …/build.zip`, `GET …/sources/{source}/structure` y `GET …/structure`. Lo pedido: El generador de `lambdaorm-cli` movido a una crate de biblioteca de lambdaorm-rust (o `lambdaorm-base`, como lo hizo core); `POST …/build` y `GET …/build.zip`; `GET …/sources/{source}/structure` (`stage_read`) | **Hecho**: `dgw build --out <dir>` (con el texto de cada archivo en el JSON, sin `.zip`; nunca fuera de `--out`), `-m`, `-r`, `--write`, `--view`, `--all-roles`; `dgw read [--source] [--stage]`. Falta: `version` del esquema. Lo pedido: `build -l node --out <dir>` (el `.zip` descomprimido sin salir de `--out`), `--write`, `--model`/`--repositories`; `read [--source]`; `version` del esquema | todo lo de `lambdaorm` |
| **C5 OIDC** | **Hecho en la gateway** (misma rama): `adapter: jwt` (también con sus campos junto al `adapter`, como la conformidad), la sesión que dura lo que su token y `POST /sessions/current/renew`. **dgw, en pausa** (2026-12-10: por ahora API key). Lo pedido: `jwt` (hoy la gateway no arranca con él, `pending/DATA_GATEWAY.md`) | `login --oidc` (navegador con PKCE y *loopback*, RFC 8252), `--device` (RFC 8628), refresh token, `logout` en el `end_session_endpoint`; contra el Keycloak de la conformidad (`OIDC_LOGIN.md`) | login con un IdP |
| **C6 Deprecar `@lambdaorm/cli`** (en core) | **Descartado** (2026-12-10): lambda-orm/core queda congelado, sin cambios ni releases. Hecho sin tocar core: `npm deprecate` de `@lambdaorm/lib`, `lambdaorm`, `@lambdaorm/cli` y `lambdaorm-cli` (el aviso apunta a la gateway y a `dgw`). Lo pedido: | El aviso en su README y en `lambdaorm --help` (cada comando, su `dgw`), `npm deprecate @lambdaorm/cli`, la tabla de `CLI.md` §3 en la wiki (cuando se retome), los labs de la CLI (`lambdaorm-labs/labs/cli`) con `dgw` y la gateway en compose | `lambdaorm` sin uso nuevo |

C1 va primero (todo lo demás necesita sesión); C2 y C3 en cualquier orden; C6 cuando C1–C4 estén publicados. Las
partes de la gateway que tocan λORM en Rust (C3, C4) pueden pedir cambios en lambdaorm-rust: se hacen allá primero.
**Estado (2026-12-10):** C1–C4 publicados (dgw 0.4.0, client-go 0.7.0, data-gateway 9.1.0); C5 hecho en la gateway, en
dgw en pausa (por ahora API key); C6 descartado.

## 2. Riesgos

- **El YAML conservando su formato**: resuelto en C2 (`application/yaml_merge.rs`, sobre las posiciones de
  `saphyr-parser`); C3 (`pull`/`introspect`) lo usa igual.
- **Los labs y la conformidad** corren hoy contra la imagen de Node; probar `dgw` contra la de Rust ya no necesita
  la checkout de lambdaorm-rust (sus crates están en crates.io desde 2026-12-14).

## 3. Decisiones

| # | Tema | Decidido |
| --- | --- | --- |
| 1 | El cliente de `management` | un paquete `admin` en `client-go` (`…/packages/client-go/admin`); los demás clientes no lo suman por ahora |
| 2 | Los comandos de esquema | `schema create\|delete\|list`, `schema file get\|put\|validate`, `schema set\|add\|remove\|rename`; `schema get` sigue siendo el esquema cargado |
| 3 | Los comandos de un stage | en la raíz (`dgw push`), como en `lambdaorm` |
| 4 | El token | `~/.config/dgw/sessions.yaml` con `0600` |
| 5 | CI sin `login` | sesión implícita por corrida con una credencial del entorno |
| 6 | La URL de `management` | `--admin-url` y un campo del perfil |
| 7 | `test` | `config.write` |
| 8 | `build` como `.zip` | `sourceCode.write` |
| 9 | `init` | `schema create --dialect --connection-var` |

## 4. A revisar en λORM en Rust antes de C3–C4

- `push --seed` de `lambdaorm`: `push` y después `seed`, o una opción.
- `pull --keep`: hecho (`remove_entities`, `remove_properties`, `remove_relations` en falso).
- `fetch --sources a,b`: si `QueryOptions` toma varios sources.
- `build --view <vista.rol>` y `--all-roles`: si el generador de `lambdaorm-cli` los tiene.
- `--allow-destructive` en `push` y `migrate`: hecho (`QueryOptions.allow_destructive`; la gateway pide la acción
  `destructive`).

## 5. Pruebas

- Gateway: las pruebas de cada ruta (con y sin su acción: `403`), el `PATCH` sobre el YAML de Ilusor, un job que falla,
  la vista previa vencida o de otra versión (`409`).
- `dgw`: unitarias con `httptest` (login de cada tipo, sesión vencida, `412` de `file put`, `--yes`/`--dry-run`,
  `BusyError`).
- Juntas: un paso `cli-admin` en `scripts/ci-local.sh` con la imagen de la gateway en Rust, `management` y un usuario
  con estas acciones: crear un esquema de Northwind en SQLite, `push`, `import`, `execute`, `pull`, `build`, `drop`,
  borrar el esquema.

## 6. Fuera de este plan: archivar `data-gateway-node`

Lo que implica, a hacer aparte: sacarla de `pnpm build/lint/test` y de `ci.yml` (y de `scripts/ci-local.sh`, sus
pruebas de integración), dejar de publicar `flaviorita/data-gateway-node` (`data-gateway-node-image.yml`), pasar la
conformidad, los labs (`lab/*`) y el IDE a la imagen de Rust, y marcarla archivada en `CLAUDE.md`, `README.md` y
`DEPLOY.md`.
