# Pendientes de la Data Gateway

Todo lo que sigue abierto, en un solo lugar (revisado el 2026-12-14, con `develop` en la gateway 9.7.0 y lo de R6 en
PRs, el IDE 1.15.0, los clientes publicados y los proveedores JPA 0.2.2 en Maven Central). Lo hecho está en los
CHANGELOG de cada paquete y en la wiki; los planes ya implementados se borraron de esta carpeta y quedan en el historial de git.

El detalle de cada tema sigue en su documento:

| Documento | De qué |
| --- | --- |
| [ROADMAP.md](ROADMAP.md) | La lista del dueño: clientes, labs, IDE, wiki, dialectos, limpieza |
| [DATA_GATEWAY.md](DATA_GATEWAY.md) | Lo que le falta a la gateway en Rust frente a la de Node |
| [CLI_PLAN.md](CLI_PLAN.md) | `dgw` y la administración desde la línea de comandos |
| [JPA/CLIENT_JAVA_JPA_ANALISYS.md](JPA/CLIENT_JAVA_JPA_ANALISYS.md) | El proveedor JPA: el análisis por ítem (la tabla de §12 está atrasada: P1c y G10 ya están hechos) |
| [JPA/CLIENT_JAVA_JPA_TECHNICAL_DEBT.md](JPA/CLIENT_JAVA_JPA_TECHNICAL_DEBT.md) | La deuda del proveedor JPA |
| [PERFORMANCE_PLAN.md](PERFORMANCE_PLAN.md) | Los includes de uno leídos una sola vez por consulta (caché con tope en λORM): la batería de medidas del lab tpch y las fases |
| [TPCH_LABS_PLAN.md](TPCH_LABS_PLAN.md), [especificaci_n_de_laboratorios_de_rendimiento_para_orm.md](especificaci_n_de_laboratorios_de_rendimiento_para_orm.md) | Los labs de rendimiento TPC-H |

## 1. Releases y publicación

| # | Qué | Notas |
| --- | --- | --- |
| R1 | El secret `NPM_TOKEN` | Hecho el 2026-12-30: npm publica sin token (environment `npm`, [CREDENTIALS.md](../github/CREDENTIALS.md)) |
| R3 | Publicar los clientes desde un workflow | Hecho el 2026-12-30 (`clients-release.yml`); Java y JPA, a mano: R9 |
| R5 | La licencia en los paquetes publicados | Gateway, IDE, `ui` y `dgw`: Elastic License 2.0. Los clientes: Apache 2.0 desde el 2026-12-30, publicados todos menos Java y JPA (R9). Abierto: `@lambdaorm/base`, de la que depende `client-node`, sigue con Elastic |
| R6 | Mergear los PRs de la gateway en Rust | `feature/lambdaorm-crates-io` (los crates de λORM desde crates.io, sin `.cargo/config.toml` ni checkout de lambdaorm-rust) y `feature/data-gateway-ci` (el job de `cargo` en `ci.yml`, la suite como requisito de la imagen, files, suscripciones, `mcpWebSocket`, SSE heredado de MCP, `context` del cliente). La segunda sale de la primera: mergear en ese orden. Confirmar en el PR que el job "Data gateway (Rust)" de `ci.yml` pasa en GitHub (en local pasa) |
| R7 | Release de la gateway 9.8.0 | Lo de R6 está en `packages/data-gateway/CHANGELOG.md` como "Unreleased": rama `release/data-gateway-9.8.0`, versión en `Cargo.toml`. Será la primera imagen que el workflow construye sin el checkout de lambdaorm-rust y la primera que pasa por la suite en CI (ver cuánto tarda el job: compila la imagen y corre los 7 clientes) |
| R8 | Los secrets que ya no se usan | En pausa hasta R10: los secrets de repositorio que reemplazaron los environments, los de `lambdaorm-rust` y su deploy key, y los tokens anteriores |
| R9 | Publicar Java 0.13.0 y JPA 0.6.0 | En pausa desde el 2026-12-30: en Maven Central quedan el cliente 0.12.0 y JPA 0.5.0. Mientras tanto se instalan en el repositorio local de Maven ([DEPLOY.md](../../DEPLOY.md)). Al retomar: el token de la cuenta dueña de `io.github.lambda-orm`, una clave GPG nueva, el límite mensual de publicaciones (unas 7; el cliente y JPA son una cada uno) y si Sonatype los considera de carácter comercial (plan pago), aunque ya son Apache 2.0. Después, las versiones de los README y la fecha de los CHANGELOG, y *Clients release* con `java` |
| R10 | Scripts de contingencia para publicar desde una máquina | Prioridad baja. Todo se publica con los workflows de GitHub; esto es solo para cuando GitHub no pueda. Un script por repositorio (este y lambdaorm-rust) que publique solo las versiones que faltan, con los mismos pasos y pruebas que el workflow; pida las claves en el momento, sin dejarlas en archivos ni en el perfil de la shell; tenga `dry-run` y confirmación antes de publicar; y compile con límites de memoria y disco. Hasta definirlo no se revocan los tokens anteriores. PyPI y NuGet publican desde GitHub sin token: para hacerlo en local cada uno necesita el suyo |
| R11 | La confianza de npm para `@lambdaorm/ui` | Darla de alta justo antes de su próxima versión (npm da unos 2 días para la primera publicación); sin ella, esa publicación falla. Los datos, en [CREDENTIALS.md](../github/CREDENTIALS.md) |

## 2. La gateway en Rust

El detalle, con sus archivos, en [DATA_GATEWAY.md](DATA_GATEWAY.md).

| # | Qué | Notas |
| --- | --- | --- |
| G-T | Transportes | MCP con estado (`Mcp-Session-Id`); las suscripciones en memoria de cada réplica (sin valkey: una escritura en otra réplica no avisa); las sesiones del SSE heredado de MCP también en memoria de la réplica que abrió el stream; streaming de las consultas con nombre por REST (`/queries/:name` sin NDJSON); escrituras en streaming; compresión |
| G-O | Observabilidad y límites | `/metrics` es un texto fijo; falta exportar spans por OTLP; `X-Forwarded-For` y `trustedProxies`; `rateLimit`; `server.maxConcurrent` (se lee pero no se usa); `server.maxStreams` |
| G-A | Autenticación | `jwt` contra el Keycloak de la conformidad; `expiresAt` de las API keys (también C1 de `CLI_PLAN.md`); `persist` (mover el estado a otra base) |
| G-M | Administración | `files.zip`, `stages/{stage}/routing`; `build` sin target `rust`; el modelo no se rehace con una versión nueva del schema (`refreshModel`); escribir `data/` y `src/`; los derechos del creador de un workspace; un validador completo del schema; jobs con `job.output`, persistidos y auditados; `pull` pierde los valores por defecto |
| G-R | Runtime | `state` guarda las sesiones, el estado del IDE y los usuarios y roles (las aprobaciones en memoria; `state.mapping` no se lee); cluster con valkey; `queue` / `execute-queued` y `approvals` dan 501; outbox y caché se ignoran; vigilar los workspaces en disco; variables de entorno por schema |
| G-S | Suscripciones y `context` (2026-12-14) | Una consulta suscripta se vuelve a correr cuando se escribe su entidad o la de sus includes, no la de una relación que solo usa en `filter`/`map` (Node lo deduce con `readEntities`); `GET /subscribe` admite una sola suscripción por stream. Las claves del `context` que elige el cliente se aplican en `execute`, el stream, los scripts, las consultas con nombre y los procedimientos, no en `plan`/`metadata`/`model` ni dentro de una transacción interactiva (`execute_in`, `script_in`) |
| G-J | Transacciones interactivas (G1 de JPA) | Métricas de Prometheus, el 421 entre réplicas, el error "el source no tiene transacciones" en `begin`; G6 suscripciones; G7 idempotencia del commit |

## 2b. La suite de conformidad

| # | Qué | Notas |
| --- | --- | --- |
| Q1 | La suite depende de Node para crear las tablas | `conformance.sh data` corre `lambdaorm push` con la CLI de una imagen de Node (`CONFORMANCE_CLI_IMAGE=flaviorita/data-gateway-node:8.3.0` en `data-gateway-image.yml`): la imagen en Rust no tiene CLI. Hacerlo con `dgw push` o con el comando `push` de la gateway (management) |
| Q2 | El default de la suite es la imagen de Node | `conformance.sh` y `docker-compose.yml` usan `flaviorita/data-gateway-node:8.3.0` si no se da `DATA_GATEWAY_IMAGE`; pasar a `flaviorita/data-gateway` |
| Q3 | El CI de cada PR prueba la gateway de Node | El job `conformance` de `ci.yml` (`scripts/ci-local.sh clients` sin imagen) levanta `data-gateway-node` desde el fuente con `CONFORMANCE_SKIP=transactions,every-transport,error-category,insert-row`. Pasarlo a la gateway en Rust desde el fuente (`cargo run`, con caché), sin skips; es parte de archivar Node (C-node). Hoy la de Rust solo se prueba al publicar su imagen |
| Q4 | El resultado de un `insert` difiere | Node responde `{ data: fila }`, Rust la fila sola (con su clave): la suite lo separó en el caso `insert-row`, que Node salta. Documentarlo en la wiki y en los clientes que lo lean |

## 3. `dgw` y la gateway de Node

El detalle en [CLI_PLAN.md](CLI_PLAN.md).

| # | Qué | Notas |
| --- | --- | --- |
| C1 | `expiresAt` de las API keys | En la gateway y en `dgw` |
| C4 | `dgw version` del schema | |
| C5 | OIDC en `dgw` (`login --oidc` con PKCE, `--device`, refresh, `end_session`) | En espera por decisión |
| C-checks | Comprobaciones de §4 | `push --seed`, `fetch --sources a,b`, `build --view` / `--all-roles`; el paso `cli-admin` de `scripts/ci-local.sh` |
| C-node | Archivar `data-gateway-node` | Sigue en `ci.yml` y `scripts/ci-local.sh`, su workflow `data-gateway-node-image.yml` existe y `CLAUDE.md` no lo marca archivado. Sus comentarios citan planes borrados de `docs/pending` (`PF9_STREAM_PLAN.md`) |

## 4. Clientes

| # | Qué | Notas |
| --- | --- | --- |
| K1 | Decisiones por confirmar | El nombre en PyPI, Python solo sincrónico, la forma del query builder en cada lenguaje, las transacciones como herramientas MCP |
| K2 | Los scripts de los proyectos en REST, WebSocket y MCP | Exponerlos como las consultas con nombre necesita decidir con qué permiso y en qué vista corren, y qué se audita |
| K4 | `options` en `metadata` de los clientes ([METADATA.md](../METADATA.md)) | Go, Rust, C#, Java y Python no le pasan las options (stage, view) a `metadata`; `client-node` sí. Los campos nuevos ya les llegan en el JSON |
| K3 | `__` en un namespace (D4) | El nombre de la herramienta MCP de una consulta cambia `.` por `__` (`query_geo__near`): un namespace o un nombre con `__` podría chocar con otro. Prohibirlo o escaparlo |

## 5. Proveedor JPA

El detalle en el [análisis](JPA/CLIENT_JAVA_JPA_ANALISYS.md) y la [deuda](JPA/CLIENT_JAVA_JPA_TECHNICAL_DEBT.md).

| # | Qué | Notas |
| --- | --- | --- |
| J1 | `getLockMode(entity)` | Nunca devuelve un modo pesimista (`PESSIMISTIC_READ` / `WRITE`), solo `OPTIMISTIC`, `OPTIMISTIC_FORCE_INCREMENT` o `NONE` |
| J2 | El TCK (su resultado no se publica: lo impide su licencia, `jpa/tck/README.md`) | Las pruebas que fallan y las clases que el schema del TCK no asocia; al final, el 100 % y la certificación |
| J3 | La matriz de sources (T1) | MySQL, SQL Server, Oracle, Mongo |
| J4 | JPQL y Criteria | Operaciones de conjuntos (L2); `CAST` y la paginación por offset no alineada (L7); `LEFT JOIN … ON` con condición propia (L9); `TREAT` en Criteria; `INDEX()`, `KEY()`, `ENTRY()`; `RIGHT JOIN`; `ID()` y subconsultas sobre ids compuestos; agregados con `DISTINCT` además de `COUNT`; UPDATE / DELETE de subclases JOINED; `TYPE()` sin discriminador; Map por una entidad (`@MapKeyJoinColumn`) |
| J5 | Mapeo y API | `version` en el schema (L12); `@SqlResultSetMapping` (P14); `SchemaManager` (P16); JTA (P17); caché L2 (P19); `PessimisticLockScope.EXTENDED` y `SAVEPOINT` (L6/P6) |
| J6 | Herramientas | Metamodelo estático generado (P3b); proxies con ByteBuddy (P5b); módulo de Jackson (P5c); listeners creados por CDI (P7); validación XSD de `persistence.xml` y `orm.xml` (P12); `module-info.java` e imagen nativa de GraalVM (P20) |
| J7 | Labs y docs | El lab JPA de Kotlin (T3); documentar en la wiki la semántica de λORM que usa el proveedor (L15) |

## 6. IDE

| # | Qué | Notas |
| --- | --- | --- |
| I1 | Completar el namespace en la firma (D3) | El editor de la firma completa los tipos; podría sugerir los namespaces que ya usa la aplicación |
| I2 | Probar la vista Plan en un navegador ([METADATA.md](../METADATA.md)) | Publicada en el IDE 1.17.0 sin probarla a mano: el diagrama, el detalle a la derecha, el YAML, y el aviso sin `metadata.read` |
| I3 | Conexiones predefinidas por el servidor del IDE | Hoy las conexiones viven solo en el `localStorage` del navegador (`data-gateway-ide.connections`), y quien quiere precargarlas tiene que modificar la página. Propuesta: `DATA_GATEWAY_IDE_CONNECTIONS` (o un archivo) con nombre, dirección y la variable de la que sale la key; el servidor del IDE las ofrece al navegador **sin la key** y hace él el `POST /sessions` (ya es un proxy con `DATA_GATEWAY_IDE_TARGETS`), de modo que la key nunca llega al navegador; el usuario no las puede borrar, sí agregar las suyas. |

Lo del IDE de [ROADMAP.md](ROADMAP.md) (guardar en varios archivos, primeras filas, wizard, diagramas, formularios de
sources) está hecho.

## 7. λORM (lambdaorm-rust)

| # | Qué | Notas |
| --- | --- | --- |
| L1 | Dialectos ([ROADMAP.md](ROADMAP.md)) | H2 y SQLite primero, para JPA. Los hace otra sesión en lambdaorm-rust |
| L2 | Lo que quedó en core (Node, congelado) | P2 value objects embebidos, P3 `encrypted: true` declarativo, P7 un segundo `push` repite `ALTER … bigint`: rehacerlos en lambdaorm-rust si siguen haciendo falta |
| L4 | `Orm::describe` en el λORM de Node (core) | La regla de core congelado pide el espejo para comparar; anotado en DIFFERENCES.md de lambdaorm-rust como lo que solo tiene el port |
| L3 | Seguridad de memoria (`docs/pending/MEMORY_SAFETY.md` de lambdaorm-rust) | El `unsafe` propio está solo en el C ABI de `lambdaorm-ffi`. Pendiente: el binding de Java no es seguro entre hilos (`close()` concurrente: doble liberación o uso después de liberar), `&mut` en `lorm_tx_commit`/`rollback`/`stream_next`, `catch_unwind` en los `*_free`, medir el `unsafe` de las dependencias con `cargo-geiger` |

## 8. Labs

| # | Qué | Notas |
| --- | --- | --- |
| B1 | TPC-H, Lab 1 | La comparación con Drizzle, Prisma, TypeORM y `pg` (F2, F3, F5) no empezó, ni se decidió dónde va. Era sobre λORM en Node (congelado): decidir si se hace con la gateway en Rust o se descarta. El Lab 2 está hecho (`lab/tpch`) |
| B3 | `lab/rnacentral` con la gateway actual | Sin probar con la 9.51.0 (los demás labs con imagen se probaron el 2026-12-30). Sin compilar la gateway: `DATA_GATEWAY_IMAGE=flaviorita/data-gateway:9.51.0 ./lab.sh start` (el IDE sí se construye desde el código). Lee la base pública de RNAcentral: necesita internet |
| B4 | `lab/tpch` con la gateway actual | Sin probar. Compila la gateway desde el código y carga mucho la máquina: correrlo con la máquina libre (sin máquinas virtuales ni otros labs), y comparar con sus resultados anteriores |
| B5 | `lab/neondatabase` en Kubernetes | Con la 9.51.0 y los puertos nuevos se probó solo en Docker; de los charts, solo `helm lint` |

## 10. Wiki

| # | Qué | Notas |
| --- | --- | --- |
| W4 | La metadata de una consulta ([METADATA.md](../METADATA.md)) | El permiso `metadata.read`, lo que da `/metadata` y la vista Plan del IDE |
| W1 | El ejemplo de configuración | Quedó del refactor de la wiki hacia la Data Gateway |
| W2 | Las respuestas 501 | Documentar qué responde 501 en la gateway en Rust (ver G-T, G-R): ya no files, suscripciones, `mcpWebSocket` ni el SSE de MCP; sí `queue`, `approvals` |
| W3 | Lo nuevo de la gateway en Rust (9.8.0) | Files (S3 y Azure), suscripciones, `mcpWebSocket`, `legacySse`, el `context` del cliente y que pasa la suite de conformidad: en las páginas de la gateway en Rust cuando salga R7 |

## 11. Limpieza

| # | Qué | Notas |
| --- | --- | --- |
| X1 | Carpetas y proyectos sueltos ([ROADMAP.md](ROADMAP.md), *Clear*) | En `~/personal/lambdaorm` hay checkouts que parecen viejos o duplicados (`dg-release`, `labs`, `lambdaorm-labs`, `data-gateway-cli`, `data-gateway-clients`, `wiki-dg-work`): inventariar y decidir qué se borra |

## 12. Cómo trabajar acá

- `CLAUDE.md` y `DEPLOY.md`: comandos, ramas, releases.
- Antes de cada push: `scripts/ci-local.sh check` (y `clients` cuando toque la gateway o λORM). El proveedor
  JPA: `npm run test:jdks` y `npm run test:e2e` en `packages/client-java` (lo mismo que `client-java-jpa.yml`).
- Ramas cortas desde `main` (`feature/…`, `bugfix/…`, `release/…`, `chore/…`) y PRs a `main`; no hay `develop`; nunca
  push directo a `main`. Commits Conventional, con el número de ticket.
- Las imágenes las publica el workflow cuando una versión nueva llega a `main`; npm, Changesets; los demás clientes, a
  mano (R3). Nada se publica sin el OK del dueño.
- Un cambio que necesita λORM se hace primero en lambdaorm-rust; core (Node) está congelado.
- En pruebas con navegador o con la gateway de desarrollo: nunca borrar ni pisar la sesión del usuario; usar un
  workspace y puertos propios, y detener procesos por PID.
