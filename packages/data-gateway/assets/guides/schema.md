# The lambdaORM.yaml, for an agent

The schema of λORM is one YAML file, `lambdaORM.yaml`, in the workspace of the schema. Read it with `model_get`, change
one element with `model_patch` (it keeps the rest of the file and its comments), check a whole text with
`model_validate`. The full reference: `lambdaorm://docs/schema/SchemaDefinition`.

## Sections

| Section | What it holds | Changes with |
| --- | --- | --- |
| `domain.enums` | Enums: `name`, `values: [{ name, value, description }]` | `model_patch` at `["domain", "enums", <name>]` |
| `domain.entities` | Entities: `name`, `primaryKey`, `uniqueKey`, `properties`, `relations`, `indexes`, `constraints`, `extends`, `abstract`, `description` | `["domain", "entities", <name>]` |
| `domain.abstracts` | Bases other entities `extends` (audit columns, a tenant key) | `["domain", "abstracts", <name>]` |
| `application.projects` | Projects: named queries, scripts, functions, listeners, tasks (often a file each) | the `project_*` tools |
| `infrastructure.mappings` | How each entity is stored: table (`mapping`), columns (`mapping`, `dbType`), `sequence`, `filter` | `["infrastructure", "mappings", <mapping>, "entities", <entity>]` |
| `infrastructure.sources` | Databases: `name`, `dialect`, `mapping`, `connection` (a `${VARIABLE}`: never write a secret), `backup` (where its backups go) | `["infrastructure", "sources", <name>]` |
| `infrastructure.stages` | Which source each entity uses: `sources: [{ name, condition }]`, the first whose condition is true | `["infrastructure", "stages", <name>]` |
| `infrastructure.views` | What each role reads and writes: `roles: [{ name, entities: [{ name, read, write, readExp, writeExp }] }]` | `["infrastructure", "views", <name>]` |

## A property

`name`, `type` (`string` · `integer` · `decimal` · `boolean` · `dateTime` · `date` · `time` · `json` · `point` ·
`vector`; `string` by default), `length` (texts), `required`, `autoIncrement`, `enum`, `default` (an expression),
`readExp`, `readValue` / `writeValue` (computed or encrypted), `pii`, `description`.

## A relation

`name`, `from` (a property of this entity, or a list), `entity` (the related one), `to` (its property, or a list as long
as `from`), `type`, `target`, `weak`, `composite`, `description`.

- `oneToMany`: many of this entity, one of `entity` (an order → its customer); returns one object. The default.
- `manyToOne`: many of `entity` for this one (a customer → its orders); returns a list; always weak.
- `oneToOne`: one and one.
- `target`: the name of the inverse relation λORM adds to `entity` (`oneToMany` → `manyToOne`). Without it, `entity`
  can't navigate back.
- `weak`: `push` creates no foreign key (entities in different sources, or across schemas).
- `to` must be a property of `entity` (with its key of several fields, both lists, paired in order).

## model_patch

```json
{ "op": "add", "at": ["domain", "entities", "Orders", "properties"], "value": { "name": "notes", "type": "string", "length": 500, "description": "Free notes" } }
{ "op": "set", "at": ["domain", "entities", "Orders", "description"], "value": "An order of a customer" }
{ "op": "rename", "at": ["domain", "entities", "Orders", "properties", "notes"], "to": "remarks" }
{ "op": "remove", "at": ["domain", "entities", "Orders", "relations", "legacy"] }
```

- `at` is a path of names: list items by their `name`, object keys as they are.
- Before `rename` or `remove`, `model_references` says what refers to it (`rename` renames those too).
- A change that leaves the schema invalid is not saved: its `issues` say why. `expected` (what it was when read) makes
  it fail with 412 if someone changed it meanwhile.
- The model changes, the databases don't: `command_preview` with `push` shows the DDL (and what loses data);
  `command_run` with its `previewId` applies it. In a team, a reviewed SQL script may be the way instead (`push -o`).

## To evaluate a model

`model_review` gives a checklist (wrong references, keys, descriptions, lengths, relations without a target).
`schema_search` / `schema_describe` read entities compactly; `schema_mappings`, `schema_stages` and `schema_sources`
say where each entity is stored.
