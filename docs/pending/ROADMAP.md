# Roadmap


## Gateway Clients

- api: 
    - authentication: bearer token, apikey, basic
    - cli: login , logout, queries, scripts: directos o desde archivos 
    - generate code: poder generar el codigo para los diferentes lenguajes
- nodejs: cliente que utiliza lambda de javascript como query o consulas por texto (debe cumplir todo lo que  hacia la libreria de lambdaorm)
- java: 
    - jpa provider: implementacion liviana de  provider de jpa
    - queryBuider: para la creacion de las consultas de forma simple y con ayuda
    - management: para tareas de management desde el codigo  
- csharp:
    - queryBuider: para la creacion de las consultas de forma simple y con ayuda
    - management: para tareas de management desde el codigo
- go:
    - queryBuider: para la creacion de las consultas de forma simple y con ayuda
    - management: para tareas de management desde el codigo
- rust:
    - queryBuider: para la creacion de las consultas de forma simple y con ayuda
    - management: para tareas de management desde el codigo
- python:
    - queryBuider: para la creacion de las consultas de forma simple y con ayuda . puede ser similar a sqlalchemy pero con las funciones de LambdaORM
    - management: para tareas de management desde el codigo
- mcp:
 - tools:
   - descubrimiento:
     - entities: lista todas las entidades con el nombre y la descripcion (en base a una vista)
     - entity: lista todas las propiedades con jsonSchema donde incluye nombre del campo, tipo de datos, constraints, etc, tambien lista todas   las relaciones con el nombre de la relacion y descripcion (en base a una vista)
     - query: permite ejecutar queries sobre una vista y stage
     - stages: listado de los stages
     - stage: informacion comleta de un stage 
   - metadata:
     -  

## Labs

completar todos los labs para todos los lenguajes

## IDE

- 

## WIKI



## LambdaORM (rust) Dialects

- SQL
  - IBM DB2 (LUW, z/OS, iSeries / AS400)
  - IBM Informix
  - Firebird
  - SAP MaxDB
  - Virtuoso
  - CrateDB
  - Amazon Aurora y Google Cloud SQL
- NoSQL
  - Orientados a documentos: Couchbase, CouchDB, FerretDB, Azure Cosmos DB, AWS DynamoDB
  - Clave-valor / En memoria / Columnar: Apache Cassandra, Redis, Valkey, etcd
- Analytical
  - Greenplum
  - Exasol
  - Vertica
  - Teradata
  - SAP HANA
  - Netezza
  - Azure Databricks y Oracle Autonomous Data Warehouse
  - Ocient y Apache Kylin
- Embedded
  - SQLite
  - H2
  - HSQLDB
  - Apache Derby / Java DB
  - libSQL
  - Microsoft Access y DBF
  - Windows Management Instrumentation (WMI)
- Timeseries
  - Timescale
  - InfluxDB
  - TDengine
  - Machbase
  - TimechoDB
  - DolphinDB
  - GreptimeDB
  - AWS Timestream
- Hadoop / BigData
  - Ecosistema de big data y motores distribuidos/analíticos compatibles con DBeaver (como Apache Kylin, Greenplum, Vertica o Databricks, según el entorno y la edición).
- Full-text search
  - Elasticsearch
  - Apache Solr
  - OpenSearch


  