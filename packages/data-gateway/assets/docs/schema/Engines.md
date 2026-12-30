# Engines

This page lists the differences between the database engines supported by λORM. Read it when you choose an engine, move a model from one engine to another, or run the same model on several engines.

A source of a schema can be of any dialect of λORM: the [list](#dialects), grouped by kind, is below. The details of
this page are of the engines that the integration tests of λORM check: PostgreSQL 16, MySQL 8.4, MariaDB 11.4,
SQL Server 2022, Oracle 23 Free and MongoDB 7, and SQLite (dialect `SQLjs`, in the process of the gateway). The same
model gives the same results on every engine, except for the differences below.

The drivers are inside the gateway (the image `flaviorita/data-gateway`): an application installs nothing but a [client](../clients/index.md). The Oracle sources need Oracle's Instant Client, which the image has. MongoDB Atlas also gives `$vectorSearch`.

A REST API can also be a source, with the dialect `Http`: see [A REST API as a source](HttpSource.md). And a gRPC API, with the dialect `Grpc`: see [A gRPC API as a source](GrpcSource.md). And an MCP server, with the dialect `Mcp`: see [An MCP server as a source](McpSource.md).

## Dialects {#dialects}

The value of `dialect` of a [source](SchemaDefinition.md).

The state of each one, in the published gateway (`flaviorita/data-gateway`):

- **Implemented**: its driver is in the gateway, and its queries were run against the engine. The cloud versions
  (Aurora, Cloud SQL, Oracle ADW) and TimechoDB use the driver and the SQL of the engine they come from (MySQL,
  PostgreSQL, Oracle, IoTDB), which is the one that was run.
- **In development**: the dialect is defined, but the gateway doesn't have its driver yet, or it wasn't run against the
  engine. Don't count on it for production.

| Kind | Implemented | In development |
| --- | --- | --- |
| Relational SQL (server) | MySQL, MariaDB, PostgreSQL, SqlServer, Oracle, CrateDB | DB2, DB2zOS, DB2iSeries, Informix, Firebird, MaxDB, Virtuoso |
| Relational SQL in the cloud | AuroraMySQL, AuroraPostgreSQL, CloudSqlMySQL, CloudSqlPostgreSQL, OracleADW | — |
| Analytical / data warehouse | Greenplum | Exasol, Vertica, Teradata, SapHana, Netezza, Databricks, Ocient, Kylin |
| Embedded | SQLite (alias SqlLite), SQLjs, LibSQL, H2 | HSQLDB, Derby, Access, Dbf |
| Distributed columnar (CQL) | — | Cassandra, ScyllaDB |
| Time series, with SQL | TimescaleDB, GreptimeDB | DolphinDB |
| Time series, over HTTP | InfluxDB, TDengine, Machbase, IoTDB, TimechoDB | Timestream |
| Documents, with the MongoDB protocol | MongoDB, FerretDB | CosmosDB (its MongoDB API) |
| Documents, over HTTP | CouchDB, Couchbase, CosmosDBNoSQL, DynamoDB | — |
| Key-value | Redis, Valkey, Etcd | — |
| Text search | Elasticsearch, OpenSearch, Solr | — |
| APIs | Http (REST), Grpc, Mcp (the tools of an MCP server) | — |

Implemented doesn't mean that all of them do the same: the engines without joins (key-value, documents over HTTP, text
search) don't filter by a field of a relation, nor write many rows with a filter, for example.

## Summary

| | PostgreSQL | MySQL / MariaDB | SQL Server | Oracle | SQLite (SQLjs) | MongoDB |
| --- | --- | --- | --- | --- | --- | --- |
| string without `length` | `TEXT` | `VARCHAR(80)` | `NVARCHAR(80)` | `VARCHAR2(80)` | `VARCHAR(80)` | — |
| `json` | `JSONB` | `JSON` | `NVARCHAR(MAX)` | `CLOB` | `JSON` (text) | native |
| `text` | `TEXT` | `TEXT` | `NVARCHAR(MAX)` | `CLOB` | `TEXT` | string |
| `point` | `geography` (PostGIS) | `POINT` | `geography` | `SDO_GEOMETRY` (Spatial) | `TEXT`, no geo functions | GeoJSON |
| `vector` | `vector` (pgvector) | MariaDB 11.7 only | SQL Server 2025 | Oracle 23ai | no | Atlas (`$vectorSearch`) |
| `''` (empty string) | `''` | `''` | `''` | **NULL** | `''` | `''` |
| `upsert()` | yes | yes | yes (`MERGE`) | yes (`MERGE`) | yes | not yet (clear error) |
| `update().include()` of a composite relation | yes | yes | yes | yes | yes | yes (children are embedded) |
| composite children | own table | own table | own table | own table | own table | embedded in the parent's document |
| push / fetch of columns | yes | yes | yes | yes | yes; a column's type or nullability can't be changed | schemaless: the collections, and the fields the model doesn't have |
| unique key | constraint | constraint | constraint | constraint | unique index | — |
| foreign keys | yes | yes | yes | yes | not created | — |
| column rename (`previousMapping`) | `RENAME COLUMN` | `RENAME COLUMN` | `sp_rename` | `RENAME COLUMN` | `RENAME COLUMN` | — |
| `hash(x)` / `hash(x, key)` | yes / yes (`pgcrypto`) | yes / no | yes / no | yes / no | no / no | no / no |
| transactions | yes | yes | yes | yes | yes | needs a replica set |
| pool of connections | a pool per source (10) | a pool per source (10) | a pool per source (10) | a pool of sessions per source (10) | in the process | the driver's, per source |
| bulk insert | `unnest` | `VALUES` | `OPENJSON` | `VALUES` | `VALUES` | `insertMany` |
| streaming read | `DECLARE CURSOR` | read whole | read whole | read whole | read whole | read whole |

## Types

- **String without length**: unbounded (`TEXT`) only on PostgreSQL; on the other engines it is `VARCHAR(80)` (`NVARCHAR(80)` on SQL Server). Set `length` for longer values, or `dbType` in the property mapping.
- **json**: objects and lists are written and read as such on every engine; the column type changes (see the table). A path inside it (`p.meta.address.city`) can be read, filtered and written on every engine.
- **text**: `TEXT`, and `CLOB` on Oracle. It is a string in the expressions: a text that looks like a date comes back as it was written.
- **point**: a GeoJSON point on every engine that has it. PostgreSQL needs PostGIS (`CREATE EXTENSION postgis`); Oracle needs Spatial (the `slim` images of Oracle Free do not have it), and push does not create its spatial index. SQL Server and Oracle measure `distance` on the ellipsoid, so their meters differ a little from the other engines. SQLite stores the point as text but has none of the functions (`distance`, `within`, `inside`).
- **vector**: PostgreSQL with pgvector, MariaDB 11.7, SQL Server 2025 and Oracle 23ai. MySQL, SQLite and MongoDB without Atlas do not have it; on MongoDB Atlas a nearest-neighbor query is `$vectorSearch` (see [Vectors](../queries/JsonVectorsPoints.md#vectors)). `innerProduct` is not available on MariaDB.
- **dateTime**: PostgreSQL writes it with milliseconds and offset, so a `timestamptz(3)` column (`dbType`) keeps the exact instant. On the other engines the precision depends on the column type (`DATETIME` keeps at least the seconds).
- **boolean** and **json** on SQLite are stored as `0`/`1` and text, and come back as the model has them.
- **BIGINT, NUMERIC and MONEY on PostgreSQL**: a `BIGINT` is a 64-bit integer; `NUMERIC` and `MONEY` come as
  numbers, which lose precision with many decimals.
- **DATE on PostgreSQL**: it comes as the instant of its day in UTC; a `TIMESTAMP` without a zone is UTC too.
- **Empty string**: `''`, `0` and `false` are values, never NULL. Oracle is the exception: it has no empty string and stores `''` as NULL, so a value written as `''` comes back as `null` and a filter `p.email == ""` finds nothing.

See [Property types](SchemaDefinition-Domain.md#property-types) and [JSON, vectors and points](../queries/JsonVectorsPoints.md).

## Writes

- `update` and `delete` return the number of affected rows on every engine.
- [`upsert()`](../queries/Insert.md#upsert) uses `ON CONFLICT … DO UPDATE` on PostgreSQL and SQLite, `ON DUPLICATE KEY UPDATE` on MySQL and MariaDB, and `MERGE` on SQL Server and Oracle. On MongoDB it fails with a "not supported yet" error.
- [`update().include()` of a composite relation](../queries/Update.md#update-an-aggregate-composite-relation) inserts, updates and deletes the children with upsert, so it has the same support. On MongoDB the composite children are embedded in the parent's document, so the update replaces them there.
- An `autoIncrement` key is `AUTO_INCREMENT` on MySQL and MariaDB, `IDENTITY` on SQL Server, and the rowid on SQLite (an `INTEGER` primary key).
- [`bulkInsert`](../queries/BulkInsert.md) sends each value as a parameter on every engine. PostgreSQL sends one parameter per column, the array of its values (`INSERT … SELECT * FROM unnest($1::type[], …)`), and SQL Server the rows as one JSON parameter (`OPENJSON`), typed as the columns in the database; with a point, a vector or an array column both use `VALUES`, within the parameters the engine accepts (65535 and 2000). See [Performance](../Performance.md#bulk-writes).

## Masking

The mask functions of the [views](Views.md#mask-functions) (`mask`, `maskLeft`, `maskRight`, `maskEmail`) are translated to every engine. `hash(x)` (SHA-256) exists on PostgreSQL, MySQL, MariaDB, SQL Server and Oracle; `hash(x, key)` (HMAC) only on PostgreSQL, with `pgcrypto`. Where a function is missing, the query fails when it is compiled, instead of being computed in memory.

## Stage commands

- `push` and `fetch` compare tables, columns, keys and indexes on every SQL engine; `fetch` compares the foreign keys, the unique key and the indexes by their columns.
- `dgw read` gives the native type of each column in `dbType`, as the engine names it (on PostgreSQL the short name: `varchar`, `int4`, `timestamptz`, `bpchar`), its length and, when the type has them, `precision` and `scale` (Oracle's `NUMBER(19,4)` → 19 and 4; PostgreSQL's `timestamp` → 6, MySQL's `datetime` → 0, SQL Server's `datetime2(3)` → 3; an integer, a text, Oracle's `DATE` and SQL Server's `datetime` have none).
- `dgw read` gives each mapping, in `dbSchema`, the schema of the database it read: `current_schema()` on PostgreSQL, the database on MySQL, MariaDB and MongoDB, `SCHEMA_NAME()` on SQL Server and the current schema on Oracle; SQLite has none.
- MySQL and MariaDB read the primary and unique keys of each table in their order, and create, read and drop indexes; a lone unique index of an entity without `uniqueKey` reads back as its `uniqueKey`, because there a unique index is a unique constraint. Oracle reads and drops its normal indexes.
- On SQLite, an `INTEGER PRIMARY KEY` is the rowid, which numbers itself: `pull` works whether or not the model declares it `autoIncrement`.
- `push` changes the type, length or nullability of a column with the syntax of each engine: `MODIFY` with the whole definition on MySQL and MariaDB (it keeps `AUTO_INCREMENT`), `ALTER COLUMN` with the type and the nullability on SQL Server, `ALTER COLUMN … SET DATA TYPE` / `SET NOT NULL` on PostgreSQL, and `MODIFY` on Oracle.
- SQLite does not add constraints to an existing table nor change a column: the unique key is a unique index, foreign keys are not created (SQLite does not check them by default), and changing the type or the nullability of a column is a clear error. Push reads its structure from `sqlite_master`.
- PostgreSQL reads the type of `geography` and `vector` columns, so a second push or a fetch finds no difference in them.
- On MongoDB, `push` of a new collection creates the unique index of its primary key, `<collection>_PK` (not when the key is mapped to `_id`, which has its own), so a read by the key doesn't scan
  the collection. A collection pushed before needs it once:
  `db.<collection>.createIndex({ <key>: 1 }, { name: '<collection>_PK', unique: true })`.
- MongoDB is schemaless: its fields are whatever its documents have. `dgw read` gives the fields of each collection, and `fetch` reports the ones the model doesn't have.

See [Push](SchemaSynchronization-Push.md) and [Fetch](SchemaSynchronization-Fetch.md).

## Connections and pools

Every engine with a server keeps its connections in a pool per source: an execution takes one and gives it back when it
ends, and a transaction keeps its own until the commit or the rollback. A connection that broke, or that was left in a
transaction, is closed instead of going back to the pool. The options go in the `connection` of the source:

| Engine | Pool | Options (default) |
| --- | --- | --- |
| PostgreSQL | a pool per source | `max` (10), `connectionTimeoutMillis` (10 s), `preparedStatements` (`true`), `options` (of the session) |
| MySQL, MariaDB | a pool per source | `connectionLimit` (10) |
| SQL Server | a pool per source | `max` (10), `options.connectTimeout` (15 s), `options.encrypt`, `options.trustServerCertificate` |
| Oracle | a pool of sessions per source | `poolMax` (10) |
| MongoDB | the client of the driver, one per source | `maxPoolSize` and the other options in the `url`; `transactions` (`true`) |
| SQLite (SQLjs) | in the process: no pool | `file` |

```yaml
sources:
  - name: Crm
    dialect: PostgreSQL
    connection:
      host: ${PG_HOST}
      user: ${PG_USER}
      password: ${PG_PASSWORD}
      database: crm
      max: 20
      connectionTimeoutMillis: 5000
```

- **PostgreSQL**: a client connects within `connectionTimeoutMillis`, 10 s when the connection doesn't say it. Each
  sentence is a prepared statement, kept by its connection (`preparedStatements: false` turns it off). The session is
  in UTC (`-c TimeZone=UTC` goes with the `options` of the connection).
- **MySQL, MariaDB, Oracle**: the session is in UTC. An Oracle source waits up to 60 s for a free session of its pool.
- **SQL Server**: a login that the server doesn't answer fails after `options.connectTimeout`.
- **MongoDB**: without a replica set, `transactions: false` writes each sentence on its own.

Several gateways (replicas) each have their own pools: keep the sum of their sizes below the connections the database
accepts. See [Performance](../Performance.md).

## Transactions

- On every SQL engine a transaction uses one connection per source and commits or rolls back source by source (there is no two-phase commit).
- SQLite has real transactions (`BEGIN`, `COMMIT`, `ROLLBACK`). All its connections share the same database: the file of `file` in the `connection` (each write out of a transaction and each commit are written to it), or one in memory without it.
- MongoDB transactions need a replica set.
- An Http, Grpc or Mcp source has no rollback: inside a transaction its writes wait for the commit, which it does before the databases (see [A REST API as a source](HttpSource.md)).
