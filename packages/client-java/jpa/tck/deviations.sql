-- What the run of the TCK changes in its DDL for PostgreSQL, and why (README.md): the provider writes through λORM,
-- not through JDBC, and some types of the DDL are not those λORM reads and writes.
-- A byte[] of the TCK is an OID there (a large object, as Hibernate maps @Lob on PostgreSQL); λORM writes a binary
-- value as BYTEA (base64 in JSON): the column is a BYTEA, as JPA maps a byte[] without @Lob.
ALTER TABLE datatypes ALTER COLUMN bytearraydata TYPE BYTEA USING NULL;
