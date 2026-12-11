# λORM Data Gateway JPA

A provider of Jakarta Persistence (JPA 3.1) on the λORM Data Gateway: the `EntityManager` of an application runs
queries and scripts of λORM through the [Java client](../README.md). The gateway knows nothing of JPA: the schema, its
sources, views and permissions stay those of its `lambdaORM.yaml`.

```xml
<dependency>
  <groupId>io.github.lambda-orm</groupId>
  <artifactId>data-gateway-jpa</artifactId>
  <version>0.1.0</version>
</dependency>
```

Java 17 or later. It needs a gateway with **scripts enabled** (`scripts: { enabled: true }` in its
`data-gateway.config.yaml`): the writes of a transaction go in one script.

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

Field access, a single `@Id` (`IDENTITY` is the `autoIncrement` of λORM), `@OneToMany`, `@ManyToOne`, `@OneToOne`,
their `cascade`, `orphanRemoval` and `fetch`, `@Transient`, enums (`@Enumerated`), and the types Jackson reads (the
dates of `java.time` too). Not yet: `@EmbeddedId`, `@IdClass`, `@Embedded`, `@ManyToMany` (map the entity of the
link), inheritance, `@Version`.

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
  (an entity after the ones it references), the updates (only the entities that changed, compared with what was read)
  and the deletes (the orphans too). The id an `IDENTITY` generates goes to the entities that reference it in the
  same script, and is in the entities after the commit.
- `GatewayEntityManager.query` runs a query of λORM and gives its entities, managed, with the relations of its
  `include`.

What is different from a provider on JDBC (the gateway has no interactive transactions yet):

- `flush()` checks the unit of work (the cascades, the orphans, an entity not managed in a relation) but writes
  nothing: the writes go at the commit, so a rollback leaves nothing written.
- The queries read what is committed: what the transaction persisted is in the context (`find`), not in the results of
  a query until the commit.
- A relation `LAZY` that was not read stays as it was: null, or the collection the class creates. Read it with
  `EAGER` or with `query` and its `include`.
- Locks (`LockModeType` other than `NONE`) are not there.
- JPQL, Criteria, `@NamedQuery`, the Metamodel and entity graphs are not there yet: `query` with a query of λORM.
  Native queries are not: the gateway runs no SQL.

The plan: [docs/pending/JPA_PLAN.md](../../../docs/pending/JPA_PLAN.md).

## Developing

From `packages/client-java`: `npm test` installs the client in the local repository of Maven and tests this module
(`scripts/mvn.sh -f jpa/pom.xml test`, Maven in Docker when it is not installed).
