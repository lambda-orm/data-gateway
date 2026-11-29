# La autorización: usuarios, roles y permisos por entidad

> **Estado (2026-11-28): decisiones de §10 cerradas (el usuario); fases 1 a 6 hechas** (rama
> `feature/clients-csharp-java-rust`): la gateway, su administración, el IDE (§8.1, probado en Chrome con la gateway de
> dev) y la suite de conformidad (los cinco clientes) con la configuración de dev, eval y el lab adaptadas; falta la wiki. Reemplaza el modelo
> de [`ROLE_SCOPES.md`](ROLE_SCOPES.md) (roles con `permissions: [read, write…]`, `views`, `schemas`) y la elección de
> la vista de [`VIEWS_BY_IDENTITY.md`](VIEWS_BY_IDENTITY.md) §2. **Sin compatibilidad:** la gateway está en desarrollo;
> lo anterior se elimina (configuración, código, tests, docs) y se aplica esta definición. Sigue valiendo lo que dice
> [`JWT.md`](JWT.md) sobre validar el token (emisor, JWKS, audiencia, vencimiento) y su contexto.

## 1. Objetivo

Que la gateway sepa, en cada pedido:

- **quién llama**: un usuario, definido en la gateway (API key, usuario y password) o traído por un token de un
  proveedor (JWT);
- **qué ve**: la vista de λORM que el usuario tiene **en ese schema** (las entidades y propiedades que existen para él,
  sus filtros de fila, lo enmascarado);
- **qué puede hacer**: leer o escribir cada entidad, según los permisos de sus roles de ese schema en el stage del
  pedido; y lo que no es de un schema (administrar la gateway), según sus roles de Administración.

## 2. Los tres modos de entrada

| Entrada | El usuario | De dónde salen las vistas, los roles y el contexto |
| --- | --- | --- |
| **API key** (`x-api-key`, o `Authorization: Bearer <key>`) | Debe existir en `authorization.users`: la key es de un usuario (`users.<name>.keys`) | Del usuario |
| **Usuario y password** (`basic`, `POST /sessions` de `management`) | Debe existir en `authorization.users`, con `password` | Del usuario |
| **JWT** | **No hace falta que exista**: lo trae el token. Debe estar definido el proveedor (`adapter: jwt`, su `issuer`) que valida el token | Del token: el usuario, sus vistas y sus roles (sus claims) |

- Con JWT, los usuarios locales **no se miran** aunque haya uno con el mismo nombre: el token es la única fuente
  (decisión 6).
- Una key o una password que no es de un usuario existente: `401`. Un usuario que se borra deja sin efecto sus keys
  y sus sesiones.

## 3. La configuración

Los roles y los permisos **de un schema** se definen en la configuración de la gateway, en ese schema
(`orm.schemas[].authorization`), no en su `lambdaORM.yaml`. Los usuarios y los roles **de Administración** son de la
gateway (`authorization`).

```yaml
authorization:
  roles:                                       # roles de Administración: lo que no es de un schema
    admin:
      actions: [roles, observability, persist, schemaAdmin, sessionAdmin]
  users:                                       # de la gateway: sus vistas y sus roles, por schema
    ana:
      views: [ilusor.auditoria, northwind.read]   # una por schema: sin vista en un schema, no entra a él
      roles: [ilusor.auditor, ilusor.supervisor, northwind.lector]
      context: { tenant: acme }                # el contexto de λORM de sus pedidos (opcional)
      password: '${ANA_PASSWORD_HASH}'         # para entrar con usuario y password (opcional)
      keys:                                    # sus API keys (opcional, una o varias)
        - { name: ana-ci, value: '${ANA_KEY}' }
    flavio:
      views: [ilusor.default]
      roles: [admin, ilusor.gestor]            # un rol de Administración va sin schema
      password: '${FLAVIO_PASSWORD}'
orm:
  schemas:
    - path: ilusor
      authorization:
        permissions:                           # un permiso: por entidad, Lectura y Escritura
          ventas:
            Orders: { read: true, write: true, relations: true }   # relations: también sus hijas (Orders.details)
            Customers: { read: true }
          lectura:
            '*': { read: true }                # todas las entidades del schema
          todo:
            '*': { read: true, write: true }
        roles:                                 # roles del schema: stages, permisos y acciones del schema
          auditor:
            stages: [default]                  # el primero, el de quien no elige; '*' todos los del schema
            permissions: [lectura]
            maxRows: 5000
          supervisor:
            stages: [default]
            permissions: [ventas]
            actions: [approve]
          gestor:
            stages: ['*']
            permissions: [todo]
            actions: [script, ddl, schemaRead, schemaWrite]
    - path: northwind
      authorization:
        permissions:
          lectura: { '*': { read: true } }
        roles:
          lector: { stages: [default], permissions: [lectura] }
authentication:
  methods:
    - adapter: jwt
      issuer: https://auth.example.com/realms/shop
      audience: data-gateway
      principal:
        name: preferred_username               # el claim del usuario (por defecto sub)
        views: { claim: lambdaorm_views }      # el claim de las vistas: [ilusor.auditoria, northwind.read]
        roles: { claim: realm_access.roles }   # el claim de los roles: [ilusor.auditor, admin]
      context: { tenant: tenant_id }
    - { adapter: local, type: apikey }         # header: x-api-key; la key se busca en authorization.users
    - { adapter: local, type: bearer }         # la misma key en Authorization: Bearer (y en el subprotocolo del WebSocket)
    - { adapter: local, type: basic }          # usuario y password de authorization.users
```

### 3.1 Los nombres: `schema.nombre`

Un rol o una vista de un schema se nombra con la ruta del schema, un punto y su nombre: `ilusor.auditor`,
`ilusor.default`. Se corta en el **último** punto (decisión 12): lo de antes es la ruta del schema, lo de después el
rol o la vista. Por eso el nombre de un rol de schema no lleva puntos.

| Schema | Rol `auditor` | Vista `default` |
| --- | --- | --- |
| `ilusor` | `ilusor.auditor` | `ilusor.default` |
| `iot/v1` | `iot/v1.auditor` | `iot/v1.default` |
| `v1.2` | `v1.2.auditor` | `v1.2.default` |
| la raíz (`''`) | `/.auditor` | `/.default` |

Un rol sin punto es un rol de Administración (`admin`).

### 3.2 Un permiso (de un schema)

- Por entidad dice `read` y `write` (cada uno `false` si falta; una entrada sin ninguno es un error).
- `relations: true`: lo mismo vale para las **hijas directas** de la entidad (una orden, sus detalles: lo que se
  inserta o actualiza junto con ella en un `include`). No llega a las padres (el cliente de una orden) ni a las hijas de
  las hijas. λORM nombra la relación por su lado: la lista de las hijas es `manyToOne` (`details: Orders.details[]`), la
  de la padre `oneToMany`.
- `'*'`: todas las entidades del schema. Un nombre con `*` es un patrón, sin distinguir mayúsculas (decisión 15):
  `customer*` las que empiezan con `customer`, `*detail` las que terminan en `detail`, `*stage*` las que lo contienen.
  Con `relations`, las hijas de cada entidad que el patrón alcanza.
- Una entidad que se nombra explícitamente y además se hereda por `relations` **suma** los dos accesos (decisión 3):
  `relations` no se puede recortar; si una hija debe quedar solo en lectura, no se usa `relations` y se nombran las dos.
- Las entidades se nombran como en el schema (una entidad débil, con su nombre: `Orders.details`). Una que el schema no
  tiene no da nada.

### 3.3 Dos tipos de rol

| | Rol de schema (`orm.schemas[].authorization.roles`) | Rol de Administración (`authorization.roles`) |
| --- | --- | --- |
| Se asigna como | `ilusor.gestor` | `admin` |
| `stages` | uno o más del schema (el primero, el de quien no elige; `'*'` todos) | — |
| `permissions` | nombres de los permisos de ese schema | — |
| `actions` | las del schema: `script`, `queue`, `stageImport`, `ddl`, `destructive`, `approve`, `schemaRead`, `schemaWrite`, `workbenchWrite`, `build` | las de la gateway: `roles`, `observability`, `persist`, `schemaAdmin`, `sessionAdmin` |
| `maxRows`, `approval: writes` | sí ([`MUTATION_APPROVAL.md`](MUTATION_APPROVAL.md)) | — |

- Un rol de schema no da nada en otro schema; un rol de Administración no da acceso a los datos de ningún schema.
- `read` y `write` no son acciones: los dan los permisos.
- **Todo schema tiene el rol `owner`** (decisión 13), sin definirlo: todas las entidades (`'*'`) en lectura y escritura,
  todos los stages (`'*'`) y todas las acciones del schema. No se define ni se cambia ni se borra; se asigna como
  cualquiera (`ilusor.owner`). Así un schema descubierto en el workspace, que no está en `orm.schemas`, ya tiene a quién
  darle todo.
- **Quien crea un schema** desde la administración (`schemaAdmin`) recibe `<schema>.owner` y la vista
  `<schema>.default` (si es un usuario de la gateway; los roles de un token los dice el token). Los demás roles del
  schema se definen a mano.

### 3.4 Un usuario

- `views`: **una por schema** (`ilusor.auditoria`), con el formato de §3.1. Sin vista en un schema, **no entra a ese
  schema** (`403`), aunque tenga roles ahí (decisión 7). Dos vistas del mismo schema: error.
- `roles`: de schema (`ilusor.auditor`) y de Administración (`admin`).
- `context` (opcional): las variables del contexto de λORM (lo que leen los filtros de fila de la vista, los defaults,
  `writeValue`).
- `password` (opcional): para entrar con usuario y password. `keys` (opcional): sus API keys, con nombre (lo que se ve
  en la auditoría) y valor.
- Se definen en el YAML y desde la administración se crean, se editan y se borran, con la acción `roles` (decisión 4, §8).

### 3.5 El JWT

- El proveedor se define como hoy ([`JWT.md`](JWT.md) §2): `issuer`, `audience`, `jwksUri`, `algorithms`.
- `principal.name` (por defecto `sub`), `principal.views.claim` (por defecto `views`) y `principal.roles.claim` (por
  defecto `roles`) dicen de qué claims salen el usuario, sus vistas y sus roles, con el mismo formato que un usuario local (`[ilusor.auditoria]`, `[ilusor.auditor, admin]`); `context`,
  como hoy, de qué claims sale el contexto.
- Un token sin vista para el schema del pedido: `403` en ese schema. Un rol del token que la gateway no tiene: se
  ignora.

## 4. Lo que tiene un pedido

Al autenticar, el principal queda así (igual para los tres modos):

```ts
interface Principal {
  name: string                         // el usuario
  views: string[]                      // ilusor.auditoria, northwind.read
  roles: string[]                      // ilusor.auditor, admin
  context: Record<string, unknown>
  via: 'apikey' | 'bearer' | 'basic' | 'jwt'
}
```

- **Antes de un schema** (la administración, las sesiones): sus acciones son las de sus roles de Administración.
- **En un pedido a un schema**, con los roles de ese schema y la vista de ese schema:
  1. **La vista:** la suya en ese schema; sin ella, `403`. El cliente no la elige (`options.view` lo borra la gateway,
     como `context`).
  2. **El stage:** el que pide el cliente (`options.stage`), si alguno de sus roles del schema lo tiene; si no, `403`.
     Sin pedirlo, el primero de sus roles; si sus roles empiezan por stages distintos, el del schema si está
     permitido; si no, `403` (`choose a stage: default, reporting`).
  3. **Los accesos:** se **suman** los permisos de **sus roles del schema que tienen ese stage** (decisión 9): por
     entidad, `read` si alguno la da, `write` si alguno la da (con `relations` expandido).
  4. **Las acciones:** las de esos mismos roles, y las de sus roles de Administración.

| ana | Pide | Vista | Accesos |
| --- | --- | --- | --- |
| en `ilusor` | sin stage | `auditoria` | `default`: `auditor` + `supervisor`: todo en lectura; Orders y Orders.details rw; la acción `approve` |
| en `northwind` | sin stage | `read` | `default`: todo en lectura |
| en `iot` | cualquiera | — | `403`: no tiene vista en `iot` |
| en `ilusor` | stage `staging` | `auditoria` | `403`: ninguno de sus roles de `ilusor` lo tiene |

## 5. La vista y los permisos: dos controles

- **La vista dice qué existe:** solo se pueden armar queries con las entidades y propiedades que tiene la vista. Lo
  hace λORM: una entidad o propiedad excluida es `ViewError` (`403`). La vista también filtra las filas y enmascara.
- **Los permisos dicen qué se puede hacer** con lo que existe: leer o escribir cada entidad.

Los dos tienen que pasar. Un permiso sobre una entidad que la vista no tiene no la hace visible. Una entidad de la
vista sin permiso no se puede consultar.

Todo lo que describe el schema (`/schema`, `/domain`, `/entities`, `/typings`, MCP) muestra el dominio de la vista,
como hoy ([`VIEWS_BY_IDENTITY.md`](VIEWS_BY_IDENTITY.md) §3), **y además solo las entidades con algún acceso**: el
explorador del IDE y las herramientas de MCP no ofrecen lo que el usuario no puede leer ni escribir.

## 6. La evaluación de un query

Por la acción de cada sentencia:

| Acción | Necesita |
| --- | --- |
| `select` | **read** |
| `insert`, `update`, `updateAll`, `delete`, `deleteAll`, `bulkInsert`, `upsert`, `merge`, `bulkMerge` (toda sentencia que no es `select`) | **write** |

Las **entidades involucradas** y lo que necesita cada una (decisión 5):

- la entidad de cada **sentencia** (la raíz y la de cada `include`) necesita el acceso de su acción: en un `insert`
  con `include(p => p.details)`, write en `Orders` y write en `Orders.details`;
- los `include` de un `select` necesitan read;
- una entidad que solo se **navega** sin incluirse (`p.customer.country` en un `filter`, `p.customer.name` en un
  `map`) **no se chequea**: λORM no la informa (abajo). Es un hueco aceptado: la vista sigue limitando qué entidades y
  propiedades se pueden navegar.

```ts
Orders.update({ status: 'closed' }).filter(p => p.customer.country == 'AR')
// write Orders (Customers, solo navegada, no se chequea)

Orders.filter(p => p.id == id).include(p => [p.details, p.customer])
// read Orders, read Orders.details, read Customers
```

- Se evalúan **todas** antes de ejecutar; si falta alguna, `403` con todas las que faltan: `"ana" may not write
  Orders, read Orders.details (stage default)`. No se ejecuta nada.
- Vale igual en todos los transportes y operaciones que corren un query: `execute`, `execute-queued` (además de la
  acción `queue`), `plan`, los named queries, las suscripciones (read), el explorador del IDE.
- `script`: un script de 3xpr no se clasifica; necesita la acción `script`, y cada query que corre adentro se evalúa
  como uno suelto.
- Los comandos de stage (`push`, `drop`, `export`, `import`, `migrate`, `seed`) no son por entidad: necesitan su acción
  (`ddl`, `destructive`, `stageImport`) en ese stage, como hoy.

**Dónde:** la evaluación es de la gateway, no de λORM. λORM no sabe de usuarios, roles ni permisos; solo dice qué
toca el query (su metadata, sin ejecutarlo), y la gateway decide con eso. λORM ya hace su parte del control: la vista
(§5).

**Qué da hoy λORM** (verificado con `@lambdaorm/base` 3.11.1 y el schema `northwind`):

| Query | `metadata` | `model` |
| --- | --- | --- |
| `Orders.filter(…).include(p => [p.details, p.customer])` | `select` de `Orders`, con hijas `select` de `Orders.details` y de `Customers` | las propiedades de `Orders`, y `details` (tipo `Orders.details[]`) y `customer` (tipo `Customers`) con sus propiedades |
| `Orders.insert().include(p => p.details)` | `insert` de `Orders`, con hija `insert` de `Orders.details` | las propiedades de `Orders` y `details` con las suyas |
| `Orders.filter(p => p.customer.country == 'AR')` | `select` de `Orders` | las propiedades de `Orders` (sin `Customers`) |
| `Orders.map(p => ({ id: p.id, c: p.customer.name }))` | `select` de `Orders`, `columns: [id, c]` | `id`, `c` (string): no dice que `c` es `Customers.name` |
| `Orders.update(p => ({ orderDate: p.orderDate })).filter(p => p.customer.country == 'AR')` | `update` de `Orders`, `columns: [orderDate]` | `orderDate` |

- **Las sentencias y su acción** salen de `metadata`: la raíz y cada `include`, con su entidad (lo que hoy usa
  `classifyQuery`). Alcanza para el chequeo.
- **Las propiedades y las relaciones incluidas** salen de `model`: quedan para la auditoría; los permisos son por
  entidad y la vista ya limita las propiedades.
- **Lo que no dan:** una entidad que solo se navega sin incluirse. Se acepta: no se pide nada a core; si hace falta
  cerrarlo, λORM tendría que decir por sentencia las entidades que navega (ya las resuelve para los joins y la vista).

## 7. Lo que se elimina

- `authorization.permissions` y `authorization.roles` con stages y permisos: los permisos y los roles con stages son
  de cada schema (`orm.schemas[].authorization`); `authorization.roles` queda para los de Administración.
- `read` y `write` como acciones; `views`, `view`, `schemas`, `scope` y `locked` en los roles; `authorization.stages`;
  `orm.schemas[].roles`.
- `keys`, `tokens` y `users` dentro de los métodos `local` (las keys y las passwords son de `authorization.users`).
  `type: bearer` sigue, pero ya no tiene tokens propios: es otra forma de mandar la key de un usuario
  (`Authorization: Bearer <key>`, y el subprotocolo del WebSocket, que un navegador necesita porque no manda headers).
- `principal.permissions` en el método `jwt` (pasan a `principal.roles` y `principal.views`).
- `options.view` elegida por el cliente y el selector de vista del IDE.
- El código del modelo anterior (`domain/auth/roles.ts`: `grantInSchema`, `readRoleSchemas`…), sus tests,
  `/admin/scopes`, y lo que describen [`ROLE_SCOPES.md`](ROLE_SCOPES.md) y
  [`VIEWS_BY_IDENTITY.md`](VIEWS_BY_IDENTITY.md) §2 y §7 (quedan como historia, con una nota que apunta acá).

Una configuración con la forma vieja no arranca: el error dice dónde va cada cosa.

## 8. La administración

Sobre [`GATEWAY_STATE.md`](GATEWAY_STATE.md). Desde la administración se puede cambiar **todo**, con la acción `roles`
(de un rol de Administración, decisión 14): los usuarios, los roles de Administración y los roles y permisos de cada
schema, incluidos los del YAML.

- `GET/PUT/DELETE /admin/users[/{name}]`, `/admin/roles[/{name}]` (de Administración),
  `/admin/schemas/{path}/roles[/{name}]` y `/admin/schemas/{path}/permissions[/{name}]` (la ruta en un segmento:
  `iot%2Fv1`, `~` la raíz); `POST …/{name}/revert` vuelve a lo del YAML; `POST /admin/users/{name}/keys { name }` crea
  una key y la muestra una vez; `GET /admin/changes` la historia; `GET /admin/scopes` las vistas, los stages y las
  entidades de cada schema; `GET /admin/access` los métodos de entrada y las acciones de cada tipo de rol.
- Un `PUT` de un usuario: `password` nueva (se guarda su hash; sin ella, la que tenía), `keys` los nombres de las que
  conserva.
- Se crea, se edita y se borra cualquier usuario (sus vistas, sus roles, su contexto, su password, sus keys), cualquier
  rol y cualquier permiso. Ya no hay `locked`.
- Lo que viene del YAML y se cambia desde la administración queda en el estado de la gateway y prevalece sobre el
  YAML, también al reiniciar. Lo que se borra queda borrado aunque el YAML lo traiga. El panel marca qué difiere del
  YAML y permite volver a lo del YAML.
- Las keys y las passwords se guardan con hash; una key se muestra una sola vez, al crearla.
- Nadie se da a sí mismo un acceso o una acción que no tiene (`403`); nadie se quita `roles` si es el último que la
  tiene.
- Cada cambio, en `ConfigChanges` y en la auditoría (nunca una password ni una key); llega a las réplicas. La sesión de
  `management` de un usuario de la gateway toma sus roles y vistas del catálogo en cada pedido: un cambio vale enseguida,
  y un usuario borrado pierde sus sesiones.
- `GET /admin/me` (cualquier credencial): su usuario, cómo entró, sus vistas, sus roles de Administración y, por
  schema, sus roles con sus stages, los accesos por entidad y las acciones. El IDE lo muestra en la página de la
  connection.
### 8.1 El IDE

El árbol de cada connection (con la acción `roles` para Users, Security y el Security de cada schema):

```text
Administration
  Users                    los usuarios: sus vistas y sus roles, agrupados por schema; su contexto, su password, sus keys
  Security
    Authentication         los métodos (jwt, apikey, bearer, basic): qué toman, nunca un secreto
    Authorization
      Roles                los roles de Administración (cada uno, un hijo)
      Permissions          las acciones de la gateway (roles, observability, persist, schemaAdmin, sessionAdmin):
                           qué hace cada una y qué roles la tienen (solo lectura)
  Activity
    Sessions
    Writes that wait       las escrituras que esperan aprobación
  Observability
    Metrics · Logs · Traces
  Persistence
    Config · Connection
  Tools
<cada schema>
  Security
    Roles                  sus roles (cada uno, un hijo): stages, permisos, acciones, maxRows, approval
    Permissions            sus permisos (cada uno, un hijo): las entidades del schema con las casillas Lectura,
                           Escritura y Relaciones
```

- Al asignar roles y vistas a un usuario, aparecen agrupados por schema (una vista por schema).
- La historia de cambios (`ConfigChanges`) se ve en la página de cada usuario, rol y permiso.

## 9. Alternativas descartadas

- **Roles y permisos de la gateway con un `schema` en cada permiso:** un rol mezclaba schemas; por schema es más
  simple de leer y de administrar.
- **Roles y permisos en el `lambdaORM.yaml`:** quién recibe qué es del despliegue, no del modelo.
- **Acciones dentro del permiso:** mezcla dos cosas; el permiso queda solo para las entidades.
- **`relations` transitivo o con las padres:** en un dominio conectado abre casi todo sin querer.
- **El usuario local completa o reemplaza al token:** dos fuentes para lo mismo; con JWT, el IdP decide.
- **Una vista para todos los schemas, o la del schema por defecto:** cada schema tiene sus vistas; la vista es parte
  de la identidad.
- **Un schema nuevo sin roles:** quien lo crea no podía ni leer su `lambdaORM.yaml`; el `owner` lo resuelve.
- **Convivencia con el modelo anterior:** estamos en desarrollo; se reemplaza.

## 10. Decisiones

| # | Tema | Decisión |
| --- | --- | --- |
| 1 | Lo que no es leer o escribir | En el rol, `actions` aparte de `permissions` |
| 2 | Hasta dónde llega `relations` | Las hijas directas (`oneToMany`) |
| 3 | Una entidad explícita y además heredada por `relations` | Se suman los accesos |
| 4 | Dónde se definen los usuarios | En el YAML (`authorization.users`); desde la administración se edita todo con la acción `roles` |
| 5 | Qué entidades están involucradas | Las de las sentencias y sus includes, con la acción de cada una (de `metadata`). Las solo navegadas no se chequean: hueco aceptado, sin cambios en core |
| 6 | JWT de un usuario que también existe localmente | El token manda: no se miran los usuarios locales |
| 7 | La vista | Una por schema, del usuario o del token; sin vista en un schema, no entra a él |
| 8 | Varios schemas | Los roles y permisos son de cada schema, en `orm.schemas[].authorization`; los usuarios, de la gateway |
| 9 | Los permisos de un rol en un stage que no es suyo | No valen: en cada stage se suman los de los roles que lo tienen |
| 10 | Migración | Ninguna: se elimina lo anterior |
| 11 | Las acciones de la gateway (`roles`, `observability`, `persist`, `schemaAdmin`, `sessionAdmin`) | En roles de Administración (`authorization.roles`), sin schema |
| 12 | Cómo se nombra un rol o una vista de un schema | `schema.nombre`, cortado en el último punto; la raíz, `/.nombre` |
| 13 | Un schema nuevo | Tiene el rol `owner` (todo, sin definirlo); quien lo crea lo recibe con la vista `default`; los demás roles, a mano |
| 14 | Quién administra los roles y permisos de un schema | Solo la Administración (la acción `roles`) |
| 15 | Muchas entidades en un permiso | Patrones con `*`: `customer*`, `*detail`, `*stage*` (sin distinguir mayúsculas) |

## 11. Fases

1. Configuración: `orm.schemas[].authorization` (`permissions`, `roles`), `authorization.roles` (de Administración) y
   `authorization.users` (vistas, roles, contexto, password, keys); los métodos `local` y `jwt` nuevos; los errores de
   la forma vieja. Eliminar el modelo de `ROLE_SCOPES.md`.
2. El principal (§4) y la resolución de la vista, el stage y los accesos por schema.
3. La evaluación del query (§6): `classifyQuery` por entidad con `metadata`, y los `403` con lo que falta.
4. El dominio de la vista filtrado por los accesos: `/schema`, `/typings`, MCP.
5. La administración (§8) y los paneles del IDE.
6. Conformidad: los tres modos de entrada, un permiso con `relations`, un include de una entidad sin read,
   un stage sin permisos, un schema sin vista, en los cinco transportes. Los clientes (Node, Go, Rust, C#, Java) no
   cambian su API; sí la configuración de la suite.
7. Docs y wiki: `DATA_GATEWAY.md` §6, `JWT.md`, la nota en `ROLE_SCOPES.md` y `VIEWS_BY_IDENTITY.md`.

## 12. Criterios de aceptación

- Una API key o una password de un usuario que no existe: `401`. Un JWT válido de un usuario que no existe localmente
  entra con las vistas y los roles del token.
- Un usuario sin vista en un schema: `403` en ese schema, aunque tenga roles ahí; con vista y sin roles del schema:
  `403` en todo lo que lee o escribe.
- Con `ilusor.supervisor` (`ventas`: `Orders: { read, write, relations }`, `Customers: { read }`): insertar una orden
  con sus detalles funciona; `Customers.update(…)` es `403`; `Orders.filter(…).include(p => p.customer)` sin read en
  `Customers` es `403`; `Orders.filter(p => p.customer.country == 'AR')` sin read en `Customers` funciona (el hueco
  aceptado).
- Dos roles del schema con permisos distintos en el mismo stage suman sus accesos; un rol de otro stage o de otro
  schema no suma nada; un rol de Administración no da acceso a datos.
- Una propiedad o entidad que la vista excluye es `403` aunque un permiso la nombre; lo que el usuario no puede leer
  ni escribir no aparece en el dominio, los typings ni las herramientas de MCP.
- Un `options.view` o `options.context` mandado por el cliente no cambia nada.
