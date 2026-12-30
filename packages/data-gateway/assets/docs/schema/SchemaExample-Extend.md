# Extend

This page shows how to reuse definitions with the `extends` key.

With `extends`, an element of the schema inherits the definition of another one. Enums, entities, mappings and entity mappings can be extended.

## Extend Entity

In this schema, the entities `Countries` and `States` extend the abstract entity `Positions`, so both get the properties `latitude` and `longitude`.
An entity does not need to be abstract to be extended; an abstract entity is only a base and has no table.

![schema](images/schema2.svg)

```yaml
domain:
  entities:
    - name: Positions
      abstract: true
      properties:
        - name: latitude
          length: 16
        - name: longitude
          length: 16
    - name: Countries
      extends: Positions
      primaryKey: ["iso3"]
      uniqueKey: ["name"]
      properties:
        - name: name
          required: true
        - name: iso3
          length: 3
          required: true
      relations:
        - name: states
          type: manyToOne
          composite: true
          from: iso3
          entity: States
          to: countryCode
    - name: States
      extends: Positions
      primaryKey: ["id"]
      uniqueKey: ["countryCode", "name"]
      properties:
        - name: id
          type: integer
          required: true
        - name: name
          required: true
        - name: countryCode
          required: true
          length: 3
      relations:
        - name: country
          from: countryCode
          entity: Countries
          to: iso3
infrastructure:          
  sources:
    - name: source1
      dialect: MySQL
      connection:
        host: localhost
        port: 3306
        user: test
        password: test
        database: test
```

## Several bases and domain.abstracts

The abstract entities can go in `domain.abstracts`, and an entity can extend several
of them. Here `Areas` takes the audit of `Audited` and the location of `Located`, and only says the `target` of the
inherited relation `location`:

```yaml
domain:
  abstracts:
    - name: Audited
      properties:
        - { name: createdAt, type: dateTime }
        - { name: updatedAt, type: dateTime }
    - name: Located
      properties:
        - { name: locationId, type: integer, required: true }
      relations:
        - { name: location, from: locationId, entity: Locations, to: id, weak: true }
  entities:
    - name: Locations
      primaryKey: [id]
      properties:
        - { name: id, type: integer, required: true }
        - { name: name }
    - name: Areas
      extends: [Audited, Located]
      primaryKey: [id]
      properties:
        - { name: id, type: integer, required: true }
        - { name: name }
      relations:
        - { name: location, target: areas }
```

In the completed schema (`dgw schema domain`), `Areas` keeps its `extends`, the inherited properties go
first, each inherited property and relation says where it comes from, and the relation `location` keeps the `weak` of
`Located`. The abstract entities stay in `domain.abstracts` (abridged):

```yaml
domain:
  entities:
    - name: Areas
      extends: [Audited, Located]
      properties:
        - name: createdAt
          inheritedFrom: Audited
        - name: updatedAt
          inheritedFrom: Audited
        - name: locationId
          inheritedFrom: Located
        - name: id
        - name: name
      relations:
        - name: location
          entity: Locations
          weak: true
          target: areas
          inheritedFrom: Located
    # ...
  abstracts:
    - name: Audited
    - name: Located
```

The rules (keys, constraints, indexes, the order of the bases) are in
[Abstract and extends in Entity](SchemaDefinition-Domain.md#abstract-and-extends-in-entity).

Two bases that give a property or a relation with the same name and a different definition are an error
(`entity Customers: property note comes from two bases…`), unless the entity says it again; the same one through two
bases (both extend `Audited`) is not. The abstract entities of `domain.abstracts` have no table: `push` creates only the
tables of the entities.

## Extend mappings

Mappings and entity mappings are extended in the same way. See [Abstract and extends in Entity Mapping](SchemaDefinition-Infrastructure.md#abstract-and-extends-in-entity-mapping), and the mapping `mongoDb`, which extends the mapping `default`, in the [Listener example](SchemaExample-Listener.md#listener-example).

An entity of a mapping takes the mapping of the abstracts its entity extends, in the same order as the domain, and a
mapping can extend several mappings (`extends` is one name or a list): the entities of each one, in order; its own win,
then the ones of the first. A missing mapping or a cycle is an error that names the mapping.

```yaml
domain:
  abstracts:
    - name: Address
      properties: [{ name: street, length: 100 }, { name: city, length: 50 }]
    - name: Coordinates
      properties: [{ name: latitude, type: decimal }, { name: longitude, type: decimal }]
  entities:
    - name: Customers
      extends: [Address, Coordinates]
      primaryKey: [id]
      properties: [{ name: id, type: integer }, { name: name, length: 80 }]
infrastructure:
  mappings:
    - name: postal
      entities: [{ name: Address, properties: [{ name: street, mapping: addr_street }, { name: city, mapping: addr_city }] }]
    - name: geo
      entities: [{ name: Coordinates, properties: [{ name: latitude, mapping: lat }, { name: longitude, mapping: lng }] }]
    - name: crm
      extends: [postal, geo]
      entities: [{ name: Customers, mapping: customers }]
```

The table `customers` of the mapping `crm` has the columns `addr_street`, `addr_city`, `lat`, `lng`, `id` and `name`.
What the entity of a mapping says of an inherited property (`{ name: street, mapping: cust_street }`) wins; the rest of
the abstract's mapping stays.

### A mapping with the abstracts

The columns of the abstracts can be written once, in a mapping that the others extend. The mapping `postgres` has only
`Audited`, so no source uses it; `catalog` extends it. In `catalog`, `Brands` gets `created_at` and `created_by`
although `Catalog`, the abstract between `Brands` and `Audited`, has no entity in the mapping (since
`@lambdaorm/base` 6.2.0). The mapping `documents` (a MongoDB, for example) doesn't extend `postgres`: `Quotes` keeps
`createdAt` and `createdBy`, the names of the properties.

```yaml
domain:
  abstracts:
    - name: Audited
      properties: [{ name: createdAt, type: dateTime }, { name: createdBy, length: 128 }]
    - name: Catalog
      extends: Audited
      properties: [{ name: code, length: 64 }]
  entities:
    - name: Brands
      extends: Catalog
      primaryKey: [code]
      properties: [{ name: title, length: 80 }]
    - name: Quotes
      extends: Audited
      primaryKey: [id]
      properties: [{ name: id, length: 36 }]
infrastructure:
  mappings:
    - name: postgres
      entities: [{ name: Audited, properties: [{ name: createdAt, mapping: created_at }, { name: createdBy, mapping: created_by }] }]
    - name: catalog
      extends: postgres
      entities: [{ name: Brands, mapping: cat_brands }]
    - name: documents
      entities: [{ name: Quotes, mapping: quotes, properties: [{ name: id, mapping: _id }] }]
```

## Labs

- [CLI - extend model](https://github.com/lambda-orm/data-gateway-labs/tree/main/labs/cli/02-extend-model)
