# MCP prompts: candidates

Working list. While we work on a schema through the MCP, every task that repeats, or that an agent
without context would get wrong, is written here as a candidate prompt. When the list is settled
they are built (gateway prompts + the IDE's AI › MCP › Prompts page shows them on its own).

Each candidate: name, arguments, what the agent must do, and where it came from.

## Built

| Name | Arguments | What it does |
|------|-----------|--------------|
| `start` | `task` (optional) | The guide `lambdaorm://guide/start` + the schema's entities + the task. |
| `explore-entity` | `entity` | `schema_describe` the entity, its relations both ways, enums, constraints; read a few rows; explain it in plain words. |
| `ask` | `question` | Turn a question in natural language into a λORM expression: find the entities, `orm_plan` it, then `orm_execute`; show the expression with the answer. |
| `from-sql` | `sql` | Translate SQL into λORM, check it with `orm_plan`, run it only if it reads. |
| `model-change` | `change` | Propose a model change as a preview (never applied), with the DDL `orm_plan` would produce and what it breaks. |
| `case-queries` | `folder` (optional: all) | For each case of the workbench (a folder with a diagram) that has no query: pick its root entity (the one the others hang from), write a query `Root.include(...).map(...)` with its main relations and only the significant fields (names, numbers, statuses, dates, amounts; no audit columns, no snapshots/JSON); each child `map` keeps its key to the parent; sort by number/date when there is one. Check each with `orm_execute` + `.page(1, 3)` and, when there are no rows, with `orm_plan`; save them with `workbench_save` in the case's folder, with a description. |
| `mock-stage` | `name`, `dialect` (default the main one), `rows` (default 6) | A stage with ONE source that holds every entity (one mapping extending the base mapping, document entities as tables), `push` it, then sample data for all: copy what another stage has (newest N of the big ones), generate the rest in the order of the foreign keys (a cycle broken by an optional field set after; self references after), values by property name and type that pass the constraints (E.164 phones, ranges in order, enums, uuid columns), remap auto-increment keys; end by counting rows per entity — none empty. Needs a `stage_import` that sorts cycles (Ilusor's L60) to be short. |

## How they are built

Every prompt is generic: it is about what can be asked of **any** schema, never about one schema in
particular (no entity names, no domain of its own). The schema comes in only at run time, from the
tools (`schema_search`, `schema_describe`, …) or from what the prompt adds itself (e.g. `start`
appends the schema's entities).

Each prompt is one markdown file in the gateway's `assets/prompts/` folder (embedded like
`assets/guides/`), with a header giving its name, title, description and arguments, and a body with
`{{argument}}` placeholders. `prompts/list` and `prompts/get` read that folder: adding a prompt is
adding a file, no code (data-gateway 9.32.0).

## Candidates

| Name | Arguments | What the agent must do | Origin |
|------|-----------|------------------------|--------|

When working on a real schema (Ilusor) a task that repeats is written here **in general terms**: what
was asked of the schema, not the schema's names.

## Notes

