# Roles and users of the agents

What an agent may do is decided by **the roles of its user**, as for a person. To make that easy, **every gateway comes
with the roles and the users of the AI agents**, ready to use: one role for each kind of work, in every schema, and one
user for each role. You only give each user a key.

## The roles and their users

| User | Role (in each schema) | For | Actions | Stages | maxRows |
| --- | --- | --- | --- | --- | --- |
| `agent-analyst` | `agents.analyst` | querying the data, the personal data masked | `script` | `default` | 5000 |
| `agent-developer` | `agents.developer` | the workbench and the projects: queries, scripts, diagrams, named queries, functions | `config.read`, `application.write`, `sourceCode.read`, `metadata.read`, `workbench.write`, `script`, `transaction` | `default` | 1000 |
| `agent-modeler` | `agents.modeler` | the domain, the mappings, the sources and the stages; `push` / `pull` with a preview | `config.write`, `domain.write`, `infrastructure.write`, `application.read`, `sourceCode.write`, `metadata.read`, `ddl`, `workbench.write`, `script`, `transaction` | all | 1000 |
| `agent-performance` | `agents.performance` | measuring queries (`orm_plan`, traces) and tuning indexes, mappings and sources | `config.read`, `domain.write`, `infrastructure.write`, `metadata.read`, `ddl`, `workbench.write`, `script`, `transaction`, `state.read` | all | 10000 |
| `agent-security` | `agents.security` | the views, their roles and the personal data (`pii`); it doesn't touch the databases | `config.read`, `domain.write`, `infrastructure.write`, `metadata.read`, `workbench.write` | `default` | 1000 |
| `agent-admin` | `default` + `agent_admin` (administration) | everything: the data unmasked and the administration of the gateway | all | all | — |

- The full name of a role is `<schema>.agents.<role>`: `northwind.agents.analyst`. Each user has its role **in every
  schema** the gateway serves, so one key reaches every schema (one MCP server each).
- **What they read is λORM's**: the view `agents` of the `lambdaORM.yaml`, every entity, read only, the personal data
  masked ([below](#the-view-agents)). What they may do besides reading are the actions of the gateway in the table.
- **None of them has `destructive` nor `approve`**, except `agent-admin`: a command that loses data (`drop`, a `push`
  that removes columns) is run by a person, and no agent approves writes.
- `agent-security` changes the model (`domain.write` to mark `pii`, `infrastructure.write` for the views) but not the
  databases: it has no `ddl`.
- The tools each role sees: *Administration › Security › Permissions* in the IDE, or
  [Tools](Tools.md). Roughly: analyst ≈ 30, security ≈ 45, modeler and performance ≈ 47, developer ≈ 50, admin all.

## Which role {#which-role}

| The agent has to… | Role |
| --- | --- |
| answer questions with the data, make reports | `agent-analyst` |
| write and save queries, scripts, diagrams, dashboards; add named queries and functions with their tests | `agent-developer` |
| review and change the model (entities, relations, enums, mappings, sources, stages) and bring the databases in step | `agent-modeler` |
| find slow queries and fix them (indexes, mappings, sources) | `agent-performance` |
| decide what each view and role sees, mark personal data | `agent-security` |
| anything, while you are setting it up or with a person watching | `agent-admin` |

Start with the smallest one that does the job. A session in Claude Code can have several servers, each with its own
key: `northwind-analyst` and `northwind-modeler`, for example.

## Keys {#keys}

The users of the agents **come without a key**: none of them can come in until you give it one.

- **From the environment of the gateway**: `DATA_GATEWAY_AGENT_ANALYST_KEY`, `…_DEVELOPER_KEY`, `…_MODELER_KEY`,
  `…_PERFORMANCE_KEY`, `…_SECURITY_KEY`, `…_ADMIN_KEY`. A user whose variable isn't defined has no key. Generate them as
  any secret (`openssl rand -hex 32`) and keep them with the other secrets of the deployment.
- **From the IDE**: *Administration › Security › Users*, the user, **Edit**, **Create a key**: a name, and its value, shown only
  once.

The agent sends it in `X-Api-Key` ([Connect an agent](Connect.md)). To cut an agent, disable its key (or its user):
the next request fails with `401`.

## In the view or in the role {#view-or-role}

What an agent sees is limited in two places, and **both can take away entities, take away properties, filter rows and mask
values**:

| | [View](../schema/Views.md) | [Role of the view](../schema/Roles.md) |
| --- | --- | --- |
| **Entities** | the ones in `entities`; the others don't exist | the ones in its `entities`, with `read` and `write` |
| **Properties** | `properties`, or `exclude: true` to take one away | `properties`, each with `read` and `write` |
| **Rows** | `filter` | `readExp` to read, `writeExp` to write |
| **Masks** | `readExp` in a property, or `pii: mask`, `hash` or `exclude` for all the personal data | `readExp` in a property: it wins over the view's |

Put in the view what holds for everyone who uses it, and in the role what changes from one to another. A role never gets an
entity or a property its view doesn't have.

```yaml
infrastructure:
  views:
    - name: support
      pii: mask                                              # view: masks what the domain marks with pii
      entities:
        - name: Customers
          properties:
            - { name: "*" }
            - { name: taxId, exclude: true }                 # view: this property doesn't exist
        - { name: Orders }                                   # view: and no other entity
      roles:
        - name: agent
          entities:
            - name: Customers
              readExp: 'country == context.country'          # role: only the rows of its country
              properties:                                    # role: only these properties
                - { name: name, read: true }
                - { name: email, read: true }
                - { name: country, read: true }
                - { name: phone, readExp: 'maskLeft(phone, 2)' }   # role: its own mask
            - { name: Orders, read: true }
```

The property that filters the rows (`country`) has to be among the ones the role sees. The country of each user is in its
[context](../schema/Context.md), which the agent can't change.

## The view `agents` {#the-view-agents}

The roles `agents.*` are roles **of a view of λORM**, `agents`. A new workspace is created with it; for one that doesn't
have it:

- **IDE**: *Administration › Security › Roles by schema*, the schema, **Add the view agents**;
- **MCP**: the tool `model_agents_view` (with `infrastructure.write`; `agent-security` has it);
- **REST**: `POST /admin/workspaces/{path}/agents-view` of management.

It adds to `infrastructure.views` of the `lambdaORM.yaml`:

```yaml
    - name: agents
      description: 'What the AI agents see: every entity, the personal data masked (the properties with pii)'
      pii: mask
      entities:
        - name: "*"
      roles:
        - name: security
          entities:
            - { name: "*", read: true }
        - name: modeler
          entities:
            - { name: "*", read: true }
        # … developer, performance, analyst
```

Without the view the roles read nothing (every query answers `may not read`), but keep their actions: the security
agent can add it.

### Mark the personal data

`pii: mask` hides only the properties the domain marks with `pii` ([Personal data](../schema/Views.md#personal-data-pii)):

```yaml
domain:
  entities:
    - name: Customers
      properties:
        - { name: email, pii: email }      # maskEmail
        - { name: phone, pii: phone }      # maskLeft(x, 4)
        - { name: name, pii: name }        # maskRight(x, 1)
        - { name: taxId, pii: id }
```

`model_review` warns of a schema whose views mask but whose domain marks nothing (`piiUnmarked`). What is not a
property with `pii` (an embedding, a JSON with people in it, a signature) is left out of the view by hand:

```yaml
      entities:
        - name: "*"
        - name: Profiles
          properties:
            - { name: "*" }
            - { name: embedding, exclude: true }
```

!!! note "Encrypted properties"
    A `pii` property read through `readValue` (an encrypted column) comes as `null` to a view that masks: the mask is
    applied to the column, not to what `readValue` gives. Nothing leaks, but the agent doesn't see that there is a value.

## Your own roles

The roles of the agents are a starting point, not a limit:

- **The configuration wins**: a role or a user of the configuration with the same name replaces the gateway's, and
  what is changed in the IDE is kept in its state, as any other role.
- `authorization.agents: false` leaves out the users and `agent_admin`; `orm.schemas[].authorization.agents: false`
  leaves out the roles of that schema.
- A role of your own for an agent is a role as any other ([Security](../data-gateway/Security.md#roles)): a view of
  λORM for what it reads and writes, and the gateway's `actions`, `stages` and `maxRows`.

```yaml
orm:
  schemas:
    - path: shop
      authorization:
        roles:
          shop.agents.analyst: { maxRows: 500 }                     # less than the gateway's
          shop.support.agent: { actions: [ script ], stages: [ default ] }
authorization:
  users:
    support-bot: { roles: [ shop.support.agent ], keys: [ { name: bot, value: $SUPPORT_BOT_KEY } ] }
```

In the IDE the roles and users of the agents are marked *Of the AI agents (the gateway)*.
