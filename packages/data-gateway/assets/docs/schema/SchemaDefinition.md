# Definition

This page is the reference of the schema file (`lambdaORM.yaml`): its structure and every key of its `domain`, `application` and `infrastructure` sections, with an example for each.
Use it when you write or review a schema; for a first contact, start with [Schema Use](Schema-Use.md) and the [Basic example](SchemaExample-Basic.md).

The schema holds all the configuration the ORM needs. It separates the business model (**domain**) from the persistence of the data (**infrastructure**):

- In the domain, the entities and enums that represent the business model are completely clean, without any attribute that couples them to persistence.
- All queries are written against the business model, so they are decoupled from the physical model of the data.
- In the infrastructure, everything needed to store and read the data in the different sources is defined.

The schema can be written in a YAML or JSON file; the gateway loads it from its workspace (see [Schema Use](Schema-Use.md)).

All the expressions used to define conditions and actions are evaluated by the expression engine [3xpr](https://www.npmjs.com/package/3xpr) (see [Expressions on Schema](SchemaDefinition-Expressions.md)), and any value can come from an environment variable (see [Environment Variables](SchemaDefinition-EnvironmentVariables.md)).

## Structure

```yaml
name: string
description: string
version: string
domain:
  enums:
    - name: string
      extends: string
      abstract: boolean
      description: string
      values:
        - name: string
          value: any
          description: string
  entities:
    - name: string
      abstract: boolean
      extends: string | string[]
      singular: string
      view: boolean
      primaryKey: string[]
      uniqueKey: string[]
      required: string[]
      description: string
      properties:
        - name: string
          type: string | integer | decimal | boolean | dateTime | date | time | json | point | vector
          length: number
          required: boolean
          autoIncrement: boolean
          view: boolean
          enum: string
          key: string
          pii: email | phone | card | id | name | string
          default: expression
          readExp: expression
          readValue: expression
          writeValue: expression
          description: string
      indexes:
        - name: string
          fields: string[]
          unique: boolean
          type: string
          distance: cosine | l2 | ip
      relations:
        - name: string
          type: oneToMany | manyToOne | oneToOne
          from: string | string[]
          entity: string
          to: string | string[]
          composite: boolean
          weak: boolean
          target: string
          description: string
      constraints:
        - message: string
          condition: expression
      observability:
        trace: expression
  abstracts:              # the same keys as entities
    - name: string
application:
  projects:
    - name: string            # the prefix of its listeners and tasks: <project>.<name>
      file: string            # the file of the project (or content: [...] here)
infrastructure:
  mappings:
    - name: string
      extends: string
      entities:
        - name: string
          mapping: string
          abstract: boolean
          extends: string
          sequence: string
          filter: expression
          http: object
          grpc: object
          mcp: object
          properties:
            - name: string
              mapping: string
              readMappingExp: expression
              dbType: string
              previousMapping: string
  sources:
    - name: string
      dialect: MySQL | PostgreSQL | SQLjs | MongoDB | Http | Grpc | Mcp | …   # every dialect: Engines
      mapping: string
      connection: object | string | environment variable
  stages:
    - name: string
      sources:
        - name: string
          condition: expression
      seed: string[]
  views:
    - name: string
      pii: mask | hash | exclude
      description: string
      entities:
        - name: string
          childs: boolean
          filter: expression
          description: string
          properties:
            - name: string
              exclude: boolean
              readExp: expression
              default: expression
              type: string
              length: number
              description: string
          relations:
            - name: string
              description: string
      roles:
        - name: string
          extends: string
          description: string
          entities:
            - name: string
              read: boolean
              write: boolean
              readExp: expression
              writeExp: expression
              properties:
                - name: string
                  read: boolean
                  write: boolean
                  readExp: expression
                  writeExp: expression
  paths:
    src: string
    state: string
    domain: string
    logs: string
  outbox:
    entities: string[]
    actions: string[]
    condition: expression
    maxAttempts: number
  migrations: {}
  crossSource:
    maxRows: number
  observability: object
  queue:
    config: object
    consumers:
      - name: string
        config: object
        subscribe: object
        execute: expression
```

## Main sections

| Key            | Description                                                                                  |
|:---------------|:---------------------------------------------------------------------------------------------|
| name           | A name for people (λORM does not use it).                                                    |
| description    | What the schema is for (λORM does not use it).                                               |
| version        | The version of the schema.                                                                   |
| domain         | The business model: enums and entities.                                                      |
| application    | The projects of the application: queries, scripts, listeners, tasks and functions (see [Application](SchemaDefinition-Application.md)). |
| infrastructure | How and where the data is stored: mappings, sources, stages, views, and the optional services (outbox, migrations, observability). |

## Domain

The entities and enums of the business model have a page of their own: [Domain](SchemaDefinition-Domain.md).

- [Enum](SchemaDefinition-Domain.md#enum){#enum .moved}
    - [Enum example](SchemaDefinition-Domain.md#enum-example){#enum-example .moved}
- [Entity](SchemaDefinition-Domain.md#entity){#entity .moved}
    - [Abstract and extends in Entity](SchemaDefinition-Domain.md#abstract-and-extends-in-entity){#abstract-and-extends-in-entity .moved}
    - [Set Entity as view](SchemaDefinition-Domain.md#set-entity-as-view){#set-entity-as-view .moved}
- [Property](SchemaDefinition-Domain.md#property){#property .moved}
    - [Property types](SchemaDefinition-Domain.md#property-types){#property-types .moved}
    - [Set Property as view and readExp](SchemaDefinition-Domain.md#set-property-as-view-and-readexp){#set-property-as-view-and-readexp .moved}
    - [Default value in Property](SchemaDefinition-Domain.md#default-value-in-property){#default-value-in-property .moved}
    - [Read and write value in Property](SchemaDefinition-Domain.md#read-and-write-value-in-property){#read-and-write-value-in-property .moved}
    - [Key value in Property](SchemaDefinition-Domain.md#key-value-in-property){#key-value-in-property .moved}
- [Index](SchemaDefinition-Domain.md#index){#index .moved}
- [Relation](SchemaDefinition-Domain.md#relation){#relation .moved}
    - [Relation of several fields](SchemaDefinition-Domain.md#relation-of-several-fields){#relation-of-several-fields .moved}
    - [Target relation](SchemaDefinition-Domain.md#target-relation){#target-relation .moved}
- [Constraint](SchemaDefinition-Domain.md#constraint){#constraint .moved}

## Application

The application is a list of projects, each one in its own file:

```yaml
application:
  projects:
    - name: Crm
      file: projects/crm.yaml
```

| Key      | Description                                                                                            |
|:---------|:-------------------------------------------------------------------------------------------------------|
| projects | The projects: `name` (an identifier, the prefix of its listeners and tasks) and `file` (relative to the schema), or their `content` written here. |

A project has folders and elements: [queries](SchemaDefinition-Application.md#queries),
[scripts](SchemaDefinition-Application.md#scripts), [listeners](SchemaDefinition-Application.md#listeners), [tasks](SchemaDefinition-Application.md#tasks) and the
[expression](SchemaDefinition-Application.md#expression-functions), [dialect](SchemaDefinition-Application.md#dialect-functions)
and [transformation](SchemaDefinition-Application.md#transformation-functions) functions. See
[Application](SchemaDefinition-Application.md).

## Infrastructure

How and where the data is stored has a page of its own: [Infrastructure](SchemaDefinition-Infrastructure.md).

- [Mapping](SchemaDefinition-Infrastructure.md#mapping){#mapping .moved}
    - [Entity Mapping](SchemaDefinition-Infrastructure.md#entity-mapping){#entity-mapping .moved}
        - [Abstract and extends in Entity Mapping](SchemaDefinition-Infrastructure.md#abstract-and-extends-in-entity-mapping){#abstract-and-extends-in-entity-mapping .moved}
        - [Filter in Entity Mapping](SchemaDefinition-Infrastructure.md#filter-in-entity-mapping){#filter-in-entity-mapping .moved}
    - [Property Mapping](SchemaDefinition-Infrastructure.md#property-mapping){#property-mapping .moved}
        - [Column type in Property Mapping](SchemaDefinition-Infrastructure.md#column-type-in-property-mapping){#column-type-in-property-mapping .moved}
        - [Rename a column with previousMapping](SchemaDefinition-Infrastructure.md#rename-a-column-with-previousmapping){#rename-a-column-with-previousmapping .moved}
        - [Read expression in Property Mapping](SchemaDefinition-Infrastructure.md#read-expression-in-property-mapping){#read-expression-in-property-mapping .moved}
- [Source](SchemaDefinition-Infrastructure.md#source){#source .moved}
    - [Set connection in Source](SchemaDefinition-Infrastructure.md#set-connection-in-source){#set-connection-in-source .moved}
- [Stage](SchemaDefinition-Infrastructure.md#stage){#stage .moved}
    - [Source Rule](SchemaDefinition-Infrastructure.md#source-rule){#source-rule .moved}
    - [Condition on Source Rule](SchemaDefinition-Infrastructure.md#condition-on-source-rule){#condition-on-source-rule .moved}
    - [Catch-all source](SchemaDefinition-Infrastructure.md#catch-all-source){#catch-all-source .moved}
- [View](SchemaDefinition-Infrastructure.md#view){#view .moved}
    - [Entity View](SchemaDefinition-Infrastructure.md#entity-view){#entity-view .moved}
    - [Property View](SchemaDefinition-Infrastructure.md#property-view){#property-view .moved}
        - [Exclude in Property View](SchemaDefinition-Infrastructure.md#exclude-in-property-view){#exclude-in-property-view .moved}
        - [Read expression in Property View](SchemaDefinition-Infrastructure.md#read-expression-in-property-view){#read-expression-in-property-view .moved}
    - [Role](SchemaDefinition-Infrastructure.md#role){#role .moved}
- [Paths](SchemaDefinition-Infrastructure.md#paths){#paths .moved}
- [Outbox](SchemaDefinition-Infrastructure.md#outbox){#outbox .moved}
- [Migrations](SchemaDefinition-Infrastructure.md#migrations){#migrations .moved}
- [Cross source](SchemaDefinition-Infrastructure.md#cross-source){#cross-source .moved}
- [Observability](SchemaDefinition-Infrastructure.md#observability){#observability .moved}
- [Queue](SchemaDefinition-Infrastructure.md#queue){#queue .moved}
