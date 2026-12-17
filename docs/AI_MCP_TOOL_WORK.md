# Trabajar un esquema desde un agente de IA, solo por MCP

> **Estado (2026-12-17): implementado en el gateway 9.20.0 (sin liberar):** las tools de §5 y la documentación para el
> agente de §9. Qué podía hacer un agente (Claude Code) sobre un esquema a través de su MCP, qué hacía la IDE
> que el MCP no, y las tools que se agregaron para que el agente haga lo mismo (`DATA_GATEWAY.md` §5.3.1). Decisiones en
> §6.

## 1. Objetivo

Un agente de IA trabaja sobre un esquema (por ejemplo `ilusor`, la conexión **Ilusor** de la IDE en
http://127.0.0.1:18098/) **solo a través del MCP de ese esquema**, igual que una persona en la IDE:

- **evaluar el modelo**: leerlo entero (entidades, relaciones, mapeos, stages, enums, restricciones), encontrar lo que
  falta o está mal y proponer o aplicar cambios;
- **guardar en el workbench** lo que arma: diagramas, consultas, scripts, paneles, carpetas;
- **cambiar el modelo** (`lambdaORM.yaml`) y llevar el cambio a las bases (`push`, `migrate`), con vista previa;
- **trabajar los proyectos**: consultas con nombre, funciones y sus tests.

Si algo de eso no se puede hacer por MCP, se agrega la tool que lo hace (§5), con las mismas reglas que REST y
`management`: los permisos de la credencial, las versiones (412 si otro cambió lo mismo) y la auditoría.

El cliente MCP se configura con una sola entrada por esquema y su clave, por Streamable HTTP o por WebSocket:

```json
{ "mcpServers": { "ilusor": { "type": "http", "url": "http://data-gateway:9294/data-gateway/ilusor/mcp", "headers": { "X-Api-Key": "<key>" } } } }
```

```json
{ "mcpServers": { "ilusor": { "type": "websocket", "url": "ws://data-gateway:9295/data-gateway/ilusor/mcp", "headers": { "X-Api-Key": "<key>" } } } }
```

`data-gateway:9294` / `:9295` son las direcciones dentro de la red de Docker; desde la máquina de Ilusor el MCP
publicado es `http://127.0.0.1:19294/data-gateway/ilusor/mcp` (el que usa Claude Code hoy, usuario `claude`, rol `ai`).

## 2. Qué había antes de 9.20.0

### 2.1 El MCP de un esquema (`mcpHttp`, `mcpWebSocket`)

Se conecta con la clave en un header (`X-Api-Key`): sirve tal cual para un cliente MCP. Sus tools (cada una con
`inputSchema`, `outputSchema` y ejemplos, `DATA_GATEWAY.md` §5):

| Familia | Tools | Para qué |
| --- | --- | --- |
| Consultar | `orm_execute`, `orm_execute_script`, `orm_call`, `transaction_*` | Leer y escribir datos; scripts 3xpr ad hoc |
| Revisar una consulta | `orm_plan`, `orm_metadata`, `orm_model`, `orm_parameters`, `orm_constraints` | Sin ejecutarla |
| El modelo (lectura) | `schema_get`, `schema_domain`, `schema_entities`, `schema_search`, `schema_describe`, `schema_typings`, `schema_enums`, `schema_sources`, `schema_mappings`, `schema_stages`, `schema_views`, `schema_version` | Leer el dominio, los mapeos, los stages |
| Stages | `stage_exists`, `stage_export`, `stage_import` | Datos de un stage |
| Consultas con nombre | `queries_list`, `query_<nombre>` | Listarlas y ejecutarlas |
| La gateway | `gateway_whoami`, `gateway_ping`, `gateway_version`, `gateway_health` | Quién soy, estado |

Alcanza para **leer y evaluar el modelo** y para **consultar**. No guarda nada en el workspace: ni el workbench, ni el
`lambdaORM.yaml`, ni los proyectos.

### 2.2 El MCP de administración (`management`, `POST /admin/mcp`)

24 tools `admin_*` (el `lambdaORM.yaml`, sus variables, comandos con vista previa, jobs, el código del dominio, la
estructura de las fuentes, validar). Dos trabas para un agente:

- **Pide una sesión**: `POST /sessions` con la clave y después el header `X-Data-Gateway-Session` con su token, que
  vence. Un cliente MCP configurado con un header fijo (los bloques de §1) no la puede abrir: recibe
  `SessionRequiredError`.
- **Sin `mcp.adminWrites` solo lee**: en Ilusor ofrece 17 tools; las que escriben (`admin_schema_put`,
  `admin_schema_patch`, `admin_variables_set`, `admin_command_run`, `admin_workspace_create|remove`,
  `admin_connection_test`) no están (`DATA_GATEWAY.md` §11.6: un agente propone, una persona aplica).

Y aun con sesión y `adminWrites`, **no tiene el workbench ni los proyectos** (§3).

## 3. Lo que la IDE hace y el MCP no

Lo que la IDE hace con una conexión, el endpoint de `management` que usa y si hay tool:

| En la IDE | Endpoint de `management` | Permiso | Tool hoy |
| --- | --- | --- | --- |
| Workbench: listar carpetas, consultas, scripts, diagramas, paneles | `GET /admin/workbench` | `workbench.read` | **no** |
| Guardar (crear, cambiar, mover, renombrar) un ítem | `PUT /admin/workbench` | `workbench.write` | **no** |
| Borrar ítems (una carpeta con lo que tiene) | `POST /admin/workbench/remove` | `workbench.write` | **no** |
| Leer el `lambdaORM.yaml` | `GET /admin/workspaces/{s}/schema` | `config.read` o `*.read` | `admin_schema_get` (sesión) |
| Cambiar un elemento del modelo | `PATCH /admin/workspaces/{s}/schema` | `domain.write`, … | `admin_schema_patch` (sesión + `adminWrites`) |
| Escribir el `lambdaORM.yaml` entero | `PUT /admin/workspaces/{s}/schema` | `config.write` | `admin_schema_put` (sesión + `adminWrites`) |
| Referencias de un elemento | `POST /admin/workspaces/{s}/references` | `*.read` | `admin_references` (sesión) |
| Validar un `lambdaORM.yaml` | `POST /admin/validate` | `config.read` | `admin_validate` (sesión) |
| Historial de cambios del esquema | `GET /admin/workspaces/{s}/history` | `config.read` | **no** |
| Proyectos: listar, leer | `GET /admin/workspaces/{s}/projects[/{name}]` | `config.read` | **no** |
| Crear un proyecto | `POST /admin/workspaces/{s}/projects` | `application.write` | **no** |
| Consulta con nombre / función: crear, cambiar, renombrar, borrar | `POST\|PUT\|DELETE /admin/workspaces/{s}/project-elements[/rename]` | `application.write` | **no** |
| Correr los tests de las funciones | `POST /admin/workspaces/{s}/function-tests` | `application.write` | **no** |
| Comandos (`fetch`, `push`, `migrate`, `seed`, …): vista previa, correr, jobs | `…/commands/{c}/preview`, `…/commands/{c}`, `…/jobs[/{id}]` | `ddl`, `destructive`, … | `admin_command_*`, `admin_job[s]` (sesión; correr, + `adminWrites`) |
| Estructura de las bases, probar conexiones | `…/structure`, `…/sources/check` | `infrastructure.read` | `admin_structure`, `admin_sources_check` (sesión) |
| Código del dominio | `POST …/build` | `sourceCode.*` | `admin_build` (sesión) |
| Usuarios, roles, roles de un esquema | `/admin/users`, `/admin/roles`, `/admin/schemas/{s}/roles` | `gateway_admin` | **no** (§6, D5) |

## 4. Los ítems del workbench

Lo que guarda la IDE, un archivo por ítem bajo `workbench/` del workspace (`application/admin/workbench.rs`), con
carpetas reales para versionarlo con git:

```text
workbench/CRM/.folder.yaml                     una carpeta (su id y su descripción)
workbench/CRM/Customers/Customer.query.yaml    una consulta
workbench/CRM/Customers/close.script.yaml      un script (una consulta guardada en modo script)
workbench/CRM/Presales/Presales.diagram.yaml   un diagrama
workbench/sales.panel.yaml                     un panel (tarjetas de consultas)
```

Todos tienen `id`, `schema`, `kind` (`folder`, `query`, `diagram`, `panel`), `name`, `parentId` (su carpeta) y
`description`. Además (`@lambdaorm/ui`, `domain/savedItems.ts`):

- **consulta / script**: `mode` (`query` | `script`), `query`, `script`, `data` y `options` (textos JSON);
- **diagrama**: `entities` (las cajas), y opcionales `positions` (sin ellas, la IDE las acomoda), `bends`, `compact`,
  `detail` (`all` | `keys` | `pk` | `name`), `relationNames`, `descriptions`, `hiddenFields`, `stage`, `stageView`;
- **panel**: `cards` (`{ id, title, query, data?, form, label? }`) y `refresh` (segundos).

Un agente puede armar un diagrama con solo su nombre, su carpeta y sus `entities`: la IDE lo dibuja al abrirlo.

## 5. Las tools de trabajo (9.20.0)

En el **MCP del esquema** (el de §1): el esquema es el del endpoint, sin parámetro `schema`. Cada una con los permisos
de su endpoint de `management`, `inputSchema` + `outputSchema` + ejemplos como el resto, y su auditoría (las escrituras
dejan su línea, como hoy). Comparten el código de `AdminService`: no hay una segunda implementación.

### 5.1 Workbench

| Tool | Hace | Permiso |
| --- | --- | --- |
| `workbench_list` | Los ítems del esquema (sin su contenido): id, kind, mode, name, carpeta (su ruta), descripción, versión; filtro opcional por kind y carpeta | `workbench.read` |
| `workbench_get` | Un ítem entero (por id o por ruta `CRM/Presales/Presales`) | `workbench.read` |
| `workbench_save` | Crea o cambia ítems (consulta, script, diagrama, panel, carpeta); un ítem que existía dice la versión que cambia (otra: 412 con los ids que cambiaron); mover = cambiar `parentId` | `workbench.write` |
| `workbench_remove` | Borra ítems (una carpeta con lo que tiene) | `workbench.write` |

La IDE se entera por `workspace.changed`, como cuando guarda otra persona.

### 5.2 El modelo

| Tool | Hace | Permiso |
| --- | --- | --- |
| `model_get` | El `lambdaORM.yaml` como está escrito (con comentarios, conexiones como `${VARIABLES}`) y su versión | `config.read` / `*.read` |
| `model_patch` | Un cambio de un elemento (`set`, `add`, `remove`, `rename`, `at`, `value`, `to`, `expected`); el esquema recarga; si no queda válido no se guarda | el de su sección (`domain.write`, …) |
| `model_references` | Dónde se nombra un elemento (antes de renombrar o borrar) | `*.read` |
| `model_validate` | Valida un `lambdaORM.yaml` sin guardarlo | `config.read` |
| `model_history` | Los cambios del esquema: quién, cuándo, qué (diff) | `config.read` |

### 5.3 Proyectos

| Tool | Hace | Permiso |
| --- | --- | --- |
| `project_list`, `project_get` | Los proyectos y sus elementos (consultas con nombre, funciones, sus tests) | `config.read` |
| `project_element_save` | Crea o cambia una consulta con nombre o una función (con sus tests) | `application.write` |
| `project_element_rename`, `project_element_remove` | Renombra (y lo que la nombra) o borra | `application.write` |
| `project_function_test` | Corre los tests de las funciones | `application.write` |

### 5.4 Comandos sobre las bases

| Tool | Hace | Permiso |
| --- | --- | --- |
| `command_list` | Los comandos, los stages y cuáles puede correr la credencial | el de cada comando |
| `command_preview` | Lo que correría (`push`, `migrate`, `seed`, `fetch`, …): sus sentencias, lo destructivo y un `previewId` | el del comando |
| `command_run` | Corre **exactamente** una vista previa (`previewId`); lo destructivo solo con `allowDestructive` y `destructive` | el del comando |
| `job_get`, `job_list` | El estado y el resultado de un comando | el del comando |

### 5.5 Evaluar el modelo

Con §2.1 y `model_get` el agente lee todo y razona. Una tool determinística lo ayuda a no olvidar nada:

| Tool | Hace | Permiso |
| --- | --- | --- |
| `model_review` | Hallazgos del dominio, cada uno con su lugar (`at`) y su gravedad: relaciones a entidades o propiedades que no existen y enums que no existen (`error`); entidades sin clave primaria y enums vacíos (`warning`); entidades y propiedades sin descripción, textos sin `length`, relaciones sin `target` y enums sin uso (`info`) | `read`, `config.read` o `domain.read` |

Pendiente para una versión siguiente: claves foráneas sin índice, entidades sin mapeo en un stage y restricciones que
nombran propiedades que no existen (necesitan los mapeos y las restricciones, no solo el dominio). En el modelo de
Ilusor la primera corrida encontró un error real: `ServiceRequests.area` apunta a `Areas.id`, y `Areas` no tiene `id`
(su clave es `locationId` + `code`).

## 6. Decisiones (tomadas 2026-12-17)

- **D1. ¿Dónde van?** En el MCP del esquema (§5), porque se conecta con la clave en un header, que es lo que
  un cliente MCP puede, y todo es de ese esquema. Alternativa: que el MCP de `management` acepte la clave sin sesión
  (abriendo una por pedido) y sumarle el workbench y los proyectos; queda en otro puerto y con otra entrada en el
  cliente.
- **D2. ¿El agente escribe o solo propone?** Las tools que escriben (§5.1–5.4) se ofrecen solo con `mcp.workWrites:
  true` (`false` por defecto, como `adminWrites`) y los permisos de la credencial. En Ilusor, `true`.
- **D3. Comandos que cambian las bases.** `command_preview` + `command_run` con su `previewId` (lo mismo que la IDE), y
  lo destructivo además con `allowDestructive`; los permisos del comando (`ddl`, `destructive`) siguen mandando.
- **D4. El rol del agente.** Sin cambios por ahora: `claude` sigue con `ilusor.default` + `ai`. Acotarlo (sin `ddl` ni
  `destructive`) queda para cuando se use en serio.
- **D5. Usuarios y roles.** Fuera del MCP (los administra una persona).
- **D6. Conflictos con la IDE.** Los mismos que entre dos personas: versión por ítem y por `lambdaORM.yaml` (412) y
  `workspace.changed`. Nada nuevo.

## 7. Cómo quedó

Todo en una versión (9.20.0): `work_tools.rs` (las tools, su despacho y `model_review`), `tool_outputs.rs`
(`work_tool`: sus `outputSchema`, los de `admin_*` cuando responden lo mismo), `McpServer` con `admin` y `commands`,
`mcp.workWrites` en la configuración. Tests: ejemplos que cumplen el `inputSchema`, `outputSchema` planos con ejemplos
que los cumplen, carpetas por ruta, `model_review`. Probado contra una copia del workspace de Ilusor: listar, leer por
ruta, guardar diagramas y scripts en carpetas nuevas, 412 con una versión vieja, borrar una carpeta con lo que tiene,
`model_patch` + `model_history`, consultas con nombre (aparece su tool `query_…` al guardarla), renombrar y borrar.

## 8. Cómo se trabaja con el agente

- *"Evaluá el modelo de CRM"*: `schema_search` / `schema_describe` / `model_get` → un informe con hallazgos y cambios
  propuestos → con D2, `model_patch` de los que se aprueben (y `command_preview` del `push`).
- *"Armá un diagrama de Installations con sus relaciones"*: `schema_describe` de las entidades →
  `workbench_save` de un `diagram` en la carpeta `ERP/Work Orders` con sus `entities` → se abre en la IDE.
- *"Guardá un script que cierre las oportunidades vencidas"*: lo prueba con `orm_execute_script` en una transacción
  (`transaction_begin` / `transaction_rollback`) → `workbench_save` de un `query` en modo `script`.
- *"Agregá la consulta con nombre customersByCountry"*: `orm_plan` / `orm_model` para probarla →
  `project_element_save` → queda como tool `query_crm__customersByCountry`.

## 9. La documentación para el agente

Un agente necesita saber, además de las tools, cómo es un `lambdaORM.yaml`, el lenguaje de consultas, los scripts 3xpr
y cómo trabajar con el gateway. Hoy tiene un solo resource, `lambdaorm://guide/expressions` (`assets/expressions-guide.md`,
6 KB). La wiki (`lambda-orm/wiki`, MkDocs) tiene todo eso, en inglés unos 850 KB: consultas 167 KB, esquema 254 KB,
data-gateway 295 KB, IDE 139 KB, en páginas de 5 a 30 KB.

- **La fuente es una sola: la wiki.** No se escribe una segunda documentación para agentes, que se desactualizaría.
- **El gateway la sirve como resources MCP**, embebidas en el binario (`include_str!` de una copia de las páginas en
  inglés tomada al liberar): `lambdaorm://docs/queries/Select`, `lambdaorm://docs/schema/SchemaDefinition`, … con
  `resources/list` (título y una línea de cada página). Funciona sin internet (Ilusor corre offline) y la versión de la
  documentación es la del gateway que contesta: un agente no lee cómo funciona otra versión.
- **Guías cortas escritas para un agente** como puerta de entrada (como la de expresiones): `lambdaorm://guide/schema`
  (las secciones del `lambdaORM.yaml` y qué cambia cada `model_patch`), `lambdaorm://guide/scripts` (3xpr),
  `lambdaorm://guide/work` (el flujo: evaluar, guardar en el workbench, cambiar el modelo, `push` con vista previa). Cada
  una enlaza las páginas de la wiki que amplían.
- **Una tool `docs_search`**: busca texto en esas páginas (título, encabezados, cuerpo) y devuelve las mejores con su
  URI y un fragmento; el agente lee después la página entera con `resources/read`. Muchos clientes MCP no exponen bien
  los resources al modelo; una tool siempre llega.
- **Sin RAG** (embeddings + base vectorial): con menos de 1 MB de texto y páginas que ya están separadas por tema, la
  búsqueda por texto + leer la página entera alcanza, es determinística, no necesita un modelo de embeddings ni otro
  servicio, y no se desactualiza. Se reconsidera solo si la documentación crece mucho o la búsqueda por texto falla.
- **Implementado (9.20.0):** `scripts/sync-docs.py` copia 91 páginas (834 KB) a `assets/docs/` y genera
  `src/application/docs_pages.rs`; `src/application/docs.rs` sirve las guías (`assets/guides/`) y las páginas como
  resources, `docs_search` y `docs_read`. Las instrucciones del servidor (`initialize`) mandan a `lambdaorm://guide/work`.
- **`prompts` MCP** (pendiente) para los flujos frecuentes (`evaluate_model`, `diagram_of`, `save_script`): opcional, el cliente
  los muestra como comandos (`/mcp__ilusor__evaluate_model` en Claude Code).

## 10. Roles para agentes (9.21.0; los trae la gateway desde 9.22.0)

Qué tools ve un agente lo decide su rol: cada tool dice los permisos que la muestran (cualquiera de ellos) y la IDE los
lista en *Seguridad › Autorización › Permisos* (`GET /admin/access`, `tools` y `toolsByPermission`).

**Toda gateway trae los roles y los usuarios de los agentes** (`src/domain/agents.rs`; las reglas en
DATA_GATEWAY_AUTHORIZATION.md §3.4.1), un rol por tipo de agente y un usuario por rol:

| Rol (en cada schema) | Usuario | Para | `actions` | Stages | maxRows |
| --- | --- | --- | --- | --- | --- |
| `agents.security` | `agent-security` | Las vistas, sus roles y los datos sensibles (`pii`); no toca las bases | `config.read`, `domain.write`, `infrastructure.write`, `metadata.read`, `workbench.write` | `default` | 1000 |
| `agents.modeler` | `agent-modeler` | Dominios, modelos, sources, stages; `push` / `pull` con vista previa | `config.write`, `domain.write`, `infrastructure.write`, `application.read`, `sourceCode.write`, `metadata.read`, `ddl`, `workbench.write`, `script`, `transaction` | `*` | 1000 |
| `agents.developer` | `agent-developer` | El workbench y los proyectos: consultas, scripts, diagramas, funciones | `config.read`, `application.write`, `sourceCode.read`, `metadata.read`, `workbench.write`, `script`, `transaction` | `default` | 1000 |
| `agents.performance` | `agent-performance` | Medir consultas (`orm_plan`) y ajustar índices, mappings, sources | `config.read`, `domain.write`, `infrastructure.write`, `metadata.read`, `ddl`, `workbench.write`, `script`, `transaction`, `state.read` | `*` | 10000 |
| `agents.analyst` | `agent-analyst` | Consultar los datos, los sensibles enmascarados | `script` | `default` | 5000 |
| `<schema>.default` + `agent_admin` | `agent-admin` | Todo: datos sin enmascarar y la administración de la gateway | todas | `*` | — |

- **Lo que leen es de λORM**: la vista `agents` del `lambdaORM.yaml`, todas las entidades, solo lectura, `pii: mask`
  (los datos personales que el dominio marca con `pii` se ven enmascarados). Un workspace nuevo nace con ella; a un
  schema que no la tiene se le agrega con la tool **`model_agents_view`** (permiso `infrastructure.write`), `POST
  /admin/workspaces/{path}/agents-view` o el botón de la IDE (Seguridad › Roles del schema). Sin la vista, los roles no
  leen nada, pero conservan sus acciones: el agente de seguridad la agrega.
- **Después hay que marcar los datos personales** del dominio con `pii` (`email`, `phone`, `name`, `id`, `address`…),
  con `model_patch`: si no, `mask` no oculta nada y **`model_review` lo avisa** (`piiUnmarked`). Lo propio de un schema
  (excluir vectores biométricos, JSON con personas: `exclude` de la propiedad en la vista) se agrega a mano a la vista.
- **Las keys**: ningún usuario de agente trae una. La toma de `DATA_GATEWAY_AGENT_<ROL>_KEY` (`…_SECURITY_KEY`,
  `…_MODELER_KEY`, `…_DEVELOPER_KEY`, `…_PERFORMANCE_KEY`, `…_ANALYST_KEY`, `…_ADMIN_KEY`) o se crea desde la IDE
  (Seguridad › Usuarios, se muestra una vez). El agente la manda en `X-Api-Key` al MCP del schema.
- **Ninguno tiene `destructive`** (un comando que pierde datos, `drop` o un `push` que borra, lo corre una persona) ni
  `approve`, salvo `agent-admin`. `security` cambia el modelo (`domain.write` para los `pii`, `infrastructure.write` para
  las vistas) pero no las bases: no tiene `ddl`.
- **La configuración manda**: un rol o un usuario con el mismo nombre es el suyo; `authorization.agents: false` saca
  los usuarios, `orm.schemas[].authorization.agents: false` los roles de ese schema.
- **Cuidado**: un `pii` sobre una propiedad cifrada (`readValue: decrypt(…)`) hoy vuelve `null` a la vista que
  enmascara (λORM enmascara la columna, no lo que da `readValue`): no se filtra, pero el agente no ve que hay valor.
