---
'@lambdaorm/data-gateway-client-node': minor
---

λORM's client for Node, in the place of `@lambdaorm/client` (deprecated): `Repository`, `ReadRepository` and
`WriteRepository` with the methods of λORM's (`insert`, `update`, `list`, `first`, `query()`…) on a connection to the
gateway, with the `stage` and the `view` of their queries; `Queryable`, `OneToMany`, `ManyToOne`, `OneToOne` and the
options and metadata of a query exported from `@lambdaorm/base`, for the model of a domain.
