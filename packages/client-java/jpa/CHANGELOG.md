# Changelog

## 0.6.0 (not published yet)

- **License:** from this version, the Elastic License 2.0, as the gateway, instead of the MIT License: free also in commercial products and
  in production, but not to provide it to third parties as a hosted or managed service. The versions before keep the MIT License.
- The jars have their `LICENSE`, in `META-INF`.

## 0.5.0 (2026-12-30)

- **Faster reads**, and with less memory: the entities are made while the rows arrive, and the copy of their state only when a commit
  has to compare it. It needs the Java client 0.12.0, which it brings; with a gateway without the rows in binary it is faster too, but less.
- **A collection a query read that has nothing is empty**: it was read again, 50 entities at a time, the first time it was used.
- **`getReference` doesn't read the entity**: it is read the first time one of its methods is called, but the getter of its id. Saving
  1 000 orders with their customers by `getReference` no longer reads 1 000 customers.
  - **What changes for your code**: one that is not there is an `EntityNotFoundException` when it is used, not at `getReference`. If it is
    only set in a relation, the foreign key fails at the commit. Used when its `EntityManager` is closed: `LazyInitializationException`.
  - It is an instance of a subclass, as with Hibernate: `getClass()` is not the one of the entity, not even after it is read
    (`PersistenceUnitUtil.getClass`, 3.2, says it), so compare with `instanceof` in `equals`.
  - Some classes are read at once, as before. See **References** in the README.
  - It brings a dependency: ByteBuddy.
- **`getResultStream` reads by batches of 1 000**, without the whole result in memory. Clear the `EntityManager` from time to time, as
  with any provider. As a list, as before: in an interactive transaction, with a lock, in a native query and over MCP.
- **From the second time a collection `LAZY` is used, it is read for up to 1 000 entities** (50 the first time). With
  `lambdaorm.gateway.batchSize`, always that many.

## 0.4.0 (2026-12-25)

- **The hint `lambdaorm.gateway.readOnly` of a query**: its entities are only to read. The context keeps no copy of their state, so
  they take less memory, and their changes are not written. See **Large reads** in the README.
- **A result is no longer whole in memory as JSON**: each entity is made as its row is read from the answer. 100 000 rows of 16
  columns, with 512 MB of heap, were an `OutOfMemoryError` and now fit.
- It needs the Java client 0.11.0, which it brings.

## 0.3.0 (2026-12-25)

- **`lambdaorm.gateway.lazyToOne=true`** (`false` by default): a relation to one `LAZY` waits, and is not read with its
  entity. See **LAZY** in the README: its field is `null` until a `JOIN FETCH`, an entity graph or
  `PersistenceUnitUtil.load` reads it.
- An entity read takes about a third less memory in the persistence context (from 3 283 to 2 200 bytes for one of 16
  fields), and a result lets go of each row when its entity is made.

## 0.2.3 (2026-12-25)

- **A column mapped twice, as a field and as a relation, is written by the one that isn't read only.** With the usual
  `Integer custKey` and `@ManyToOne @JoinColumn(insertable = false, updatable = false)`, an insert left the key out and an
  update lost its change without a warning; the other way (the field read only, the relation writes) an insert left it
  out too.
- `insertable = false` and `updatable = false` hold in a subclass, for its fields and for those of its parent.

## 0.2.2 (2026-12-14)

- `remove` with a cascade `REMOVE` in `auto` (the default): the collections of the cascade not read yet are read before
  the entity is marked removed. The read flushed the changes pending first, and the entity went in that flush before
  the entities of its cascade: removing an author with its books failed with a foreign key error (`script` was right).
- The README says what 0.2.0 added: subqueries, `CASE` and the other functions, pessimistic locks, `@MapsId`, `orm.xml`.

## 0.2.1 (2026-12-13)

- `auto` and `interactive` give the ids the source generates (`IDENTITY`) at the `persist` of an entity whose
  cascade reaches new entities with them, as Hibernate does: a country with its new states has the ids of its states
  after `persist` (0.2.0 gave them at the commit; it looked only at the entity persisted).

## 0.2.0 (2026-12-13)

- **`lambdaorm.gateway.transactions` is `auto` by default** (it was `script`), and `auto` also opens the interactive
  transaction at a `persist` of an entity whose id the source generates (`IDENTITY`): its id is there after the
  `persist`, as on JDBC (`save(order).getId()` of Spring Data in a transaction). A transaction that persists none
  stays one script at the commit. On a gateway without interactive transactions (disabled, older than 9.6, a
  credential without the action `transaction`), `auto` is `script`, with a warning. `script` keeps the writes of a
  commit in one round trip.
- Found by the Spring lab (`lab/spring-jpa`): the inserts of a commit that take ids generated in it (the rows of a
  collection of values, the children of new parents) go in one `bulkInsert`, their ids taken in a loop of the script
  (its text no longer grows with the rows: `saveAll` of 500 products with tags was longer than `scripts.maxLength`).
  JPQL: a `JOIN` of an embedded value (Spring Data writes one for a derived query by one of its fields) and of a
  collection of values (`JOIN p.tags t WHERE t = :t`). `merge` of a detached copy of another version is an
  `OptimisticLockException` (Spring's `ObjectOptimisticLockingFailureException`); a LAZY collection the copy never read
  keeps the one of the managed entity. A detached entity a relation references without a cascade is checked once in a
  transaction, not at each flush (`saveAll` in `interactive`: from 343 s to 5 s). The Spring starter translates the
  constraints the gateway names: `DuplicateKeyException` (a unique key) and `DataIntegrityViolationException` (a
  foreign key, a not null, a check), as on JDBC.
- `@Convert(attributeName)` (and `@Converts`) on an embedded field and on an entity class (of the fields of its mapped
  superclass, over their own `@Convert`); an exception of a converter is a `PersistenceException`. An `<entity>` of
  `orm.xml` without a name keeps the one of its `@Entity`. The default collection table of an `@ElementCollection` by
  the entity name (`A_address` of an entity of the table `AEC`). A refresh reads the collections it doesn't cascade to
  again, in their order.
- Entity graphs: one added by `addNamedEntityGraph` has its name; an attribute the class doesn't have and a class that
  is not an entity are an `IllegalArgumentException`. A query of Criteria added by `addNamedQuery` keeps its literals.
  `PersistenceUnitUtil.getVersion`; `getProperties`, `getCache` and `getPersistenceUnitUtil` of a closed
  EntityManagerFactory are an `IllegalStateException`.

- `orm.xml` (P12): `META-INF/orm.xml` of the unit and its `<mapping-file>` (also `PersistenceUnitInfo.getMappingFileNames`),
  read as the annotations of the classes: what it declares of a class (entity, mapped-superclass, embeddable; its name,
  table, id-class, inheritance, discriminator, access, listeners and callback methods) and of each attribute (id,
  basic, version, transient, embedded, the relations with their join columns and tables, element collections, columns,
  temporal, enumerated, order-by, map-key, attribute overrides) over its annotations; `metadata-complete` (and
  `xml-mapping-metadata-complete`) instead of them. The classes it declares are of the unit (without `@Entity`); the
  defaults of the unit: its access and its default listeners; its named queries and named calls of procedures
  (`named-stored-procedure-query`); its converters (`converter`, `auto-apply`) and `convert` of an attribute; its
  sequence and table generators (of the unit, a class or an attribute).
- JPQL: `ID()` and `VERSION()` (3.2), `||`, `TYPE(e) = Entity` and `TYPE(e) IN (…)` (by the discriminator of
  SINGLE_TABLE), `TREAT(e AS Sub).field` (the field of a subclass), `MEMBER OF` with an entity of the query, an
  entity in `ORDER BY` (by its key); identification variables are not case sensitive; the operations of number
  literals are written as their value; the JDBC escapes of dates (`{d '…'}`, `{t '…'}`, `{ts '…'}`).
- Criteria: a fetch of an attribute of the metamodel takes it as given; a number of a query as the class of its
  result (a sum of `Integer`: an `Integer`).
- `@ElementCollection`: the generated key of its table doesn't take the name of a join column `ID`; on a schema with
  a foreign key of the database too, the relation is the one of its `@CollectionTable(joinColumns)`.
- `@AttributeOverride` on an entity class for the fields of its mapped superclass; `@OrderBy("DESC")` of a
  collection of basic values, and a path of an embedded value in any case (`zipcode.zip` of `getZipCode`);
  `@OrderColumn` of a relation by its column (and JPA's default, `employees_ORDER`) on a mapping.
- JPQL: an `EXISTS` of the WHERE whose subquery stands for a join variable that goes through a list (a join
  correlated by Criteria, `FROM o.lines l`) is that join, when the query is DISTINCT or the subquery joins nothing
  else; Criteria: `isFalse` of a condition is its negation; a date or a time of a result as the class of JDBC asked
  (`CURRENT_DATE` as a `java.sql.Date`); a number that doesn't fit the type of the other side of an arithmetic is
  sent as it is.
- The parameters of a query have the type of what they are compared with (`getParameterType()`); `setParameter` with
  a value of another kind and `getParameter(…, type)` of another type are `IllegalArgumentException` (the literals
  of Criteria are converted, as Hibernate does). Criteria: a tuple or an array inside a selection, two items with
  one alias, `get` on a path of a basic value (`IllegalStateException`); `correlate` of a join gives a join of the
  subquery, not the one of the enclosing query.
- The checks of JPA on the entity manager: `find`/`getReference` with an id of another class, `detach` of what is not
  an entity and `persist` of a class that extends an entity without being one are `IllegalArgumentException`; a new
  entity with its id in a relation without cascade PERSIST fails the flush (its row is looked for in the database,
  as Hibernate does); `remove` of a new entity reaches the entities of its relations with cascade REMOVE.
- The zero of a primitive id the source generates is an id not there yet; `find` keeps the id object it was given;
  a subclass of a hierarchy in one table without `@Table` is mapped to the table of its root; a setter of a getter
  not in camel case (`setdescription`); a query of Criteria without a root is an `IllegalArgumentException`.
- JPQL finds an entity by its `@Entity(name)` when the mapping associates it with an entity of another name; the
  type of an arithmetic operation is the one of JPA (`BigInteger + 1` is a `BigInteger`, `Float * 1` a `Float`).
- A `Character[]` field is a text, as a `char[]` is.
- Derived identities: `@Id` on a `@ManyToOne` or `@OneToOne`, with an `@IdClass` whose field of the relation is the
  id of the other entity, or alone (the id of the entity is the one of the other: its class too); `@MapsId` (the
  relation gives a part of the `@EmbeddedId`, or the `@Id`: copied from the id of its entity on persist).
- `@Column(insertable, updatable)` and `@JoinColumn(insertable, updatable)`: an insert leaves the column to the source,
  an update writes the value read.
- Criteria: the joins of a `Map` (`join(MapAttribute)`, `joinMap`; `value()`, not `key()` nor `entry()` yet) and the
  `ON` of an inner join (`on`, `getOn`); JPQL: `INNER JOIN … ON` (a condition of the `WHERE`: λORM joins by the
  relation; `LEFT JOIN … ON` is not supported) and `VALUE(v)`.
- A `@OneToMany` with a `@JoinTable` (or without `mappedBy` nor `@JoinColumn`) goes by its table of links, also in
  the schema generation.
- The procedures and functions of a database the schema of λORM declares (P14; gateway ≥ 9.6, `domain.procedures`):
  `createStoredProcedureQuery(name[, resultClasses])` and `@NamedStoredProcedureQuery` by the name of the domain, its
  parameters by name or by position (`IN`, `OUT`, `INOUT`), `getOutputParameterValue`, its rows as entities of the
  result class (one result set); `FUNCTION('name', …)` of JPQL and `cb.function` call a declared function in a query.
  A call runs on its own connection of the gateway, not in the transaction of the `EntityManager`.
  `resultSetMappings` (`@SqlResultSetMapping`) are not supported.
- A Map by a column of keys of its own (`@MapKeyColumn`) of a `@OneToMany` by a foreign key: the key is a property of
  the child in the schema of λORM (a column its class has no field of), read with the child and written with it
  (`insertable`, `updatable`). Of a table of links or of values, and `@MapKeyJoinColumn`, still not. A `null` in a
  collection (a Map with a `null` value) is no entity: nothing to write nor to cascade. Two relations with the same
  keys (two foreign keys of the same columns) are one.
- The schema generation of Jakarta Persistence (P1c): with `jakarta.persistence.schema-generation.database.action` or
  `scripts.action` other than `none`, the domain and the mapping of the classes (their annotations) go to the gateway
  by its command `generate` (`lambdaorm.gateway.admin.url` and `lambdaorm.gateway.admin.apiKey` / `.token` / `.user`,
  the owner role of the schema), with the stage and the view of the unit: the gateway adds the entities and their
  mappings to the sources of the stage and applies their DDL; the scripts (`create-target`, `drop-target`, a file or
  a `Writer`) get its SQL. A script as a source (`create-script-source`, `drop-script-source`,
  `sql-load-script-source`) is SQL of the client: an error. Without those properties nothing changes;
  `lambdaorm.gateway.schemaTarget` still writes the `lambdaORM.yaml`. `lambdaorm.gateway.scripts.ifNotExists=false` writes the scripts
  without `IF NOT EXISTS` (`CREATE TABLE …`, a script to create from scratch); by default as λORM writes them.
- A variable of a `LEFT JOIN` out of a condition that rejects nulls (an `ORDER BY`, a select, an `OR`, `IS NULL`) is
  its path when the relation has `join: left` in the schema of λORM (it joins it with `LEFT JOIN`, gateway ≥ 9.6);
  without it, the error says to declare it (L9). Spring Data's sort by a property of an optional relation needs it.
- `EXTRACT(YEAR | QUARTER | MONTH | WEEK | DAY | HOUR | MINUTE | SECOND FROM …)` of JPQL and `extract` of Criteria
  (3.2), by the date functions of λORM (`quarter`, the ISO `week`; `hourOfTime`, `minuteOfTime`, `secondOfTime` for a
  time of the day). `POWER(x, y)` and `cb.power` by `**`.
- `TRIM([LEADING | TRAILING | BOTH] [c] FROM s)` of JPQL and `cb.trim` of Criteria, by `trim`, `ltrim`, `rtrim` of λORM
  (with the character as their second argument).
- `lambdaorm.gateway.validation=lenient` leaves out a class with any problem against the domain (a column it doesn't
  have, a mapping not supported…), and those whose relations go to one left out, instead of failing the unit; using
  one fails with why. The Metamodel has them too (it is of the classes).
- Pessimistic locks (P6): `lock`, `find` and `refresh` with `PESSIMISTIC_READ`, `PESSIMISTIC_WRITE` or
  `PESSIMISTIC_FORCE_INCREMENT` lock the row in the interactive transaction (`lambdaorm.gateway.transactions` `auto`
  opens it, `interactive` has it; `script` says it needs one), by `lock(…)` of λORM (L6, gateway ≥ 9.6), checking its
  version; `jakarta.persistence.lock.timeout` 0 doesn't wait (a `LockTimeoutException` when another holds it). Without
  a transaction, `TransactionRequiredException`. The lock mode of a query of entities too (`setLockMode`, the hint
  `jakarta.persistence.lock.timeout` 0: NOWAIT).
- `lambdaorm.gateway.transactions`: `script` (by default, as before: the writes in one script at the commit),
  `interactive` (an interactive transaction of the gateway from `begin()`: `flush()` writes, queries and `refresh` see
  what the transaction wrote) or `auto` (a script, until a `flush()` or a query with changes pending opens an
  interactive one: `FlushModeType.AUTO`). Needs a gateway ≥ 9.6 with `transactions.enabled` and the action
  `transaction` (G1, P13). In `interactive`, the `persist` of an entity whose id the source generates (IDENTITY)
  inserts it at once: its id is there after `persist`, as with Hibernate.
- The subqueries of JPQL by those of λORM (L1, gateway ≥ 9.6): `EXISTS`, `[NOT] IN (SELECT …)`, `ALL`, `ANY`/`SOME`, a
  subquery as a value, correlated by the variables of the enclosing query; and `IS [NOT] EMPTY`, `[NOT] MEMBER OF` and
  `SIZE` of a collection, by its entity (or its entity of links). Those of Criteria too (`subquery`, `exists`, `all`,
  `some`/`any`, `in(…).value(subquery)`, `correlate`); a predicate of its own (`in`) is no longer compared with `TRUE`.
- JPQL `CASE` (general and simple), `NULLIF`, `LOCATE`, `SQRT`, `EXP`, `LN`, `SIGN`, `FLOOR`, `CEILING`, `ROUND`,
  `LEFT`, `RIGHT`, `REPLACE` and `CURRENT_TIME` / `LOCAL TIME` by the functions of λORM (`when`, `NULLIF` as
  `when(a == b, null, a)`, `positionOf`, `curTime()`…; L17, gateway ≥ 9.6) instead of an error. `CAST` and `POWER`, not yet.
- `LIKE … ESCAPE` with a character other than `'\'` (or a parameter) is `like(value, pattern, escape)` of λORM (L7,
  gateway ≥ 9.6) instead of an error; `ESCAPE '\'` stays as before, the default of PostgreSQL and MySQL.
- The commit writes the entities of a class together as far as their dependencies let (as Hibernate's
  `order_inserts`), so they go in one `bulkInsert`; and three or more writes in a row of the same statement (the
  updates and deletes of managed entities, the links…) go in a loop of the script, one statement in its text for all
  of them: its length no longer grows with the rows (a commit of a few hundred updates passed the `scripts.maxLength`
  of the gateway, 20 000 by default). An optimistic failure inside the loop names its entity. Found by the TPC-H lab
  (T4).
- The checks against the permissions of the credential at the start (P10, level 3), as warnings: an entity its role
  can only read (its `persist`, `merge` or `remove` would fail at the commit) or can't read, and, with
  `lambdaorm.gateway.view`, an entity the view doesn't have and a mapped property it hides (read as null, never
  written). From the `access` of `/whoami` (HTTP) and the domain of the view.
- `lambdaorm.gateway.traceparent` (G9): the context of the trace sent with each request to the gateway, a
  `Supplier<String>` or `opentelemetry` (the current span of OpenTelemetry, its API on the class path; no dependency):
  the log of the gateway (≥ 9.6) shows which operation of JPA each query and script came from.
- What the source of each entity can do (G5, gateway ≥ 9.6): a pessimistic lock on an entity whose source has no locks
  of rows fails with why (`States is on the source docs (MongoDB): it has no pessimistic locks`), and an entity on a
  source without transactions is warned at the start (a commit that writes it in several statements is not atomic).
- The category of a failure of the database the gateway gives (G2, gateway ≥ 9.6), its text the fallback:
  `lock_timeout` is a `LockTimeoutException`, `deadlock` and `serialization` a `PessimisticLockException`,
  `query_timeout` a `QueryTimeoutException`; a duplicate of a primary key of PostgreSQL by its default name
  (`<table>_pkey`) an `EntityExistsException`.
- `close()` with a transaction active: the transaction goes on until it ends (§7.9.1); the methods of a closed
  `EntityManager` (`getCriteriaBuilder`, `getMetamodel`…) and of its queries throw an `IllegalStateException`.
- `lambdaorm.gateway.validation=lenient`: a class whose entity is not in the domain is left out (not an error at the
  start), and using it fails with why; `strict`, by default, as before.
- A runtime exception of an `EntityManager` (but a `LockTimeoutException`) or of a query (but a `NoResult`,
  `NonUniqueResult`, `QueryTimeout` or `LockTimeout` one) marks the active transaction for rollback (§3.1.1).
- An `@Id` on both the field and its getter: the access of the side with more annotations of mapping.
- The state of a superclass that is not an entity, a mapped superclass nor an embeddable is not persistent (§2.11.3).
- A `@OneToMany` without `mappedBy` nor `@JoinColumn` whose entity has no list of its name: by a table of links, the
  default of JPA (as the owner of a `@ManyToMany`).
- `persistence.xml` is read without the cache of jar files: one rewritten at the same path was read from the closed one
  (`invalid LOC header`).
- An `@Embedded` inside the embeddable value of an `@ElementCollection`: flattened in the entity of the values.
- An id the class assigns on a property `autoIncrement` in the domain is written (the insert names its properties):
  before, λORM left it out and the row got another id.
- New entities that reference each other (a cycle of keys): one is inserted without the key of the other, and updated
  with it after the inserts (an error only when that key is part of its id).
- Property access: the annotations of the getters (`@Id` on a getter, `@Access(PROPERTY)`), the attributes read and
  written by their getters and setters.
- `@SecondaryTable`: the fields of `@Column(table)` in the entity of that table, read with the entity and written
  after it; the generated schema has its entity, with a `oneToOne` to the entity.
- A Map of entities (`@OneToMany`, `@ManyToMany`) by `@MapKey` (a field of theirs, or their id).
- The side of `mappedBy` of a `@OneToOne`: read with its entity, not written; the owner takes its key from it. The
  generated schema writes a one-to-one as `oneToOne` (its inverse is to one).
- A property needs no field of its name: its name and type are its getter's; the Metamodel has the attributes of the
  properties, their member the getter.
- A class of the unit that is not an entity is left out of the model (as other providers do); the side of `mappedBy` of
  a `@ManyToMany` takes the entity of links its owner names with `@JoinTable`.

- Associated by the mapping: the classes of `@Table` and `@Column` on the entities of λORM that map their tables and
  columns, whatever their names (a schema of `dgw introspect`).
- A remove reaches a collection with `cascade = REMOVE` that was not read (LAZY): it is read first.

- JPA first: the `lambdaORM.yaml` (domain and mapping) generated from the annotations of the entities
  (`SchemaGeneration`, `generateSchema` with `lambdaorm.gateway.schemaTarget`).

- The starters of Spring Boot 3 and 4 (`data-gateway-jpa-spring-boot-3-starter`, `…-4-starter`): the
  EntityManagerFactory, its transactions, Spring Data JPA, listeners as beans, open in view.
- `LEFT JOIN` where it gives the rows of an inner join, `COUNT(DISTINCT …)`, the parameters of JPQL (`:name`, `?1`) in
  native queries of λORM; a detached entity in a relation is written by its key.

- Native queries of λORM (`createNativeQuery`); a text of SQL is refused.
- The script of the commit in batches (`bulkInsert`, deletes by their keys); the log of the queries and scripts
  (`io.github.lambdaorm.gateway.jpa.query`, `lambdaorm.gateway.logValues`).

- Entity graphs: named and dynamic, as hints of a query or a find; their relations read with the entities.

- LAZY collections read when they are used, in a batch with those of the other entities of the context
  (`lambdaorm.gateway.batchSize`); `LazyInitializationException`; relations to one read with their entity.

- Criteria: a CriteriaBuilder whose queries are written as JPQL and planned as JPQL; 3.1 and 3.2.

- JPQL: a parser of its own and a planner to the queries of λORM; `createQuery`, `@NamedQuery` (checked when the
  factory is created), `TypedQuery`, `Tuple`, `NEW`, pages, `executeUpdate`, the hints of the view and the stage.

- The fields and the constructor of the entities by method handles (a private lookup in the class), not by
  `Field.get`/`set`: faster, and what the module system expects. On the module path the packages of the entities are
  open to `io.github.lambdaorm.gateway.jpa.core` (the module that reads them); a final field still works.
- Tested on Java 17, 21 and 25 (`scripts/test-jdks.sh`).
- Composite ids: an `@EmbeddedId`, or several `@Id` with an `@IdClass`; the persistence context knows an entity by the
  values of its primary key, and `find`, the script of the commit and the relations take keys of several properties
  (the `keys` of a relation of λORM).
- Embedded values (`@Embedded`, `@Embeddable`, records too), flattened into properties: their `@AttributeOverride`,
  else the prefix and the name (`addressStreet`) or the name, the one the domain has.
- Converters: `@Convert` and `@Converter(autoApply = true)`.
- `@GeneratedValue`: `UUID` (and `AUTO` of a `UUID`) given by the provider at `persist`; `SEQUENCE`, `TABLE` and `AUTO`
  are the `autoIncrement` of λORM, as `IDENTITY`.
- When a list is read, the relation to one of its entities back to the owner points to it (the inverse side).
- `@ManyToMany` on the entity of links of the domain (`@JoinTable(name)` names it when there are several): read with
  its links, written by the side without `mappedBy` (its links inserted after both sides, deleted by their rows, or by
  the key of a removed entity).
- `@ElementCollection` of basic values or of an embeddable: a child entity of λORM, read with its entity, its rows
  replaced in the script when the values change.
- `@OrderBy` (in memory, when a collection is read) and `@OrderColumn` (the position in a property of the child).
- Inheritance: `SINGLE_TABLE` (the entity of the subclass or of the root, a discriminator) and `JOINED` (a child entity
  per subclass, a row per entity in the script); polymorphic reads, the context by the root.
- `@Version`: checked and increased in the script of the commit; a write that writes no row fails with an
  `OptimisticLockException` (the cause of the `RollbackException`), versioned or not. The lock modes `OPTIMISTIC` and
  `OPTIMISTIC_FORCE_INCREMENT` (`READ`, `WRITE`) in `lock`, `find` and `refresh`.
- Callbacks and `@EntityListeners` in the order and at the moments of the specification; Bean Validation, optional
  (`jakarta.validation` provided), its modes and groups.
- The errors as the exceptions of JPA: `EntityExistsException` (a duplicate of the primary key), `QueryTimeoutException`,
  `PersistenceException` with the `GatewayException` as their cause; a read that fails marks the transaction for
  rollback; the class of an error of the script read from the text of the source.
- Views: an EntityManager in a view leaves out of its includes the relations to entities the view doesn't have (the
  domain of the view, from the gateway).
- `refresh` with a cascade REFRESH both ways reads each entity once (it went round forever), and in a cascade only the
  entities read; what an insert gives (the defaults of the schema) fills what the entity left null.
- Checks at the start: the rules of JPA (errors and warnings) and the types and nullability against the domain of λORM
  (warnings, by `System.Logger`).
- The script of the commit ends with `result = [...]; result` (a line that starts with `[` after an `if` is read as an
  index).
- The Metamodel (`getMetamodel()`): entities, mapped superclasses, embeddables and their attributes, one
  implementation for 3.1 and 3.2 (`entity(String)`); the static metamodel filled.

## 0.1.0 (2026-12-11)

- The first version (phase J1 of `docs/pending/JPA_PLAN.md`): a `PersistenceProvider` of JPA 3.1 on the λORM Data
  Gateway, with its `EntityManagerFactory` (from `persistence.xml` or `GatewayPersistence`), the entity classes checked
  against the domain of the gateway, `find` with the relations `EAGER`, `persist`, `merge`, `remove`, `refresh`,
  `detach`, the cascades and `orphanRemoval`, the persistence context (a map of identity, the changes found by
  comparison), and `EntityTransaction`: the commit writes the unit of work in one script of λORM. The queries of λORM
  with `GatewayEntityManager.query`.
- A clean architecture: the core (`data-gateway-jpa-core`, no Jakarta Persistence, no client) with its ports `Gateway`
  and `EntityMetadata`, the adapters (`data-gateway-jpa-adapters`: the Java client, the annotations of Jakarta), and
  one provider for each version of the API: `data-gateway-jpa-3.1` (Jakarta EE 10, Spring Boot 3) and
  `data-gateway-jpa-3.2` (Jakarta EE 11, Spring Boot 4: `runInTransaction`, `PersistenceConfiguration`, the timeout of
  a transaction…). Bytecode of Java 17, tested on Java 21 and 25.
