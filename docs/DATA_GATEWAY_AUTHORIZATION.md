# La autorización: usuarios, roles de las vistas de λORM y acciones del gateway

> **Estado (2026-11-30): decisiones de §10 cerradas (el usuario); fases 1 a 6 hechas** (rama `feature/view-roles`, #211):
> la gateway, la administración, el IDE y la conformidad en los cinco clientes; falta la wiki (fase 7).
> Con λORM 4.0.0 (las vistas con roles, core `docs/VIEWS_AUTHORIZATION.md`) **el rol de un usuario en un schema es una
> `vista.rol` de λORM**: λORM decide qué entidades, filas y propiedades; el gateway, lo que λORM no conoce (los stages,
> las acciones, `maxRows`, `approval`) y el contexto. Reemplaza el modelo del 2026-11-28 (vistas y roles por separado,
> permisos por entidad del gateway: §7) y el de [`ROLE_SCOPES.md`](ROLE_SCOPES.md). **Sin compatibilidad:** la gateway
> está en desarrollo; lo anterior se elimina y una configuración con la forma vieja no arranca (el error dice dónde va
> cada cosa). Sigue valiendo lo que dice [`JWT.md`](JWT.md) sobre validar el token (emisor, JWKS, audiencia,
> vencimiento) y su contexto. El paso desde core: [`VIEWS_ROLES_HANDOFF.md`](VIEWS_ROLES_HANDOFF.md).

## 1. Objetivo

Que la gateway sepa, en cada pedido:

- **quién llama**: un usuario, definido en la gateway (API key, usuario y password) o traído por un token de un
  proveedor (JWT);
- **qué ve y qué puede hacer con los datos**: su rol **en ese schema**, una `vista.rol` de λORM (`crm.company`): las
  entidades y propiedades que existen para él, cuáles lee y cuáles escribe, sus filtros de fila (`readExp`,
  `writeExp`) y lo enmascarado. Lo verifica λORM al construir cada sentencia;
- **con qué contexto**: el de su identidad (su usuario, los claims de su token) y, para las claves que el schema deja
  elegir, el valor que manda el cliente, validado (§3.6);
- **qué más puede hacer**: en qué stages, qué acciones del schema (`script`, `ddl`, `approve`…), con qué límite de
  filas y si sus escrituras esperan aprobación, según la configuración del gateway para ese rol; y lo que no es de un
  schema (administrar la gateway), según sus roles de Administración.

## 2. Los tres modos de entrada

| Entrada | El usuario | De dónde salen los roles y el contexto |
| --- | --- | --- |
| **API key** (`x-api-key`, o `Authorization: Bearer <key>`) | Debe existir en `authorization.users`: la key es de un usuario (`users.<name>.keys`) | Del usuario |
| **Usuario y password** (`basic`, `POST /sessions` de `management`) | Debe existir en `authorization.users`, con `password` | Del usuario |
| **JWT** | **No hace falta que exista**: lo trae el token. Debe estar definido el proveedor (`adapter: jwt`, su `issuer`) que valida el token | Del token: el usuario y sus roles (sus claims) |

- Con JWT, los usuarios locales **no se miran** aunque haya uno con el mismo nombre: el token es la única fuente
  (decisión 6).
- Una key o una password que no es de un usuario existente: `401`. Un usuario que se borra deja sin efecto sus keys
  y sus sesiones.

## 3. La configuración

Lo que puede hacer un rol con los datos está en el `lambdaORM.yaml` del schema (`infrastructure.views[].roles`, core
`docs/VIEWS_AUTHORIZATION.md`). Lo que el gateway le agrega a ese rol (stages, acciones, límites) y las claves del
contexto que el cliente elige, en la configuración de la gateway, en ese schema (`orm.schemas[].authorization`). Los
usuarios y los roles **de Administración** son de la gateway (`authorization`).

```yaml
authorization:
  roles:                                       # roles de Administración: lo que no es de un schema
    admin:
      actions: [roles, observability, persist, schema.admin, session.admin]
  users:                                       # de la gateway: sus roles de λORM en cada schema (uno o varios)
    ana:
      roles: [ilusor.crm.company, northwind.default, admin]
      context: { companyId: 12 }               # el contexto de λORM de sus pedidos (opcional)
      password: '${ANA_PASSWORD_HASH}'         # para entrar con usuario y password (opcional)
      keys:                                    # sus API keys (opcional, una o varias)
        - { name: ana-ci, value: '${ANA_KEY}' }
    flavio:
      roles: [admin, ilusor.default]           # default: default.owner, todo
      password: '${FLAVIO_PASSWORD}'
orm:
  schemas:
    - path: ilusor
      authorization:
        roles:                                 # lo que el gateway le agrega a un rol de λORM (vista.rol)
          crm.company:
            stages: [default]                  # el primero, el de quien no elige; '*' todos los del schema
            actions: [approve]
            maxRows: 5000
          crm:                                 # una vista: lo de todos sus roles que no tienen una entrada propia
            stages: [default, reporting]
          iot.customer:
            stages: [default]
            approval: writes
        context:                               # las claves del contexto que el cliente elige (§3.6)
          locationId:
            query: >-
              Locations.filter(p => p.id == value
                && (p.customerId == context.customerId || p.companyId == context.companyId))
            ttl: 60
authentication:
  methods:
    - adapter: jwt
      issuer: https://auth.example.com/realms/ilusor
      audience: data-gateway
      principal:
        name: preferred_username               # el claim del usuario (por defecto sub)
        roles: { claim: realm_access.roles }   # el claim de los roles: [ilusor.crm.customer, admin]
      context: { companyId: company_id, customerId: customer_id }
    - { adapter: local, type: apikey }         # header: x-api-key; la key se busca en authorization.users
    - { adapter: local, type: bearer }         # la misma key en Authorization: Bearer (y en el subprotocolo del WebSocket)
    - { adapter: local, type: basic }          # usuario y password de authorization.users
```

### 3.1 Los nombres

| Qué | Cómo | Ejemplos |
| --- | --- | --- |
| Rol de un schema | `<schema>.<vista>.<rol>`, o `<schema>.<vista>` para una vista sin roles | `ilusor.crm.company`, `iot/v1.iot.customer`, `v1.2.default`, `northwind.shop` |
| El schema de la raíz | `/` | `/.crm.company` |
| Rol de Administración | sin punto | `admin` |

- **El schema es el prefijo conocido más largo** (decisión 12): se busca la ruta de un schema de la gateway seguida
  de un punto, y si dos coinciden (`v1` y `v1.2`), gana la más larga. El resto es la `vista` o la `vista.rol` de
  λORM, que no tienen puntos propios (λORM no los permite en el nombre de una vista ni de un rol): el resto tiene un
  punto como máximo.
- `default` es `default.owner` (el dominio, todo; λORM la tiene en todo schema).
- Un nombre con punto cuyo prefijo no es un schema de la gateway no da nada (un rol de un token que la gateway no
  tiene se ignora).

### 3.2 El rol de un schema: una `vista.rol` de λORM

- Es un nombre de los que λORM da para el schema (`getSchemaViews()`): una `vista.rol`, una vista sin roles, o
  `default`. Lo que no está ahí: `403` en ese schema (`the role "crm.nobody" of "ana" is not in the schema ilusor
  (catalog.admin, crm.company, …)`), nunca el dominio entero.
- **Qué entidades, propiedades y filas**, y si las lee o las escribe, lo dice el rol en el `lambdaORM.yaml`: el gateway
  no tiene permisos por entidad propios (decisión 1).
- **Lo que el gateway le agrega** (`orm.schemas[].authorization.roles`), por su nombre en λORM:

  | Clave | Qué | Sin ella |
  | --- | --- | --- |
  | `stages` | los stages que puede usar; el primero, el de quien no elige; `'*'` todos | el stage del schema (`orm.schemas[].stage`, o el primero) |
  | `actions` | las del schema: `script`, `queue`, `stage.export`, `stage.import`, `ddl`, `destructive`, `backup`, `restore` ([BACKUP.md](BACKUP.md)), `approve`, `workbench.write`, `metadata.read` (la metadata completa de una consulta: su mapping, sus expresiones, los filtros y máscaras de su vista; [METADATA.md](METADATA.md)), y las de las secciones del esquema: `config.read`, `config.write`, `domain.read`, `domain.write`, `infrastructure.read`, `infrastructure.write`, `application.read`, `application.write`, `state.read`, `sourceCode.read`, `sourceCode.write` (`.write` incluye `.read`; decisión 19). `'*'` todas, `<prefijo>.*` las que empiezan así (`config.*`, `stage.*`; decisión 22) | ninguna |
  | `maxRows` | lo más que trae una lectura (`options.maxRows` de λORM; el cliente puede pedir menos, nunca más). Con λORM ≥ 7.1 vale para toda lectura: la base trae a lo sumo `maxRows + 1` y una fila de más es `422 TooManyRowsError` (`details: { entity, maxRows }`), nunca un corte en silencio; para leer más, `.page()` | sin límite |
  | `approval: writes` | sus escrituras esperan aprobación ([`MUTATION_APPROVAL.md`](MUTATION_APPROVAL.md)) | no esperan |

- La entrada puede ser la `vista.rol` (`crm.company`) o la vista (`crm`): la de la vista vale para cada rol suyo que
  no tiene una entrada propia. No se mezclan: la más específica reemplaza a la otra.
- **`default` (`default.owner`) tiene todo** (decisión 13): todos los stages, todas las acciones del schema, sin
  límites. No se configura (`orm.schemas[].authorization.roles.default` es un error). Así un schema descubierto en el
  workspace, que no está en `orm.schemas`, ya tiene a quién darle todo.
- **Quien crea un schema** desde la administración (`schema.admin`) recibe `<schema>.default` (si es un usuario de la
  gateway; los roles de un token los dice el token).
- Una entrada que no es un rol de λORM del schema se dice al cargar (una advertencia: el `lambdaORM.yaml` puede
  cambiar después); no da nada.

### 3.3 Dos tipos de rol

| | Rol de schema | Rol de Administración (`authorization.roles`) |
| --- | --- | --- |
| Se asigna como | `ilusor.crm.company` | `admin` |
| Qué hace con los datos | el rol de λORM (`lambdaORM.yaml`) | nada |
| `stages`, `actions`, `maxRows`, `approval` | `orm.schemas[].authorization.roles` (§3.2) | — |
| `actions` | las del schema (§3.2) | las de la gateway: `roles`, `observability`, `persist`, `schema.admin`, `session.admin` |

- Un rol de schema no da nada en otro schema; un rol de Administración no da acceso a los datos de ningún schema.
- `read` y `write` no son acciones: los da el rol de λORM.

### 3.4 Un usuario

- `roles`: sus roles de λORM **en cada schema, uno o varios** (`ilusor.crm.company`, `ilusor.crm.auditor`), con el
  formato de §3.1, y los de Administración (`admin`). Sin rol en un schema, **no entra a ese schema** (`403`). Con
  varios, trabaja con uno por vez: el que elige (§3.7) o, sin elegir, el primero por nombre (decisión 2).
- Un rol puede ser un **comodín** (decisión 21): `<schema>.<vista>.*` son todos los roles de esa vista
  (`ilusor.catalog.*`) y `<schema>.*` todas las vistas y todos los roles del schema, `default.owner` incluido
  (`ilusor.*`). El schema los conoce por su `lambdaORM.yaml` y los convierte en sus roles: cada uno con lo que la
  gateway le agrega (su entrada, si no la de su vista, si no ninguna). Un rol nombrado aparte conserva el suyo. Se
  elige entre ellos como entre varios (§3.7).
- `context` (opcional): las variables del contexto de λORM (lo que leen los `readExp`/`writeExp` del rol, los filtros
  de la vista, los defaults, `writeValue`).
- `password` (opcional): para entrar con usuario y password. `keys` (opcional): sus API keys, con nombre (lo que se ve
  en la auditoría) y valor.
- Se definen en el YAML y desde la administración se crean, se editan y se borran, con la acción `roles` (decisión 4,
  §8).
- Ya no tiene `views`: la vista es parte del rol (`crm.company`). Un usuario con `views` no arranca (`views: the view
  is part of the role of each schema: roles: [<schema>.<view>.<role>]`).

### 3.4.1 Los agentes de IA que trae la gateway (9.22.0)

Toda gateway trae, sin configurarlos, los roles y los usuarios de los agentes de IA (`src/domain/agents.rs`,
`docs/AI_MCP_TOOL_WORK.md` §10):

- **En cada schema**, los roles `agents.security`, `agents.modeler`, `agents.developer`, `agents.performance` y
  `agents.analyst` con sus `stages`, `actions` y `maxRows` (la tabla de AI_MCP_TOOL_WORK.md §10). Lo que leen es de
  λORM: la vista `agents` del `lambdaORM.yaml` (todas las entidades, solo lectura, `pii: mask`). Un workspace nuevo nace
  con ella; a uno que no la tiene se le agrega con `POST /admin/workspaces/{path}/agents-view`, la tool
  `model_agents_view` o el botón de la IDE. Sin la vista, el rol no lee nada pero conserva sus acciones (el agente de
  seguridad puede agregarla).
- **El rol de Administración `agent_admin`** (`actions: ['*']`) y **un usuario por rol**: `agent-security`,
  `agent-modeler`, `agent-developer`, `agent-performance`, `agent-analyst` (con su rol en cada schema) y `agent-admin`
  (`<schema>.default` de cada schema y `agent_admin`). **Sin key**: la toman de `DATA_GATEWAY_AGENT_<ROL>_KEY`
  (`DATA_GATEWAY_AGENT_ADMIN_KEY`) si está en el entorno, o se crea desde la administración (se muestra una vez).
- Un schema creado desde la administración los recibe al crearse.
- **La configuración manda**: un rol o un usuario con el mismo nombre es el de la configuración;
  `authorization.agents: false` saca los usuarios y `agent_admin`; `orm.schemas[].authorization.agents: false` saca los
  roles de ese schema. Lo cambiado desde la administración queda en el estado, como cualquier otro.
- Ninguno tiene `destructive` ni `approve`. `agent_admin` no cuenta para "alguien administra los roles" (su usuario
  puede no tener key) salvo que se cambie desde la administración.
- La administración los lista con `agent: true` (la IDE: "De los agentes de IA").

### 3.5 El JWT

- El proveedor se define como hoy ([`JWT.md`](JWT.md) §2): `issuer`, `audience`, `jwksUri`, `algorithms`.
- `principal.name` (por defecto `sub`) y `principal.roles.claim` (por defecto `roles`) dicen de qué claims salen el
  usuario y sus roles, con el mismo formato que un usuario local (`[ilusor.crm.customer, admin]`); `context`, como hoy,
  de qué claims sale el contexto. `principal.views` ya no existe (un error al cargar).
- Un token sin rol para el schema del pedido: `403` en ese schema. Un rol del token que la gateway no tiene: se
  ignora.

### 3.6 El contexto que elige el cliente

Algunas claves del contexto no son de la identidad sino de cada pedido: en `iot` de Ilusor, el usuario trabaja en
**una** location por vez, que elige (`context.locationId`). La gateway la acepta del cliente **solo si el schema la
declara** y **solo si la valida** (decisión 16):

```yaml
orm:
  schemas:
    - path: ilusor
      authorization:
        context:
          locationId:
            query: >-
              Locations.filter(p => p.id == value
                && (p.customerId == context.customerId || p.companyId == context.companyId))
            ttl: 60          # segundos del resultado en caché (por defecto 60; 0, sin caché)
```

- El cliente la manda en `options.context.locationId`, el mismo lugar en todos los transportes (REST, WebSocket, MCP,
  RPC) y en los cinco clientes, que no cambian su API.
- La gateway **borra del contexto del cliente todo lo que no es una clave declarada** (R2), y una clave declarada que
  la identidad ya trae no se pisa: queda la de la identidad.
- Valida cada valor con su `query`: una expresión de λORM con `value` (lo que mandó el cliente) y `context` (el de la
  identidad), que corre como `default.owner` en el stage del pedido. Con alguna fila, el valor es del usuario; sin
  filas, `403` (`"ana" may not use the context locationId = 7`). Un valor que no es un texto ni un número: `400`.
- El resultado queda en caché por `ttl` segundos, por schema, stage, usuario, clave, valor y contexto de la identidad.
- Sin el valor, la clave falta en el contexto: si el rol la usa, λORM da `ContextError` (`400`).

### 3.7 Con qué rol y stage trabaja

En cada schema, un usuario trabaja con **uno** de sus roles de λORM y un stage de ese rol (decisión 18, 2026-11-30):

- **Sin elegir:** el primero de sus roles **por nombre** (`crm.auditor` antes de `crm.company`; `default.owner` como
  `default`) y el primer stage de ese rol.
- **La sesión de management** (el IDE) elige por schema: `PUT /sessions/current/schemas/{schema}` con `{ view, stage }`
  (la ruta en un segmento: `iot%2Fv1`, `~` la raíz). Un rol que no es suyo: `403`. `{}` olvida la elección. Vale para
  todo lo que la sesión pide a ese schema (queries, dominio, typings, comandos) hasta que la cambia o se cierra. El IDE
  la elige en la pestaña del schema (los combos View y Stage) y la muestra en el árbol, al lado del nombre del schema
  (`crm.company · default`).
- **Un pedido** (cualquier cliente, sin sesión: API key, JWT) elige con `options.view` y `options.stage`, como el stage
  hasta ahora. Un `options.view` que no es uno de sus roles **no cambia nada** (R2: un cliente que manda una vista por
  defecto, como `default`): trabaja con el elegido o el primero.
- `/whoami` dice el rol y el stage con que trabaja (`view`, `stage`) y los que puede elegir (`views`, `stages`).

## 4. Lo que tiene un pedido

Al autenticar, el principal queda así (igual para los tres modos):

```ts
interface Principal {
  name: string                         // el usuario
  roles: string[]                      // ilusor.crm.company, northwind.default, admin
  context: Record<string, unknown>
  via: 'apikey' | 'bearer' | 'basic' | 'jwt'
}
```

- **Antes de un schema** (la administración, las sesiones): sus acciones son las de sus roles de Administración.
- **En un pedido a un schema**, con sus roles de ese schema:
  1. **El rol:** uno de los suyos en ese schema (§3.1): el que pide (`options.view`), el que eligió su sesión, o el
     primero por nombre (§3.7); tiene que estar entre los de λORM (§3.2). Sin rol ahí, `403`. Es la `options.view` que
     recibe λORM: la de otro no llega.
  2. **El stage:** el que pide el cliente (`options.stage`), si su rol lo tiene; si no, `403`. Sin pedirlo, el que eligió
     su sesión, si su rol lo tiene; si no, el primero de su rol.
  3. **El contexto:** el de su identidad y las claves elegidas por el cliente, validadas (§3.6).
  4. **Las acciones:** las de su rol en ese stage, y las de sus roles de Administración.
  5. **Los accesos:** por entidad, lo que su rol de λORM lee y escribe (`ViewAccess`): lo que usan las suscripciones,
     los archivos y lo que describe el schema (§5).

| ana (`ilusor.crm.company`) | Pide | Rol | Qué |
| --- | --- | --- | --- |
| en `ilusor` | sin stage | `crm.company` | `default`; las entidades de `crm.company` con su `readExp` (`companyId == 12`); la acción `approve` |
| en `northwind` | sin stage | `default` | todo |
| en `iot` | cualquiera | — | `403`: no tiene rol en `iot` |
| en `ilusor` | stage `staging` | `crm.company` | `403`: su rol no lo tiene |

## 5. Lo que hace λORM y lo que hace el gateway

- **λORM** (al construir la sentencia, core `docs/VIEWS_AUTHORIZATION.md` §8): qué existe para el rol (su dominio),
  la acción sobre cada entidad (también las que se navegan en un join, que antes era el hueco aceptado), el permiso de
  cada propiedad, los filtros de fila (que quedan en `orm.plan`) y las escrituras fuera del `writeExp`. Lo que no puede
  es `AuthorizationError`; lo que no existe para el rol, `ViewError`; un valor del contexto que falta, `ContextError`.
- **El gateway:** el rol, el stage, el contexto, las acciones, `maxRows` y `approval`. Antes de ejecutar un query
  verifica además, con los accesos de su rol (`ViewAccess`), la acción de cada sentencia e `include` (`metadata`): así
  un `403` llega antes de encolar, de pedir una aprobación o de abrir una transacción, con todo lo que falta.

| Error de λORM | Status | Lo que ve el cliente |
| --- | --- | --- |
| `AuthorizationError` | `403` | `view`, `role`, `entity`, `action`, `property` y el mensaje (`the role company of the view crm can't write Customers`), nunca el filtro |
| `ViewError` | `403` | la entidad que no existe para el rol |
| `ContextError` | `400` | la clave que falta |

Todo lo que describe el schema (`/schema`, `/domain`, `/entities`, `/typings`, MCP, el IDE) muestra **el dominio del
rol**: λORM ya lo acota a sus entidades y propiedades. El explorador del IDE marca de solo lectura lo que el rol no
escribe.

## 6. La evaluación de un query

Por la acción de cada sentencia:

| Acción | Necesita |
| --- | --- |
| `select` | **read** |
| `insert`, `update`, `updateAll`, `delete`, `deleteAll`, `bulkInsert`, `upsert`, `merge`, `bulkMerge` (toda sentencia que no es `select`) | **write** |

- La entidad de cada **sentencia** (la raíz y la de cada `include`) necesita el acceso de su acción, según el rol de
  λORM; si falta alguna, `403` con todas las que faltan (`"ana" may not write Customers (crm.company, stage
  default)`). No se ejecuta nada.
- Lo demás (las entidades navegadas, las propiedades, las filas) lo verifica λORM al ejecutar o en el `plan`.
- Vale igual en todos los transportes y operaciones que corren un query: `execute`, `execute-queued` (además de la
  acción `queue`), `plan`, los named queries, las suscripciones (read), el explorador del IDE.
- `script`: un script de 3xpr no se clasifica; necesita la acción `script`, y cada query que corre adentro va con el rol
  del pedido.
- Los comandos de stage (`push`, `drop`, `export`, `import`, `migrate`, `seed`) no son de un rol de λORM (core
  `VIEWS_AUTHORIZATION.md` §7): trabajan con todo el schema y necesitan su acción (`ddl`, `destructive`, `stage.export`,
  `stage.import`) en ese stage. `export` deja de ser una lectura: copiaría las filas que el rol no ve.

## 7. Lo que se elimina

- `orm.schemas[].authorization.permissions` (los permisos por entidad, `relations`, los patrones) y
  `orm.schemas[].authorization.roles.<rol>.permissions`: lo que un rol lee y escribe es de λORM.
- `authorization.users.<name>.views`, `principal.views` del método `jwt` y las vistas del principal: la vista es parte
  del rol.
- Los roles de schema del gateway con nombre propio (`ilusor.gestor`): un rol de schema es una `vista.rol` de λORM, y
  el gateway solo le agrega stages, acciones y límites. Varios roles de un usuario en un schema (y su suma).
- El rol `owner` del gateway: es `default` (`default.owner`) de λORM.
- `/admin/schemas/{path}/permissions` y el panel Permissions de cada schema en el IDE.
- `options.view` de un rol que no es del usuario (se ignora) y `options.context` elegido por el cliente, salvo las claves
  de §3.6.
- El modelo anterior del 2026-11-28, el de [`ROLE_SCOPES.md`](ROLE_SCOPES.md) y la elección de la vista de
  [`VIEWS_BY_IDENTITY.md`](VIEWS_BY_IDENTITY.md) §2 y §7 (quedan como historia, con una nota que apunta acá).

## 8. La administración

Sobre [`GATEWAY_STATE.md`](GATEWAY_STATE.md). Desde la administración se puede cambiar **todo**, con la acción `roles`
(de un rol de Administración, decisión 14): los usuarios, los roles de Administración y lo que el gateway le agrega a
los roles de cada schema, incluidos los del YAML. Los roles de λORM se cambian en el `lambdaORM.yaml` (con
`infrastructure.write`, decisión 19).

- `GET/PUT/DELETE /admin/users[/{name}]`, `/admin/roles[/{name}]` (de Administración) y
  `/admin/schemas/{path}/roles[/{name}]` (la ruta en un segmento: `iot%2Fv1`, `~` la raíz; el nombre, la `vista.rol`
  o la vista: `crm.company`); `POST …/{name}/revert` vuelve a lo del YAML; `POST /admin/users/{name}/keys { name }`
  crea una key y la muestra una vez; `GET /admin/changes` la historia; `GET /admin/scopes` los roles de λORM
  (`vista.rol`), los stages y las entidades de cada schema; `GET /admin/access` los métodos de entrada, las acciones
  de cada tipo de rol y (9.21.0) **todas las tools de los dos MCP** (`tools`: nombre, servidor `schema` | `management`,
  título, los permisos que la muestran —cualquiera de ellos; ninguno: toda credencial—, si escribe y qué más tiene que
  decir la configuración: `mcp.workWrites`, `mcp.adminWrites`, `scripts.enabled`, `transactions.enabled`,
  `freeQueries`) y `toolsByPermission` (por permiso, las tools que muestra; `*` las de toda credencial). La IDE las
  lista en *Seguridad › Autorización › Permisos*: al lado de cada acción, sus tools, y la tabla de todas.
- Un `PUT` de un usuario: `password` nueva (se guarda su hash; sin ella, la que tenía), `keys` los nombres de las que
  conserva.
- Lo que viene del YAML y se cambia desde la administración queda en el estado de la gateway y prevalece sobre el
  YAML, también al reiniciar. Lo que se borra queda borrado aunque el YAML lo traiga. El panel marca qué difiere del
  YAML y permite volver a lo del YAML.
- Las keys y las passwords se guardan con hash; una key se muestra una sola vez, al crearla.
- Nadie se da a sí mismo un rol o una acción que no tiene (`403`); nadie se quita `roles` si es el último que la tiene.
- Cada cambio, en `ConfigChanges` y en la auditoría (nunca una password ni una key); llega a las réplicas. La sesión de
  `management` de un usuario de la gateway toma sus roles del catálogo en cada pedido: un cambio vale enseguida, y un
  usuario borrado pierde sus sesiones.
- `GET /admin/me` (cualquier credencial): su usuario, cómo entró, sus roles de Administración y, por schema, su rol con
  sus stages, sus accesos por entidad y sus acciones. El IDE lo muestra en la página de la connection.

### 8.1 El IDE

```text
Administration
  Users                    los usuarios: sus roles en cada schema (vista.rol, uno o varios; los comodines * y
                           <vista>.*), sus roles de Administración, su contexto, su password, sus keys
  Security
    Authentication         los métodos (jwt, apikey, bearer, basic): qué toman, nunca un secreto
    Authorization
      Roles                los roles de Administración (cada uno, un hijo)
      Roles by schema      por schema, sus roles de λORM (vista.rol): lo que el gateway les agrega (stages,
                           acciones, maxRows, approval) y, de solo lectura, lo que leen y escriben
      Permissions          las acciones: qué hace cada una y qué roles la tienen (solo lectura)
  …
<cada schema>
  infrastructure › Views   sus vistas, con sus entidades y sus roles de λORM (el formulario de cada una)
```

## 9. Alternativas descartadas

- **Los permisos por entidad del gateway junto a los roles de λORM** (los dos controles): dos lugares para lo mismo, y
  el de λORM es más fino (filas, propiedades, joins).
- **Vistas y roles del gateway por separado** (`views: [ilusor.crm.company]`, `roles: [ilusor.gestor]`): dos listas
  que mantener alineadas; los roles de λORM ya son la identidad (de un usuario con varios, uno por vez, §3.7).
- **Otro separador para el rol** (`ilusor.crm:company`) o un objeto (`{ schema, view }`): un formato distinto del de
  λORM, o más largo en el YAML y en los claims.
- **El `locationId` en un header** (`x-context-locationId`): habría que sumarlo al WebSocket, a MCP y a los cinco
  clientes; `options.context` ya viaja en todos.
- **El cliente elige cualquier clave del contexto:** pasaría por otro (R2).
- **El usuario local completa o reemplaza al token:** dos fuentes para lo mismo; con JWT, el IdP decide.

## 10. Decisiones

| # | Tema | Decisión |
| --- | --- | --- |
| 1 | Los permisos del gateway y los roles de λORM | λORM decide entidades, filas y propiedades (el rol de la vista, en el `lambdaORM.yaml`); el gateway deja sus permisos por entidad y queda con `stages`, `actions`, `maxRows` y `approval` (D2 del handoff, 2026-11-29) |
| 2 | Los roles de un usuario en un schema | `vista.rol` de λORM (o una vista sin roles, o `default`), uno o varios por schema (2026-11-30; el 2026-11-29 era uno); no hay `views` aparte |
| 3 | Lo que el gateway le agrega a un rol | `orm.schemas[].authorization.roles`, por `vista.rol` o por vista (la más específica reemplaza); sin entrada, el stage del schema y ninguna acción |
| 4 | Dónde se definen los usuarios | En el YAML (`authorization.users`); desde la administración se edita todo con la acción `roles` |
| 5 | Qué verifica el gateway en un query | La acción de cada sentencia e `include` con los accesos del rol de λORM (`ViewAccess`), antes de ejecutar; lo demás, λORM |
| 6 | JWT de un usuario que también existe localmente | El token manda: no se miran los usuarios locales |
| 7 | Sin rol en un schema | No entra a él (`403`) |
| 8 | Varios schemas | Lo que el gateway agrega a los roles es de cada schema, en `orm.schemas[].authorization`; los usuarios, de la gateway |
| 9 | El stage | El que pide, si su rol lo tiene; sin pedirlo, el que eligió su sesión, si su rol lo tiene; si no, el primero de su rol |
| 10 | Migración | Ninguna: se elimina lo anterior |
| 11 | Las acciones de la gateway (`roles`, `observability`, `persist`, `schema.admin`, `session.admin`) | En roles de Administración (`authorization.roles`), sin schema |
| 12 | Cómo se nombra el rol de un schema | `<schema>.<vista>.<rol>`: el schema es el prefijo conocido más largo, el resto la `vista.rol` de λORM; la raíz, `/.`; un rol de Administración, sin punto (D1 del handoff, 2026-11-29) |
| 13 | Un schema nuevo | Tiene `default` (`default.owner`, todo, sin configurarlo); quien lo crea lo recibe |
| 14 | Quién administra lo que el gateway agrega a los roles | Solo la Administración (la acción `roles`); los roles de λORM, el `lambdaORM.yaml` (`infrastructure.write`) |
| 15 | `AuthorizationError` | `403` con `view`, `role`, `entity`, `action`, `property`; sin el filtro |
| 16 | El contexto de un pedido | El de la identidad; el cliente elige solo las claves que el schema declara (`authorization.context`), validadas con su `query` como `default.owner`, en caché por `ttl` (D3 del handoff, 2026-11-29) |
| 17 | `stage export` | Una acción (`stage.export`), no una lectura: no pasa por el rol |
| 18 | Con qué rol trabaja, si tiene varios | El que pide (`options.view`), el que eligió su sesión de management (`PUT /sessions/current/schemas/{schema}`), si no el primero por nombre; un `options.view` ajeno se ignora; el IDE lo elige en la pestaña del schema y lo muestra en el árbol (§3.7, 2026-11-30) |
| 19 | Quién edita cada sección del esquema | Permisos por sección en el rol del gateway de cada schema: `config`, `domain`, `infrastructure`, `application` (`.read` / `.write`), `state.read`, `sourceCode` (`.read` / `.write`); `.write` incluye `.read`. Reemplazan `schemaRead`, `schemaWrite` y `build` (sin retrocompatibilidad: la config que los nombra da un error que dice cuáles usar). Las vistas y sus roles son de `infrastructure` |
| 20 | Los nombres de los permisos | `recurso.acción` cuando son compuestos: `stage.export`, `stage.import`, `schema.admin`, `workbench.write`, `session.admin` (antes `stageExport`, `stageImport`, `schemaAdmin`, `workbenchWrite`, `sessionAdmin`; la config que los nombra da un error con el nuevo). Los de una palabra (`script`, `queue`, `ddl`, `approve`, `destructive`, `roles`, `observability`, `persist`) quedan igual |
| 21 | Todos los roles de una vista o de un schema | Comodines en los roles de un usuario (o de un token): `<schema>.<vista>.*` y `<schema>.*` (con `default.owner`); el schema los expande con sus roles de λORM (`getSchemaViewRoles()` de λORM ≥ 5: cada vista con sus roles por su nombre completo y `default` siempre con `default.owner`), cada uno con su entrada de la gateway. No son claves de `authorization.roles` |
| 22 | Todas las acciones de un rol | En `actions`, `'*'` (entre comillas en el YAML: `*` sin comillas es un alias) son todas las de su clase de rol (de Administración o de un schema) y `<prefijo>.*` las que empiezan así (`config.*`, `stage.*`); se expanden al leer la configuración, y uno que no nombra ninguna es un error |

## 11. Fases

1. λORM 4.0.0: las versiones, los schemas del repo al formato de inclusión, `AuthorizationError` → `403`.
2. La configuración: `authorization.users.<name>.roles` (uno o varios por schema), `orm.schemas[].authorization.roles` por
   `vista.rol` y `context`; `principal.roles` del JWT; los errores de la forma vieja (`views`, `permissions`).
3. El rol del pedido (§4): el nombre (§3.1), el stage, las acciones, los accesos desde `ViewAccess`, `options.view`.
4. El contexto elegido por el cliente (§3.6).
5. La administración (§8) y los paneles del IDE (§8.1).
6. Tests: integración (§12) y conformidad con un usuario cuyo rol es una `vista.rol`, en los cinco clientes.
7. Docs y wiki: `DATA_GATEWAY.md` §6, `JWT.md`, `VIEWS_BY_IDENTITY.md`.

## 12. Criterios de aceptación

- Una API key o una password de un usuario que no existe: `401`. Un JWT válido de un usuario que no existe localmente
  entra con los roles del token.
- Un usuario sin rol en un schema: `403` en ese schema; con un rol que λORM no tiene: `403`.
- Con un rol con `readExp` por el contexto (`companyId == context.companyId`): un `select` devuelve solo sus filas; un
  `update` de una fila ajena, un `insert` fuera del `writeExp`, un `upsert` con filtro y una entidad fuera del rol son
  `403` (`AuthorizationError` / `ViewError`).
- Un stage que su rol no tiene: `403`; una acción que su rol no tiene (`script`, `stage.export`): `403`.
- Lo que el rol no tiene no aparece en el dominio, los typings ni las herramientas de MCP.
- Con varios roles en un schema: sin elegir, el primero por nombre; un `options.view` de uno de los suyos lo cambia en ese
  pedido, y la sesión de management lo cambia para los que siguen; uno que no es suyo no cambia nada (en la sesión,
  `403`).
- De `options.context`, solo una clave declarada y validada:
  un `locationId` ajeno es `403`, uno propio filtra; otra clave no cambia nada.
