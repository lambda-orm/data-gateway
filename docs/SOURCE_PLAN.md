# Plan: sources en el IDE

> **Estado (2026-12-01): F1–F6 implementadas en `feature/source-view` (#276), con lo que queda en §Estado; F7 a medias
> (CHANGELOG y docs sí; wiki y release no).** Decisiones de SOURCE.md §9 cerradas. El diseño está en
> [`SOURCE.md`](SOURCE.md), y sus preguntas (§9, **[P<n>]**) deciden las fases 5 y 6. Los pendientes de core S1–S10 se
> publicaron el 2026-12-01 (`@lambdaorm/base` 4.2.0, `@lambdaorm/lib` 5.1.0, `@lambdaorm/client` 1.0.3,
> `@lambdaorm/cli` 2.1.0; core, `docs/LAMBDAORM_FEATURES.md` §24): los apaños que este plan preveía (el stage
> sintético `@source:<S>`, copiar `columnDbType`, el Compare propio del IDE) no se hicieron.

## Estado

| Fase | Estado | Cómo quedó |
| --- | --- | --- |
| G0 | hecha | `lib` ^5.1.0 y `base` ^4.2.0 en data-gateway, lab-ilusor, client-node y ui. La vista previa de pull es `stage.pull({ dryRun })` y la de introspect/incorporate `stage.introspect({ dryRun })`: se fue `onACopy`. El pull que corre sigue impidiendo que λORM escriba el YAML (`facade.write`): `dryRun` no actualiza `orm_state` y core no tiene otra forma de hacerlo; la gateway escribe el YAML con sus comentarios. Vista previa y ejecución de pull quitan ahora lo mismo (`removeEntities/Properties/Relations`; ver C6). |
| F1 | hecha | `GET /admin/workspaces/:schema/sources/:source/structure?stage=` (`infrastructure.read`): `stage.read({ sources: [S] })`, con `dbType` y `length`. Sin `dbSchema` (P21): λORM no lo da; pendiente. Un source que no está en el stage es `400` (core lee un source de un stage). |
| F2 | hecha | `SourceView`: Información (el formulario de siempre, con Help, Rename, Remove y Edit, y los stages donde está) y Diagrama. El `Workspace` abre `SourceView` para un source con nombre; la tab, el stage y Físico/Lógico se guardan con la tab. |
| F3 | hecha | `DomainDiagram` con `labels` (la búsqueda encuentra los dos nombres) y `fieldNotes` con el `dbType` del mapping completado por λORM (`api.mapping`: ralo y `extends` resueltos, sin leer el YAML). Selector de stage, Físico/Lógico, exportar como `<source>-diagram`. |
| F4 | hecha en dos pasos | Entidades (por estado, del Compare; nuevas y que difieren tildadas, solo en el esquema nunca) → Revisión (el diff de `pull` con `entities`, y la regla `entity.in([...])` del stage, P6). El paso de propiedades, editar nombres y el prefijo (P4) no están: `pull` de core trae entidades enteras y con sus nombres. Se escribe con el `pull` de la gateway (YAML con comentarios, versión de la vista previa). |
| F5 | hecha por entidad | Comparar = `fetch` acotado a S. Marcas por entidad (falta en la base, difiere con sus diferencias en el tooltip) y resumen ⊖ ⊕ △; las tablas solo en la base, en una lista bajo el diagrama (no como cajas fantasma). Marcas por propiedad: esperan C4. Sin el punto ámbar en el Explorer ni el menú contextual por caja. |
| F6 | hecha | push y drop del diagrama con `source` (y `entities`: un checkbox por entidad en push, que vuelve a pedir la vista previa de las elegidas); su vista previa acotada igual. |
| F7 | a medias | CHANGELOG `Unreleased` de la gateway y del IDE, changeset de `@lambdaorm/ui`, `DATA_GATEWAY.md`. Falta: la wiki de sources y la release. |

## Pendientes de core

Encontrados al implementar, con su prueba en `packages/data-gateway/tests/integration/lambdaormPending.test.ts`
(`test.failing` sobre PostgreSQL: cuando core lo corrija, la prueba falla y pasa a ser normal).

- **C1 — pull pierde la columna de una propiedad nueva.** Si el mapping de la entidad no lista propiedades
  (`{ name: Customers, mapping: customers }`), una columna nueva `tax_id` entra como `taxId` **sin** su entrada
  `{ name: taxId, mapping: tax_id }` (`match.ts`, `upsertProperties`: `currentEntityMapping.properties?.push` sobre
  `undefined`). El modelo leería una columna `taxId` que no existe. Afecta a Pull (vista previa y ejecución).
- **C2 — pull con `removeEntities` no quita una entidad de un mapping ralo** cuya tabla no está en la base (sin
  entrada en el mapping); `fetch` sí la marca `missing in the database`. Afecta a "quitar del esquema" (P17).
- **C3 — `dbType` de PostgreSQL:** §24 dice `varchar`, `int4`, `timestamptz`; llega `character varying`, `integer`,
  `timestamp with time zone` (`data_type`, no `udt_name`), y sin la precisión de un tiempo (`timestamptz(3)`).
- **C4 — las diferencias de `fetch` son texto.** Para marcar cada propiedad (falta, sobra, difiere) y mostrar los
  dos valores, el IDE las necesita como datos, p. ej. `{ kind: 'column', name: 'tax_id', property?: 'taxId', state:
  'missing in the model' | 'missing in the database' | 'differs', database?, model? }`, junto al texto. Sin eso, las
  marcas quedan por entidad (no se parsea el texto).
- **C5 — drop de una base hecha fuera de λORM:** S9 dice que se planifica desde la base con sus FK; para
  `orders.customer_id` (FK `orders_customer_id_fkey` de PostgreSQL) drop nombra `orders_customer_FK` (`IF EXISTS`:
  inofensivo) y antes hace `UPDATE orders SET customer_id = NULL` sobre una tabla que va a borrar.
- **C6 — el default de `pull`** (`removeEntities/Properties/Relations: true`) es el del argumento entero: con
  cualquier opción (`pull({ stage })`, como la CLI) no quita nada. La gateway los pasa explícitos.

Para F4 completo haría falta además, en core: un pull de algunas **propiedades** de una entidad y con **nombres**
dados (P4: la entidad y la propiedad nuevas con otro nombre, o un prefijo a quitar).

Lo que no es de core y no se hizo:
- `gatewayState.test.ts` falla con `DATA_GATEWAY_TEST_POSTGRES` en JSON (pasa la cadena como `connection` de λORM, que
  la esparce): la prueba, no la gateway (el adaptador de PostgreSQL de λORM es el mismo en 5.0 y 5.1).

## 0. Orden y dependencias

```
F1 gateway: estructura de un source ─┬─> F4 Pull (stepper)
F2 IDE: SourceView y tabs ───────────┤
F3 diagrama del source ──────────────┴─> F5 acciones (lecturas) ─> F6 acciones (ejecución por source, core)
                                                                  F7 cierre (i18n, wiki, docs, release)
```

F1, F2 y F3 son independientes entre sí. F6 depende de la respuesta a **P8**: si va el cambio en core, se publica en
core antes y aquí se sube `@lambdaorm/lib`.

## F1. La gateway: leer la estructura de un source

- **Puerto `ormPorts.ts`:** `sourceStructure(stage, source): Promise<SourceStructure>`.
- **`lambdaOrmAdapter.ts`:**
  - copia del ORM con el stage sintético `@source:<S>`, como `pullSchema`;
  - `stage.read()`;
  - antes de serializar, `columnDbType` → `dbType` y `columnLength` → `length`;
  - por tabla: `kind`, PK, únicas, índices, FK (de `relations`);
  - el cruce con el mapping del source (qué entidad y propiedad es cada tabla y columna, o nueva).
  - `dbSchema`, el schema que se leyó (P21), con una consulta por dialecto por la conexión del source:
    - Postgres: `current_schema()`;
    - MySQL y MariaDB: `database()`;
    - SQL Server: `SCHEMA_NAME()`;
    - Oracle: `SYS_CONTEXT('USERENV','CURRENT_SCHEMA')`;
    - Mongo: el nombre de la base;
    - SQLjs: ninguno.
- **Tipos:** `domain/admin/sourceStructure.ts`, el tipo `SourceStructure` (sin I/O).
- **Ruta y servicio:** `adminRoutes.ts`, `GET /admin/workspaces/:schema/sources/:source/structure?stage=`. Va en
  `commandService` (o un `sourceService`): worker del esquema, o temporal si no arranca; permiso
  `infrastructure.read` (P11); auditoría de lectura.
- **Errores:** source desconocido → 400; stage sin el source → se usa solo el source; base inalcanzable → 502 con el
  mensaje del driver.
- **Pruebas:**
  - unitarias: el cruce con un mapping ralo y con `extends`;
  - de integración: SQLjs (Northwind) y Postgres (`test:integration`, con su compose); Mongo, si está en el compose.
- **OpenAPI** (`openApi.ts`) y el cliente de la UI: `adminApi.sourceStructure`.

## F2. El IDE: `SourceView` con tabs

- **`ui/src/components/SourceView.tsx`:**
  - toolbar: Help, Rename, Remove, Edit (con `SchemaForms` en lectura y edición, como `EntityView` con `onEdit` y
    `onRemove`);
  - tabs **Información** | **Diagrama**.
- **Información** suma "dónde está": los stages con su condición y cuántas entidades recibe (de `stageRouting` por
  stage).
- **`Workspace.tsx`:** una tab de tipo `source`, con su `view` guardada (tab elegida, stage, posiciones).
  **`Explorer.tsx`:** un source abre `SourceView`. "Nuevo source" sigue abriendo el formulario en blanco.
- **Exportar** desde `ui/src/index.ts`. Changeset de `@lambdaorm/ui`.
- **Pruebas (Vitest):** tabs, toolbar según `writable`, Remove con referencias.

## F3. El diagrama del source

- **`DomainDiagram`:**
  - `labels?: { entities?: Record<string,string>, fields?: Record<string, Record<string,string>> }`: los nombres
    mostrados; la búsqueda y el filtro buscan en los dos;
  - las relaciones hacia entidades de otro source no se dibujan (P3).
- **`domain/sourceEntities.ts`** (puro):
  - las entidades de S en T, de `stageRouting`, o del mapping si S no está en ningún stage;
  - los nombres físicos y `dbType` desde el mapping (ralo, con `extends`).
- **Barra:** selector de stage (P1), conmutador Físico / Lógico, detalle. Exportar SVG o PNG con el nombre
  `<source>-diagram`.
- **Pruebas:** `sourceEntities` con mapping ralo, con `extends`, con dos sources en un mapping y con reglas con y sin
  condición.

## F4. Pull: el stepper

- **`domain/sourceComparison.ts`** (puro). De la estructura (F1), el YAML, S y T, calcula el estado (nueva, difiere,
  igual, solo en el esquema) de:
  - cada entidad;
  - cada propiedad y relación, con el detalle de qué difiere (tipo, largo, nulo, PK, `dbType`).

  Es la misma comparación que Fetch pinta en el diagrama (F5).
- **`domain/sourceIncorporation.ts`** (puro). De la comparación, lo tildado y los nombres editados, calcula las
  operaciones sobre el YAML:
  - agregar, actualizar y quitar en `domain.entities` y en `mappings[S.mapping]`;
  - las relaciones;
  - la regla del stage, si se tilda en la revisión (P6);
  - quitar del source o del esquema (P17).
- **`SourceImportStepper.tsx`:** tres pasos, Entidades → Propiedades → Revisión, con Atrás y Siguiente.
  - Lo elegido queda en un estado único, así que volver atrás no lo pierde.
  - Filtro con patrón (`namePattern`), filtro por estado y prefijo a quitar.
  - Revisa si `ui` ya tiene un stepper (`BuildDialog`, `QueryWizard`). Si no, uno chico y reusable.
- **Aplicar:** una sola escritura atómica. Dos opciones:
  - un lote de operaciones en `patchSchema` con un solo `expected`;
  - si no existe, el YAML calculado con `yaml.merge` y `lineDiff`, como `pull`, y la escritura con la versión del
    archivo.

  Hay que revisar si `patchSchema` ya admite un lote. Si no, sumarlo es parte de F4.
- **Revisión:** el diff y los avisos (`references` de lo que se quita, mapping compartido, Mongo inferido). 409 →
  leer de nuevo y conservar lo elegido.
- **Pruebas:**
  - unitarias de `sourceComparison` y `sourceIncorporation`:
    - tabla nueva, entidad que difiere, propiedad solo en el esquema;
    - `readExp` excluida (P18);
    - FK con destino ausente;
    - mapping ralo con `extends`;
    - prefijo;
    - Mongo;
  - de componente (Vitest): pasos, Atrás sin perder lo elegido, PK no destildable;
  - de punta a punta en el IDE sobre Northwind en SQLjs.

## F5. Las diferencias en el diagrama y resolverlas

- **Sin comparar**, el diagrama dibuja solo el source y su mapping (F3), sin leer la base (P20).
- **Las marcas:**
  - `DomainDiagram` suma `marks?: { entities?: Record<string, Mark>, fields?: Record<string, Record<string, Mark>> }`
    (`Mark = 'missing' | 'extra' | 'differs'`, con el detalle);
  - las cajas fantasma de lo que está solo en la base;
  - el resumen y sus filtros en la barra;
  - la leyenda.
- **La comparación:**
  - es `sourceComparison` (F4) sobre la estructura de F1, cuando se aprieta **Comparar**;
  - se guarda en el `Workspace` por (conexión, schema, source, stage), con su hora;
  - un cambio del esquema (`revision`) la marca desactualizada (atenuada, "Comparar de nuevo");
  - tras un Push o un Pull se vuelve a correr sola, si ya había marcas;
  - el punto del source en el `Explorer` sale de esa caché.
- **`commandService`:** `source?: string` (y `entities?: string[]`) en `preview` y `run`, con validación de que S es
  del stage y las entidades son de S.
- **Pull:** abre el stepper (F4) con las diferencias tildadas, o las de la selección del diagrama. Con "mostrar
  también lo que coincide", explora y trae cualquier tabla (P19: no hay Importar tablas aparte).
- **Push, vista previa:** `queries()` del stage T, filtradas por `query.source === S` y agrupadas por `query.entity`,
  con un checkbox por entidad.
  - Las sentencias destructivas van marcadas.
  - El aviso de lo que Push no resuelve: lo que está solo en la base.
- **Menú contextual de una caja o fila marcada:** Push esta entidad, Pull esta entidad. Lo mismo para la selección.
- **Drop:** vista previa con `queries()` filtradas por S. Pide escribir el nombre del source.
- **Incorporate** (P10): el diálogo actual de `CommandsPanel` (JSON o archivo de `data/` y el nombre), con el destino
  S, y la regla del stage como en F4.
- **UI:** las acciones reusan las piezas de `CommandsPanel` (vista previa, confirmación, job).
- **Pruebas:**
  - unitarias de la proyección comparación → marcas;
  - de componente: marcas, filtros del resumen, menú contextual;
  - de punta a punta sobre SQLjs: crear una columna a mano en la base → marca ⊕ → Pull la resuelve; borrar una
    propiedad del esquema → ⊕ → Push no la resuelve y avisa; agregar una propiedad al esquema → ⊖ → Push la crea.

## F6. Push y Drop ejecutados solo sobre S

Los cambios de core estaban en `core/docs/SOURCE_PENDINGS.md` (borrado al aplicarse; hoy core, `docs/LAMBDAORM_FEATURES.md`
§24): S1 es el de esta fase, y S2 a S10 son correcciones y
mejoras de la lectura que el IDE aprovecha cuando se publiquen.

Depende de P8.

- **a) core** (repo `lambda-orm/core`, primero):
  - `QueryOptions.sources?: string[]` y `entities?: string[]` (el Push de una entidad o de la selección, SOURCE.md §5.2), respetados por `ddlBuilder`, `StagePush`, `StageDrop`,
    `StageFetch` y `pull`;
  - el estado del stage se actualiza solo en esas entidades, y la migración registra el source;
  - se publica `@lambdaorm/lib`; aquí se sube la versión y el adapter pasa `sources: [S]`;
  - de paso: `dbType` y `length` enumerables. Precision y scale, no por ahora (P12).
- **b) sin core:** push y drop corren sobre todo T. La vista previa muestra lo de otros sources aparte y la
  confirmación lo dice.

## F7. Cierre

- **i18n:** las claves nuevas en `adminI18n`. Los términos de λORM sin traducir.
- **Wiki:** la página de sources (Help) con la vista, el diagrama, Edit y las acciones.
- **Docs:**
  - `DATA_GATEWAY_ADMIN_PLAN.md` §3.3 y §4: los comandos por source;
  - `SOURCE.md`: el estado.
- **Release:**
  - changeset de `@lambdaorm/ui`;
  - la gateway y el IDE suben de versión con su CHANGELOG en `release/data-gateway-<v>` y `release/ide-<v>`;
  - `scripts/ci-local.sh check`.

## Riesgos

- **Bases grandes:** `read` lee todas las tablas del schema actual y no se puede pedir menos sin core. Con cientos de
  tablas, el árbol se carga una vez y se cachea por (source, stage) hasta Refrescar.
- **Dos sources con un mapping** (`common` y `commonOwner`): lo que trae Edit va al mapping compartido. Se avisa que
  afecta a los dos.
- **Drop sale del estado guardado:** si la base cambió por fuera, las sentencias pueden no coincidir. Se sugiere
  Fetch antes.
