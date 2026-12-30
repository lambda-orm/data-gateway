# Example: an agent on Keycloak {#keycloak}

This guide connects an AI agent to the data of a product you already have installed, [Keycloak](https://www.keycloak.org),
without giving it the password of the database: it only reads what a role lets it, with the emails masked. Everything runs
on your machine with Docker, with invented users.

At the end, the agent answers questions such as *"Which disabled users still have the role `billing-admin`?"*.

## What you start {#start}

```sh
mkdir -p keycloak-agent/workspace && cd keycloak-agent
W=https://lambda-orm.github.io/wiki/ai/keycloak
curl -sO $W/docker-compose.yml
curl -sO $W/data-gateway.config.yaml
curl -sO $W/realm.json
curl -sO $W/grants.sql
curl -s $W/lambdaORM.yaml -o workspace/lambdaORM.yaml
docker compose up -d
```

| File | What it has |
| --- | --- |
| [docker-compose.yml](keycloak/docker-compose.yml) | PostgreSQL, Keycloak and the Data Gateway |
| [realm.json](keycloak/realm.json) | the realm `demo`, with three invented users |
| [lambdaORM.yaml](keycloak/lambdaORM.yaml) | the schema: six entities, their tables, a view and a role |
| [data-gateway.config.yaml](keycloak/data-gateway.config.yaml) | the user of the agent, `auditor`, and its key |
| [grants.sql](keycloak/grants.sql) | the user of the database, which reads six tables |

Keycloak creates its tables when it starts. When the first line answers, create the user of the database:

```sh
docker compose logs keycloak | grep "started in"
docker compose exec -T postgres psql -U keycloak < grants.sql
```

## What the agent may see {#role}

There are three barriers, each one narrower than the one before:

1. **The user of the database** reads six tables. The ones with passwords, sessions, tokens and secrets aren't among them:
   not even the gateway can read them.
2. **The schema** has those six entities and nothing else. For the agent, `Credentials` doesn't exist.
3. **The view and the role** mask the email and leave only the users, groups and roles of the realm `demo`:

```yaml
views:
  - name: identity
    entities:
      - name: Users
        properties:
          - { name: "*" }
          - { name: email, readExp: "maskEmail(email)" }
      - { name: "*" }
    roles:
      - name: auditor
        entities:
          - { name: Realms, readExp: "id == context.realm" }
          - { name: Users, readExp: "realmId == context.realm" }
          - { name: Groups, readExp: "realmId == context.realm" }
          - { name: Roles, readExp: "realmId == context.realm" }
          - { name: UserGroups, read: true }
          - { name: UserRoles, read: true }
```

`context.realm` is `demo` because the configuration of the gateway says so for the user `auditor`; the agent can't change
it. The role doesn't write: it has no `write: true`.

Check it before you connect the agent:

```sh
curl -X POST http://localhost:8080/execute -H "X-Api-Key: auditor-demo-key" -H "Content-Type: application/json" \
  -d '{"query": "Users.map(p => [p.username, p.email, p.enabled])"}'
```

```json
[{"username":"ana","email":"a**@example.com","enabled":true},
 {"username":"bruno","email":"b****@example.com","enabled":false},
 {"username":"carla","email":"c****@example.com","enabled":true}]
```

The administrator of Keycloak, who is in the realm `master`, isn't in the answer.

## Connect the agent {#connect}

With Claude Code:

```sh
claude mcp add --transport http keycloak http://localhost:8081/mcp --header "X-Api-Key: auditor-demo-key"
```

Other clients: [Connect an agent](Connect.md#other-clients). Then ask it:

> Which disabled users still have the role billing-admin?

The agent reads the entities, writes the query and runs it with `orm_execute`. This is the query that answers it, and its
result:

```typescript
UserRoles
  .filter(p => p.role.name == "billing-admin" && !p.user.enabled)
  .map(p => { user: p.user.username, email: p.user.email })
```

```json
[{"user":"bruno","email":"b****@example.com"}]
```

If it tries to change something, the gateway refuses it with `ForbiddenError`.

## On your own Keycloak {#yours}

- **Start from the catalogue.** λORM has the whole schema of Keycloak, with 101 entities and versions from 15.0 to 26.8, and
  50 sample queries: [Known products](../schema/KnownSchemas.md). Choose your version and only the entities you need.
- **Create a user of the database that only reads**, table by table, as in `grants.sql`, with a password of its own.
- **Use a copy or a replica** if you can, and never run `push`, `drop` nor `migrate` on that database.
- **Think about where the data goes.** What the agent reads goes to its model provider: names and usernames are personal
  data too. Mask them the same way if the agent doesn't need them.
- **To change something, use the API of Keycloak**, not its tables.

## Stop it {#stop}

`docker compose down -v` in the folder removes the containers and their data.

*Keycloak is open source software under the Apache 2.0 license. The names of the products belong to their owners; this
guide isn't made nor endorsed by the Keycloak project.*
