# Changelog

## Unreleased

- The first version (phase J1 of `docs/pending/JPA_PLAN.md`): a `PersistenceProvider` of JPA 3.1 on the λORM Data
  Gateway, with its `EntityManagerFactory` (from `persistence.xml` or `GatewayPersistence`), the entity classes checked
  against the domain of the gateway, `find` with the relations `EAGER`, `persist`, `merge`, `remove`, `refresh`,
  `detach`, the cascades and `orphanRemoval`, the persistence context (a map of identity, the changes found by
  comparison), and `EntityTransaction`: the commit writes the unit of work in one script of λORM. The queries of λORM
  with `GatewayEntityManager.query`.
