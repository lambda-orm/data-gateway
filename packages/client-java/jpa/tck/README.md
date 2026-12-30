# The TCK of Jakarta Persistence on the provider

The TCK of Jakarta Persistence 3.2.1 in Java SE (`RESOURCE_LOCAL`) on the provider of the λORM Data Gateway: a measure,
not the criterion of "complete" (§11 of `docs/pending/JPA/CLIENT_JAVA_JPA_ANALISYS.md`). Its result, by area and with
the most frequent reasons of the failures, is written to `TCK_STATUS.md`, which stays on the machine (git ignores it):
the Eclipse Foundation TCK License 1.1 doesn't allow statements of partial compatibility based on the TCK. So neither the
result nor any part of it is published, and the providers make no claim of compatibility.

```bash
npm run test:tck                                   # from packages/client-java: installs the provider, runs tck.sh
DATA_GATEWAY_IMAGE=flaviorita/data-gateway:local jpa/tck/tck.sh
TESTS='ee.jakarta.tck.persistence.core.query.**' KEEP=1 jpa/tck/tck.sh
```

How it runs:

- **The TCK**: `jakarta-persistence-tck-3.2.1.zip` of download.eclipse.org (its sha256 checked), kept in
  `~/.cache/lambdaorm-data-gateway/tck`; its jars installed in the repository of Maven of `scripts/mvn.sh`. The 3.1 one
  is of the old harness (JavaTest): the 3.2 is the measure.
- **The database**: PostgreSQL with the DDL of the TCK (`sql/postgresql/postgresql.ddl.persistence.sql`), changed by
  `deviations.sql` where its types are not those λORM writes: the `byte[]` of `DATATYPES` is an `OID` (a large
  object), λORM writes binaries as `BYTEA`.
- **The schema**: one, `tck`, of that database: `catalog.py` writes it from `information_schema` (an entity for each
  table, named as it, its columns, its keys, a relation for each foreign key), what `pull` of λORM would do (L18: it
  names the target of a relation twice). Each test associates its classes with it by their `@Table` and `@Column` (P1a):
  the 408 entities of the TCK share 56 tables, with names and shapes of their own.
- **The relations the database doesn't declare**: its DDL has no foreign key for many columns of keys (`EMPLOYEE.FK_DEPT`);
  `tck.Relations` generates the schema of the classes of each package (P1b) and writes their relations by table and
  column, which `catalog.py` adds (what someone who reviews the schema of a database without foreign keys adds).
- **The cleaning**: the TCK cleans what a test leaves with SQL (`createNativeQuery("DELETE FROM …")`), which the gateway
  doesn't run; `CleanTables` (an extension of JUnit, autodetected) empties every table by JDBC before each test.
- **The runner**: `runner/pom.xml`, the system properties of `bin/pom.xml` of the TCK with this provider; the url of the
  gateway by a variable (the TCK splits the properties of the provider by `:`).
- **The status**: `status.py` from the reports of surefire; the exclude list of the TCK is not counted.
