# λORM Data Gateway JPA

A provider of Jakarta Persistence (JPA) on the λORM Data Gateway: the `EntityManager` of an application runs queries
and scripts of λORM through the [Java client](../README.md). The gateway knows nothing of JPA: the schema, its sources,
views and permissions stay those of its `lambdaORM.yaml`.

One artifact for each version of Jakarta Persistence; the same code inside, the same configuration:

| Artifact | Jakarta Persistence | For |
| --- | --- | --- |
| `io.github.lambda-orm:data-gateway-jpa-3.1` | 3.1 | Jakarta EE 10, Spring Boot 3, the applications of Hibernate 6 |
| `io.github.lambda-orm:data-gateway-jpa-3.2` | 3.2 | Jakarta EE 11, Spring Boot 4, the applications of Hibernate 7 |
| `io.github.lambda-orm:data-gateway-jpa-spring-boot-3-starter` | 3.1 | Spring Boot 3 and Spring Data JPA ([below](#spring-boot)) |
| `io.github.lambda-orm:data-gateway-jpa-spring-boot-4-starter` | 3.2 | Spring Boot 4 and Spring Data JPA |

```xml
<dependency>
  <groupId>io.github.lambda-orm</groupId>
  <artifactId>data-gateway-jpa-3.2</artifactId>
  <version>0.6.0</version>
</dependency>
```

**Java 17, 21 and 25** (the bytecode is of Java 17); `scripts/test-jdks.sh` runs the tests on the three. No monitor
is held while waiting on the gateway (virtual threads are not pinned). On the module path each jar has its name
(`io.github.lambdaorm.gateway.jpa`, `…jpa.core`, `…jpa.adapter`), and the packages of the entities have to be open to
the core, which reads and writes their fields by method handles (`opens com.acme.shop.domain to
io.github.lambdaorm.gateway.jpa.core;` in `module-info.java`).

It needs a gateway with **scripts enabled** (`scripts: { enabled: true }` in its `data-gateway.config.yaml`): the
writes of a transaction go in one script.

## The architecture

Clean: a core without Jakarta Persistence and without the client, its ports, and adapters around it.

```text
jakarta31 ─┐  (in: the API of JPA 3.1)           ┌─ ClientGateway       (out: port Gateway, the Java client)
           ├──> adapters ──> core <── ports ─────┤
jakarta32 ─┘  (in: the API of JPA 3.2)           └─ JakartaAnnotations  (out: port EntityMetadata)
```

| Module (artifact) | What |
| --- | --- |
| `core` (`data-gateway-jpa-core`) | The domain: the entity classes as the core sees them (`EntityDescriptor`), the domain of λORM (`DomainEntity`), the model checked against it (`EntityModel`), the errors (`PersistenceError`). The application: `SessionFactory` and `Session` (find, persist, merge, remove, refresh, detach, the transaction), the persistence context and the unit of work as one script of λORM. Its ports: `Gateway` (the domain, the queries and scripts) and `EntityMetadata` (what a class is). Only Jackson. |
| `adapters` (`data-gateway-jpa-adapters`) | The adapters of the ports: `ClientGateway` (the Java client), `JakartaAnnotations` (the annotations of Jakarta Persistence, the same in 3.1 and 3.2); `Bootstrap` (the properties, `persistence.xml`, the connection) and `JakartaErrors` (the errors of the core as the exceptions of JPA). |
| `jakarta31` (`data-gateway-jpa-3.1`), `jakarta32` (`data-gateway-jpa-3.2`) | The adapters of the API: `GatewayPersistenceProvider`, `GatewayEntityManagerFactory`, `GatewayEntityManager`, its `EntityTransaction`, `GatewayPersistence`, thin over the `Session`. The same class names in both: changing the version is changing the dependency. 3.2 adds `runInTransaction` and `callInTransaction`, `PersistenceConfiguration`, the options of `find`, `refresh` and `lock`, `getReference(entity)`, `callWithConnection` (the connection is the `GatewayClient`), and the timeout of a transaction (that of its script). |

## The persistence unit

`META-INF/persistence.xml`:

```xml
<persistence xmlns="https://jakarta.ee/xml/ns/persistence" version="3.0">
  <persistence-unit name="lab">
    <provider>io.github.lambdaorm.gateway.jpa.GatewayPersistenceProvider</provider>
    <class>countries.domain.Country</class>
    <class>countries.domain.State</class>
    <properties>
      <property name="lambdaorm.gateway.url" value="http://localhost:9291/lab"/>
      <property name="lambdaorm.gateway.apiKey" value="${env.LAB_API_KEY}"/>
    </properties>
  </persistence-unit>
</persistence>
```

```java
EntityManagerFactory emf = Persistence.createEntityManagerFactory("lab");
```

| Property | What |
| --- | --- |
| `lambdaorm.gateway.url` | The connection of the schema, as the Java client takes it (`http://host:port/schema`, `ws://…`, MCP) |
| `lambdaorm.gateway.apiKey`, `lambdaorm.gateway.token` | The credential |
| `lambdaorm.gateway.view` | The view (a `view.role`) the queries run with |
| `lambdaorm.gateway.stage` | The stage the queries run on |
| `lambdaorm.gateway.client` | A `GatewayClient` already connected, instead of the url (in the map of `createEntityManagerFactory`) |
| `lambdaorm.gateway.validation` | `strict` (by default) or `lenient`: a class whose entity is not in the domain of λORM is left out instead of an error at the start, and using it (a `persist`, a query of it) fails with why |
| `lambdaorm.gateway.transactions` | `auto` (by default: a script until a `flush()`, a query with changes pending or a `persist` of an entity whose id the source generates, `IDENTITY`, so that its id is there after the `persist`; then interactive), `script` (the writes in one script at the commit: an `IDENTITY` id is there at the commit) or `interactive` (an interactive transaction of the gateway from `begin()`: `flush()` writes, queries see what it wrote); `interactive` and `auto` need a gateway ≥ 9.6 with `transactions.enabled` and the action `transaction` (and `transactions.maxPerCredential` at least the threads that open one at once); `auto` on a gateway without them is `script`, with a warning |
| `lambdaorm.gateway.traceparent` | the context of the trace (W3C) sent with each request: a `Supplier<String>` (in the map of properties), or `opentelemetry` for the current span of OpenTelemetry (its API on the class path); the gateway continues it and writes its trace id in its log |

A value `${env.NAME}` is the variable of the environment `NAME`. Without `persistence.xml`:
`GatewayPersistence.createEntityManagerFactory(Map.of(GatewayPersistence.URL, "…"), Country.class, State.class)`, or
`GatewayPersistence.createEntityManagerFactory(client, Country.class, State.class)`.

## The entities

The names are those of the domain of λORM: `@Entity(name = "Countries")` is the entity `Countries` (the simple name of the
class by default), and the name of a field is its property or its relation. `@Table`, `@Column` and `@JoinColumn` are
not needed: λORM maps the domain to its sources. The factory checks the classes against the domain of the gateway
when it is created: an entity, a property or a relation it doesn't have is an error then, not in the first query.

```java
@Entity(name = "Countries")
public class Country {
    @Id
    private String iso3;
    private String name;
    @OneToMany(cascade = CascadeType.ALL, orphanRemoval = true)   // the relation manyToOne of λORM (a list)
    private List<State> states;
}

@Entity(name = "States")
public class State {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)       // autoIncrement
    private Long id;
    private String name;
    @ManyToOne                                                    // the relation oneToMany of λORM (one entity)
    private Country country;
}
```

`dgw build -l java --jpa` (or `-l kotlin --jpa`) writes these classes from the domain of the gateway: the name of a
field in the domain is its `@JsonProperty`, or its own. A relation `composite` of λORM goes with `cascade = ALL` and
`orphanRemoval = true`, and a list `composite` is `EAGER`: it is read with its entity.

What the provider maps (field access):

- **The id**: one `@Id`, an `@EmbeddedId` or several `@Id` with an `@IdClass` (a primary key of several properties).
  `@GeneratedValue`: `IDENTITY`, `SEQUENCE`, `TABLE` and `AUTO` are the `autoIncrement` of λORM (the id comes back
  from the insert, at the commit); `UUID` (and `AUTO` of a `UUID`) the provider gives at `persist`, in a `UUID` or a
  `String`. An id the class assigns on a property `autoIncrement` in the domain (another class of the table generates
  it) is written: the insert names its properties.
- **Embedded values** (`@Embedded`, `@Embeddable`, records too): flattened, each field is a property of the entity,
  the one its `@AttributeOverride` names (its `@Column`), else the prefix and its name (`address.street` is
  `addressStreet`) or its name (`street`), the one the domain has. An embedded value whose properties are all null is
  read as null.
- **Converters**: `@Convert` and the `@Converter(autoApply = true)` of the unit, in memory; enums by their name
  (`@Enumerated(ORDINAL)`, by their ordinal); the types Jackson reads (the dates of `java.time` too).
- **Relations**: `@OneToMany`, `@ManyToOne`, `@OneToOne` on relations of λORM, of one property or of several (a
  composite key), with their `cascade`, `orphanRemoval` and `fetch`; when a list is read, the relation of each of its
  entities back to the owner points to it. `@Transient`. The side of `mappedBy` of a `@OneToOne` is a relation to one
  of λORM whose key is in the other entity (a `oneToOne`, the inverse of the one of the owner): it is read, not written,
  and the other side takes its key from it (as the items of a list do). A `@OneToMany` without `mappedBy` nor
  `@JoinColumn` whose entity has no list of its name is by a table of links, as JPA maps it by default (as the owner of
  a `@ManyToMany`).
- **`@SecondaryTable`**: the fields of `@Column(table = "…")` are properties of the entity of λORM of that table, its
  key the one of the entity (a relation `oneToOne` of it to the entity, whose one back is read with `include`); its row
  is inserted after the one of the entity (when a value is not null), deleted and inserted again when one changes, and
  deleted before the entity. Not on a subclass.
- **A Map of entities** (`@OneToMany`, `@ManyToMany`): by a field of theirs (`@MapKey(name = "lastName")`), or by their
  id (`@MapKey`, or none); read and written as a list. Not supported: a key in a column of its own (`@MapKeyColumn`,
  `@MapKeyJoinColumn`), a Map of an `@ElementCollection`.
- **`@ManyToMany`** on the entity of links of the domain (an `intermediate`, as `introspect` creates them; the one of
  `@JoinTable(name)` when there are several): read through it (`include` of its links and the entity of each), and
  the side without `mappedBy` writes its links in the script, the inserts after those of both sides (with the ids they
  generate) and the deletes by the row of each link (all of them, by the key, when the entity is removed).

- **`@ElementCollection`** of basic values or of an embeddable (records too): the list relation of the entity with its
  name, to a child entity with a row per value (the value is the property of its `@Column`, else the only one that is
  not the key of the owner nor generated); an `@Embedded` inside an embeddable value is flattened as in an entity. When
  the values change, the script deletes the rows of the owner and inserts
  those of the values now (as JPA providers do).

- **The order of a collection**: `@OrderBy` (`"name desc, address.city"`; empty, by the id or the value) sorts it in
  memory when it is read; `@OrderColumn` keeps the position of each item in a property of its child (a list of
  entities or of values; its name, else `<field>Order`), written in the script and read back.

- **Inheritance**, without changes in λORM (`@MappedSuperclass` too: its fields are those of the class):
  - `SINGLE_TABLE` (the default): a subclass is on its own entity if the domain has it (with the `filter` of its
    mapping), else on the one of the root; the property of `@DiscriminatorColumn` (or `dtype`) says the class of a
    row, its `@DiscriminatorValue` (or its entity name) is written on insert.
  - `JOINED`: the root on its entity, each subclass on the child entity of its name, with a relation to one to its
    parent's entity by the key (λORM completes the one back, read with `include`); the script writes a row per entity
    (the child ones with the id the root generates), updates only those that changed, deletes the child rows first.
  - A row is of the class its discriminator says (or, for `JOINED`, the deepest whose child row it has); `find` of a
    class gives null for a row of another one; the context knows the entities by the root.
  - `TABLE_PER_CLASS` is not supported (optional in the specification).

- **`@Version`** (an `int`, `long`, `short` or their classes, a `Timestamp`, an `Instant`, a `LocalDateTime`; the one of
  the root of a hierarchy): 0 (or now) at the insert; each update and delete of the entity in the script is filtered
  by its key and the version read, and writes the next one; its collections that change (`@ManyToMany` it owns,
  `@ElementCollection`) increase it too. A write of an entity that writes no row (another transaction changed or
  deleted it, versioned or not) fails the commit: a `RollbackException` whose cause is an `OptimisticLockException`
  with the entity.
- **Locks**: `OPTIMISTIC` (`READ`) checks at the commit the version of an entity read and not changed;
  `OPTIMISTIC_FORCE_INCREMENT` (`WRITE`) increases it; in `lock`, `find` and `refresh`. The pessimistic ones
  (`PESSIMISTIC_READ`, `PESSIMISTIC_WRITE`, `PESSIMISTIC_FORCE_INCREMENT`) lock the row in the interactive transaction
  of the gateway (≥ 9.6; `lambdaorm.gateway.transactions` `auto` opens it, `interactive` has it, `script` says it needs
  one); `jakarta.persistence.lock.timeout` 0 doesn't wait. A source without locks of rows (MongoDB) fails with why.

- **Callbacks** (`@PrePersist`, `@PostPersist`, `@PreUpdate`, `@PostUpdate`, `@PreRemove`, `@PostRemove`,
  `@PostLoad`), on the entity, its mapped superclasses and its `@EntityListeners`, in the order of the specification
  (the listeners first, the most general class first; `@ExcludeSuperclassListeners`; an overridden method once).
  `Pre*Persist` and `PreRemove` at `persist`/`remove`; `PreUpdate` at the commit, before the script (what it changes is
  written); the `Post*` after a commit that wrote; `PostLoad` when an entity is read. A listener is one instance per
  unit, by its constructor, or by `lambdaorm.gateway.listeners` (a `Function<Class<?>, Object>`: the beans of Spring).
  A callback that fails marks the transaction for rollback (at the commit: the cause of the `RollbackException`).
- **Bean Validation**, when `jakarta.validation` and a provider are in the classpath
  (`jakarta.persistence.validation.mode`, or `<validation-mode>`: `AUTO`, `CALLBACK`, `NONE`; the factory of
  `jakarta.persistence.validation.factory`; the groups of `jakarta.persistence.validation.group.pre-persist`, `…pre-update`,
  `…pre-remove`): after the callbacks of `PrePersist` and `PreUpdate` (`Default`) and `PreRemove` (none), a
  `ConstraintViolationException`.

- **Errors**: a duplicate of the primary key is an `EntityExistsException`, a timeout a `QueryTimeoutException`, the
  others (a foreign key, a null, a unique key…) a `PersistenceException`, the `GatewayException` as their cause; at the
  commit, the cause of the `RollbackException`. A read that fails in a transaction marks it for rollback (not a
  timeout). Inside the script of the commit the gateway doesn't give the class of the error of the source yet (it
  answers `internal`): the provider reads it from the text of PostgreSQL, MySQL, Oracle, SQL Server, MongoDB and SQLite.

- **Views**: an EntityManager in a view (`lambdaorm.gateway.view`, of the unit or of the EntityManager) reads the domain
  of that view from the gateway (≥ 9.5, `GET /entities?view=`) and leaves out of its includes the relations to the
  entities the view doesn't have; λORM doesn't write the properties a view hides (an update keeps them, an insert
  writes their defaults). The role of the view needs the action `script` (the commit) in the configuration of the
  gateway: `authorization.roles: { public.writer: { actions: [script] } }`.

- **Checks at the start**, all together: errors (a `PersistenceException` with the list) for what can't work — the
  domain of λORM, the ids, a `mappedBy` without its owner, a discriminator value twice, two strategies in a hierarchy,
  a converter of another type; warnings (`System.Logger` `io.github.lambdaorm.gateway.jpa`) for what may — a final
  class or method, a constructor that is not public nor protected, a class of the id without `equals`/`hashCode`, a
  type of Java that doesn't fit the type of the property of λORM, a primitive on a property that may be null.
  With `lambdaorm.gateway.validation=lenient`, a class whose entity is not in the domain is not an error: it is left
  out, and using it fails.
- **A runtime exception of an `EntityManager` marks the active transaction for rollback** (but a
  `LockTimeoutException`), and one of a query too (but a `NoResultException`, `NonUniqueResultException`,
  `QueryTimeoutException` or `LockTimeoutException`), as §3.1.1 says.
- **`close()`**: with a transaction active, the transaction goes on until its `commit` or `rollback` (§7.9.1); after
  it, the methods of the `EntityManager` and of its queries throw an `IllegalStateException`.

**Property access** (the annotations on the getters: the access of the class where its `@Id` is, or `@Access`; a getter
with `@Access(PROPERTY)` in a class of field access): an attribute is read and written by its getter and setter (their
logic runs), its name and type by the getter (`getFullName()` is `fullName`, with a field of that name or without one);
the Metamodel gives its getter as its member. `@MapsId` and `orm.xml` (with its `<mapping-file>`s) are read too. Not
yet: CDI for the listeners.

## The EntityManager

```java
EntityManager em = emf.createEntityManager();
em.getTransaction().begin();
em.persist(argentina);              // with its states, by the cascade
em.getTransaction().commit();       // one script: all of it is written, or none

State cordoba = em.find(State.class, 1L);    // States.filter(p => p.id == key).include(p => p.country)
cordoba.setName("Córdoba");
em.getTransaction().begin();
em.getTransaction().commit();       // States.update(), only what changed

List<Country> countries = em.unwrap(GatewayEntityManager.class).query(Country.class,
    "Countries.filter(p => p.region == region).include(p => p.states)", Map.of("region", "Americas"));
```

- `find` reads the entity and its relations `EAGER` (`@ManyToOne` and `@OneToOne` by default) in one query of λORM;
  an entity already in the context is that one (the map of identity).
- `persist`, `merge`, `remove`, `refresh`, `detach`, `contains`, `getReference`, `clear`, and the cascades.
- The commit writes the unit of work in **one script of λORM**, which the gateway runs in one transaction: the inserts
  (an entity after the ones it references; when two new ones reference each other, one is inserted without the key of
  the other and updated with it after the inserts, unless that key is part of its id), the updates (only the entities that changed, compared with what was read)
  and the deletes (the orphans too). The id an `IDENTITY` generates goes to the entities that reference it in the
  same script, and is in the entities after the commit.
- `GatewayEntityManager.query` runs a query of λORM and gives its entities, managed, with the relations of its
  `include`.

What is different from a provider on JDBC, in a transaction that is a script (`script`, or `auto` until it needs an
interactive one):

- `flush()` checks the unit of work (the cascades, the orphans, a new entity not managed in a relation: a detached one,
  with its id, is written by its key, as JPA says for the side that owns the relation) but writes nothing: the writes go at the commit, so a rollback leaves nothing written.
- The queries read what is committed: what the transaction persisted is in the context (`find`), not in the results of
  a query until the commit.
- A relation `LAZY` that was not read stays as it was: null, or the collection the class creates. Read it with
  `EAGER` or with `query` and its `include`.
- Locks: the optimistic ones checked at the commit, the pessimistic ones in the interactive transaction (see
  **Locks** above). The timeout of a transaction (3.2) is the one of its script.
- `getMetamodel()`: the model of JPA of the unit (its entities, mapped superclasses and embeddables, their attributes
  and kinds, ids, `@IdClass`, supertypes), as Spring Data and Criteria read it; the entities λORM has for links, values
  or JOINED are not in it. `entity(String)` in 3.2. The classes of the static metamodel (`X_`, `@StaticMetamodel`) are
  filled when the factory is created.
- **JPQL** (`createQuery`, `@NamedQuery`, `createNamedQuery`, 3.2 `TypedQueryReference`), translated to a query of
  λORM by a parser of its own (the plans of the last 500 statements are kept):
  - `SELECT` of the entities of `FROM` (managed, with their EAGER relations and those of `JOIN FETCH`; `DISTINCT`),
    or of values (one, `Object[]`, `Tuple` by the aliases, `NEW`); `WHERE`, `GROUP BY`, `HAVING`, `ORDER BY`;
    `UPDATE` and `DELETE` in bulk (`executeUpdate`, in a transaction; the context doesn't follow them).
  - Paths of fields, embedded values and relations (`o.customer.name`; the id of a relation is its key, no join);
    `JOIN` of a relation, a list, a many-to-many; an entity compared with a parameter, another one or `NULL` by its
    key. `= <> < <= > >=`, `BETWEEN`, `LIKE` (`ESCAPE '\'`), `IN` (a list, a collection), `IS NULL`, `AND OR NOT`,
    `+ - * /`; `UPPER LOWER TRIM LENGTH CONCAT SUBSTRING ABS MOD COALESCE`, `CURRENT_DATE CURRENT_TIMESTAMP`, `COUNT SUM
    AVG MIN MAX`, `COUNT(DISTINCT …)`. A `LEFT JOIN` (Spring Data writes one for each optional relation) where it gives
    the rows of an inner join: its variable in a condition of `WHERE` that rejects nulls (a comparison, `LIKE`, `IN`,
    `BETWEEN`) joined to the others by `AND`, and the id of its entity (its key, no join). A parameter (`:name`, `?1`) is converted as the attribute it is compared with (an enum, a converter).
  - The page: by its number when the first result is at the start of one; else from the start, the first rows
    dropped. `getSingleResult` reads two rows at most. The hints `lambdaorm.gateway.view`, `lambdaorm.gateway.stage`
    and `lambdaorm.gateway.readOnly` (**Large reads**, below);
    the optimistic lock modes.
  - Subqueries (`EXISTS`, `[NOT] IN (SELECT …)`, `ALL`, `ANY`/`SOME`, a subquery as a value, correlated), `SIZE`,
    `IS [NOT] EMPTY`, `[NOT] MEMBER OF`, `TREAT`, `TYPE`, `CASE`, `NULLIF`, `LOCATE`, `CURRENT_TIME`, `EXTRACT`, `TRIM`
    and the math functions, by those of λORM (gateway ≥ 9.6). The variable of a `LEFT JOIN` elsewhere (an `ORDER BY`,
    an `OR`, `IS NULL`, the `SELECT`) needs `join: left` on the relation in the schema of λORM.
  - Not yet, with an error that says what it needs: `CAST`, `UNION`, `LEFT JOIN … ON`; selecting the entities of a
    `JOIN`.
- **Criteria** (`getCriteriaBuilder`, `CriteriaQuery`, `CriteriaUpdate`, `CriteriaDelete`): written as JPQL and
  planned as JPQL (the same translation, the same plans); its values are parameters. Roots, joins and fetches (a fetch
  is a join, as Spring Data takes it), paths, predicates, aggregates, `tuple`, `array`, `construct`, parameter
  expressions, subqueries (`subquery`, `exists`, `all`, `some`/`any`, `correlate`), the `ON` of an inner join, the joins
  of a `Map` (`value()`); 3.2 too (`and(List)`, `equalTo`, `left`, `replace`…). Not yet: `key()` and `entry()` of a
  Map, set operations; what JPQL has not yet (`CAST`…) fails as in JPQL.
- **LAZY**: a collection LAZY a query didn't read (a list, a many-to-many, a collection
  of values) is read the first time it is used, with the same collection of the other entities of the context that
  have it to read, in one query (up to 50 the first time and 1 000 from the second one, or always
  `lambdaorm.gateway.batchSize`: no N+1); until then it is not written (no
  orphans, no links). A relation to one is read with its entity (only `getReference` gives one that waits), also when it is `LAZY`,
  unless `lambdaorm.gateway.lazyToOne=true` (below). Used when its
  EntityManager is closed, or its entity detached: `LazyInitializationException` (a `PersistenceException`).
  `PersistenceUnitUtil.isLoaded` says it, `load` (3.2) reads it.
- **References**: `getReference` (`getReferenceById` of Spring Data) gives the entity without reading it. It is read the first time one of
  its methods is called, into the same object; the getter of its id doesn't read it. To set it in a relation is enough: no request.
  - One that is not there: `EntityNotFoundException` when it is used. Used when it is detached: `LazyInitializationException`.
  - It is an instance of a subclass (made with ByteBuddy): in `equals` compare with `instanceof`, not with `getClass()`, and read the
    other object by its getters. A field of it read directly, also by another object of its class, is `null` until it is read.
  - `remove`, `lock` and `refresh` read it. A `merge` of one never read changes nothing.
  - **Read at once, as with `find`**: the classes that are `final`, have a `final` method, a public or package-private field (but the id),
    a private constructor without arguments, or a part of the id that is a relation; those of a hierarchy of entities; and those another
    entity references by a column that is not their id.
- **`lambdaorm.gateway.lazyToOne=true`** (`false` by default): a relation to one `LAZY` is not read with its entity, nor
  the ones that entity has. For large reads: 100 000 rows with a `LAZY` order, and its customer, no longer bring them.
  - Its field is `null` until something reads it: it is **not read when it is used**, as Hibernate does with a proxy.
    `JOIN FETCH`, an entity graph, or `PersistenceUnitUtil.load` (3.2) read it; `load` reads the same relation of the
    other entities of the context too, in one query (`lambdaorm.gateway.batchSize`). When its entity is already in the
    context, or its key is null, it is there from the start.
  - `PersistenceUnitUtil.isLoaded` says if a `null` is "none" or "not read".
  - An update keeps its key. To take the relation out, read it first and then set `null`: a `null` in one not read
    changes nothing, and neither does it in a `merge`. Another entity can be set without reading it.
  - One that is a part of the id (`@Id` on a relation) is always read. `@ManyToOne` and `@OneToOne` are `EAGER` when they
    don't say `fetch`: those are read as always.
- **`getResultStream`** reads by batches of 1 000 rows, without the whole result in memory. Its entities stay in the context
  until it is cleared: `em.clear()` every few thousand. Close the stream when you leave it before its end. In an interactive transaction, with a
  lock, in a native query and over MCP it is the list.
- **Large reads**: the hint `lambdaorm.gateway.readOnly` (`true`) of a query (`setHint`, `@QueryHint`; a JPQL, a Criteria
  or a native query with entities) gives entities only to read. They are of the context (one object for each row, their
  collections `LAZY` read when they are used), but it keeps no copy of their state:
  - **Their changes are not written**, nor those of their collections, and the commit doesn't look at them. `em.refresh(e)`
    makes one writable: refresh it first, then change it. A `merge` or a lock of one is an error that says so (a `merge` of
    a detached copy refreshes it, and is written); `remove` deletes it.
  - An entity that was already in the context stays as it was, writable. One read with the hint stays only to read when
    `find` or another query gives it again.
  - 100 000 rows of 16 columns, with 2 cores and 1 GB of heap: 2.4 s, 1.7 to 1.9 s with the hint, 1.5 to 1.7 s with
    `lazyToOne`, and 1.15 s with both, which also fit in 256 MB. For values, `SELECT NEW` is still the lightest.
- **Native queries are of λORM** (`createNativeQuery`; `@Query(nativeQuery = true)` of Spring Data): the native
  language of this gateway; their variables by name (a position n is the variable `pn`), their page, entities
  (`resultClass`, managed), a `Tuple` or a `Map` by their properties, values. A text of SQL is an
  `UnsupportedOperationException`: the gateway runs no SQL from a client. `@SqlResultSetMapping` is not there.
- **The script of the commit in batches**: the inserts in a row of an entity (without references to ids of the same
  commit) are one `bulkInsert`, each entity its id from its row; the deletes in a row of an entity without a version
  and of a simple key, one delete by their keys (it has to delete them all).
- **The log**: each query and script of λORM, at DEBUG of `io.github.lambdaorm.gateway.jpa.query` (`System.Logger`: to
  SLF4J, JUL…), its values masked unless `lambdaorm.gateway.logValues=true`.
- **Entity graphs** (`@NamedEntityGraph`, `createEntityGraph`, `getEntityGraph`, `addNamedEntityGraph`; the methods of
  `Graph` of 3.2): the hints `jakarta.persistence.fetchgraph` and `loadgraph` of a query or a `find` read their
  relations (and those of their subgraphs) with the entities, in the same query, as a `JOIN FETCH` (the EAGER ones too:
  both hints alike). Spring Data's `@EntityGraph` goes this way.

The plan: [docs/pending/JPA/CLIENT_JAVA_JPA_ANALISYS.md](../../../docs/pending/JPA/CLIENT_JAVA_JPA_ANALISYS.md).

## JPA first: the schema from the annotations

An application with its entities annotated for JPA (`@Table`, `@Column`, `@JoinColumn`, `@JoinTable`,
`@CollectionTable`…) gets its `lambdaORM.yaml` from them: its domain (an entity for each class, with the names the
provider associates) and its mapping (the tables and columns of the annotations, the defaults of JPA otherwise), to
review and push as any change of the schema (`dgw schema push`, with its preview). The gateway is not touched.

```bash
java -cp <the application and the provider> io.github.lambdaorm.gateway.jpa.adapter.SchemaGeneration <unit> lambdaORM.yaml
```

or `Persistence.generateSchema(unit, Map.of("lambdaorm.gateway.schemaTarget", "lambdaORM.yaml"))` (the name of the
mapping: `lambdaorm.gateway.schemaMapping`, `default`). Add its sources and stages before the push. What JPA maps
without a column of its own becomes one: the key of a relation to one is a property (`country` → `countryIso3`, its
column `country_iso3` or the one of its `@JoinColumn`); a `@ManyToMany` an `intermediate` entity (its join table); an
`@ElementCollection` a child entity (its collection table, with a generated `id`); a subclass of `SINGLE_TABLE` keeps
its fields in the entity of its root (with the discriminator), one of `JOINED` has its own with the key of the root. What
it can't write (a `@OneToMany` without `mappedBy` nor `@JoinColumn`, `TABLE_PER_CLASS`, a second unique constraint) goes
to the comments at its head. `jpa/e2e` generates the schema of `e2e/gen` and runs on it.

**Associated by the mapping.** A class that names its table (`@Table`), or whose entity name is not one of the
domain, is associated with the entity of λORM that maps that table, and each field with the property that maps its
column (`@Column`, the default of JPA otherwise), whatever their names in the domain: a JPA application runs on the
schema of its database as `dgw introspect` (or another application) left it. Its relations by their join columns (or the
only one to their target), a many-to-many by its join table, a collection of values by its collection table. The gateway
gives the mapping of the entities of the stage (`/sources`, `/mappings`, ≥ 9.5; before, when the schema has one
mapping). A class whose entity is in the domain and names no table stays associated by its names. `jpa/e2e` runs the
classes of `e2e/gen` on the schema `intro` (the same tables, other names).

## Spring Boot

The starter of each version (Boot 3: JPA 3.1; Boot 4: JPA 3.2) brings the provider, Spring Data JPA and
`spring-aspects` (its auditing), without Hibernate nor JDBC, in the place of `spring-boot-starter-data-jpa`:

```xml
<dependency>
  <groupId>io.github.lambda-orm</groupId>
  <artifactId>data-gateway-jpa-spring-boot-4-starter</artifactId>
  <version>0.6.0</version>
</dependency>
```

```yaml
spring:
  lambdaorm:
    gateway:
      url: http://localhost:9291/shop   # the gateway, with its schema
      api-key: ${SHOP_API_KEY}          # or token
      # stage, view, batch-size, log-values, open-in-view (true), properties: {…} (of the unit)
```

With `spring.lambdaorm.gateway.url` it configures the `EntityManagerFactory` of the entities of the packages of the
application (those of `@SpringBootApplication`), its `JpaTransactionManager` (a `@Transactional` is one script at its
commit), the listeners of the entities as beans of Spring (the `AuditingEntityListener` of `@EnableJpaAuditing` gets
its handler), the `ValidatorFactory` of the application, and an `EntityManager` for each web request (open in view, as
Spring Boot does). The repositories: `@EnableJpaRepositories` in the application (the auto-configuration of Spring Boot
asks for a `DataSource`).

Spring Data JPA works on it as on Hibernate: `JpaRepository`, derived queries, `@Query` of JPQL, `@Query(nativeQuery =
true)` of λORM (its variables as `:name`, which Spring Data binds: `Orders.filter(p => p.customerId == :customer)`),
`Pageable` and `Sort`, specifications, projections, `@EntityGraph`, `@Modifying`, auditing. `jpa/e2e/spring` tests it
on Boot 3 and 4. Not yet: a sort by a property of an optional relation (`Sort.by("country.name")`, a `LEFT JOIN` in the
`ORDER BY`: L9 of λORM), with an error that says so.

## Developing

From `packages/client-java`: `npm test` installs the client in the local repository of Maven and builds and tests the
modules (`scripts/mvn.sh -f jpa/pom.xml install`, Maven in Docker when it is not installed); `jpa/scripts/test-jdks.sh`
tests them on Java 17, 21 and 25. `npm run test:e2e` runs the end-to-end test (`jpa/e2e`): PostgreSQL and a gateway in
Docker, a program that uses each provider (3.1 on Java 21, 3.2 on Java 25) as an application does, and one of Spring
Data JPA on each starter (`jpa/e2e/spring`: Boot 3 on Java 21, Boot 4 on Java 25), against the
schema of `jpa/e2e/workspace` (it brings the database to it first); `DATA_GATEWAY_IMAGE` chooses the image of the
gateway (by default the one published; the views need ≥ 9.5). The core is tested on ports in memory (`SessionTest`), the adapters on the annotations
(`MappingTest`, `MetamodelTest`, `CallbacksTest`, `ChecksTest`, `ErrorsTest`), and both providers on a gateway over
HTTP that answers what it is told with the same tests (`jpa/shared-tests`, a test source of each; the ones of what 3.2
adds, in `jakarta32`).
