# Metadata de una consulta y la vista Plan del IDE

Diseño (2026-12-15). Objetivo: que `metadata` de una consulta devuelva **todo lo que λORM hace con ella**: las fuentes
y sus dialectos, el mapping de cada entidad y propiedad, las expresiones de lectura y escritura (`readExp`, `writeExp`,
`readMappingExp`, la máscara de la vista), los filtros que agregan la entidad y la vista, las cláusulas, la sentencia
que corre en cada fuente y lo que corre en memoria. Con eso, la vista **Plan** del workbench de consultas lo muestra de
dos formas: un sub-tab **YAML** y un sub-tab **Diagram**, un diagrama de la consulta en el que cada nodo, al
seleccionarlo, muestra su detalle en un formulario a la derecha.

## 1. Lo que hay hoy

Las cinco vistas de una consulta (`POST /{schema}/plan|metadata|model|parameters|constraints`, `describe_query` en
`packages/data-gateway/src/application/operations.rs`) pasan tal cual lo que devuelve λORM (lambdaorm-rust,
`crates/lambdaorm`):

| Vista | De dónde | Qué trae | Qué le falta |
| --- | --- | --- | --- |
| `plan` | `Orm::plan` → `Query::plan` (`query/domain/mod.rs`) | por sentencia: `entity`, `source`, `dialect`, `sentence` (el SQL o el pipeline), `children` (los includes), `inMemory` (transformaciones, consultas entre fuentes) | el mapping, las expresiones, los filtros, las cláusulas: están **dentro** del SQL, ya resueltos, sin decir de dónde vino cada cosa |
| `metadata` | `Orm::metadata` → `sentence::application::metadata::metadata` | por sentencia: `classtype`, `pos`, `name`, `type`, `entity`, `columns` (propiedades del dominio), `parameters`, `constraints`, `values`, `defaults`, `clause` (la acción), `alias`, `children` (solo los includes) | se arma con la sentencia **sin completar** (`build_sentence_in`): sin stage ni fuente, sin mapping, sin `readExp`/`writeExp`, sin filtros de la vista, sin las cláusulas; `columns` no dice qué columna ni qué expresión las lee |
| `model`, `parameters`, `constraints` | `metadata.rs` | el modelo del resultado, los parámetros, las restricciones | (fuera de este diseño) |

Lo que el completador (`sentence/application/completer.rs`) aplica y hoy no queda a la vista:

- `solve_properties` / `solve_property`: cada campo leído se reemplaza por `readMappingExp`, luego `readExp`, luego
  `viewReadExp` (la máscara de la vista), en ese orden.
- los filtros: `entity.readFilter` (lectura), `write_filter_of` (el `writeFilter` de la entidad y los
  `viewWriteFilter` de sus propiedades en el rol), `filter` de la vista, las claves de contexto (`contextRequired`,
  `viewCheck`).
- `values` y `defaults` de las escrituras (`writeExp`, `default`, `writeValue`).
- la fuente que toca cada sentencia según la etapa (`get_source` con `options.stage`) y su mapping.

## 2. Decisión: ampliar `metadata`, sin romperla

`metadata` se amplía con campos **nuevos y opcionales**; los que tiene quedan igual (los clientes y el wizard los
leen). No se agrega un endpoint (`/explain`) ni cambia `plan`: el pedido es que la metadata sea la descripción completa,
y `plan` queda como el resumen de qué corre dónde.

- Se calcula con las `options` de la consulta (`stage`, `view`), como `plan`. Si no se puede saber la fuente (un
  esquema sin sources, una etapa sin regla para la entidad), los campos de fuente, mapping y sentencia **no vienen**;
  no es un error (hoy `metadata` funciona sin fuentes y debe seguir funcionando).
- No es una adición al lenguaje de λORM: no hay funciones ni cláusulas nuevas.
- **Toda consulta tiene metadata**: lecturas y escrituras (`insert`, `update`, `delete`, `bulkInsert`, `upsert`…). En
  una escritura, `fields` trae `writeExp`, `default`, `writeValue` y `clauses`/`filters` el `writeFilter` de la
  entidad y de la vista (§2.1).
- **Los scripts quedan fuera** por ahora: la metadata es de una consulta.
- **Permiso propio, `metadata.read`** (§4.1): la metadata dice cómo se guarda y cómo se protege cada dato (el mapping,
  las máscaras, los filtros de la vista); poder leer los datos no da derecho a ver eso.

### 2.1 La forma

Por sentencia (la raíz y cada include, en `children` como hoy). Los campos nuevos en **negrita** en la tabla:

| Campo | Qué |
| --- | --- |
| `classtype`, `pos`, `name`, `type`, `entity`, `alias`, `clause`, `number` | como hoy |
| `columns`, `parameters`, `constraints`, `values`, `defaults` | como hoy |
| **`stage`**, **`view`** | la etapa y la vista con que se resolvió (las de `options` o las por defecto) |
| **`source`** | `{ name, dialect, mapping }`: la fuente que toca la sentencia en esa etapa |
| **`mapping`** | `{ name, entity, table, dbSchema }`: la entidad del mapping (la tabla o la colección) |
| **`sentence`** | el SQL o el pipeline, el mismo texto que da `plan` |
| **`relation`** | solo en un include: `{ name, type, from, to, entity, target }`, la relación por la que se trae |
| **`clauses`** | la lista de cláusulas en orden (`filter`, `map`, `groupBy`, `having`, `sort`, `page`, `include`, `update`, `insert`, `delete`…): `{ name, pos, expression, resolved }`. `expression`: como la escribió quien consulta (normalizada); `resolved`: después de aplicar las expresiones del mapping y de la vista y de agregar los filtros. Si son iguales, viene solo `expression` |
| **`filters`** | los filtros que agregó λORM, cada uno con su origen: `{ origin, expression }`, con `origin` uno de `entity.readFilter`, `entity.writeFilter`, `view.filter`, `view.readFilter`, `view.writeFilter`, `role.writeFilter`, `context` |
| **`fields`** | por campo leído o escrito: `{ name, type, required, enum, property, column, dbType, pii, expression, readMappingExp, readExp, viewReadExp, writeExp, default, readValue, writeValue, resolved }`. `property`: la propiedad del dominio (con `inheritedFrom` si es heredada); `column`: la columna del mapping; `expression`: la del `map` de quien consulta (en una escritura, el valor que se escribe); `resolved`: lo que llega a la sentencia. `required` y `enum` son los de `model`: con ellos la metadata trae también el modelo del resultado |
| **`context`** | `contextRequired` y `viewCheck` de la consulta compilada: las claves de contexto que exige y con qué |
| **`inMemory`** | en la raíz: los pasos en memoria del plan (`transform … by …`, `map`, `having`, `sort`, `page` de una consulta entre fuentes), con `pushedDown` y `limit` de `CrossSourcePlan` |

Ejemplo (northwind, la vista `customer` con máscara en `phone`):

```yaml
classtype: Sentence
name: map
type: '[{id:integer,customer:string,phone:string,details:[...]}]'
entity: Orders
alias: o
clause: select
stage: default
view: customer
source: { name: Postgres, dialect: PostgreSQL, mapping: default }
mapping: { name: default, entity: Orders, table: orders, dbSchema: public }
sentence: SELECT o.OrderID AS "id", c.CompanyName AS "customer", … FROM orders o … WHERE (o.CustomerID = $1) AND …
clauses:
  - name: filter
    pos: { ln: 0, col: 14 }
    expression: o => o.customerId == customerId
    resolved: o => o.customerId == customerId && o.customerId == context.customerId
  - name: map
    expression: 'o => { id: o.id, customer: o.customer.name, phone: o.customer.phone }'
    resolved: 'o => { id: o.id, customer: o.customer.name, phone: mask(o.customer.phone) }'
filters:
  - { origin: view.filter, expression: o => o.customerId == context.customerId }
fields:
  - { name: id, type: integer, property: Orders.id, column: OrderID, dbType: integer, expression: o.id }
  - name: phone
    type: string
    property: Customers.phone
    column: Phone
    pii: phone
    expression: o.customer.phone
    viewReadExp: mask(phone)
    resolved: mask(o.customer.phone)
context: { required: [[customerId, string]] }
children:
  - classtype: Sentence
    entity: OrderDetails
    relation: { name: details, type: oneToMany, from: id, to: orderId, entity: Orders, target: OrderDetails }
    source: { name: Postgres, dialect: PostgreSQL, mapping: default }
    sentence: SELECT … FROM order_details d WHERE d.OrderID IN ($1)
    # …
```

## 3. λORM (lambdaorm-rust), primero

Lo de la gateway sale de λORM, así que va primero allá y se publica en crates.io (como cada cambio de λORM).

1. `sentence/application/metadata.rs`: los campos de §2.1 en `Metadata`, todos `Option`/`Vec` vacíos con
   `skip_serializing_if`, para que la salida de hoy no cambie cuando no hay nada.
2. `Orm::metadata(query, options)`: además de la sentencia sin completar (para lo de hoy), una copia completada con
   `complete_sentence(…, view, stage)` y el `Query` compilado (`build`, de la caché). La metadata recorre las dos a la
   vez: de la sin completar sale `expression` de cada cláusula y campo; de la completada, `resolved`; del `Query`,
   `sentence`, `source`, `dialect`, `context`; del mapping de la fuente (`state.model().mapping`), `mapping`,
   `column`, `dbType`, `readMappingExp`; del dominio de la vista (`state.domain(view)`), `readExp`, `writeExp`,
   `viewReadExp`, `pii`, `inheritedFrom`.
3. `filters` con su origen: el completador hoy los agrega sin decir de dónde vienen. Se le agrega un registro opcional
   (un `Vec<(origin, Op)>` que solo se llena cuando se pide metadata), sin costo en la ejecución.
4. Texto de las expresiones: `clauses::to_expression` (el que usa `normalize`).
5. `inMemory`: de `transformation_plan` y `cross_source_plan`, como `plan`.
6. Escrituras: `insert`, `update`, `delete`, `bulkInsert`, `upsert`, `merge` con sus `values`/`defaults` como
   `fields` (`writeExp`, `default`, `writeValue`) y el `writeFilter` (de la entidad, de la vista, de las propiedades del
   rol) en `filters`; sus includes (escrituras anidadas) en `children` como en las lecturas.
7. Tests: una consulta con `readExp`, `readMappingExp`, una vista con máscara y filtro, un include, cada escritura con
   `writeExp`/`default`/`writeFilter`, una transformación y una consulta entre fuentes. La salida de hoy no cambia
   (snapshots actuales de `metadata`).
8. Release de los crates (0.1.10) y, según la regla de core congelado, el espejo en core para comparar.

## 4. La gateway (Rust)

- Subir `lambdaorm`/`lambdaorm-base` en `packages/data-gateway/Cargo.toml`. `describe_query` ya pasa `options`.

### 4.1 El permiso `metadata.read`

- Una acción nueva del schema (`orm.schemas[].authorization.roles.<rol>.actions`), con el nombre `recurso.acción` de
  la decisión 20 de [DATA_GATEWAY_AUTHORIZATION.md](../DATA_GATEWAY_AUTHORIZATION.md). Entra en `'*'` y en
  `metadata.*`; `default` (`default.owner`) la tiene como todas.
- `POST /{schema}/metadata` (y `orm_metadata` de MCP, `query.metadata` del WebSocket) pide `metadata.read` **en lugar
  de** `read`, para lecturas y escrituras: describir una escritura no escribe, no pide `write`. Sin él: `403`
  (`GatewayError::lacks(…, "metadata.read")`).
- `plan`, `model`, `parameters` y `constraints` siguen con `read`: los usan los clientes, el wizard y los agentes de
  MCP (`orm_plan` para revisar una consulta antes de correrla) y no dicen de dónde viene cada parte.
- `whoami` / lo que la credencial puede (`permissions` del scope) lo incluye, para que el IDE habilite la vista Plan
  completa.
- Documentarlo en DATA_GATEWAY_AUTHORIZATION.md (la tabla de `actions` de §3.2), en la wiki y en el editor de roles
  del IDE (`RoleEditor`: la lista de acciones).
- Conformance: un caso de `metadata` con los campos nuevos (`source`, `mapping`, `clauses`, `fields` con `readExp`) en
  `packages/conformance`; los clientes solo deben aceptar campos de más.
- La gateway de Node (archivada) queda como está: el IDE tiene que funcionar con su `metadata` vieja (§6.4).

## 5. Clientes

`Metadata` en sus tipos, con los campos nuevos opcionales: `client-node` (Changeset), `client-go`, `client-rust`,
`client-csharp`, `client-java`, `client-python`. `dgw query --metadata` (si se agrega) los muestra sin cambios: es
YAML/JSON.

## 6. La vista Plan (`packages/ui`)

Hoy el tab Execute de `QueryWorkbench` tiene cinco botones de vista (`plan`, `metadata`, `model`, `parameters`,
`constraints`), cada uno mostrado por `ResultViewer`. **Queda solo `plan`**, que muestra todo con un componente nuevo,
`QueryPlanView`: la metadata ya trae el modelo (`fields` con `required`/`enum`), los parámetros, las restricciones, la
sentencia de cada fuente y lo que corre en memoria. Los botones `metadata`, `model`, `parameters` y `constraints` se
quitan del workbench (los endpoints y los clientes siguen).

- `parameters` hoy además completa el tab Data con los parámetros que pide la consulta (`controller.fillParameters`).
  Eso pasa a un botón del tab Data ("completar con los parámetros"), que sigue llamando a `/parameters` (con `read`).
- `Operation` y `LABELS` de `QueryWorkbench`, `ALL_OPERATIONS` y la prop `operations` pierden esas cuatro vistas; las
  aplicaciones que las pasaban (el IDE) se ajustan. Es un cambio que rompe en `@lambdaorm/ui`: versión minor (0.x) con
  su Changeset.

### 6.1 Qué pide

Al elegir Plan, el controlador pide `metadata` con las `options` de la consulta (stage, view) **y** `plan` en paralelo
(el plan da `inMemory` y la sentencia aun sin `metadata.read`). Lo que se muestra:

- con `metadata.read` y una gateway con la metadata nueva: todo (§6.2, §6.3);
- sin `metadata.read` (`403`), o con una gateway sin la metadata nueva (sin `source`): lo que da `plan` (§6.4), con un
  aviso de qué falta y por qué ("tu rol no tiene `metadata.read`" / "la gateway no informa el mapping ni las
  expresiones").

Sirve para cualquier consulta, lectura o escritura; en modo script el botón Plan no está. El resultado queda en
`s.inspection` como hoy (no se vuelve a pedir al cambiar de sub-tab).

### 6.2 Sub-tab YAML

`CodeEditor` de solo lectura (`language="yaml"`) con la metadata entera, y los botones de `ResultViewer` (copiar,
descargar `.yaml`/`.json`). Al poner el cursor en una cláusula o un campo que tiene `pos`, se marca ese tramo en el
editor de la consulta (opcional, fase M5).

### 6.3 Sub-tab Diagram

Un diagrama SVG propio, dispuesto con `elkLayout` (`infrastructure/elkLayout.ts`, el de `DomainDiagram`), en capas de
izquierda a derecha (con el selector de orientación de `StageDiagram`).

Nodos:

| Nodo | Uno por | Muestra |
| --- | --- | --- |
| **Query** | consulta | la entidad raíz, la vista, la etapa, el tipo del resultado |
| **Sentence** | sentencia (raíz e includes) | la entidad, el alias, la acción (`select`, `insert`…) |
| **Clause** | cláusula de cada sentencia | su nombre y la expresión corta; marca si `resolved ≠ expression` |
| **Filter** | filtro agregado por λORM | el origen (`view.filter`, `entity.readFilter`…) |
| **Field** | campo (se muestran o no con el control *fields*) | el nombre, la columna y una marca si tiene `readExp`/`readMappingExp`/`viewReadExp`/`writeExp` |
| **Mapping** | entidad del mapping | la tabla o colección y el `dbSchema` |
| **Source** | fuente | el nombre y el dialecto (los íconos de `StageDiagram`) |
| **In memory** | paso en memoria | `transform … by …`, `sort`, `page`… |

Aristas: Query → Sentence raíz; Sentence → sus Clause en orden (`filter → map → sort → page`); Filter → la Clause
`filter` que lo recibe; Field → la Clause `map`; Sentence → Mapping → Source; Sentence → Sentence de cada include, con
el nombre y el tipo de la relación; la Sentence raíz → los pasos In memory → el resultado.

Interacción:

- Clic en un nodo: lo selecciona y el **panel de la derecha** muestra su detalle en un formulario de solo lectura:
  - Sentence: entidad, alias, fuente, dialecto, mapping, la sentencia (`CodeEditor` de solo lectura en SQL o JSON),
    los parámetros, las restricciones, el contexto.
  - Clause: `expression` y `resolved` (con `ExpressionView`), lado a lado o una debajo de la otra.
  - Field: propiedad del dominio, columna, `dbType`, `pii`, y las expresiones en el orden en que se aplican
    (`readMappingExp` → `readExp` → `viewReadExp`), y `resolved`; en escrituras, `writeExp`, `default`, `writeValue`.
  - Filter: origen y expresión.
  - Mapping / Source: sus datos; un enlace para abrirlos en el IDE (`onOpen` opcional: la fuente, la entidad del
    mapping).
- El panel se puede plegar y se redimensiona como el dock (`useFillHeight`); sin selección muestra el nodo Query.
- Zoom, ajustar a la vista, exportar SVG (lo de `DomainDiagram`); `DiagramOutline` para buscar un nodo.
- Tema claro y oscuro con la paleta de `StageDiagram`. Los nombres de λORM (source, stage, view, mapping…) no se
  traducen; el resto en `i18n` (en/es).

### 6.4 Sin `metadata.read` o con una gateway sin la metadata nueva

Con `plan` (y la `metadata` vieja si la gateway la da): nodos Query, Sentence, Source (de `plan`: fuente, dialecto,
sentencia), In memory y los includes. Sin Clause, Field, Filter ni Mapping; el panel dice por qué.

### 6.5 Componentes

- `packages/ui/src/domain/queryPlan.ts`: el modelo del diagrama (nodos y aristas) a partir de la metadata (y el plan),
  puro, con tests en Vitest.
- `packages/ui/src/components/QueryPlanView.tsx`: los sub-tabs, el diagrama y el panel de detalle.
- `QueryWorkbench`: solo la vista `plan`, que muestra `QueryPlanView`; el botón de parámetros pasa al tab Data.
- Export en `index.ts` (otras aplicaciones pueden mostrar el plan de una consulta).

## 7. Fases

| # | Qué | Dónde |
| --- | --- | --- |
| M1 | Metadata completa (§3), tests, release de los crates | lambdaorm-rust |
| M2 | Bump de λORM, el permiso `metadata.read` y caso de conformidad (§4) | `packages/data-gateway`, `packages/conformance` |
| M3 | Tipos de los clientes (§5) | `packages/client-*` |
| M4 | `queryPlan.ts`, el sub-tab YAML, solo el botón Plan y el de parámetros en el tab Data | `packages/ui` |
| M5 | Sub-tab Diagram y panel de detalle, marca en el editor de la consulta | `packages/ui` |
| M6 | IDE (bump de `ui`, `metadata.read` en el editor de roles), CHANGELOG, wiki (la vista Plan y el permiso) | `packages/ide`, wiki |

M4 y M5 se pueden hacer antes que M1 con la forma de §2.1 como contrato y una metadata de ejemplo (y caen a §6.4
mientras tanto).

## 8. Decisiones (2026-12-15)

| # | Qué | Decisión |
| --- | --- | --- |
| 1 | Permiso | Uno propio, `metadata.read`, para `metadata` (§4.1); `plan`, `model`, `parameters`, `constraints` siguen con `read` |
| 2 | Escrituras | Toda consulta tiene metadata, lecturas y escrituras, desde el principio (§2, §3 paso 6) |
| 3 | Scripts | Fuera por ahora: sin Plan en modo script |
| 4 | Botones del workbench | Solo `plan`, que muestra todo; `metadata`, `model`, `parameters`, `constraints` se quitan (§6) |

## 9. Estado (2026-12-15)

Hecho, sin commit (falta el número de ticket) ni release:

- **M1** (lambdaorm-rust, rama `feature/metadata` en el worktree `../lambdaorm-rust-metadata`): `Orm::metadata` queda
  igual que la de Node (los tests grabados la comparan con el original); lo nuevo es `Orm::describe`
  (`sentence/application/describe.rs`, docs/METADATA.md de lambdaorm-rust), con lo de `metadata` y los campos de §2.1.
  Los filtros con su origen se calculan del mapping de la entidad (como los agrega el completador), sin tocarlo.
  `tools/check.sh` pasa (662 tests, Node, Java).
- **M2** (esta rama, `feature/query-metadata`): `POST /metadata` (REST, WebSocket `query.metadata`, MCP `orm_metadata`)
  da `orm.describe` y pide `metadata.read`; `plan`, `model`, `parameters` y `constraints` siguen como estaban, con
  `read`. Conformidad: el caso de metadata con `backend` (que tiene `metadata.read`) y un 403 con `reader`; la suite
  pasa entera (351/351) con la gateway compilada contra el λORM local.
- **M3**: `client-node` tipa `QueryMetadata` y `metadata(query, options?)` (Changeset). Go, Rust, C#, Java y Python
  devuelven el JSON tal cual (`Object`): los campos nuevos llegan sin cambios; no le pasan `options` a `metadata`.
- **M4/M5** (`ui`, Changeset minor): `QueryPlanView` (Diagram y YAML, detalle a la derecha), `domain/queryPlan.ts`,
  `planI18n.ts` (10 idiomas); el workbench con el único botón Plan, los parámetros en el tab Data y la validación con
  `/parameters`. IDE: `metadata.read` en los permisos.

Pendiente:

1. Ticket para los commits, commits y PRs (lambdaorm-rust, data-gateway).
2. Release de λORM 0.1.10 en crates.io y el bump en `packages/data-gateway/Cargo.toml` (hasta entonces la gateway no
   compila contra crates.io: usa `Orm::describe`). Release de la gateway (9.11.0) y del IDE.
3. Probar la vista Plan en un navegador (no se pudo: la extensión de Chrome no estaba conectada).
4. El espejo en core (Node) según la regla de core congelado: `describe` no tiene par en Node (anotado en
   DIFFERENCES.md de lambdaorm-rust).
5. `options` en `metadata` de los clientes Go, Rust, C#, Java y Python; la wiki con `metadata.read` y la vista Plan
   (DATA_GATEWAY_AUTHORIZATION.md §3.2 ya lo nombra).
