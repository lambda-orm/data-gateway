# Plan: entidades abstractas de valor en el modelo de Ilusor

Las abstractas de los grupos de campos que se repiten en el modelo de Ilusor (`lab/ilusor/workspace/ilusor/
lambdaORM.yaml`): **Coordinates, Address, PersonName, Contact, Amount, Period, File** (las pedidas) y las que aparecieron
revisando el modelo, con sus **abstractas de mapping**. Sobre `@lambdaorm/base` 4.5.0 / `@lambdaorm/lib` 5.4.0.

**Estado al 2026-12-03:** hecho en el modelo del lab (§3–§5) y en la base local de Ilusor (§6: las columnas nuevas,
aplicadas). Pendiente: llevarlo al modelo versionado de Ilusor y a sus servicios (§7), y lo que falta en λORM (§8).

**2026-12-09:** P1, P4, P5 y P6 de §8 están hechos en λORM (`@lambdaorm/base` 6.2.0, `@lambdaorm/lib` 7.1.2,
`@lambdaorm/cli` 5.0.4; core #300) y aplicados en el modelo del lab (§4), con su test en
`lab/ilusor/tests-lab/tests/extends.spec.ts`. Quedan P2 y P3, y P7 (encontrado al verificar P6).

## 1. Qué permite λORM

L45–L53 están publicados (`base` 4.5.0, CHANGELOG `50d8410`):

- `extends` es una lista (L48): una entidad extiende varias abstractas, en orden; lo heredado va primero (L51).
- Una hija que redeclara parte de una propiedad o relación heredada conserva el resto (L45); sin `primaryKey` toma la
  de su base (L46); hereda `constraints` (y `indexes`, que acá no se usan: su nombre es por tabla).
- `domain.abstracts` (L52): no llegan a las entidades completadas.
- La entidad de un mapping toma las columnas de las abstractas de mapping de lo que extiende, sin decir `extends` (L50).

Desde `base` 6.2.0 / `lib` 7.1.2 (§8):

- Un mapping con `extends` hereda las abstractas del mapping base (P1): las de Postgres están una vez, en el mapping
  `postgres` (sin source), y los siete mappings de Postgres lo extienden.
- La herencia del mapping sigue toda la cadena del dominio (P4): `Catalog` y `LocatedCatalog` ya no necesitan una
  entidad vacía en `iotCatalog` / `iotLocation`.
- Una abstracta de mapping es de su mapping (P5): si el mapping de la entidad no la tiene, no la toma de otro. Los
  mappings de FerretDB ya no declaran `Audited`, `Located` ni `Schedule`: sus campos quedan con el nombre de la
  propiedad.
- `push` de un modelo con `constraints` en sus entidades anda (P6).

Y lo que sigue faltando: las abstractas son **planas**, no hay objetos de valor embebidos (P2).

## 2. Las decisiones

| Qué | Decisión |
| --- | --- |
| Nombres | Planos. **Cortos** cuando es de la entidad misma, porque van en cada JSON: Address (`street`, `streetNumber`, `unit`, `postalCode`, `city`, `state`, `countryCode`, relación `country`), Coordinates (`lat`, `lng`, `alt`), `email`, `firstName`, `fileName`. Con **el prefijo de su uso** cuando el nombre solo no dice qué es o es un segundo valor del mismo tipo: `scheduledStartDate`, `proposedPositionLat` (la posición propuesta de Locations) |
| Columnas | **Las que existían conservan su nombre**: el mapping dice la columna de cada propiedad (`street` → `address_street`, `streetNumber` → `address_number`, `lat` → `position_latitude`, `site` → `website`, `fileName` → `name` en Files, y en FerretDB `scheduledStartDate` → `scheduledStart`). Sin renombres en la base ni en los documentos; las nuevas, con el nombre de la propiedad en snake_case (`linked_in`, `first_name`) |
| Renombres | Las propiedades existentes toman el nombre de su abstracta (§5.1); sus columnas, no |
| `country` de Address | No se guarda: `country` es la relación a Countries (`country.name`) |
| `countryCode` | **alpha-3** (`ESP`), como Countries.code; el ejemplo del pedido trae alpha-2 |
| `currency` de Amount | `currencyCode`: `currency` es la relación a Currencies |
| `url` de File | No se guarda: la URL es firmada y vence, se calcula al leer. El `id` es la clave de cada entidad |
| PersonName | Columnas nuevas en Identities y Customers; `name` queda (el nombre a mostrar). Sin migrar `name` a las partes |
| `site`, `linkedIn` | Columnas nuevas en Companies (`website` → `site`), CompanyBranches, Customers, Identities; `linkedIn` cifrado |
| Largos | `Named` y `File` no fijan el largo de sus textos: cada entidad dice el suyo (`text`, 255, 1024…) |
| Composición | Cada abstracta es **una cosa** (la auditoría, la ubicación, un nombre, una dirección…) y la entidad dice cuáles es: `extends: [Audited, Located, LocatedCatalog, Surface]`. Una abstracta extiende otra solo cuando es una especie de ella (`Catalog` y `LocatedCatalog` de `Named`, `Contact` de `Reachable`, `Dimensions` de `Surface`), nunca para juntar dos cosas. Las intermedias que existían por tener una sola base (`Located` extends `Audited`, `Catalog` / `LocatedCatalog` con la auditoría y la ubicación adentro) se deshicieron |

## 3. Las abstractas del dominio (`domain.abstracts`)

| Abstracta | Extiende | Propiedades | Entidades |
| --- | --- | --- | --- |
| `Audited` | — | createdAt, createdBy, updatedAt, updatedBy | 148: cada una lo dice (también las de Catalog, Located, LocatedCatalog) |
| `Named` | — | name (requerido), nameNormalized | Companies, Customers, Locations, Countries, Languages, FloorPlans, IntegrationCategories, ParameterCategories, Catalog, LocatedCatalog |
| `Catalog` | Named | code, name y nameNormalized de 255; `primaryKey: [code]` | 23 de iot_catalog, como `[Audited, Catalog]` |
| `Located` | — | locationId, relación `location` (weak) | 50 auditadas (`[Audited, Located]`, 7 de ellas con `LocatedCatalog`) y 25 sin auditoría (L48): las 23 de iot_location que la tienen como primer campo de su clave (bindings, vértices, contextos, `DeviceLinks`…) e InstallationReports / Processes (FerretDB, con `locationId` no requerido) |
| `LocatedCatalog` | Named | code, name y nameNormalized de texto; `primaryKey: [locationId, code]` (locationId de `Located`) | Areas, Integrations, Parameters, ScheduledTaskCategories, ScheduledTasks, Subjects, Zones, como `[Audited, Located, LocatedCatalog]` |
| `PersonName` | — | title, firstName, middleName, lastName, secondLastName | Identities, Customers |
| `Reachable` | — | email, phone (cifrados) + sus constraints | ContactMessages |
| `Contact` | Reachable | site, linkedIn (cifrado) + sus constraints | Companies, CompanyBranches, Customers, Identities |
| `PhoneVerified` | — | phoneVerifiedAt | Companies, Customers, Identities |
| `Address` | — | street, streetNumber, unit, postalCode (cifrados), city, state, countryCode; relación `country` (columnas `address_*`) | CompanyBranches, Invitations, Locations |
| `Coordinates` | — | lat, lng, alt (cifrados) + rangos (columnas `position_*`) | CompanyBranches, Locations |
| `Amount` | — | amount, currencyCode; relación `currency` | DeviceModelPrices, CompanyPrices |
| `Period` | — | startDate, endDate, timezone | Processes (`[Located, Period]`) |
| `Schedule` | — | scheduledStartDate, scheduledEndDate, scheduledTimezone | Installations, InstallationReports (`[Located, Schedule, Snapshot]`) |
| `File` | — | fileName, mimeType, sizeBytes, objectKey | Files, CompanyDocuments, InstallationFiles |
| `Uploaded` | — | uploadedAt, uploadedByIdentityId; relación `uploadedByIdentity` | CompanyDocuments, InstallationFiles |
| `Trashable` | — | trashedByType, trashedById, trashReason, trashedAt, removeAfter | Files |
| `Snapshot` | — | companySnapshot, customerSnapshot, locationSnapshot (cifrados) | Quotes, InstallationReports |
| `Surface` | — | widthM, lengthM | AreaTypes, Areas |
| `Dimensions` | Surface | heightM | AreaObjects, FloorPlanNodes |
| `RateThreshold` | — | periodValue, periodUnit, position + constraints | las 5 *RateThresholds* |
| `ThresholdBand` | — | position, color + constraint | las 6 *ThresholdBands* |

Las hijas redeclaran solo lo que difiere: el `target` de las relaciones heredadas (`location`, `country`,
`currency`, `uploadedByIdentity`), un largo o un tipo distinto, `required`. Los rodeos de L45 / L46 (los `weak: true` y
los `primaryKey` repetidos) se fueron.

## 4. Las abstractas de mapping

Una vez, en el mapping `postgres` (sin source; P1): `Audited`, `Named`, `Amount`, `Surface`, `RateThreshold`,
`PersonName` (`first_name`…), `Contact` (`linked_in`), `PhoneVerified`, `Address`, `Coordinates`, `File`, `Uploaded`,
`Located`, `Schedule`, `Trashable`, `Dimensions`. `common`, `iotCatalog`, `crm`, `iam`, `sales`, `perception` e
`iotLocation` dicen `extends: postgres`. `Catalog` y `LocatedCatalog` no tienen columnas propias y no están en ningún
mapping (P4). En FerretDB solo `Snapshot` (`company`, `customer`, `location`: renombra campos); `Audited`, `Located` y
`Schedule` toman el nombre de la propiedad sin declararlas (P5). Las columnas de auditoría ya no se repiten en cada
entidad: el modelo pasó de 8356 a 7725 líneas, y a 7613 con P1, P4 y P5.

Verificado (2026-12-09): los mappings del schema completado (`orm.schema.complete`), sin el `postgres`, son los mismos
antes y después de P1, P4 y P5: mismas entidades, propiedades y columnas. Solo cambia el orden de las propiedades en
`Quotes`, `InstallationReports` y `Processes` (FerretDB): las de `Audited`, `Located` y `Schedule` ya no van primero,
porque ahora salen del dominio y no de una copia en el mapping. En MongoDB ese orden no da DDL.

## 5. Lo que cambió en el modelo

### 5.1 Renombres (la propiedad; la columna queda)

| Entidad | Antes | Ahora | Columna (o campo) |
| --- | --- | --- | --- |
| CompanyBranches, Invitations, Locations | addressStreet, addressNumber, addressUnit, addressPostalCode, addressCity, addressProvince, addressCountryCode; relación addressCountry | street, streetNumber, unit, postalCode, city, state, countryCode; relación country (y en Countries, sus inversas `to: countryCode`, `target: country`) | `address_street`, `address_number`, `address_unit`, `address_postal_code`, `address_city`, `address_province`, `address_country_code` |
| CompanyBranches, Locations | positionLatitude / Longitude / Altitude | lat / lng / alt | `position_latitude`… |
| Locations | proposedPositionLatitude / Longitude / Altitude | proposedPositionLat / Lng / Alt | `proposed_position_latitude`… |
| Companies | website | site | `website` |
| Files | name, contentType | fileName, mimeType | `name`, `content_type` |
| CompanyDocuments, InstallationFiles | contentType, size | mimeType, sizeBytes | `content_type`, `size` |
| Installations | scheduledStart, scheduledEnd | scheduledStartDate, scheduledEndDate | `scheduled_start`, `scheduled_end` |
| InstallationReports (FerretDB) | scheduledStart, scheduledEnd | scheduledStartDate, scheduledEndDate | `scheduledStart`, `scheduledEnd` |

También en la vista `crm` (`website` → `site`) y en la consulta `companiesByLikeName`.

### 5.2 Nuevas

| Entidad | Propiedades |
| --- | --- |
| Identities, Customers | title, firstName, middleName, lastName, secondLastName, site, linkedIn |
| Companies | linkedIn |
| CompanyBranches | site, linkedIn |
| CompanyPrices | currencyCode, relación `currency` |
| InstallationFiles | fileName |
| Installations, InstallationReports | scheduledTimezone |
| Processes | timezone |

Y las constraints que traen sus abstractas (`site`, `linkedIn`, `currencyCode`).

### 5.3 Cómo se verificó

- El schema completado (`orm.schema.complete`) antes (git `HEAD`) y después, comparado entidad por entidad
  (propiedades, relaciones, constraints, claves, índices) y en cada mapping (columna y `dbType`), con los renombres
  aplicados: **iguales salvo exactamente lo de §5.2**; ninguna columna existente cambia de nombre.
- La gateway del lab (`npm start`) recargó el schema: `schema "ilusor" ready`.
- `npm run model` con `ILUSOR_MODEL` en este modelo: el mismo resultado antes y después (falla uno, L34, por relaciones
  de perception que no aparean `locationId`, ajeno a esto).
- Por REST (la gateway del lab, vista `default`), con los nombres nuevos: Locations, CompanyBranches (con `country`),
  Companies, Customers, Identities, CompanyDocuments, InstallationFiles, Installations, InstallationReports,
  CompanyPrices, Invitations, Files, Areas, ZoneVertices, Processes, DeviceModelPrices (con `currency`): leen, con lo
  cifrado descifrado.

## 6. La base

`push` de λORM (stage `ddl`) sobre la base local de Ilusor (2026-12-03), en seco primero:

- Da las 20 `ADD COLUMN` de §5.2 (crm, iam, sales; dueño `customers`) **y 490 sentencias más** (`SET NOT NULL`, y
  `SET DATA TYPE VARCHAR(128)` de `created_by` / `updated_by` en sales) que ya daba con el modelo de antes: diferencias
  previas entre el modelo y esa base (la auditoría de iot_catalog, iam, sales es nullable en la base, requerida en el
  modelo). No son de esto y no se aplicaron (§7).
- `push` fallaba en este modelo con λORM 5.4 (`key not found in constraints`, P6): para la prueba se sacaron los
  constraints de los mappings en memoria (no hacen DDL). Con `lib` 7.1.2 ya no hace falta: dos `push` (stage `ddl`)
  seguidos del modelo en un Postgres 17 y un MongoDB 7 vacíos (2026-12-09) dan 789 sentencias el primero y, el segundo,
  solo las 3 de P7.
- Se aplicaron solo las 20 `ADD COLUMN`: `lab/ilusor/sql/39_entities_abstracts.sql` (README del lab). Después,
  `push` en seco da solo las 490 de antes.

FerretDB no necesita nada: los campos nuevos (`scheduledTimezone`, `timezone`) aparecen cuando se escriben.

## 7. Pendiente

1. Las 490 diferencias previas entre el modelo y la base (§6): decidir si la base pasa a `NOT NULL` (con los nulos que
   tenga antes) o el modelo deja de decir `required` en esas columnas.
2. Los servicios de Ilusor que leen el modelo por la gateway con los nombres de antes (`address*`, `position*`,
   `website`, `contentType`, `size`, `scheduledStart`…) pasan a los nuevos (incluida la UI que arma los objetos); los
   que leen la base directo no cambian (las columnas son las mismas).
3. Llenar PersonName (nadie lo escribe todavía) y decidir si `name` se calcula de las partes.
4. Llevar el modelo al versionado de Ilusor ([ILUSOR_PENDINGS.md](ILUSOR_PENDINGS.md) I1) y `39_entities_abstracts.sql`
   a `services/customers/sql/<schema>/`.

## 8. Lo que falta en λORM (para core)

| # | Qué | Para |
| --- | --- | --- |
| P1 | **Hecho** (`base` 6.2.0 y antes, desde IM4; test en core). Que un mapping con `extends` herede las abstractas del mapping base | Escribir `Audited`, `Located`… una vez para todos los mappings Postgres, en lugar de una copia por mapping |
| P2 | **Pendiente.** Objetos de valor embebidos: una propiedad cuyo tipo es una abstracta (`{name: address, type: Address}`), plana en SQL (`address_street`) y subdocumento en Mongo; en las consultas `address.street` | La forma anidada del pedido; la misma abstracta dos veces (`position` / `proposedPosition`); los pares `xxxAt` / `xxxByIdentityId` (Installations, Locations, Invitations…), el actor tipado de Files (`createdByType` / `Id` / `Name`), `picture*` / `logo*`, las dimensiones con prefijo (DeviceModels, DeviceTypes) |
| P3 | **Pendiente.** Cifrado declarativo (`encrypted: true`) en lugar de repetir `writeValue` / `readValue` con `encrypt` / `decrypt` | 64 propiedades |
| P4 | **Hecho** (`base` 6.2.0). La herencia del mapping, por toda la cadena del dominio aunque una abstracta intermedia no tenga entidad en el mapping | Quitar `Catalog` / `LocatedCatalog` vacías de los mappings |
| P5 | **Hecho** (ya andaba; test en core con `base` 6.2.0). Una abstracta de mapping es de su mapping: no tomarla de otro | Quitar `Audited` / `Located` / `Schedule` de los mappings de FerretDB |
| P6 | **Hecho** (`lib` 7.1.2: la comparación con el estado ignora los constraints). `push` (`DDLBuilderService.sync` → h3lp `delta`) toma una clave (`id`, `code`, `name`, `key`) de cada arreglo de objetos, y los `constraints` (`message`, `condition`) no la tienen: `key not found in constraints` en todo modelo con constraints en sus entidades. Que el delta ignore los constraints (no hacen DDL) o los compare por `message` | `push` en el modelo de Ilusor sin el rodeo |

| P7 | **Pendiente**, encontrado al verificar P6 (2026-12-09). Una propiedad `type: integer, autoIncrement: true` con `dbType: bigint` en el mapping (`ConfigurationChanges`, `EdgeHubConfigurations`, `Notifications` de `iotLocation`): la tabla se crea con `bigint` y su secuencia, pero cada `push` vuelve a dar `ALTER COLUMN id SET DATA TYPE bigint`. Pasa igual sin P1/P4/P5 | Que un segundo `push` sin cambios no genere sentencias |

P1, P4, P5 y P6 tienen su test en `lab/ilusor/tests-lab/tests/extends.spec.ts`, como L45–L53 (en core:
`packages/base/tests/unit/extends.test.ts` y `packages/lib/tests/unit/stage/pushConstraints.test.ts`).
