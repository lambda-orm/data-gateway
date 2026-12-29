# Deuda técnica del proveedor de JPA

> 2026-12-11. Lo que el análisis ([`CLIENT_JAVA_JPA_ANALISYS.md`](./CLIENT_JAVA_JPA_ANALISYS.md)) deja fuera de las
> fases (§13) por los criterios del usuario: **lo muy complejo, lo innecesario o lo de poco uso por ahora**. No se
> pierde: cada punto dice por qué se difiere y qué lo haría volver. Los ids son los de la tabla del §12 del análisis.
>
> **2026-12-12**, el cierre de JPA (decidido): se termina con lo hecho, publicado, más los procedimientos y funciones
> declarados (L10, G3, P14), `orm.xml` (P12) y los bugs de λORM (L14, L15, L16); lo de esta tabla queda como deuda.

## Descartado (no es deuda: no se hace)

| Qué | Por qué |
| --- | --- |
| **SQL enviado por el cliente**: `createNativeQuery` con SQL, un endpoint de SQL crudo en la gateway (el G3 original), los scripts de DDL en SQL de la generación de esquema (`create-source`/`drop-source` = `script`, `create-script-source`, `drop-script-source`, `sql-load-script-source`), aunque sean los que generó el proveedor (2026-12-12) | Rompe con la esencia de λORM: las vistas, los roles y los filtros de filas serían salteables, y ata la aplicación a una fuente. Lo nativo de esta gateway es λORM (`createNativeQuery` con λORM, §5.4); los procedimientos y funciones de la base sí, declarados en el esquema (L10, G3) |
| Herencia `TABLE_PER_CLASS` | Opcional en la especificación; λORM no tiene unión entre tablas para resolverla (§3.2) |
| XA real (dos fases) | Con JTA la gateway sería un recurso de una fase (§7.2) |

## Deuda

| Id | Qué | Por qué se difiere | Qué lo haría volver | Depende de |
| --- | --- | --- | --- | --- |
| P16 | `SchemaManager` (3.2): `create`, `drop`, `validate`, `truncate` | La generación de esquema (`database.action`, `scripts.action`) ya está (P1c, G10, 2026-12-12); `SchemaManager` es su API en código, poco usada | Proyectos que la usen en sus pruebas | P1c, G10 |
| P3b | `dgw build --jpa` genera el metamodelo estático (`Order_`) | P3 completa las `@StaticMetamodel` que existan; generarlas es comodidad | Uso de Criteria tipado con clases generadas | P3, lambdaorm-rust |
| P5b (parte) | To-one LAZY real, con los proxies de entidad | `getReference` ya no lee (2026-12-29, subclases de ByteBuddy, sin *shade*; las clases que no se pueden extender siguen leyendo). Para to-one, LAZY es una sugerencia y la carga por lote (P5) cubre el rendimiento | Mediciones (T4) que muestren lecturas de más por to-one | P5 |
| P5c | Módulo de Jackson para colecciones no cargadas | Serializar entidades directamente en una API es un antipatrón; con *open-in-view* la carga funciona | Pedido de proyectos que serialicen entidades | P5 |
| P7 (parte) | Listeners creados por CDI (`jakarta.persistence.bean.manager`) | Spring (S1) los crea por su cuenta; CDI es de servidores EE | Uso en un servidor EE | — |
| P14 (parte) | `@SqlResultSetMapping`, `@EntityResult`, `@ConstructorResult`, `@ColumnResult` | Sin SQL del cliente pierde casi todo su uso; `resultClass`, `Tuple` y las proyecciones de λORM lo cubren | Procedimientos con resultados que haya que mapear a varias entidades | P14 |
| P17 | JTA (`Synchronization` sobre G1, `SynchronizationType`, `joinTransaction`) | Spring usa `RESOURCE_LOCAL` (`JpaTransactionManager`); JTA es de servidores EE | Uso en un servidor EE | G1 |
| P19, G6 | Caché de segundo nivel e invalidación por suscripciones | Poco uso; sin invalidación entre procesos sirve datos viejos (otras aplicaciones escriben por la gateway); G6 (suscripciones en la gateway de Rust) sigue como pendiente de la gateway (`../DATA_GATEWAY.md`) | Datos de referencia con muchas lecturas por id medidos (T4) | G6 |
| P20 (parte) | `module-info.java` por jar (JPMS) y GraalVM native image | Las aplicaciones Spring Boot corren en el classpath; los jars ya tienen `Automatic-Module-Name` | Proyectos en el module path o con imagen nativa (Spring Boot native, Quarkus) | C1 |
| P21 (parte), L2 | Operaciones de conjuntos (`union`, `intersect`, `except` en JPQL y en Criteria 3.2) | Poco uso; λORM no las tiene | Pedido de proyectos | lambdaorm-rust |
| L7 (parte) | `CAST` de JPQL (`LOCATE`, `SQRT`, `POWER`, `EXTRACT`, `TRIM` de un carácter ya están, 2026-12-12) | Poco uso; `toNumber`/`toString` cubren lo común | Pedido de proyectos o el TCK | lambdaorm-rust |
| L9 (parte) | `JOIN … ON` con una condición propia (el `LEFT JOIN` de una relación es `join: left` en el esquema) | Agrega al lenguaje de λORM: solo con el visto del usuario | Pedido de proyectos | lambdaorm-rust |
| P2 (parte) | Un `Map` por una entidad como clave (`@MapKeyJoinColumn`) o con la clave en una tabla de links o de valores; el `join` de un `Map` en Criteria (`KEY`, `VALUE`, `ENTRY`) | `@MapKey` y `@MapKeyColumn` de una `@OneToMany` ya están (2026-12-12) | Proyectos que lo usen; el TCK (~20 pruebas) | — |
| T2 (parte) | Las clases del TCK que su esquema no asocia: relaciones que su DDL no declara (`@ElementCollection`, overrides de `@JoinColumn`/`@JoinTable`, ids derivados) | Es del armado del esquema del TCK (`catalog.py`, `tck.Relations`), no de las aplicaciones | Subir el TCK | — |
| L12 | Una propiedad `version` en el esquema, verificada por λORM | El proveedor ya la verifica en el script (P18) | Otros clientes (Node, Go…) que quieran bloqueo optimista | lambdaorm-rust |
| G7, P9 (parte) | Idempotencia del commit (`Idempotency-Key`) y su reintento | Caso raro (la conexión se corta durante el commit); con JDBC tampoco se resuelve | Errores de red frecuentes medidos en producción | — |
| L6 (parte) | `PessimisticLockScope.EXTENDED` | Poco uso | Pedido de proyectos | L6 |
| ~~P2 (parte)~~ | ~~Acceso por propiedad (`@Access(PROPERTY)`, anotaciones en los getters) | Poco uso (las anotaciones van en los campos; Lombok y Kotlin también); exige que el acceso deje de ser por campo en todo el núcleo | Proyectos con las anotaciones en los getters | — **Salió de la deuda el 2026-12-11**: el TCK lo usa en la mitad de sus entidades (198 de 408); hecho en la fase 3 |
| P2 (parte) | `@MapsId` (id derivado de una relación) | Poco uso; se mapea la clave de la relación como un campo del id (`@IdClass` o `@EmbeddedId`) más la relación, que ya funciona | Proyectos migrados que lo usen | — |
| T2 (parte) | El TCK al 100% y la certificación de la Eclipse Foundation | El criterio es lo que usan los proyectos (§14.1); el TCK es la medida | Decisión de certificar | todo lo anterior |
