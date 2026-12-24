# Schemas conocidos de λORM en el Data Gateway (handoff desde lambdaorm-rust)

> **Para quien continúa (persona o sesión de Claude) en este repositorio.** Escrito el 2026-12-22 en la sesión de
> lambdaorm-rust que hizo el catálogo. Lo de λORM ya está publicado (0.1.21); acá queda lo que el gateway tiene que hacer
> para usarlo. **Hecho en el gateway**: λORM 0.1.21,
> y agregar un source desde un schema conocido, con su proyecto ([SOURCE.md §11](SOURCE.md#11-el-wizard-un-source-nuevo-y-entidades-desde-una-base)).
> Lo que dicen §4 y §5 es la propuesta original.

## 1. Qué hay publicado

> **Desde λORM 0.2.0** los schemas están en su propia librería, `lambdaorm-schemas`, y `lambdaorm` ya no los lleva. Los
> métodos son los mismos, en `KnownSchemas` en vez de `Orm` (§3).

`lambdaorm-schemas` trae dentro del binario los schemas de productos conocidos (Keycloak, Grafana, Odoo, Moodle…):

- 201 productos en 70 categorías, 221 schemas contando sus versiones. Las categorías tienen nombre en inglés
  (`identity`, `observability`, `erp_inventory`…).
- Desde λORM 0.1.22 son 274 productos: se suman los que se leen por su API HTTP (sufijo `_api`, 59) y por las tools de su
  servidor MCP (sufijo `_mcp`, 12), cada uno como un producto aparte del de su base.
- Desde λORM 0.1.23 son 389: 169 por su API y 16 por su servidor MCP.
- Cada schema trae su dominio, sus mappings, sus sources y sus stages, y un proyecto con 20 a 50 consultas de ejemplo,
  todas de lectura (`application.projects`).
- 153 tienen un stage por motor. `default` es el motor principal; los otros se llaman `mysql`, `sqlite` o `pg`.
- Los de productos reales se leyeron de la base que crea el producto. Otros son modelos genéricos de diseño propio: el
  README de su categoría lo dice.

El listado completo: `crates/lambdaorm-schemas/schemas/README.md` de
[lambdaorm-rust](https://github.com/lambda-orm/lambdaorm-rust), con un README por categoría.

## 2. Actualizar λORM

En `packages/data-gateway/Cargo.toml`, de `0.1.20` a `0.1.21`: `lambdaorm`, `lambdaorm-base`, `expr3`, `h3lp` y
`lambdaorm-cli`. Después `cargo update -p lambdaorm -p lambdaorm-base -p expr3 -p h3lp -p lambdaorm-cli`, y `cargo fmt`,
`clippy -D warnings` y `cargo test`. No se probó todavía compilar el gateway con la 0.1.21.

Lo que cambia para los schemas que el gateway ya sirve:

- MySQL y SQLite citan muchas más palabras reservadas (en MySQL, 199 más). Un nombre ya citado queda como está.
- MySQL: la fecha en cero (`0000-00-00`) se lee como null, y solo `TINYINT(1)` es booleano; antes lo eran otros
  `TINYINT`.
- El binario crece unos 2,6 MB.

Pendiente en λORM: `vector` sin comillas en MariaDB (`docs/pending/DIALECTS_PENDING.md` de lambdaorm-rust).

## 3. La API

Los tres son métodos de `lambdaorm_schemas::KnownSchemas`. El tercero necesita la feature `query`, que el gateway no usa.

```rust
use lambdaorm::QueryOptions;
use lambdaorm_schemas::{KnownSchemaFilter, KnownSchemas};

let schemas = KnownSchemas::new();

// 1. listar: Vec<KnownSchema { name, version, category, description }>, por categoría, nombre y versión
let known = schemas.list_schemas(&KnownSchemaFilter {
    category: Some("identity".into()),
    description: Some("%postgresql%".into()),
    ..KnownSchemaFilter::default()
});

// 2. traer uno: lambdaorm_base::Schema (sin versión, la más nueva). No lo carga
let schema = schemas.get_schema("keycloak", None)?;
let yaml = serde_yaml_ng::to_string(&schema)?;

// 3. todos como una base de datos (SQLite en memoria): otro Orm
let catalog = schemas.schema_catalog().await?;
let rows = catalog
    .execute(
        "Properties.filter(p => like(p.name, '%email%')).map(p => { schema: p.entity.schema.name, entity: p.entity.name }).page(1, 20)",
        h3lp::Value::Null,
        &QueryOptions::stage("default"),
    )
    .await?;
catalog.end().await?;
```

- **El filtro** combina todo lo dado, sin distinguir mayúsculas. `name`, `version` y `category` son exactos;
  `description` es un patrón LIKE (`%`, `_`). `KnownSchema` y `KnownSchemaFilter` son `Serialize` y `Deserialize`; el
  filtro rechaza los campos que no conoce.
- **`get_schema` trae el proyecto adentro**, con su contenido en vez de `file`: un `lambdaORM.yaml` hecho con él no
  necesita ningún otro archivo.
- **Un nombre o una versión que no están** dan el error `known schema … not found`: en REST, un 404.
- **Las entidades del catálogo:** `Schemas`, `Entities`, `Properties`, `Relations`, `Indexes`, `Enums` y `EnumValues`.
- **`schema_catalog()` arma la base en cada llamada**, leyendo los 221 schemas: unos 10 s en debug (en release no se
  midió). Conviene armarlo una vez, con el primer pedido, y guardarlo.

El ejemplo completo es `crates/lambdaorm-schemas/examples/known_schemas.rs`. En el CLI, lo mismo:

```sh
lambdaorm schemas list -c identity
lambdaorm schemas get keycloak > lambdaORM.yaml
lambdaorm schemas query 'Schemas.map(p => { name: p.name, category: p.category }).page(1, 20)'
```

## 4. Propuesta: qué hacer en el gateway

Va en `management` y no en los transportes de cada schema, porque el catálogo no es de ninguno.

### PR 1: listar y descargar

| Endpoint | Qué devuelve |
|---|---|
| `GET /admin/known-schemas?name=&version=&category=&description=` | la lista de `KnownSchema` |
| `GET /admin/known-schemas/{name}?version=` | el schema en YAML; sin versión, el más nuevo |

- Las rutas: el `match` de `admin()` en `src/infrastructure/http.rs`. La lógica: un módulo nuevo en
  `src/application/admin/`. El adaptador de `Orm` puede ser un `Orm::new()` compartido.
- Dos tools en `src/application/admin_mcp.rs`, por ejemplo `admin_known_schemas` y `admin_known_schema_get`, con su
  permiso en `tool_permissions`. `tool_catalog.rs` las toma de ahí para `/admin/access`.
- El tamaño: el YAML va de decenas de KB a cerca de 1 MB (Odoo y Moodle). La lista no trae el contenido; para un agente
  por MCP, el schema entero puede ser demasiado: conviene devolver un resumen y el YAML solo si lo pide.

### PR 2: crear un workspace a partir de uno

`create` (`src/application/admin/workspaces.rs`) ya recibe `copyOf` o `template`, y de `template` solo conoce `empty`.
Faltaría aceptar un schema conocido, por ejemplo:

```json
{ "path": "keycloak/v1", "knownSchema": { "name": "keycloak", "version": "26.4.6" } }
```

- El texto sale de `serde_yaml_ng::to_string(&orm.get_schema(…)?)`. Lo demás de `create` sirve igual.
- `empty_schema()` agrega la vista de los agentes de IA; un schema conocido no la trae. Está `add_agents_view`.
- La tool `admin_workspace_create` suma el parámetro.
- En el IDE: `createWorkspace` en `packages/ui/src/application/ports.ts` y `infrastructure/restAdminApi.ts`, y el diálogo
  del schema nuevo en `packages/ui/src/components/Workspace.tsx`.
- En `dgw`: `packages/cli`.

### Después: buscar dentro del catálogo

Con `schema_catalog()`: «qué productos tienen una entidad con tal nombre». Solo si se necesita.

## 5. Cuidados

- **No hacer `push`, `drop` ni `migrate` sobre la base de un producto:** su estructura es del producto. Los schemas lo
  dicen en los comentarios del YAML original, pero `get_schema` no conserva los comentarios: al crear el workspace, el
  gateway tendría que avisarlo o bloquear esos comandos.
- **Usar un usuario de la base que solo lea.** Las consultas de ejemplo solo leen, pero el schema permite escribir, y tiene
  todas las entidades del producto, incluidas las que guardan contraseñas y tokens. Antes de exponerlo hacen falta vistas
  y roles.
- **Las conexiones son variables de entorno:** `CNX_<SOURCE>`, y `CNX_<SOURCE>_MYSQL`, `_SQLITE` o `_PG` para los otros
  stages. Con el CLI, el schema carga sin ellas y solo falla la consulta que usa esa source (`its connection needs the
  environment variable CNX_…`). Falta comprobar que el workspace quede `ready` en el gateway en ese caso, y no `failed`.
- **La versión importa:** hay que elegir la del producto instalado; no siempre está la exacta.

## 6. Decisiones pendientes

1. El permiso para ver el catálogo: ¿cualquier credencial de `management` (los datos son públicos) o `schema.admin`?
2. ¿`knownSchema` como campo aparte, o `template: "keycloak@26.4.6"`?
3. Al crear, ¿dejar todos los stages o solo el del motor elegido?
4. ¿Bloquear los comandos que cambian la estructura en los workspaces creados así, o solo avisar?

## 7. Por dónde empezar

1. Rama nueva desde `main`; pasar λORM a 0.1.21 y correr las pruebas.
2. PR 1, con pruebas: listar con filtro, traer uno, versión inexistente (404) y credencial sin permiso.
3. Actualizar `packages/data-gateway/README.md` y su `CHANGELOG.md`, y sacar la versión nueva como dice `DEPLOY.md`.
4. PR 2, con las decisiones de §6 ya tomadas.
