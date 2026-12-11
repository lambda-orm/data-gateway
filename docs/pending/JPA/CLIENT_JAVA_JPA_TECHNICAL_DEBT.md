# Deuda técnica del proveedor de JPA

> 2026-12-11. Lo que el análisis ([`CLIENT_JAVA_JPA_ANALISYS.md`](./CLIENT_JAVA_JPA_ANALISYS.md)) deja fuera de las
> fases (§13) por los criterios del usuario: **lo muy complejo, lo innecesario o lo de poco uso por ahora**. No se
> pierde: cada punto dice por qué se difiere y qué lo haría volver. Los ids son los de la tabla del §12 del análisis.

## Descartado (no es deuda: no se hace)

| Qué | Por qué |
| --- | --- |
| **SQL enviado por el cliente**: `createNativeQuery` con SQL, un endpoint de SQL crudo en la gateway (el G3 original), los scripts de DDL en SQL de la generación de esquema (`create-source`/`drop-source` = `script`, `sql-load-script-source` con SQL) | Rompe con la esencia de λORM: las vistas, los roles y los filtros de filas serían salteables, y ata la aplicación a una fuente. Lo nativo de esta gateway es λORM (`createNativeQuery` con λORM, §5.4); los procedimientos y funciones de la base sí, declarados en el esquema (L10, G3) |
| Herencia `TABLE_PER_CLASS` | Opcional en la especificación; λORM no tiene unión entre tablas para resolverla (§3.2) |
| XA real (dos fases) | Con JTA la gateway sería un recurso de una fase (§7.2) |

## Deuda

| Id | Qué | Por qué se difiere | Qué lo haría volver | Depende de |
| --- | --- | --- | --- | --- |
| P1c, P16 | Generación de esquema del proveedor (`database.action`, `scripts.action`) y `SchemaManager` (3.2) | El esquema se maneja con λORM (`dgw schema push`, el workbench); requiere una credencial de management en la aplicación | Proyectos que usen `ddl-auto`/`database.action` en desarrollo y no quieran `dgw` | P1b, management (§3.1) |
| P3b | `dgw build --jpa` genera el metamodelo estático (`Order_`) | P3 completa las `@StaticMetamodel` que existan; generarlas es comodidad | Uso de Criteria tipado con clases generadas | P3, lambdaorm-rust |
| P5b | Proxies de entidad (ByteBuddy *shaded*): to-one LAZY real, `getReference` sin leer | LAZY es una sugerencia; la carga por lote (P5) cubre el rendimiento; bytecode es complejo | Mediciones (T4) que muestren lecturas de más por to-one | P5 |
| P5c | Módulo de Jackson para colecciones no cargadas | Serializar entidades directamente en una API es un antipatrón; con *open-in-view* la carga funciona | Pedido de proyectos que serialicen entidades | P5 |
| P7 (parte) | Listeners creados por CDI (`jakarta.persistence.bean.manager`) | Spring (S1) los crea por su cuenta; CDI es de servidores EE | Uso en un servidor EE | — |
| P12 | `orm.xml` (adapter `OrmXml`, versiones 2.2–3.2) | Poco uso en proyectos actuales (anotaciones); trabajo grande | Proyectos migrados que lo usen; el TCK lo usa mucho | P2 |
| P14 (parte) | `@SqlResultSetMapping`, `@EntityResult`, `@ConstructorResult`, `@ColumnResult` | Sin SQL del cliente pierde casi todo su uso; `resultClass`, `Tuple` y las proyecciones de λORM lo cubren | Procedimientos con resultados que haya que mapear a varias entidades | P14 |
| P17 | JTA (`Synchronization` sobre G1, `SynchronizationType`, `joinTransaction`) | Spring usa `RESOURCE_LOCAL` (`JpaTransactionManager`); JTA es de servidores EE | Uso en un servidor EE | G1 |
| P19, G6 | Caché de segundo nivel e invalidación por suscripciones | Poco uso; sin invalidación entre procesos sirve datos viejos (otras aplicaciones escriben por la gateway); G6 (suscripciones en la gateway de Rust) sigue como pendiente de la gateway (`../DATA_GATEWAY.md`) | Datos de referencia con muchas lecturas por id medidos (T4) | G6 |
| P20 (parte) | `module-info.java` por jar (JPMS) y GraalVM native image | Las aplicaciones Spring Boot corren en el classpath; los jars ya tienen `Automatic-Module-Name` | Proyectos en el module path o con imagen nativa (Spring Boot native, Quarkus) | C1 |
| P21 (parte), L2 | Operaciones de conjuntos (`union`, `intersect`, `except` en JPQL y en Criteria 3.2) | Poco uso; λORM no las tiene | Pedido de proyectos | lambdaorm-rust |
| L7 (parte) | `LOCATE`, `SQRT`, `CAST` y otras funciones de JPQL que λORM no tiene | Poco uso; `COALESCE` de n argumentos y `NULLIF` el proveedor los reescribe (`nvl` anidado, `when`) | Pedido de proyectos o el TCK | lambdaorm-rust |
| L12 | Una propiedad `version` en el esquema, verificada por λORM | El proveedor ya la verifica en el script (P18) | Otros clientes (Node, Go…) que quieran bloqueo optimista | lambdaorm-rust |
| G7, P9 (parte) | Idempotencia del commit (`Idempotency-Key`) y su reintento | Caso raro (la conexión se corta durante el commit); con JDBC tampoco se resuelve | Errores de red frecuentes medidos en producción | — |
| L6 (parte) | `PessimisticLockScope.EXTENDED` | Poco uso | Pedido de proyectos | L6 |
| ~~P2 (parte)~~ | ~~Acceso por propiedad (`@Access(PROPERTY)`, anotaciones en los getters) | Poco uso (las anotaciones van en los campos; Lombok y Kotlin también); exige que el acceso deje de ser por campo en todo el núcleo | Proyectos con las anotaciones en los getters | — **Salió de la deuda el 2026-12-11**: el TCK lo usa en la mitad de sus entidades (198 de 408); hecho en la fase 3 |
| P2 (parte) | `@MapsId` (id derivado de una relación) | Poco uso; se mapea la clave de la relación como un campo del id (`@IdClass` o `@EmbeddedId`) más la relación, que ya funciona | Proyectos migrados que lo usen | — |
| T2 (parte) | El TCK al 100% y la certificación de la Eclipse Foundation | El criterio es lo que usan los proyectos (§14.1); el TCK es la medida | Decisión de certificar | todo lo anterior |
