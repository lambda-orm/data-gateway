# Plan: sources en el IDE

> **Estado (2026-12-02): F1–F6 implementadas en `feature/source-view` (#274), sobre `@lambdaorm/lib` 5.3.0 y
> `@lambdaorm/base` 4.4.0; F7 a medias (CHANGELOG, docs y la página de la wiki sí; la release no).** Decisiones de SOURCE.md §9
> cerradas. El diseño está en [`SOURCE.md`](SOURCE.md). Lo que core resolvió para esta vista está en core,
> `docs/LAMBDAORM_FEATURES.md`: S1–S10 en §24 (lib 5.1), C1–C7 en §25 (lib 5.2), y `read()` con vistas, identidades,
> `precision` y `scale` en §27 (lib 5.3). Los apaños que este plan preveía (el stage sintético `@source:<S>`,
> `onACopy`, copiar `columnDbType`, el Compare propio del IDE) no quedan.

## Estado

| Fase | Estado | Cómo quedó |
| --- | --- | --- |
| G0 | hecha | `lib` ^5.3.0 y `base` ^4.4.0 en data-gateway, lab-ilusor, client-node y ui. Vista previa de pull: `stage.pull({ dryRun })`; de introspect/incorporate: `stage.introspect({ dryRun })`. Pull quita por defecto (C6): la gateway ya no pasa `removeEntities/Properties/Relations`. El pull que corre sigue impidiendo que λORM escriba el YAML (`facade.write`): ver C8. Las pruebas de C1–C7 son de `tests/integration/lambdaormSource.test.ts`. |
| F1 | hecha | `GET /admin/workspaces/:schema/sources/:source/structure?stage=` (`infrastructure.read`): `stage.read({ sources: [S] })`, con `dbType`, `length`, `precision` y `scale`. Sin `dbSchema` (P21): λORM no lo da; pendiente. Un source que no está en el stage es `400` (core lee un source de un stage). |
| F2 | hecha | `SourceView`: Información (el formulario de siempre, con Help, Rename, Remove y Edit, y los stages donde está) y Diagrama. El `Workspace` abre `SourceView` para un source con nombre; la tab, el stage y Físico/Lógico se guardan con la tab. Un source `Http` o `Grpc` (una API, sin tablas) muestra solo sus entidades, sin Comparar ni push/pull/drop/incorporate. |
| F3 | hecha | `DomainDiagram` con `labels` (la búsqueda encuentra los dos nombres) y `fieldNotes` con el `dbType` del mapping completado por λORM (`api.mapping`: ralo y `extends` resueltos, sin leer el YAML), con su tamaño: `varchar(80)`, `numeric(10,2)`, `timestamptz(3)`. Selector de stage, Físico/Lógico, exportar como `<source>-diagram`. |
| F4 | hecha | Entidades (por estado, del Compare; nuevas y que difieren tildadas, solo en el esquema nunca) → Propiedades (de cada entidad elegida, sus columnas nuevas, que difieren o que ya no están; el nombre de una entidad o propiedad nueva; el prefijo de las tablas) → Revisión (el diff de `pull` con `entities`, `columns`, `names` y `tablePrefix`, y la regla `entity.in([...])` del stage, P6). Sin columnas que elegir, de Entidades se pasa a Revisión. Quitar solo algunas propiedades cuyas columnas ya no están no se puede (C9): se quitan si se eligen todos los cambios de la entidad. Se escribe con el `pull` de la gateway (YAML con comentarios, versión de la vista previa). |
| F5 | hecha | Comparar = `fetch` acotado a S. Marcas por entidad y por propiedad (`diff` de `fetch`: falta en la base, difiere con los dos valores en el tooltip) y resumen ⊖ ⊕ △; las tablas solo en la base, en una lista bajo el diagrama (no como cajas fantasma); las columnas solo en la base, en el tooltip de su caja y en el paso de propiedades. Sin el punto ámbar en el Explorer ni el menú contextual por caja. |
| F6 | hecha | push y drop del diagrama con `source` (y `entities`: un checkbox por entidad en push, que vuelve a pedir la vista previa de las elegidas); su vista previa acotada igual. |
| F7 | a medias | CHANGELOG `Unreleased` de la gateway y del IDE, changeset de `@lambdaorm/ui`, `DATA_GATEWAY.md`. La página de la wiki (`ide/Sources.md`, en, es, pt, de) está en la rama `feature/ide-sources` de lambda-orm/wiki, sin publicar: va con la release (dice IDE 1.8.0 y data-gateway 6.1.0). Falta: la release, y las capturas de la página. |

## Pendientes de core

Encontrados con lib 5.3, cada uno con su prueba en `packages/data-gateway/tests/integration/lambdaormSource.test.ts`
(`test.failing` sobre PostgreSQL: cuando core lo corrija, la prueba falla y pasa a ser normal). C1–C7, los de lib 5.1,
se resolvieron en lib 5.2 (core, `LAMBDAORM_FEATURES.md` §25). Para core están descritos, con su causa y lo que se
espera, en core `docs/pending/SOURCE_VIEW_PENDINGS.md`.

- **C8 — pull sin escribir el archivo del esquema.** La gateway escribe el `lambdaORM.yaml` (con sus comentarios y su
  orden) y necesita que pull actualice el modelo y `orm_state` sin escribirlo. `dryRun` no escribe nada (tampoco
  `orm_state`), así que la gateway cambia `facade.write` por una función vacía mientras corre (`lambdaOrmAdapter.pull`).
  Se espera una opción de pull que deje el archivo a quien llama (el nombre lo elige core; la prueba usa
  `write: false`).
- **C9 — `columns` no puede quitar una propiedad.** Con `columns`, λORM conserva toda propiedad del modelo que no lee:
  una columna que ya no está, aunque se liste, no quita su propiedad. El paso de propiedades no puede quitar unas
  propiedades y otras no; quita todas (sin `columns`) cuando se eligen todos los cambios de la entidad.

Lo que no es de core y no se hizo:
- `gatewayState.test.ts` falla con `DATA_GATEWAY_TEST_POSTGRES` en JSON (pasa la cadena como `connection` de λORM, que
  la esparce): la prueba, no la gateway.
- El código que genera la administración para `client-node` (`nodeCodeGenerator.ts`) importa de `@lambdaorm/client`,
  quitado de core (deprecado en npm, 1.0.4). `@lambdaorm/data-gateway-client-node` no tiene la interfaz de λORM
  (`IOrm`, `Repository`) que ese código usa: falta decidir qué genera (ver el CHANGELOG). El lab ilusor-cloud
  (`tests-lab`, L32) también lo usa.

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
§24 y §25): S1 es el de esta fase, y S2 a S10 son correcciones y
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
