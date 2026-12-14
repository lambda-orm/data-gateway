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
 - tools: todos los endpoints deberian ser expluestos como tools
   

## Labs

en /home/flavio/personal/lambdaorm/data-gateway-labs
completar todos los labs para todos los lenguajes
en el caso de Java, se deberan hacer laboratorios usando JPN y otros usando QueryBuilder

## IDE

- Pantalla de Query:
  - En la opcion de guardar como archivo:
    - debe mostrar la opcion de generar varios archivos pudiendolos limitar por registros o por tamaño
    - el nombre del archivo debe comenzar con el nombre de la entidad principal _ fecha
  - wizard: 
    - en el grafico solo se deben listar las propiedades que se incluiran
    - al seleccionar una entidad, se mostrara en el formulario de la derecha:
      - los campos con el check para poder setear los que se quieren incluir (inicialmente todos)
      - tambien se podra modificar el label con el que se retorna el campo
      - tambien se podra agregar columnas definiendo el label y la expression  
      - filter: filtro que aplica la entidad, permitiendo agregar filtros por entidades include
      - order: order que aplica a la entidad, para poder definir un orden tanto en la entidad principal como en las entidades include
      - paginacion: solo se podra setear si es la entidad principal
    - habra un boton en el toolbar que permitira ver como va quedando el query
    - en el grafico  solo se mostraran los campos incluidos, el filtro y el orden si es que se definieron. en le caso de paginacion, se mostrara en la entidad principal
    - cuando se muestran los diagramas de las entidades, se mostrara un icono que representa el tipo del dato, pero no se mostrara en tipo de dato con la longitud
    - cuando las consultas traen mucha informacion, se debe permitir visualizar los primeros resultados en el editor monaco para json e yaml
      como tambien para la vista de tabla.
      Se debera mencioar arriba que son los first rows , mostrar la cantidad y de cuanto.
      dando la posibilidad a descargar en archivo/s si se desea obtener todo
  - Diagramas:
    - en tl toolbar: los botones de Save, Entities seran iconos con los tooltip correspondientes
    - para los filtros de entidad y property, se agregara un icono filter que abrira un formulario con los dos filtros y el boton apply
    - se agregara un icono de options: donde abrira un formulario donde se seteara: show: con el combo de opciones
      el check de relations names
    - Al seleccionar una entidad , se abrira un formulario a la derecha, que permitira elegir los campos a ver
      en este caso esta configuracion aplica por cada entidad.
   - Sources:
     - Se deben agregar formularios para crear las conexiones similar a DBeaver . con botones de Test.
         


## WIKI

La Wiki estaba orientada a LambdaORM libreria de node, que incluyo Data Gateway y Data Gateway IDE
ahora hay que refactorizar: dado que el producto es Data Gateway que ahora esta en rust
lo que es el lambdaORM (rust) es parte del data-gateway, por lo cual la wiki debe estar orientada a Data Gateway.

Data Gateway ya no sera una seccion , sino que sera lo principal
Data Gateway IDE: hay que actualizarlo con los cambios en las pantallas
Las secciones Queries, Schema quedan por que se sigue trabajando con el mismo lenguaje de consultas y schema
Usage se debe actualizar y debe contener los links a los diferentes laboratorios por clientes 
Habra una seccion general de Clients y se debera agregar secciones por cada cliente
- CLI
- NodeJS
- Java
- csharp
- Python
- Go
- Rust

## LambdaORM (rust) Dialects

priorizar H2 y SQLite para cumplir con JPA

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

## Clear

Limpieaza general, se han creado proyectos y carpetas por todos lados.
Hay que eliminar lo que no es necesario y dejar todo prolijo



  