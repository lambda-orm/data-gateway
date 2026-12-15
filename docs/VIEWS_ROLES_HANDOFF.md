# Vistas con roles de λORM en el Data Gateway (handoff desde core)

> **Para quien continúa (persona o sesión de Claude) en este repositorio.** Escrito el 2026-11-29 en la sesión de core
> que hizo las vistas con roles. Lo de core ya está publicado; acá queda lo que el gateway tiene que hacer para usarlo.
> **Decisiones de §4 cerradas el 2026-11-29 (el usuario)**: el modelo resultante está en
> [`DATA_GATEWAY_AUTHORIZATION.md`](DATA_GATEWAY_AUTHORIZATION.md); se implementa en la rama `feature/view-roles` (#211).
> **Hecho (2026-11-30):** §2 y §3.1–§3.6 en `feature/view-roles`; quedan la wiki (§3.7) y el release (§3.8: la
> gateway pasa a 6.0.0, una major: cambia la configuración de usuarios y roles). Para Ilusor (§5): el SQL de
> `38_views_roles.sql`, la clave foránea de `installatorId`, y su modelo local (`~/ilusor/…/lambdaORM.yaml`, el de
> `npm run model` del lab) todavía con vistas por exclusión.

## 1. Qué cambió en core (publicado el 2026-11-29)

| Paquete | Antes | Ahora |
| --- | --- | --- |
| `@lambdaorm/base` | 3.11.1 | **4.0.0** |
| `@lambdaorm/lib` | 3.15.0 | **4.0.0** |
| `@lambdaorm/client` | 0.10.13 | **1.0.0** |
| `@lambdaorm/cli` | 1.10.0 | **2.0.0** |

Las definiciones están en core (`~/personal/lambdaorm/core`, repo `lambda-orm/core`):

- `docs/VIEWS.md`: las vistas.
- `docs/VIEWS_AUTHORIZATION.md`: los roles de una vista, la clase `Authorization` y el ejemplo de Ilusor (§12).
- `docs/CONTEXT.md`: el contexto de quien ejecuta.

En resumen:

- **Vistas por inclusión.** Una vista lista las entidades que incluye (nombres, patrones con `*`, `childs: true` para
  sus hijas) y, si lista `properties`, solo esas (`{ name: "*" }` para todas). Lo que no lista no existe en la vista.
- **Roles de una vista.** `views[].roles[]` define, por entidad, `read`, `write`, `readExp` (filtro de las filas que lee)
  y `writeExp` (filtro de las que escribe), ambos con `context.x`; además `properties` con su `read`/`write` y `extends`.
  `readExp` da `read`, `writeExp` da `write`, y un `write` sin `writeExp` filtra con el `readExp`.
- **Una consulta elige `options.view: 'vista.rol'`**, por ejemplo `crm.company`. Una vista con roles **exige** el rol
  (`ViewError: the view crm requires a role (…)`). Sin vista, o con `default`, se usa `default.owner`: el dominio
  completo. Todo schema tiene la vista `default` con `"*"` y el rol `owner` con todo; λORM la asume si falta.
- **Al cargar el schema** se resuelven todas las vistas y roles. Cada `vista.rol` tiene su dominio, su pila de
  compilación y su caché.
- **Los filtros del rol se agregan al construir la sentencia**, así que están en `orm.plan`. La clase `Authorization`
  verifica la acción sobre cada entidad, **también las que se navegan en un join**, y el permiso de cada propiedad.
- **Escrituras:**
  - un `insert` fuera del `writeExp` se rechaza en memoria;
  - en un `update`, lo que cambia se verifica en memoria y la condición mezclada va al `WHERE`;
  - un `update` por clave que queda sin filas es `AuthorizationError`;
  - con un filtro de escritura no se permiten `upsert`, `merge`, `bulkMerge`, `bulkDelete` ni `insertConditional`.
- **Errores:** `AuthorizationError` (nuevo, extiende `ViewError`) trae `view`, `role`, `entity`, `action` y `property`.
  `ViewError` sigue siendo una entidad que no existe en la vista. `ContextError` es un valor del contexto que falta.
- **Los listeners** corren con `default.owner`, con el stage, el contexto y la transacción de la sentencia que los
  dispara.
- **Código por rol:** `lambdaorm build --view vista.rol` genera el `model.ts` del rol, con `readonly` en lo que no
  escribe, y los repositorios: `ReadRepository` o `WriteRepository` para una entidad que solo lee o solo escribe.
  Con `--all-roles` genera uno por rol.
- **Arreglos que también afectan al gateway:**
  - en SQL Server, un filtro con `context` mandaba el parámetro como `NULL`;
  - en MySQL, MariaDB, SQL Server y Oracle, un string sin largo daba diferencia en cada `push`/`fetch`;
  - `bulkMerge` funciona; antes compilaba a un `select`.
- **Licencia:** PolyForm Noncommercial 1.0.0 en vez de MIT (el 2026-11-29 fue BSL 1.1; cambió el 2026-11-30).

## 2. Lo que rompe al pasar a las majors

| Qué | Dónde en el gateway | Qué hacer |
| --- | --- | --- |
| Versiones | `packages/data-gateway/package.json` (`@lambdaorm/base ^3.11.1`, `lib ^3.15.0`, `client ^0.10.13`), `client-node`, `ui` | Subir a `^4.0.0` / `^4.0.0` / `^1.0.0`, `pnpm install`, actualizar `pnpm-lock.yaml` |
| `getSchemaViews()` devuelve `vista.rol`: `default.owner`, `crm.company`… (antes, los nombres de las vistas) | `infrastructure/output/orm/lambdaOrmAdapter.ts:108` (`views()`), `application/usecases/viewResolver.ts` (`available()`, `missing()`), la ruta `/views` y `schema.views` del RPC | `ViewResolver.of` compara la vista del principal con esa lista: una vista sin roles sigue apareciendo por su nombre; una con roles solo como `vista.rol`. `default` ya se trata como el dominio (`viewResolver.ts:17`) |
| Vistas por exclusión en los schemas del repo | `exclude: true` en `dev/seed/northwind/lambdaORM.yaml`, `conformance/workspace/northwind/lambdaORM.yaml`, `lab-ilusor/tests-lab/lambdaORM.yaml`, `lab-ilusor/workspace/ilusor/lambdaORM.yaml`, y en `tests/integration/files.test.ts` y `authorization.test.ts`; revisar también `config/northwind/lambdaORM.yaml` y `eval/workspace/lambdaORM.yaml` | Migrar (core `docs/VIEWS.md` §11): listar lo que la vista incluye (`{ name: "*" }` y sin las excluidas), `{ name: "*" }` en las `properties` que solo enmascaran. `exclude: true` en una entidad es un `SchemaError` al cargar |
| `AuthorizationError` sin status | `domain/errors/errorStatus.ts` (`LAMBDAORM_ERRORS` se busca por `error.name`) | Agregar `AuthorizationError: { status: 403, details: ['view', 'role', 'entity', 'action', 'property'] }`; hoy sería un 500 |
| `Entity.viewFilter` | no se usa en el gateway (verificado con grep) | Nada; ahora son `readFilter` / `writeFilter` |
| Los listeners corren con `default.owner` | los listeners de los schemas (auditoría) | Nada: antes un rol tenía que poder escribir lo que escribía el listener |
| Licencia | `LICENSE`, los `package.json`, los READMEs | **Decidido (2026-11-30):** el gateway, el IDE, el IDE de escritorio, `ui` y el lab, PolyForm Noncommercial 1.0.0 como core; los cinco clientes, MIT (un `LICENSE` en cada carpeta) |

## 3. Lo que hay que construir

1. **Elegir la `vista.rol` por quien llama.** Hoy el usuario o el token tiene una vista por schema
   (`views: [ilusor.auditoria]`, `DATA_GATEWAY_AUTHORIZATION.md` §3.4) y `requestOptions` la pasa como `view`
   (`application/usecases/requestOptions.ts:31`). Con roles, esa vista pasa a ser `vista.rol` (`crm.company`). Ver la
   decisión D1 sobre cómo nombrarla.
2. **Armar el contexto** desde el usuario o los claims, con el mecanismo que ya existe (`context` del usuario,
   `authentication.methods[].context` del JWT, que llega a λORM por `requestOptions`). Para Ilusor: `companyId`,
   `customerId`, `identityId` y, en `iot`, `locationId` (ver D3). Un valor que falta es `ContextError` (400): ya
   está mapeado.
3. **Errores:** `AuthorizationError` → 403 (§2). Conviene un mensaje para el cliente que no muestre el filtro.
4. **Describir el schema según la `vista.rol`:** `/schema`, `/domain`, `/entities`, `/typings`, MCP y los typings del
   IDE ya usan la vista del principal (`schemaUseCases.ts`). Con roles, el dominio de `crm.customer` ya viene acotado
   a sus entidades y propiedades. Verificar que el explorador del IDE no ofrezca escribir lo que el rol solo lee:
   λORM expone lo que el rol puede hacer con `orm.state.view.access('crm.customer')` (`ViewAccess`).
5. **Typings y código del cliente:** `lambdaorm build -l client-node` sigue rechazando `--view`, porque la vista la
   elige el gateway. Si el IDE genera typings por usuario, que use el dominio de su `vista.rol`.
6. **Tests:**
   - `tests/integration/authorization.test.ts` con una vista con roles: `select` filtrado por el contexto del token,
     `update` de una fila ajena → 403, `insert` fuera del `writeExp` → 403, `upsert` con filtro → 403, una entidad
     fuera del rol → 403;
   - la suite de conformidad, con un usuario cuya vista sea `vista.rol`, en los cinco clientes.
7. **Documentación:** actualizar `DATA_GATEWAY_AUTHORIZATION.md` (§5 y §6, la relación con los roles de λORM, D2),
   `VIEWS_BY_IDENTITY.md` y la wiki (al final de la serie, como quedó acordado en core).
8. **Release:** la imagen `flaviorita/data-gateway` con la nueva versión del gateway, y `client-node` / `ui` por
   Changesets (ver `DEPLOY.md`).

## 4. Decisiones (cerradas el 2026-11-29)

| # | Tema | Decisión |
| --- | --- | --- |
| D1 | Cómo se nombra la `vista.rol` de un usuario | **A:** `<schema>.<vista>.<rol>`; el schema es el prefijo conocido más largo (`v1` y `v1.2`: gana `v1.2`), el resto la `vista.rol` de λORM. Un rol de Administración, sin punto (`DATA_GATEWAY_AUTHORIZATION.md` §3.1, decisión 12) |
| D2 | Los permisos del gateway y los roles de λORM | **A, en esta rama:** λORM decide entidades, filas y propiedades; el gateway elimina sus `permissions` por entidad y queda con `stages`, `actions`, `maxRows` y `approval` (decisión 1) |
| D2b | Cuántos roles tiene un usuario en un schema | **Uno o varios `vista.rol` (2026-11-30; el 2026-11-29, uno); trabaja con uno por vez, el que elige (`options.view`, su sesión) o el primero por nombre:** `roles: [ilusor.crm.company, northwind.default, admin]`; desaparece `views` (del usuario y del JWT). Lo que el gateway le agrega va en `orm.schemas[].authorization.roles` por `vista.rol` (o por vista); `default` (`default.owner`) tiene todo (decisiones 2, 3 y 13) |
| D3 | `locationId` en `iot` | **`options.context` + query:** el cliente manda las claves que el schema declara en `orm.schemas[].authorization.context` (`locationId: { query, ttl }`); el gateway valida cada valor con su `query` como `default.owner` (con `value` y el `context` de la identidad), en caché `ttl` segundos (60 por defecto); sin filas, `403`. Lo demás del contexto del cliente se borra y no pisa el de la identidad (R2) (§3.6, decisión 16) |

Además (al diseñar): `stage export` pasa a ser la acción `stageExport` (decisión 17), porque copiaría las filas que el
rol no ve.

## 5. Ilusor

- **El schema al día** está en core: `packages/lib/src/dev/labs/ilusor/lambdaORM.yaml` (vistas `catalog`, `crm` e `iot`
  con sus roles, la vista `default` con `owner`, `Customers.companyId`, `installatorId` en `Locations`, `Installations`,
  `Quotes` e `InstallationReports`). Con λORM 4.0.0 carga y resuelve sus 13 `vista.rol`.
- **La copia de este repo** (`lab/ilusor/workspace/ilusor/lambdaORM.yaml`) tiene cambios tuyos sin commitear
  (el commit `c0b138c` empezó a trabajar las vistas). Reconciliarla con la de core antes de levantar el lab.
- **El SQL** de los cambios del modelo está en core: `packages/lib/src/dev/labs/ilusor/38_views_roles.sql`, que renombra
  `crm_customers.managed_by_company_id` a `company_id` y agrega `installator_id` en `crm_locations` y
  `sal_installations`. Hay que revisarlo contra `push -o` (los nombres de los índices) y llevarlo a Ilusor.
- **Pendiente de Ilusor:** `context.locationId` (D3). `installator_id` no se usa (decidido el 2026-12-15, el lab lo
  quita con `48_drop_installator_id.sql`): el instalador de una location es su empresa (`companyId`), el de una
  instalación quien la tiene asignada (`assigneeIdentityId`, en el contexto `identityId`).
- **El contexto por rol:**

  | Rol | Claves del contexto |
  | --- | --- |
  | `crm.company` | `companyId` |
  | `crm.installator` | `companyId`, `identityId` |
  | `crm.customer` | `companyId`, `customerId` |
  | `iot.customer` | `customerId`, `locationId` |
  | `iot.installator` | `companyId`, `locationId` |

## 6. Para arrancar la sesión

> Leé `CLAUDE.md`, `docs/VIEWS_ROLES_HANDOFF.md` y `docs/DATA_GATEWAY_AUTHORIZATION.md` (D1, D2 y D3 ya están
> decididas, §4). Después, en una rama `feature/view-roles`: subí `@lambdaorm/base` y `lib` a 4.0.0 y `client` a 1.0.0, migrá
> los schemas con vistas al formato de inclusión (§2), mapeá `AuthorizationError` a 403, implementá la elección de
> `vista.rol` (D1) y el contexto, y sumá los tests de §3.6. Corré `scripts/ci-local.sh check` antes del PR.
