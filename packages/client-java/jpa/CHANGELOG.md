# Changelog

## Unreleased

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
