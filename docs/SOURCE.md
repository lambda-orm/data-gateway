# Sources en el IDE: su vista, su diagrama y traer tablas de la base

> **Estado (2026-12-02): implementado en la rama `feature/source-view` (#274), sobre `@lambdaorm/lib` 5.4.0, con lo
> que falta en [`SOURCE_PLAN.md`](SOURCE_PLAN.md) §Estado.** Todas las preguntas de §9 decididas por el usuario. Por
> core, no por la CLI (§2.1). Los pendientes de core que salieron de este diseño (S1–S10) y de implementarlo (C1–C9) se
> resolvieron en lib 5.1, 5.2 y 5.4 (core, `docs/info/FEATURES.md` §24, §25 y §28): el stage sintético y la copia de
> `columnDbType` de §8 ya no hacen falta, y lo que se escribió antes sobre λORM 5.0 (§2) es el punto de partida, no el
> estado.

## 1. Qué se pide

Al seleccionar un source en el explorador:

1. Su formulario muestra **dos tabs**:
   - **Información**: lo que muestra hoy (dialect, mapping, connection).
   - **Diagrama**: las entidades de ese source, con los **nombres físicos** (tablas, columnas) y el tipo de la base.
2. Su barra tiene **Help**, **Edit** y **Remove**.
3. **Edit** (decidido: es **Pull** desde el diagrama, un stepper, §6; P2, P19) trae de la base **todas las tablas/colecciones con todas sus columnas** y el **tipo nativo** de cada una
   (`varchar(50)`, `int4`, `timestamptz(3)`). No se incorpora todo: se eligen algunas tablas y, de cada una, algunas
   columnas. Solo lo elegido pasa al esquema.
4. El diagrama tiene las acciones **Push**, **Pull**, **Fetch**, **Drop** e **Incorporate**, sobre ese source.

## 2. Punto de partida

**En el IDE (`packages/ui`):**

- `SchemaForms.tsx:572` es el formulario de un source. Su barra (`SchemaForms.tsx:714`) ya tiene Help, Rename,
  Remove y Edit. Falta la vista con tabs: hoy un source abre directamente el formulario.
- `EntityView.tsx` es el modelo a seguir: una vista con tabs (`role="tablist"`) y Edit/Remove arriba. Su diagrama es
  `DomainDiagram`.
- `DomainDiagram.tsx` dibuja entidades con nombres lógicos y tipos λORM. Ya admite:
  - `entities` (un subconjunto),
  - `fieldNotes` (un texto en lugar del tipo de cada propiedad),
  - `entityTags` (un texto en el encabezado).

  No admite **otro nombre** para una entidad o propiedad: para los nombres físicos, falta un `labels`.
- `StageDiagram.tsx` y `admin.stageRouting(schema, stage)` (`GET /admin/workspaces/:schema/stages/:stage/routing`) ya
  dan, por source, sus entidades y la **tabla** de cada una según su mapping (`StageRouting.sources[].entities[].table`).
- `CommandsPanel.tsx` corre los comandos con vista previa y job. `fetch`, `push`, `pull`, `drop`, `introspect` e
  `incorporate` están en `commandService.ts`. Todos van **por stage**, nunca por source.

**En λORM core 5.0 (`@lambdaorm/lib`, `core/packages/lib/src/lib/stage/application/facade.ts`):**

| Operación | Qué hace | Por source | Vista previa |
| --- | --- | --- | --- |
| `stage.read()` (154) | lee la estructura de las bases de un stage (tablas, vistas, columnas, PK, únicas, índices, FK) **sin escribir nada**. No está en la CLI ni en el cliente. | no | es solo lectura |
| `stage.fetch()` (144) | las entidades que difieren entre la base y el modelo, con `differences[]` | no | es solo lectura |
| `stage.pull()` (164) | `read` y `match`: escribe el `lambdaORM.yaml` y el estado del stage | no | no (la gateway la arma con `read` y `match` sobre una copia) |
| `stage.push()` (54) | sincroniza las bases con el modelo. No borra lo que está solo en la base. | no | `queries()` y `sentencesBySource()` |
| `stage.drop()` (82) | elimina los objetos, a partir del **estado guardado** (`orm_state`), no de la base | no | `queries()` |
| `stage.introspect(data, name)` (180) | **infiere el esquema de datos JSON** y hace push | no | no |
| `stage.incorporate(data, name)` (192) | introspect, push e import de esos datos | no | no |

**Cosas a tener en cuenta:**

- **Introspect e incorporate no leen la base.** En λORM infieren el esquema de un JSON. Leer la base es `read`,
  `fetch` y `pull`. Lo que pide el punto 3 de §1 ("introspectar la base") es `read`, no `introspect`.
- **El tipo nativo existe pero se pierde al serializar.** `StageFetch.completeEntities` (`fetch.ts:211-213`) lo deja en
  `columnDbType` y `columnLength`, que son **no enumerables**, así que se pierden en el JSON. La gateway corre λORM en
  su worker y puede leerlos antes de serializar, sin cambiar core.
- **Datos que no salen de `read`:**
  - Se descartan: `precision`, `scale` y `time` (se consultan y se tiran).
  - Se aplanan o se pierden: las claves únicas quedan en un solo `uniqueKey` y pierden su nombre; de cada FK solo
    queda `constraintName.split('_')[1]`.
  - Nunca se consultan: los `default` y los `check`.
- **Solo se lee el schema actual** de la base (`current_schema` en Postgres, y lo mismo en los otros dialectos). Es lo
  buscado: el schema es parte de la conexión del source (P21).
- **Mongo no tiene tipos nativos.** `read` infiere las propiedades de los primeros 1000 documentos de cada colección,
  así que el tipo es el de λORM.
- **Nada de core se acota a un source ni a algunas tablas.** `QueryOptions` no tiene `source` ni `entities`, y todo
  recorre `stage.sources`.

### 2.1 ¿Por la CLI o directo por core?

Los comandos de la CLI (`@lambdaorm/cli`, `cli/src/lib/infrastructure/orm/adapters/lib.ts:94-172`) son una capa
delgada sobre `@lambdaorm/lib`. Cada uno llama al mismo método de `orm.stage`:

| CLI | Llama a | Qué deja afuera la CLI |
| --- | --- | --- |
| `push [-o]` | `stage.push()`, `-o`: `sentencesBySource()` | — |
| `pull` | `stage.pull()` (escribe el YAML) | no tiene `-o`: no hay vista previa |
| `fetch` | `stage.fetch()` | solo las diferencias, no la estructura completa |
| `introspect` / `incorporate` | `stage.introspect` / `incorporate` (un JSON) | no leen la base |
| `drop` | `stage.drop()` | — |
| — | `stage.read()` | **no existe en la CLI**: es justo lo que necesita el stepper de Pull |

**Decisión: directo por core (`@lambdaorm/lib`).** Es lo que la gateway ya hace (`lambdaOrmAdapter.ts`, en el worker
del esquema) para fetch, push, pull, drop e introspect. La CLI no conviene porque:

- **No tiene `read`**, y su salida JSON pierde `columnDbType` (no enumerable). El tipo nativo solo se obtiene en el
  proceso.
- **No tiene vista previa de `pull`**: la gateway la arma con `read` y `match` sobre una copia del ORM, cosa que desde
  la CLI no se puede.
- **No puede usar el stage sintético** que acota a un source (§8.1). Desde la CLI habría que escribir un
  `lambdaORM.yaml` temporal.
- **Lanza un proceso por comando**, que relee el esquema y abre conexiones nuevas. Además pide la CLI en la imagen de
  la gateway y deja errores en texto, cuando la gateway hoy los recibe tipados, y pierde la salida en vivo de los jobs.
- **Duplicaría el camino:** los comandos de la gateway ya comparten core con la CLI (`DATA_GATEWAY_ADMIN_PLAN.md`
  §4).

Lo que falte (acotar por source, `dbType` enumerable) se agrega **en core**, y así lo reciben la gateway y la CLI a
la vez. De paso, la CLI puede sumar `lambdaorm read -o json` (o `pull -o`) sobre la misma función.

### 2.2 Lo que muestran los labs

Revisé los labs de [`lambdaorm-labs`](https://github.com/lambda-orm/lambdaorm-labs) en `labs/cli` y `labs/node`. Son
de 2024 y usan el paquete `lambdaorm` de entonces; los relevantes son 10-fetch, 11-pull, 12-introspect,
13-incorporate y los de varios sources (03, 06, 07).

- **Fetch (10)** devolvía el mapping completo de la base. En λORM 5, `fetch` es una lista de diferencias (L22), y el
  mapping completo es `stage.read()`, que la CLI no tiene. Los labs quedaron desactualizados (core S6).
- **Pull (11)** escribe el `lambdaORM.yaml` y un `orm_state/<stage>-ddl-…-pull-<source>.sql` con el `CREATE` de lo
  leído. No lo ejecuta; sirve de referencia. El resultado tiene tres problemas que siguen en core 5.0:
  - **PK equivocadas en MySQL y MariaDB.** `Orders` sale con PK `(CustomerID, EmployeeID, OrderID)` en lugar de
    `OrderID`: la consulta une las claves solo por el nombre del constraint, y en MySQL todos se llaman `PRIMARY`
    (core S3).
  - **Relaciones con nombre repetido.** `CustomerCustomerDemo` recibe dos relaciones `customerCustomerDemo`, porque
    el nombre sale de `constraintName.split('_')[1]` (core S5).
  - **Tipos sin el nativo.** El mapping trae `type: string` y `length: 15`, pero no `dbType` (core S2).
- **Introspect (12) e incorporate (13)** infieren entidades de un JSON. Los objetos anidados pasan a ser entidades
  con relaciones, y los arreglos, entidades intermedias. Las claves las adivinan a partir de valores que resultaron
  únicos en la muestra (`Positions`: PK `lat`, única `long`). Se hace push enseguida y no hay vista previa
  (core S8).
- **Varios sources (06, 07):**
  - dos sources de **dialectos distintos** comparten un mapping (`Catalog` en MySQL y `Crm` en Postgres usan
    `default`);
  - un source **Mongo** recibe una entidad hija en la regla: `entity.in(["Orders","Orders.details"])`;
  - un stage aparte (`insights`) tiene un solo source sin condición, que recibe todo.

**Lo que cambia en el diseño:**

- **Relaciones en el stepper** (§6, paso 2): su nombre se puede editar, y el stepper marca los nombres repetidos y
  no deja aplicar hasta que se corrijan (S5).
- **MySQL y MariaDB:** hasta que se corrija S3, Comparar y el stepper **no comparan la PK** en esos dialectos.
  Muestran la que dice la base, con un aviso.
- **Incorporate:** la vista previa muestra las entidades inferidas con su PK y sus únicas, para revisarlas antes de
  aplicar. Que se puedan corregir ahí depende de S8. Hasta entonces, solo se ve el diff.
- **Mongo:** el diagrama de un source Mongo dibuja las entidades hijas (`Orders.details`) dentro de su padre, como
  documentos embebidos, no como cajas aparte.
- **Mapping compartido entre dialectos:** el `dbType` que trae Pull es el de la base de **este** source. En un
  mapping que comparten varios sources, se avisa que lo que se guarde ahí vale para todos.

Los pendientes de core S1–S10 se resolvieron en `@lambdaorm/lib` 5.1.0 y los que se encontraron al implementar en
5.2.0 (C1–C7) y 5.4.0 (C8, C9) (core, `docs/info/FEATURES.md` §24, §25 y §28). C10, el schema de la base
que se leyó (P21), en 6.1.0 ([`SOURCE_PLAN.md`](SOURCE_PLAN.md) §Pendientes de core).

## 3. Qué es "las entidades de un source"

Un source no lista sus entidades: las recibe por las **reglas de los stages**
(`stages[].sources[{ name, condition }]`). El mismo source puede estar en varios stages con reglas distintas. Además,
varios sources pueden compartir un mapping (por ejemplo, `common` y `commonOwner` usan `common`).

Las entidades de un source **S** en el stage **T** son las que `RouteService.getSource` lleva a S: la primera regla
de T sin condición, o con condición verdadera, gana. Es lo que ya calcula `stageRouting`.

- **Stage elegido:** el diagrama tiene un selector de stage **[P1, decidido]**: los stages donde aparece S, con el del contexto
  de la sesión (o el primero) por defecto. Si S no está en ningún stage, el diagrama muestra las entidades de **su
  mapping** (`mappings[S.mapping].entities`) y avisa que nada las enruta.
- **Nombres físicos:**
  - la tabla es `mapping` de la entidad en el mapping del source;
  - la columna es `mapping` de la propiedad;
  - el tipo es `dbType` de la propiedad en el mapping, o, si no tiene, el tipo λORM.
  - Los mappings son **ralos**: falta la entrada cuando el nombre físico es igual al lógico, y entonces se usa `name`.
  - Un mapping con `extends` hereda sus entradas.

## 4. La vista de un source

```
┌ sources / crm ───────────────────────────── [Help] [Rename] [Remove] [Edit] ┐
│ [Información] [Diagrama]                                                    │
├─────────────────────────────────────────────────────────────────────────────┤
│ Información: dialect, mapping, connection (solo lectura; Edit la edita).    │
│   Además: los stages donde está y con qué condición, y cuántas entidades    │
│   recibe en cada uno.                                                        │
│ Diagrama: ver §5                                                             │
└─────────────────────────────────────────────────────────────────────────────┘
```

- `SourceView` es un componente nuevo de `ui`, como `EntityView`. **Información** reusa el formulario de
  `SchemaForms` en lectura.
- **Help** abre la página de la wiki de sources (`helpUrl('sources')`).
- **Remove** reusa el flujo actual (`references` y confirmación). Avisa si lo usan stages o roles.
- **Edit** pone la tab Información en edición: dialect, mapping, connection, como hoy.
- Traer tablas de la base es **Pull**, un botón de la tab Diagrama, que abre el stepper de §6 **[P2, P19, decididos]**.
- La tab elegida y la vista del diagrama se guardan con la tab del IDE, como `StageView`.

## 5. El diagrama del source

- Reusa `DomainDiagram` con dos props nuevas:
  - `labels`: el nombre a mostrar por entidad y por propiedad, sin cambiar la clave lógica que el diagrama usa
    internamente;
  - `marks`: el estado de cada caja, fila y relación (§5.1).

  El tipo nativo (`dbType`) se muestra en lugar del tipo λORM con la prop `fieldNotes`, que ya existe.
- Un conmutador **Físico / Lógico** (por defecto Físico) alterna entre nombres de tabla y nombres de entidad.
- Las relaciones son las del dominio entre las entidades del source. Las que van a una entidad de **otro source** no
  se dibujan **[P3, decidido]**.

### 5.1 Las diferencias, con el botón Comparar

Al abrir la tab Diagrama, el diagrama muestra **solo lo que dicen el source y su mapping**: las entidades que el
stage elegido lleva a S, con sus nombres físicos y `dbType`. No lee la base.

El botón **Comparar** (el Fetch de λORM acotado a S) lee la base y compara **[P20, decidido]**. Es la misma
comparación que el stepper de Pull (§6). Lo que difiere queda marcado en el dibujo:

| Estado | Caja (entidad) | Fila (propiedad) |
| --- | --- | --- |
| **solo en el esquema** (falta en la base) | borde rojo discontinuo, ícono ⊖ | fila en rojo, ⊖ |
| **solo en la base** (falta en el esquema) | **caja fantasma** punteada con el nombre de la tabla, ícono ⊕ | fila punteada, ⊕, dentro de su caja |
| **difiere** | borde ámbar e insignia con la cantidad (`△ 2`) | fila ámbar: `char(2) ≠ string(3)`, y el detalle en el tooltip |
| **igual** | como hoy | como hoy |

- Las tablas que están solo en la base se agregan al diagrama como cajas fantasma, para que se vea que existen. Un
  filtro las oculta.
- **Resumen en la barra**, después de Comparar: `⊖ 1 · ⊕ 3 · △ 4 · hace 2 min`. Un clic en cada número filtra el
  diagrama a esos elementos. Si todo coincide: `✓ en sincronía`.
- **Las marcas** quedan guardadas por (source, stage) mientras dure la sesión del IDE, con su hora. Un cambio del
  esquema las deja **desactualizadas**: se ven atenuadas, con "Comparar de nuevo".
- **En el resto del IDE:**
  - la tab Información muestra el mismo resumen;
  - en el explorador, el source lleva un punto ámbar mientras tenga diferencias (solo después de compararlo, sin
    leer bases por su cuenta).
- **Si la base no responde:** el diagrama se dibuja igual, sin marcas, con el error en la barra
  (`no se pudo leer la base: …`).
- **Lo que no se compara** (§2: Fetch de core no lo hace): índices, únicas y relaciones de las FK. El stepper sí
  muestra las FK como relaciones a agregar. Las propiedades sin columna (`readExp`) quedan fuera **[P18]**.

### 5.2 Resolver desde el diagrama

Cada diferencia se resuelve en una de dos direcciones:

- **Push** (el esquema manda): la base toma lo del esquema.
- **Pull** (la base manda): el esquema toma lo de la base.

| Diferencia | Push hace | Pull hace |
| --- | --- | --- |
| solo en el esquema | crea la tabla o la columna | la quita del esquema (P17) |
| solo en la base | **nada**: push de λORM nunca borra lo que está solo en la base. Se avisa. | la agrega al esquema |
| difiere | altera la columna (puede ser destructivo: `allowDestructive`) | actualiza la propiedad y el mapping |

- **Push y Pull de la barra** resuelven **todas** las diferencias de S en su dirección, con su vista previa: las
  sentencias en Push, el diff del YAML en Pull.
- **Sobre una caja o una fila marcada**, el menú contextual (o la insignia) ofrece **Push esta entidad** y
  **Pull esta entidad**. Con varias cajas seleccionadas, lo mismo sobre la selección.
- **Pull abre el stepper de §6** con las diferencias ya tildadas (o solo las de la selección): se puede destildar
  antes de aplicar **[P19]**.
- **Push muestra las sentencias de S agrupadas por entidad**, con un checkbox por entidad. Las destructivas van
  marcadas y piden `destructive`. Ejecutar solo algunas entidades necesita `QueryOptions.entities` en core (§8.2, P8).
- **Después de resolver**, el diagrama vuelve a comparar solo (las marcas ya estaban) y las resueltas desaparecen.

### Las tabs de un source

**Información** (dialect, mapping, su `description` y los stages donde está), **Connection** (la conexión, §10),
**List**, **Diagrama** y **Acciones** (List: la grilla del mapping, en el mismo borrador que el diagrama). Edit habilita la tab donde uno está: Información, Connection y Diagrama se
editan, se guardan y se cancelan por separado (desde Acciones, Edit lleva a Información). Help, Rename, Remove y Edit
están a la altura de las tabs, también en un stage y en un esquema. `description` es una clave del archivo que λORM no conoce: la gateway la conserva cuando pull, introspect o
incorporate reescriben el `lambdaORM.yaml` (`keep_descriptions` en `commands.rs`). Un stage tiene **Información** (su nombre y su `description`,
que la gateway también conserva), **Reglas** (sus sources en orden, con su condición), **Config** (su YAML) y **Acciones**; se edita entero, con un solo Save.

El stage se pide (en Acciones y en Diagrama) solo si el source está en **más de uno**: la regla de cada stage puede
llevarle otras entidades, y el estado y las migraciones se guardan por stage. En uno solo, se usa ese.

### Editar el modelo en el diagrama

El diagrama ocupa toda la vista. Al elegir una entidad, a la derecha, sobre él, se ven sus propiedades (`ModelPanel`). Con Edit (pide `domain.write` e
`infrastructure.write`) el diagrama pasa a **Lógico** y se puede:

- eliminar una entidad (la × de su caja, o el botón del panel): sale del esquema, no solo del diagrama;
- eliminar varias juntas: se eligen con Ctrl/Shift+clic, con un recuadro (Shift+arrastrar, o la herramienta seleccionar)
  o con Ctrl+A; el panel las lista, con un botón que elimina todas (o la tecla Delete). Al menos una queda;
- eliminar propiedades, y agregarlas: desde una columna de la tabla que ninguna propiedad usa, o a mano. Su columna, si
  no es su nombre, va al mapping del source.

Nada se escribe hasta Save: el panel lista los cambios, cada uno con su Deshacer, y lo que se va con ellos (relaciones
de los dos lados, índices, claves únicas, filas de los mappings, vistas y roles). Save los manda juntos
(`PATCH …/schema` con `patches`): entran todos o ninguno, y si el archivo cambió desde Edit, ninguno. Cambia el
esquema, no la base: eso lo hace Push.

No deja eliminar (y dice por qué) una clave primaria, una propiedad heredada, una entidad que otra extiende, ni lo último
que nombra una vista o un rol: una vista sin entidades las muestra todas, y sacarlo abriría datos.

### La tab Acciones y la barra del diagrama

Desde 2026-12-22 las acciones tienen su propia tab, **Acciones** (§7.1). La barra del diagrama queda con lo que se ve en
él: `[stage ▾] [Físico|Lógico]  Comparar  ⊖1 ⊕3 △4`. Comparar está en las dos, porque sus marcas se dibujan ahí.

Comparar es el Fetch. Push y Pull se pueden usar sin comparar antes, y su vista previa lee la base igual.

## 6. Pull: un stepper

El botón **Pull** abre un stepper en tres pasos **[P19, decidido: no hay un botón Importar tablas aparte]**. Compara la base del source (§8.1) con el esquema
(las entidades de S y su mapping) y deja elegir, entidad por entidad y propiedad por propiedad, qué **agregar**,
**actualizar** o **quitar**.

La dirección es siempre **de la base al esquema**: el stepper cambia solo el `lambdaORM.yaml`, nunca la base. Llevar
el esquema a la base es Push.

Cada elemento tiene un **estado**, y el estado define la acción que se hace al tildarlo:

| Estado | Qué es | Acción al tildarlo |
| --- | --- | --- |
| **nueva** | está en la base y no en el esquema | **Agregar** |
| **difiere** | está en los dos, y el tipo, el largo, la nulabilidad, la PK o el `dbType` no coinciden | **Actualizar** (el esquema toma lo de la base) |
| **igual** | está en los dos y coincide | ninguna (sin checkbox) |
| **solo en el esquema** | está en el esquema y no en la base | **Quitar** **[P17]** |

### Paso 1: Entidades

```
Filtro: [cmn_*      ]  Estado: [con cambios ▾]  Quitar prefijo: [cmn_]
☐  estado              tabla            entidad        cambios
☑  nueva               cmn_regions      Regions ✎      5 columnas
☑  difiere             cmn_countries    Countries      2 columnas
☐  solo en el esquema  —                LegacyCodes    —
   igual               cmn_currencies   Currencies     —
```

- Por defecto se muestran solo las entidades con cambios, ya tildadas (o solo las de la selección del diagrama). El
  filtro **"mostrar también lo que coincide"** muestra todas: así se exploran y se traen tablas cualquiera.
- **Schema de la base** **[P13, P21, decididos]**: **un source, un schema**. El schema de Postgres es un dato más de
  la conexión del source (`search_path`, o el usuario), así que no hay selector: el stepper muestra arriba qué
  schema leyó. Para traer tablas de otro schema se usa otro source, con su conexión.
- El nombre de una entidad **nueva** se puede editar aquí, con la convención de λORM y el prefijo **[P4]**.
- Las tildadas pasan al paso 2.
- Una entidad tildada como **Quitar** no tiene paso 2: se quita con todas sus propiedades y relaciones. Antes, el
  paso 3 muestra quién la usa.

### Paso 2: Propiedades

Una sección por cada entidad tildada (como Agregar o Actualizar), con sus columnas y relaciones:

```
▾ Regions (nueva · cmn_regions)                       [todas] [ninguna]
  ☐  estado   columna        propiedad      base           esquema
  ☑  nueva    id             id             int4 PK auto   —
  ☑  nueva    name           name           varchar(100)   —
  ☑  nueva    country_code   countryCode ✎  char(3)        —
  relaciones
  ☑  nueva    FK country_code → cmn_countries.code   country → Countries

▾ Countries (difiere · cmn_countries)
  ☑  difiere  alpha2         alpha2         char(2) null   string(3) required
  ☑  nueva    iso_numeric    isoNumeric     int2           —
  ☐  solo en el esquema  —   oldCode        —              string(10)
```

- En una entidad **nueva**, todo viene tildado. Las columnas de la PK no se pueden destildar.
- En una entidad que **difiere**, vienen tildadas las nuevas y las que difieren. Las de "solo en el esquema" vienen
  sin tildar: quitar es siempre una elección explícita.
- Una **relación** de una FK se ofrece solo si la entidad de destino existe o se agrega en este mismo import.
- El nombre de una propiedad nueva se puede editar.
- El tipo λORM sugerido se puede cambiar antes de aplicar (p. ej. `char(3)` → `string` de largo 3).

### Paso 3: Revisión y aplicar

- El **diff del `lambdaORM.yaml`**, como la vista previa de `pull`:
  - `domain.entities`;
  - `infrastructure.mappings[S.mapping]`: `mapping` y `dbType`;
  - las relaciones;
  - la regla del stage (§6.1).
- **Avisos:**
  - lo que se quita y quién lo usa: vistas, roles, reglas de stages, relaciones de otras entidades (con `references`,
    como Remove);
  - el mapping compartido con otros sources;
  - lo de Mongo, que es inferido.
- **Aplicar** es una sola escritura del archivo con `expected` (409 si cambió entretanto: se vuelve a leer y se
  conserva lo elegido). No toca la base.
- **Atrás** vuelve a un paso anterior sin perder lo elegido.

### 6.1 Reglas

- **Nombres** **[P4]**: con la convención de λORM (`helper.entityName` y `helper.propertyName`, la misma que `pull`),
  editables antes de aplicar.
- **Lo que ya existe** **[P5, decidido]**: se agrega, actualiza o quita solo lo tildado (§6). Quitar es siempre
  explícito y nunca viene tildado por defecto.
- **Enrutar** **[P6, decidido]**: las entidades nuevas no llegan al source hasta que una regla del stage las lleve.
  El paso 3 ofrece un checkbox **"agregar a la regla de <stage>"**, tildado por defecto. Si la condición de S tiene la
  forma `entity.in([...])`, las suma ahí. Si no tiene condición, no hace falta (ya recibe todo lo que llega). Con otra
  forma, el checkbox no aparece y se avisa.
- **Quitar una entidad** **[P17, decidido]**: se quita **del source** (su entrada del mapping y de la regla del
  stage). Si ningún otro source o stage la usa, el paso 3 ofrece quitarla también de `domain.entities`.
- **Propiedades sin columna** **[P18, decidido]**: las que tienen `readExp` (o son de una vista) no se comparan ni
  se marcan.
- **Mongo** **[P14, decidido]**: los tipos son los inferidos y se muestra "inferido de N documentos".
- **Vistas de la base** **[P7, decidido]**: `read` también trae las vistas, que se muestran marcadas y sin PK.

## 7. Las acciones del diagrama

Las cinco corren como hoy: vista previa, confirmación, job y auditoría. Cambia el **alcance**: el source **S** en el
stage elegido **T**.

| Acción | Qué hace sobre S | Vista previa | Permiso | Qué falta |
| --- | --- | --- | --- | --- |
| **Fetch** (Comparar) | compara solo cuando se aprieta Comparar; marca las diferencias en el diagrama (§5.1) | es solo lectura | `infrastructure.read` | acotar a S (§8.2) |
| **Push** | resuelve hacia la base (§5.2): crea o altera en la base de S lo que el esquema tiene; todo S, una entidad o la selección | las sentencias de S por entidad, y las destructivas aparte | `ddl` (+ `destructive`) | ejecutar solo S y solo algunas entidades: `QueryOptions.sources` / `entities` en core **[P8]** |
| **Pull** | resuelve hacia el esquema (§5.2): el stepper de §6 con las diferencias tildadas | el paso 3 del stepper (el diff del YAML) | `config.write` | `stage.pull({ sources, entities, dryRun })` de core (S1, S7) **[P9, P19]** |
| **Drop** | elimina de la base de S los objetos de sus entidades | las sentencias, y escribir el nombre del source | `ddl` | ejecutar solo S. Sale del estado guardado, no de la base **[P8]** |
| **Incorporate** | λORM: un JSON → entidades nuevas → push → import **[P10]** | el diff del YAML (+ las sentencias) | `ddl` + `config.write` + `stage.import` | que las entidades nuevas vayan a S (regla, §6.1) |

### 7.1 Cada comando en su nivel

La vista de un source, la de un stage y la de un esquema tienen una tab **Acciones** (`ActionList`): el botón de
cada acción (su ícono y su nombre) a la derecha de su título y su explicación, y debajo de ella lo que pide (vista previa, archivo) o contesta. La que el rol no
permite se ve, apagada y con el motivo.

| Nivel | Acciones |
| --- | --- |
| **Source** (`SourceView`) | el wizard (§11), Comparar (fetch), push, pull, drop, introspect, incorporate |
| **Stage** (`CommandsPanel` con `stageName`) | fetch, push, pull, drop, export, import, seed, migrations (y migrate): sobre todos sus sources |
| **Esquema** (`CommandsPanel`) | test, build, version; el rol y el stage de la sesión se eligen arriba de las tabs |

export, import, migrations y seed no bajan al source: la gateway no los acota (`SCOPED` en `commands.rs`), porque el
historial y los datos son del stage. Si la regla del stage no lleva la entidad nueva al source, introspect e
incorporate fallan y lo dicen: hay que cambiar antes su condición.

## 8. Lo que falta en la gateway y en λORM

### 8.1 Leer la estructura de un source

```
GET /admin/workspaces/:schema/sources/:source/structure?stage=<T>
→ { source, dialect, mapping, dbSchema, readAt,
    tables: [{ name, kind: 'table'|'view'|'collection', entity?, columns: [{ name, dbType, type, length?, nullable,
      autoIncrement?, primaryKey?, unique?, property? }], indexes, foreignKeys: [{ columns, table, refColumns }] }] }
```

- Corre en el worker del esquema, o en uno temporal si el esquema no arranca, como `pull`.
- **Resuelto en core (S1, S2):** `stage.read({ stage, sources: [S] })` da `dbType` y `length`; lo que sigue era el
  plan con λORM 5.0.
- **Acotar a S sin cambiar core:** se corre `read` sobre una **copia** del ORM con un stage sintético
  `{ name: '@source:S', sources: [{ name: S }] }`. Es como `pullSchema`, que ya trabaja sobre una copia.
- **El tipo nativo sin cambiar core:** antes de serializar, se copia `columnDbType` y `columnLength` a `dbType` y
  `length`.
- Permiso: `infrastructure.read` (ver la estructura de la base) **[P11, decidido]**.

### 8.2 Los comandos por source

- **Resuelto (core S1):** `preview` y `run` de `fetch | push | drop | pull | introspect | incorporate` aceptan `source`
  y `entities`, que la gateway pasa como `QueryOptions.sources`/`entities`; el camino **a)** de abajo. Lo que sigue
  era el análisis con λORM 5.0.
- `preview` y `run` de `fetch | push | pull | drop` aceptan `source`.
- Las **lecturas** (fetch, la vista previa de push y drop, y pull, que solo escribe el YAML) usan el stage sintético.
- La **ejecución** de push y drop no puede usar el stage sintético: el estado y las migraciones se guardan por stage
  (`orm_state/<stage>-model.json`), y un stage `@source:S` dejaría un historial aparte e incoherente **[P8]**. Hay
  dos caminos:
  - **a)** core suma `QueryOptions.sources?: string[]` (y `entities?: string[]`). Push y drop ejecutan solo eso y
    actualizan el estado del stage solo en esa parte. Va primero a core, que se publica, y después se sube la versión
    aquí.
  - **b)** el diagrama corre push y drop **sobre todo el stage** y la vista previa resalta lo de S. Lo de otros
    sources se muestra aparte y hay que confirmarlo.

### 8.3 En el IDE

- `SourceView` y su lugar en `Workspace` y en `Explorer`: un source abre la vista, no el formulario.
- `DomainDiagram`: las props `labels` y `fieldNotes` para el tipo nativo, y el resaltado de diferencias.
- `SourceStructurePicker`: el árbol de §6.
- `adminApi.sourceStructure(schema, source, stage)` y `source` en `previewCommand` y `runCommand`.
- i18n en (es, en…). Los nombres de λORM (source, stage, mapping, push, pull…) no se traducen.

## 9. Preguntas abiertas

| # | Pregunta | Propuesta |
| --- | --- | --- |
| P1 | Las entidades de un source dependen del stage. ¿Selector de stage en el diagrama, o siempre el del contexto o el primero? | **Decidido:** selector, con el del contexto por defecto. |
| P2 | ¿"Traer de la base" vive dentro de Edit, o es su propio botón (p. ej. **Importar tablas**) y Edit sigue siendo dialect/mapping/connection? | **Decidido:** Su propio botón en la tab Diagrama. Edit queda como hoy. |
| P3 | ¿Las relaciones hacia entidades de otro source se muestran (atenuadas) u ocultas? | **Decidido:** ocultas. |
| P4 | ¿Cómo se nombran las entidades y propiedades nuevas: convención de λORM (`cmn_regions` → `CmnRegions`, `country_code` → `countryCode`), con un prefijo a quitar (`cmn_`), o a mano? | **Decidido:** Convención de λORM, con prefijo opcional a quitar y todo editable. |
| P5 | ¿Importar tablas solo agrega, o también quita? | **Decidido:** agrega, actualiza y quita, siempre lo tildado, en un stepper de entidades → propiedades → revisión (§6). |
| P6 | ¿Las entidades nuevas se agregan a la regla del stage para que lleguen a S? | **Decidido:** se pregunta en la revisión (checkbox tildado por defecto). |
| P7 | ¿Las vistas de la base se pueden incorporar (como entidades de solo lectura)? | **Decidido:** sí, marcadas. |
| P8 | Push y Drop **ejecutados** solo sobre S: ¿cambio en core (`QueryOptions.sources`, se publica antes) o sobre todo el stage con lo de S resaltado? | **Decidido:** Cambio en core: es lo que se espera de un botón en el diagrama de un source. |
| P9 | ¿Pull es "traer todo lo de la base de S" (con borrado de lo que falta), e Importar tablas "traer algunas"? | **Decidido:** Pull es el stepper (§6), con las diferencias tildadas; quitar siempre es explícito. |
| P10 | ¿Incorporate es el de λORM (un JSON → entidades → push → import), o algo distinto ("incorporar al esquema las tablas elegidas")? | **Decidido:** El de λORM, con el destino S. Lo de las tablas elegidas es **Importar tablas** (§6). |
| P11 | ¿Qué permiso para leer la estructura de la base? | **Decidido:** `infrastructure.read`. |
| P12 | ¿Hace falta mostrar precision/scale, defaults y checks? Requiere un cambio en core. | **Decidido:** ahora no. |
| P13 | ¿Leer un schema de la base distinto del de la conexión? | **Decidido:** no. Un source, un schema: el schema es parte de la conexión. El stepper muestra cuál leyó. |
| P14 | En Mongo, ¿alcanza con muestrear 1000 documentos, o se pide el tamaño de la muestra? | **Decidido:** alcanza. |
| P17 | Quitar una entidad que está "solo en el esquema": ¿se quita **del source** (su entrada del mapping y de la regla del stage; la entidad queda en el dominio, por si otro source la usa) o **del esquema** (también de `domain.entities`)? | **Decidido:** del source; si nadie más la usa, se ofrece quitarla también del dominio. |
| P18 | Una propiedad "solo en el esquema" puede ser calculada o de solo lectura (`readExp`, sin columna). ¿Se excluye del estado "solo en el esquema"? | **Decidido:** se excluyen. |
| P19 | Pull desde el diagrama y **Importar tablas** son el mismo stepper (de la base al esquema). Pull lo abre con las diferencias tildadas, e Importar tablas con nada tildado y mostrando también lo que está igual. ¿Se mantienen los dos botones, o queda solo Pull? | **Decidido:** solo Pull. |
| P20 | ¿Se compara la base **al abrir** el diagrama (una lectura de la base por apertura, cacheada) o **solo al pedirlo** (⟳)? | **Decidido:** con un botón **Comparar**. Sin él, el diagrama muestra solo lo que dicen el source y su mapping. |
| P15 | ¿Fetch también en el árbol de Importar tablas (marcar columnas que difieren), o solo en el diagrama? | **Decidido:** el stepper muestra los estados por sí mismo: es la misma comparación. |
| P21 | Tablas de otro schema de la base: ¿dónde se guarda el schema? | **Decidido:** en la conexión del source. Un source no mezcla schemas: otro schema es otro source. |
| P16 | ¿El IDE de escritorio y el MCP (`admin_source_structure`) se suman ahora o después? | **Decidido:** el escritorio viene solo; el MCP, después. |

## 10. El formulario de conexión y Test

Crear o editar un source ofrece un formulario por dialecto, como el de DBeaver, que escribe la `connection` que λORM
espera, con un botón **Test**.

- **Modos:** *formulario* (los campos del dialecto), *variable* (`${NOMBRE}`, el valor en el `.env` del schema) y
  *JSON* (el valor tal cual). Lo que el formulario no conoce queda en **parámetros extra** (JSON) y no se pierde.
- **Campos** (los que leen los adapters de λORM en Rust): PostgreSQL `host`, `port` (5432), `database`, `user`,
  `password`, `max`, `connectionTimeoutMillis`, `options`; MySQL y MariaDB `host`, `port` (3306), `database`, `user`,
  `password`, `connectionLimit`; SqlServer `server`, `options.port` (1433), `options.database`,
  `authentication.options.userName` y `password`, `options.encrypt`, `options.trustServerCertificate`,
  `options.connectTimeout`, `max`; Oracle `connectString` armado con host, port (1521) y servicio, `user`, `password`,
  `poolMax`; MongoDB la `url` armada (host, port 27017, usuario, contraseña, `authSource`, `tls`, `replicaSet`,
  `mongodb+srv`, otros parámetros) y `database`; SQLjs `file`; Http `url`, `headers`, `timeout`; Grpc `url`, `proto`,
  `service`, `tls`, `timeout`, `includeDirs`. SSL de PostgreSQL y MySQL: los adapters de Rust no lo leen todavía.
- **Secretos:** una contraseña escrita en el formulario va al `lambdaORM.yaml`; el formulario lo advierte y ofrece
  **guardar la conexión en una variable**: escribe el JSON en el `.env` (`PUT …/variables`, `infrastructure.write`) y
  deja `connection: ${NOMBRE}`. Un campo puede ser también una variable (`password: ${PG_PASSWORD}`).
- **Una variable por campo:** el botón `${ }` de un campo (texto, número o contraseña) lo toma de una variable
  (`ORM_<SOURCE>_<CAMPO>`, se puede cambiar), dice si está en el `.env` y deja guardar ahí su valor; volver a apretarlo
  recupera lo escrito. No lo tienen los checkbox, las listas, el JSON (adentro sí acepta `${NOMBRE}`) ni el `timeout` de
  Http y Grpc (su adapter solo lee un número). En MongoDB el usuario y la contraseña van dentro de la url: su valor se
  guarda codificado.
- **Test:** con el source guardado y sin editar, prueba el del schema; con lo que se está editando, la conexión sin
  guardar.

```
POST /admin/workspaces/:schema/sources/check   { stage?, sources?, timeout? }
→ { checks: [{ source, ok, ms, error? }] }                           infrastructure.read
POST /admin/workspaces/:schema/sources/test    { dialect, connection, name?, timeout? }
→ { ok, ms, dialect, error?, note? }                                 infrastructure.write
```

- `check` es `check_connections` de λORM con los pools del schema: toma una conexión de cada source (todos los que
  tienen conexión, los de un stage, o los dados).
- `test` abre una vez una conexión que no está guardada y la cierra: las variables se resuelven como λORM resuelve
  las del schema (el entorno de la gateway) y, si no están, del `.env` del schema tal como está ahora (el
  schema también lo toma al recargarse, sin reiniciar la gateway). Después de tomar la conexión le pregunta algo al servidor: `SELECT 1` (Oracle
  `FROM DUAL`), `ping` de MongoDB (su cliente no conecta hasta usarse), una conexión TCP al host de una API (Http,
  Grpc). Un archivo de SQLite que no existe no se crea (la nota lo dice). Un error de la conexión (una variable que
  no está, un texto que no es JSON) es su respuesta (`ok: false`), sin repetir el valor.
- Seguridad: `test` hace que la gateway abra una conexión adonde se le dice, por eso pide `infrastructure.write` (el
  permiso de cambiar los sources) y tiene timeout (10 s por defecto, 60 s como máximo). En el MCP de management es
  `admin_connection_test`, solo con `mcp.adminWrites`; `check` es `admin_sources_check`.

## 11. El wizard: un source nuevo, y entidades desde una base

Está donde se conecta a las bases, en los **sources** de un schema (`infrastructure` → `out` → `sources`): el **+** de la
carpeta agrega un source; en la tab **Acciones** de un source, más entidades de su base. Se abre en un tab principal.
El **+** pregunta primero el **origen**:

- **Conocido** (un producto del catálogo de λORM, [LAMBDAORM_SCHEMAS.md](LAMBDAORM_SCHEMAS.md)): el producto, en tarjetas
  o en lista, con su logo (o el ícono de su categoría), sus bases, sus versiones, su licencia, su sitio y su repositorio, y una
  búsqueda en su nombre, su categoría y su descripción → **versión y base** (las que tiene) →
  **entidades y propiedades**, en un solo paso → **proyecto** (§11.1) → **conexión** → **revisión**. La conexión puede
  quedar para después: el source queda **desconectado** (sin `connection`), marcado así en el árbol y en su vista, sin
  comandos sobre su base hasta que se la complete en **Conexión**.
- **Desconocido**: **conexión** → **entidades** → **propiedades** → **revisión**, leyendo la base.
  Con el dialecto **Http**, de una API REST: sus entidades salen de su documento OpenAPI o Swagger (§11.2).
- Un link abre el formulario de siempre, para una API sin ese documento (Http, Grpc) o un source vacío.

La revisión es el diff del `lambdaORM.yaml`. Nada se escribe hasta ese paso, y la base solo se lee. Un schema nuevo se crea vacío (**Schemas** → nuevo) y se llena
desde sus sources. El tab no se guarda con el workspace: cerrarlo descarta lo elegido.

- **Solo agrega.** Lo que el schema ya tiene se muestra marcado y no se toca; quitar o actualizar es del Pull (§6).
- **Contraseñas:** la contraseña va a una variable del `.env` (`ORM_<SOURCE>_PASSWORD`), nunca al `lambdaORM.yaml`; si
  el formulario no puede separarla (está en una url o en un header), va la conexión entera (`ORM_<SOURCE>_CNX`).
- **Clave primaria:** en una entidad nueva no se puede destildar.
- **Relaciones:** una FK a una tabla que no se eligió ni está en el schema se deja afuera; el wizard ofrece agregarla.
- **La regla del stage:** un source solo en su stage recibe todo; con otros, `entity.in([...])` con sus entidades,
  antes del que recibe el resto. Si su condición tiene otra forma, se avisa.
- **Prefijo:** un source nuevo puede tener uno para todas sus entidades (vacío por defecto; un producto conocido sugiere
  el suyo, `prefix`, con un botón): va en sus nombres, en las
  relaciones entre ellas y en las consultas del proyecto; las tablas no cambian. Al schema llega ya escrito en cada
  nombre: no queda guardado como un dato del source.
- **Nombres repetidos:** una tabla nueva que se llamaría como una entidad de otro source es un error: el wizard lo avisa
  al elegirla, y hay que poner un prefijo u otro nombre.

```
POST /admin/schema-wizard/structure  { schema?, source: { name, dialect?, connection? }, variables? }
→ { source, dialect, dbSchema?, entities, … }                 schema nuevo: schema.admin; existente: infrastructure.write
POST /admin/schema-wizard/preview    { …, path?, name?, description?, stage?, entities, columns?, names?, tablePrefix?,
                                       entityPrefix? }
→ { text, version?, diff, entities, warnings, … }             schema nuevo: schema.admin; existente: config.write
                                                              (con una conexión nueva, también infrastructure.write)
GET  /admin/known-schemas                                     { schemas: [{ name, version, category, description, dialects }] }
GET  /admin/known-schemas/{name}?version=                     { …, dialects: [{ dialect, entities }], mock?: { entities } }
POST /admin/workspaces/{schema}/known-mock  { known: { name, version? } }   → { connection, created }   infrastructure.write
POST /admin/schema-wizard/project    el body de preview       → { name, description?, content }   no escribe nada
```

Con `known: { name, version?, dialect? }` en el body, la estructura sale del schema conocido y no de una base; `source`
va sin `connection` si queda desconectado.

Con `known.dialect: "Mock"` son sus **datos de ejemplo** (feature `mock` de `lambdaorm-schemas`): las mismas entidades en una
SQLite, `data/mock/<producto>-<versión>.sqlite` del workspace. `preview` ya escribe esa conexión en el source; el archivo lo
crea `known-mock`, que el wizard llama antes de escribir el schema. Si el archivo está, no se toca.

Con `openapi: { url }`, o `{ text }` de un archivo, sale del documento de una API (§11.2); la respuesta agrega `title`,
`version`, `url` (dónde está la API, si el documento lo dice) y `warnings`.

### 11.1 El proyecto de un schema conocido

Cada schema conocido trae un proyecto con consultas de ejemplo. `schema-wizard/project` arma en memoria el schema como
quedaría y **planifica todas sus consultas** en el stage y el dialecto elegidos: la que usa una entidad, una propiedad o
una relación que no se eligió vuelve con `ok: false` y el motivo, y en el wizard no se puede elegir. Las entidades
renombradas o con prefijo se cambian también en las consultas; una **propiedad** renombrada, no: la consulta que la usa
queda deshabilitada.

Las elegidas se escriben al aplicar, después del `lambdaORM.yaml`, en `projects/<nombre>.yaml` (`POST …/projects` con
`content`). Si eso falla, el source ya está escrito y **Aplicar** reintenta solo el proyecto. El nombre del proyecto se
numera si ya existe; una consulta que el schema ya tiene (el mismo producto agregado dos veces) queda deshabilitada.
Hace falta `application.write`; sin él, el paso no aparece.

### 11.2 Una API REST, desde su OpenAPI

El documento (OpenAPI 3.x o Swagger 2.0, JSON o YAML, hasta 10 MB) se lee de su URL o de un archivo; a la API no se la
llama. Los headers de la conexión van con la URL solo si es del mismo servidor.

- **Entidades:** cada `GET` que responde una lista, o una página con la lista adentro (`items`), y cada `GET` de un objeto
  por su clave, que va con su lista. Un `GET` de un objeto sin clave es una entidad de una fila.
- **Propiedades:** los campos de la respuesta (los objetos y listas de adentro, `json`) y los **parámetros** de la
  lista: el que es un campo va en `http.filters`; los demás, en `http.params`.
- **Clave primaria:** el campo que usa la ruta de uno (`/users/{username}`), o `id`.
- **Relaciones:** por el nombre (`customerId` → `Customers`), con `weak: true`: el documento no las dice. Conviene
  revisarlas.
- **Lo que la API no tiene** queda en `none` (`get`, `list`, `insert`, `update`, `delete`): usarlo es un error claro.
  También las escrituras de una ruta con otro parámetro antes de la clave (`/customers/{id}/orders/{orderId}`).
- **Avisa** de las listas paginadas (una consulta recibe una página: un `count` es de esa página) y de las rutas cuyos
  campos el documento no dice.

Los productos conocidos que se leen por su API, y no por su base, llevan el sufijo `_api` (`tempo_api`, `loki_api`,
`victoriametrics_api`): sus entidades y sus consultas son otras. Un producto puede tener los dos.

`http.params`, `none` y los campos de adentro necesitan λORM ≥ 0.1.22.

`source` sin `connection` es uno del schema. Lo que la vista previa devuelve se escribe con lo que ya había: `PUT
…/variables` y `PUT …/schema` con su `version`. La API sirve también para un schema nuevo (`path` en vez de `schema`),
que se crea con `POST /admin/workspaces` (`text` y `variables`); el IDE no lo usa.
`lab/rnacentral` es el lab para probarlo.
