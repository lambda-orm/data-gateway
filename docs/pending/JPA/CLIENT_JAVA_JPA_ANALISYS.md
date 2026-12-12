# Análisis: un proveedor completo de JPA sobre la λORM Data Gateway

> Pendiente. El objetivo, decidido por el usuario (2026-12-11): **JPA completo**. Este documento analiza qué significa
> eso para un proveedor que no habla JDBC sino con la gateway, a partir de los documentos 01–07 de esta carpeta (que
> describen lo que la especificación pide de un proveedor **sobre JDBC**, no un diseño a seguir) y del estado de J1
> (`../JPA_PLAN.md` §7). Lo que no se verificó en el código está marcado **(a verificar)**.

## 0. La pregunta de fondo

Los documentos 01–07 describen un proveedor que es, a la vez, mapeador objeto-relacional, generador de SQL, motor de
dialectos, gestor de conexiones y de transacciones: Hibernate o EclipseLink. El nuestro no es eso. En el camino A
(`../JPA_PLAN.md` §1) el proveedor traduce la API de JPA a **consultas y scripts de λORM** que la gateway ejecuta; el
SQL, los dialectos, el DDL y las conexiones son de λORM, y la seguridad (vistas, roles, stages) de la gateway.

Por eso "JPA completo" no es implementar 01–07 tal cual sino responder, para cada cosa que la especificación pide,
**en qué capa vive**:

| Capa | Qué le toca | Dónde |
| --- | --- | --- |
| Proveedor (Java) | La API de JPA: arranque, metadatos, contexto de persistencia, ciclo de vida, JPQL y Criteria → λORM, proxies, eventos, validación, caché L2, traducción de errores | `packages/client-java/jpa` |
| Cliente de Java | El transporte: consultas, scripts, transacciones interactivas, management | `packages/client-java` |
| Gateway (Rust) | Transacciones entre requests, bloqueos, timeouts, llamadas a procedimientos y funciones declarados, autorización de todo eso | `packages/data-gateway` |
| λORM (Rust) | El lenguaje de consultas (lo que JPQL necesite y λORM no exprese), el mapeo (herencia, tablas de unión), filas afectadas, `FOR UPDATE`, secuencias, DDL | lambdaorm-rust |
| La fuente | SQL de cada motor; Mongo, HTTP, gRPC | λORM |

Una consecuencia importante, y una ventaja: el proveedor funciona sobre **cualquier fuente de λORM**, no solo SQL
(Mongo, una API HTTP), y bajo las vistas y roles de la gateway. La contracara: lo que una fuente no pueda (un bloqueo
pesimista en una API HTTP) no se puede ofrecer allí, y eso hay que decirlo con un error claro, no esconderlo.

## 1. Punto de partida (J1)

Hecho y publicado (`data-gateway-jpa-3.1` / `-3.2` 0.1.0, Maven Central 2026-12-11):

- Arquitectura limpia: `core` (dominio, `Session`, contexto de persistencia, puertos `Gateway` y `EntityMetadata`),
  `adapters` (cliente de Java, anotaciones, bootstrap, errores), un adapter de entrada por versión de la API.
- Arranque por `ServiceLoader`, `persistence.xml`, `PersistenceConfiguration` (3.2), Spring
  (`createContainerEntityManagerFactory`); el filtro por `<provider>`.
- `find`, `persist`, `merge`, `remove`, `refresh`, `detach`, `clear`, `contains`; identity map; dirty checking por
  snapshot; cascadas PERSIST/MERGE/REMOVE; `orphanRemoval`; EAGER por `include`.
- La unidad de trabajo como **un script de λORM** en el commit (atómico en la gateway); `flush()` solo valida.
- IDENTITY por el resultado del script; claves foráneas completadas.
- Errores del núcleo traducidos a las excepciones de JPA.
- Java 17 de bytecode, probado en 21 y 25; sin `synchronized`; `Automatic-Module-Name`.

Lo que J1 **no** tiene y la especificación pide está en las secciones siguientes.

## 2. Arranque, SPI y descubrimiento (doc 01)

**Estado**: casi completo.

**Falta, en el proveedor**:

- `module-info.java` con `provides jakarta.persistence.spi.PersistenceProvider` (hoy solo `Automatic-Module-Name`).
  Con JPMS el `ServiceLoader` necesita el `provides`; un jar multi-release (`META-INF/versions/9/module-info.class`)
  lo da sin romper el classpath.
- Las propiedades estándar: `jakarta.persistence.lock.timeout`, `query.timeout`, `sharedCache.mode`,
  `validation.mode`, `validation.factory`, `jakarta.persistence.schema-generation.*`. Las de JDBC
  (`jakarta.persistence.jdbc.url/user/password`) **no aplican**: la conexión es la de la gateway
  (`lambdaorm.gateway.url`, credenciales). Se pueden aceptar como alias de las nuestras para que una aplicación
  existente arranque, pero un `DataSource` no tiene sentido aquí.
- `<exclude-unlisted-classes>false</exclude-unlisted-classes>` y el escaneo de la raíz de la unidad
  (`getPersistenceUnitRootUrl`): hoy solo se leen los `<class>`.
- `<mapping-file>` / `orm.xml` (§3.6).
- Un `persistence.xml` con varias unidades y `emName` vacío.
- `generateSchema` real (§6).
- JTA (§7.2): `info.getTransactionType() == JTA`.

**No aplica**: `ClassTransformer` y `getNewTempClassLoader` solo si se elige enhancement en tiempo de carga (§5.3).

## 3. Metadatos y mapeo (doc 02)

Es **el mayor gap**, y la decisión de diseño más importante.

### 3.1 Dos direcciones del modelo

Hoy el modelo es **dominio primero**: el `lambdaORM.yaml` es la verdad, `dgw build --jpa` genera las clases, y el
proveedor exige que las clases coincidan con el dominio (`EntityModel` valida contra `/entities`). Los nombres de JPA
(`@Entity(name)`, `@JsonProperty`) son los del dominio de λORM; `@Table`, `@Column` no se leen.

Una aplicación JPA existente, y el TCK, son **JPA primero**: sus anotaciones (`@Table(name = "T_ORDER")`, `@Column`,
`@JoinColumn`, `@JoinTable`, `@Inheritance`) son la verdad del mapeo.

**Decidido (2026-12-11): una sola fuente de verdad, el `lambdaORM.yaml` de la gateway.** Los dos modos llegan a él; el
proveedor no reescribe el esquema en tiempo de ejecución salvo que se pida explícitamente, y **modificar el esquema
exige un rol específico**:

1. **Dominio primero, el modo por defecto** (lo de hoy): el yaml manda, `dgw build --jpa` genera las clases, el
   proveedor valida al arrancar. La aplicación nueva sobre λORM.
2. **El proveedor asocia por el mapping, no solo por el dominio** (P1a). Una clase con `@Table`/`@Column` se asocia a
   la entidad de λORM que mapea esa tabla y esas columnas, aunque en el dominio tenga otro nombre (`@Table("T_ORDER")`
   → la entidad `Orders` que mapea `T_ORDER`). Así una aplicación JPA existente sobre una base existente funciona sin
   escribir esquema: `dgw introspect` lee la base y arma el yaml; la aplicación usa sus clases de siempre. Requiere que
   la gateway exponga el mapping de cada entidad (tabla, columnas) (G4), bajo la acción `infrastructure.read` del rol.
3. **JPA primero como generación revisable** (P1b): una herramienta convierte las anotaciones en un `lambdaORM.yaml`
   (dominio + mapping) — un goal de Maven, `dgw`, o `jakarta.persistence.schema-generation.scripts.action` del
   proveedor — que se revisa y se aplica como cualquier cambio de esquema (`dgw push` con su preview). Generar el yaml
   no toca la gateway.
4. **Escritura del esquema solo por opt-in** (P1c): `jakarta.persistence.schema-generation.database.action`
   (`create`, `drop-and-create`, `drop`) escribe el esquema por management y aplica su DDL, solo cuando la unidad lo
   pide explícitamente, pensado para un workspace o stage de desarrollo o pruebas, nunca por defecto.

**El rol que modifica el esquema.** La conexión de datos de la aplicación (la que usa el `EntityManager`) no puede
cambiar el esquema: su rol tiene `read`, `write`, `script`. Para P1c la unidad da **otra credencial**, de management,
cuyo rol tenga las acciones de la gateway que ya existen para eso:

| Operación | Acciones del rol (las de `DATA_GATEWAY_AUTHORIZATION.md`) |
| --- | --- |
| Leer el mapping (P1a) | `infrastructure.read` (y `domain.read`) |
| Escribir el yaml (`create`) | `domain.write`, `infrastructure.write` |
| Aplicar su DDL en el stage | `ddl` |
| `drop`, `drop-and-create` | además `destructive` |

Propiedades nuevas de la unidad, separadas de las de datos y con `${env.X}` como siempre:
`lambdaorm.gateway.admin.url`, `lambdaorm.gateway.admin.apiKey` / `.token` / `.user`. Sin ellas, `database.action`
distinto de `none` falla al arrancar con un error que dice qué falta; con un rol sin esas acciones, el 403 de la
gateway se informa como `PersistenceException` con la acción que falta. El proveedor nunca usa la credencial de
management para los datos, ni la de datos para el esquema.

**Por qué así**: el esquema de la gateway es compartido (otras aplicaciones, la IDE, roles y vistas): un proveedor que
lo reescribe al arrancar puede romper a otros sin que nadie lo vea. El punto 2 cubre el caso más común (aplicación y
base existentes) sin generar nada, con lo que λORM ya hace (`introspect`). El TCK entra por ahí también: crea sus
tablas con sus scripts de DDL, luego `introspect` (o el punto 4 en un stage de pruebas) y el proveedor asocia por el
mapping. Hay un solo camino de cambios del esquema (yaml → push con preview, con su historial y su rol).

### 3.2 Cada construcción de JPA frente a λORM

Verificado en lambdaorm-rust (2026-12-11): many-to-many es una entidad `intermediate` (la crea `introspect` al ver
una tabla de unión); las secuencias las asigna λORM desde la `sequence` del mapping y las pide por bloques
(`next_sequence(sequence, count)` en los adaptadores); los tipos son `string`, `integer`, `number`, `decimal`,
`boolean`, `date`, `time`, `dateTime`, `uuid`, `json` — **no hay binario** (corregido el 2026-12-11, con la gateway
real: hay un tipo `buffer` con tipo de columna, `BLOB` en SQL y `BYTEA` en PostgreSQL; y `uuid` y `number` **no tienen
tipo de columna**: `push` falla con `Undefined type`, L13); `extends` es reutilización de propiedades
en el esquema, no herencia polimórfica, pero el mapping de una entidad tiene `filter`. La especificación declara
**opcional** `TABLE_PER_CLASS`.

**Decidido (2026-12-11)**:

| JPA | Cómo | Dónde |
| --- | --- | --- |
| `IDENTITY`, `SEQUENCE` | Los asigna λORM (autoincrement o la `sequence` del mapping); el proveedor lee el id del resultado, como hoy. `allocationSize` no aplica: λORM pide por bloques | Proveedor (casi hecho) |
| `UUID` | Generado en el proveedor antes del insert | Proveedor |
| `AUTO` | UUID si el tipo es `UUID`; si no, lo que diga el esquema de λORM (autoincrement o sequence) | Proveedor |
| `TABLE` | Como `AUTO` (genera λORM), sin tabla de generadores propia; documentado como diferencia | Proveedor |
| `@IdClass`, `@EmbeddedId`, `@MapsId` | Claves compuestas en el identity map, `find` y el script; λORM ya tiene claves de varias propiedades | Proveedor |
| Tipos básicos, `java.time`, `@Enumerated`, `@Temporal` | Conversión a los tipos de λORM | Proveedor |
| `@Lob byte[]` | **Un tipo binario en λORM** (L8); `@Lob String` es `string` | λORM |
| `AttributeConverter`, `@Convert` | En memoria: al leer, al escribir y en los parámetros de las consultas | Proveedor |
| `@Embedded` / `@Embeddable` | **Aplanado** a propiedades con prefijo (`@AttributeOverride`), en todas las fuentes (Mongo incluida), por consistencia | Proveedor |
| `@ElementCollection` | Una entidad hija oculta (la tabla de colección de la especificación), relación composite | Proveedor |
| `@ManyToOne`, `@OneToOne`, `@OneToMany` | Relaciones de λORM (A[from] == B[to]) | Hecho |
| `mappedBy` | El proveedor sabe cuál es el lado dueño (el que escribe la FK); λORM tiene las dos relaciones | Proveedor |
| `@ManyToMany`, `@JoinTable` | La entidad `intermediate` de λORM: el script inserta y borra sus filas | Proveedor |
| `@OrderColumn`, `@MapKey`, `@OrderBy` | Propiedades de la entidad hija o intermedia; `sort` en el `include` | Hecho (`@MapKey`: un Map de entidades; `@MapKeyColumn` no) |
| `@Inheritance(SINGLE_TABLE)` | **Sin cambios en λORM**: una entidad de λORM por clase, todas sobre la misma tabla, cada subclase con el `filter` de su discriminador; el proveedor elige la clase Java por el discriminador y lo escribe al insertar | Proveedor |
| `@Inheritance(JOINED)` | **Sin cambios en λORM**: la subclase es la entidad base más una entidad hija `oneToOne` composite (su tabla); se lee con `include`, se escriben dos filas en el script; una consulta sobre la raíz incluye las hijas de cada subclase | Proveedor |
| `@SecondaryTable`, `@Column(table)` | Una entidad de λORM por tabla secundaria, su clave la de la entidad (`oneToOne`); se lee con `include` de la relación a ella, se escribe su fila tras la de la entidad (borrada y escrita otra vez si cambia) | Hecho |
| `@Inheritance(TABLE_PER_CLASS)` | **No soportado** al principio (opcional en la especificación); si hiciera falta, necesita `union` en λORM (L2) | — |
| `@MappedSuperclass` | Propiedades heredadas en la clase; `extends` + `abstract` en el yaml generado (P1b) | Proveedor |
| `@Access(PROPERTY)` | Getters y setters por `MethodHandle` | Proveedor |
| `@Version` | §7.3 | Proveedor + λORM (L5) |
| `@Transient` | — | Hecho |

### 3.3 El Metamodel

`jakarta.persistence.metamodel` lo usan Criteria (§5), los metamodelos estáticos (`Order_`) y **Spring Data JPA**
(el tipo del id, el atributo de versión: sin Metamodel no arranca). Verificado (2026-12-11, javap de las dos APIs):
entre 3.1 y 3.2 solo cambia `Metamodel`, que agrega `entity(String)`; los otros 22 tipos son iguales.

**Decidido (2026-12-11)**:

1. **Una implementación, en `adapters`** (los tipos son de Jakarta: no en el núcleo), construida desde lo que el
   núcleo describe (`EntityDescriptor`, `EntityModel`, con lo del §3.2): `EntityType`, `MappedSuperclassType`,
   `EmbeddableType`, `BasicType`, los atributos singulares y plurales con su `PersistentAttributeType`. Compilada
   contra 3.1, sirve en 3.2.
2. **La interfaz `Metamodel`, una por versión**: una clase pequeña en cada adapter de entrada; la de 3.2 agrega
   `entity(String)` (como con `EntityManager`: una clase compilada contra 3.1 no tiene el método nuevo).
3. Se construye al crear la `EntityManagerFactory`, **inmutable** (segura entre hilos); `getMetamodel()` después de
   `close()` lanza `IllegalStateException`.
4. **Las entidades auxiliares de λORM no aparecen**: la tabla de una `@ElementCollection`, la `intermediate` de un
   many-to-many, la hija de `JOINED` no son entidades de JPA. El Metamodel describe el modelo de JPA, no el de λORM.
5. **Metamodelo estático**: al crear la fábrica, el proveedor completa los campos de las clases `@StaticMetamodel`
   (como exige la especificación). Las genera un annotation processor estándar (`hibernate-jpamodelgen` no depende de
   Hibernate en ejecución). Opcional, después: que `dgw build --jpa` genere también las `_` (P3b).

### 3.4 Validaciones al arrancar

Hoy (J1): `JakartaAnnotations` informa lo no soportado (`@IdClass`, `@EmbeddedId`, `@Embedded`, `@ManyToMany`),
`@OneToMany` sin colección y paquetes no abiertos; `EntityModel` valida contra el dominio de λORM (la entidad, el
constructor sin argumentos, un `@Id` que es la clave, IDENTITY contra autoIncrement, propiedades y relaciones con su
cardinalidad y destino). Todos los errores en una `PersistenceException`.

**Decidido (2026-12-11)**: tres niveles, al crear la fábrica, todos los errores juntos (P10):

1. **Reglas de JPA**, sin λORM (núcleo, sobre los `EntityDescriptor`): constructor sin argumentos `public` o
   `protected`; `@Id` o `@EmbeddedId`; clases o métodos `final` — **advertencia** (sin proxies de entidad, §5.3, no
   rompen nada; error si algún día hay proxies, P5b); `mappedBy` coherente (el otro lado existe, es del
   tipo, no declara `mappedBy` también); `@IdClass` con los campos de los `@Id` y `equals`/`hashCode`; una estrategia
   de herencia por jerarquía y discriminadores únicos; converters de tipos compatibles; consultas nombradas que parsean
   (§5.5).
2. **Contra el esquema de λORM** (núcleo; el puerto `Gateway` da el dominio y, con G4, el mapping): lo de hoy,
   asociando por dominio **o por mapping** (P1a); **tipos compatibles** (Java contra el tipo de λORM, hoy no se mira);
   **nulabilidad**: un primitivo sobre una propiedad no `required` es advertencia; la generación del id contra
   `autoIncrement`/`sequence`; el discriminador existe.
3. **Contra los permisos de la credencial de datos**: con `/admin/me` (ya existe), una entidad que se escribe
   (`persist`/`merge`) con un rol de solo lectura, o una propiedad mapeada que la vista oculta, se advierte al
   arrancar y no en el primer commit. **Advertencia**, no error: una aplicación puede usar una entidad solo para leer.

Errores: una `PersistenceException` con la lista. Advertencias: `System.Logger` del JDK (sin dependencias de logging;
cada aplicación lo lleva a SLF4J, JUL…). La generación del yaml (P1b) corre los niveles 1 y 2 antes de generar.

### 3.5 Lo que el modelo de JPA no tiene y λORM sí

Vistas y roles, stages, expresiones de lectura y escritura, restricciones del dominio, fuentes no SQL, eventos. El
proveedor las respeta porque pasa por la gateway (es una de sus razones), pero interactúan con la semántica de JPA.

**Decidido (2026-12-11)**:

1. **Vistas y roles**: la vista se elige con `lambdaorm.gateway.view` en la fábrica, el `EntityManager` (ya existe) y
   como *hint* de una consulta (falta).
   - `readFilter`: un `find` fuera de la vista da `null`; coherente con JPA.
   - `writeFilter`: una escritura que la vista no permite falla en el commit; llega como `PersistenceException` con el
     código del error de la gateway (G2).
   - **Propiedades ocultas**: la entidad las lee como `null`; el proveedor **no las escribe nunca** (ni en `persist`
     ni en `merge`), porque pisaría el valor real; en un insert toman el valor por defecto de la vista
     (`view_defaults`). La gateway informa qué oculta cada vista (`/entities` de la vista); el nivel 3 de §3.4 lo
     advierte (P11).
2. **Stages**: `lambdaorm.gateway.stage` en la fábrica, el `EntityManager` y como *hint* de consulta (falta el hint).
3. **Expresiones de lectura y escritura** (cifrado, calculados): el proveedor ve los valores del dominio. Después del
   commit, el snapshot se toma de **la fila que devuelve λORM**, no de lo enviado (si no, el próximo dirty checking ve
   cambios que no hay); hoy `settle()` toma solo el id y las claves foráneas (P11).
4. **Restricciones del dominio** (`required`, `constraints`, enums de λORM): las valida λORM al escribir; su error
   llega como excepción con código (G2), distinto de Bean Validation, que valida en la JVM antes (§8).
5. **Fuentes no SQL** (Mongo, HTTP, gRPC): no todas tienen transacciones, bloqueos, joins o secuencias. La gateway
   expone **las capacidades de la fuente de cada entidad** (G5) y el proveedor falla al arrancar o en la operación con
   un mensaje claro ("Orders está en una fuente HTTP: no admite bloqueos pesimistas"), no con el error opaco de la
   fuente.
6. **Consultas de λORM desde JPA**: hoy `GatewayEntityManager.query(Class, "Orders.filter(…)")`. Idea para §5.4: que
   `createNativeQuery` acepte consultas de λORM (lo nativo de esta gateway es λORM, no SQL), y así funcione
   `@Query(nativeQuery = true)` de Spring Data sin abrir SQL.
7. **Observabilidad**: el proveedor propaga el contexto de traza (W3C `traceparent`) por el cliente; en la gateway
   (Tempo, Loki) se ve qué operación de JPA originó cada consulta y script.
8. **Eventos de la gateway** (`subscribe`): para invalidar la caché L2 (§7.5); no como callbacks de JPA, que son del
   contexto de persistencia.

### 3.6 `orm.xml`

Verificado (2026-12-11): los jars de la API traen los XSD (`orm_2_2`, `3_0`, `3_1` en 3.1; además `orm_3_2` y
`persistence_3_2` en 3.2).

**Decidido (2026-12-11)** (P12):

1. Un adapter **`OrmXml`** del puerto `EntityMetadata`, combinado con `JakartaAnnotations` en un adapter compuesto; el
   núcleo sigue recibiendo `EntityDescriptor`. El XML sobrescribe las anotaciones por atributo; `metadata-complete`
   las ignora en una entidad, `xml-mapping-metadata-complete` en toda la unidad.
2. Se leen `META-INF/orm.xml` (siempre) y los `<mapping-file>` de la unidad (en 3.2 también
   `PersistenceConfiguration.mappingFile`).
3. Versiones `orm` 2.2, 3.0, 3.1 y 3.2 (una aplicación migrada de `javax` trae uno viejo), validadas contra **el XSD
   del jar de la API** con `javax.xml.validation` del JDK, sin dependencias. Lo mismo para `persistence.xml` (doc 01),
   que hoy se lee sin validar.
4. Además de sobrescribir: **entidades sin `@Entity`** (suman clases a la unidad), consultas nombradas (§5.5),
   converters, generadores, `sql-result-set-mapping` (§5.4), `persistence-unit-defaults` (acceso, cascade-persist,
   **listeners por defecto**, §8).
5. DOM del JDK, como `PersistenceXml`; sin JAXB.
6. Junto con P2 y P3 (comparten los descriptores): Spring Boot casi no lo usa, **el TCK sí**.

## 4. Contexto de persistencia y ciclo de vida (doc 03)

Verificado en `Session` y `PersistenceContext` (2026-12-11):

| Operación | Especificación | Hoy |
| --- | --- | --- |
| `persist` | New → Managed; Managed: no-op con cascada; Removed → Managed | ✓ |
| `persist` de una Detached | `EntityExistsException` en `persist` **o** una excepción en el flush/commit (las dos valen) | ✓ falla en el commit con `RollbackException` de causa `EntityExistsException` (P9) |
| `merge` | Detached: copia sobre la Managed (leída si no está); New: copia nueva; Removed: `IllegalArgumentException` | ✓ |
| `remove` | Managed → Removed; New: se ignora; Detached: `IllegalArgumentException` | ✓ |
| `refresh` de una fila que ya no está | `EntityNotFoundException` | ✓ (`NOT_FOUND`) |
| `detach` con cascada, `clear`, `contains` | | ✓ |
| `rollback` | las entidades quedan Detached | ✓ |
| Identidad | una fila, un objeto; una consulta no pisa cambios locales | ✓ |
| Orden de escritura | inserts de padres primero, updates, deletes de hijos primero | ✓ |
| Dirty checking | por snapshot | ✓ snapshot en JSON (compara bien `Date`, arrays) |

**Decidido (2026-12-11)** (P13):

1. **Dirty checking por snapshot, sin enhancement de bytecode**: O(n) por flush es aceptable (el costo es el viaje a la
   gateway); evita `ClassTransformer`, agentes y clases modificadas.
2. **Colecciones persistentes** (§5.3) para la carga perezosa y para **saber qué no se cargó**: el cambio de una
   colección se sigue viendo por snapshot (sus claves), pero una colección no cargada no se toca (si no, `merge` u
   `orphanRemoval` borrarían hijos nunca leídos). Hoy lo evita que la relación quede `null`.
3. **La clave del identity map por la raíz de la jerarquía** (con herencia, §3.2): leer por `Animal` y luego por `Dog`
   da el mismo objeto.
4. **El flush, con y sin G1**:
   - Sin G1 (hoy): `flush()` valida y no escribe; una consulta antes del commit no ve lo pendiente; **`AUTO` se
     comporta como `COMMIT`** (diferencia documentada).
   - Con G1: `flush()` manda el mismo script en la transacción abierta; `AUTO` hace flush antes de una consulta solo
     si hay cambios pendientes en **las entidades que esa consulta toca** (las da la traducción de JPQL).
   - Con G1, **IDENTITY se inserta en `persist`** (`x.getId()` ya tiene valor, como en Hibernate); las demás en el
     flush.
5. **Cascadas completas**: `REFRESH` no se aplica hoy; revisar todas contra la tabla de la especificación.
6. **Many-to-many y element collections en el orden de escritura**: sus filas (`intermediate`, tabla de colección) se
   borran antes que las entidades y se insertan después de los dos extremos; encaja en `sorted()`.
7. **`getReference`** sin proxy devuelve la entidad leída (lo permite la especificación); con proxies (§5.3), perezosa.
8. El snapshot desde la fila devuelta (§3.5, P11).

## 5. Consultas (doc 04)

### 5.1 La arquitectura

Ni JPQL ni Criteria se traducen a SQL: se traducen a **una consulta de λORM** (texto, como las que el proveedor ya
genera: `Orders.filter(p => p.id == key).include(p => p.details)`), que λORM lleva al SQL del dialecto o a la fuente
que sea.

**Decidido (2026-12-11)** (P4):

1. **Un parser de JPQL escrito a mano en el núcleo** (descendente recursivo), sin ANTLR (sin dependencias en
   ejecución), que da un **árbol semántico** resuelto contra el modelo (entidades, atributos, relaciones, herencia).
2. Del árbol sale un **plan**: la consulta de λORM con sus variables; la **forma del resultado** (entidad, escalar,
   tupla, DTO); los `include` (de `JOIN FETCH` y las relaciones EAGER); **las entidades que toca** (para el flush
   `AUTO`, §4).
3. **Criteria construye el mismo árbol**: el adapter convierte los tipos de Jakarta al árbol del núcleo; un solo
   traductor.
4. **Caché de planes** en la fábrica: LRU por (JPQL, clase del resultado, *hints* que cambian la traducción); planes
   inmutables, seguros entre hilos.
5. **Hidratación por el contexto**: las entidades del resultado pasan por el identity map, como en `find`.
6. **Sin evaluación en memoria como alternativa**: lo que λORM no exprese falla al crear la consulta con un error
   claro (al arrancar, para las nombradas); filtrar o paginar en memoria daría resultados incorrectos con `page` y
   sería lento. Lo que falte va a λORM.

### 5.2 JPQL frente al lenguaje de λORM

Verificado en el dialecto SQL de λORM (`lambdaorm/dialects/SQL/SQL.yaml`, 2026-12-11): un solo join, `INNER JOIN …
ON {relation}` (el de navegar una relación en un filtro); `like` sin `ESCAPE`; `nvl`/`nvl2` de dos argumentos; `when`
y el ternario; funciones de texto (`concat`, `substring`, `trim`, `lower`, `upper`, `length`, `replace`, `left`,
`right`), numéricas (`abs`, `ceil`, `floor`, `exp`, `ln`, `round`, `sign`, `%`, `**`), de fecha (`now`, `today`,
`curTime`, `year`…), agregados; ni subconsultas ni operaciones de conjuntos; y una plantilla `callStoredProcedure`
(§5.4).

| JPQL | λORM | Gap |
| --- | --- | --- |
| `SELECT e FROM E e WHERE …` | `E.filter(e => …)` | — |
| proyección, `SELECT NEW Dto(...)` | `map(e => {…})` | Proveedor: construir el DTO |
| rutas `e.a.b` (joins implícitos), `JOIN` sobre una relación | navegación (`INNER JOIN … ON {relation}`) | — |
| `JOIN FETCH` | `include` | — |
| `LEFT JOIN` en filtros y proyecciones; `JOIN … ON` con condición propia | — | **L9** |
| `GROUP BY`, `HAVING`, agregados | `map` con agregados, `having` | — |
| `ORDER BY`, paginación | `sort`, `page` | — |
| `DISTINCT` | `distinct` | — |
| `IN`, `BETWEEN`, `LIKE`, `IS NULL` | `in`, `between`, `like`, `isNull` | — |
| `LIKE … ESCAPE`, `NULLIF`, `COALESCE` de n argumentos | — | L7 |
| `CASE WHEN` | `when`, ternario | — |
| `LOCATE`, `SQRT`, `CAST` (3.2) | — | L7 (`SQRT` puede ser `** 0.5`) |
| `EXTRACT`, `CURRENT_DATE/TIME/TIMESTAMP`, `LOCAL DATE/TIME/DATETIME`, `\|\|` (3.2), `ID()`, `VERSION()` (3.2) | `year()`…, `today`, `curTime`, `now`, `concat`, la clave, la versión | Proveedor, sin cambios en λORM |
| subconsultas (`EXISTS`, `IN (SELECT…)`, `ALL/ANY/SOME`); `IS EMPTY`, `MEMBER OF`, `SIZE` | — | **L1** |
| `UNION`, `INTERSECT`, `EXCEPT` (3.2) | — | **L2** |
| `TREAT`, polimorfismo | filtros por discriminador, `include` de las hijas de `JOINED` (§3.2) | Proveedor |
| `UPDATE … SET … WHERE`, `DELETE … WHERE` | `updateAll`, `deleteAll` | Con subconsultas en el `WHERE`: L1 |
| parámetros `:x`, `?1` | variables de la consulta | Proveedor |

**Decidido (2026-12-11)**, lo que λORM tiene que sumar, por prioridad:

| Id | Qué | Prioridad |
| --- | --- | --- |
| L1 | Subconsultas (`EXISTS`, `IN (SELECT…)`, `ALL/ANY/SOME`; con ellas `IS EMPTY`, `MEMBER OF`, `SIZE`) | Alta (el TCK) |
| L9 | `LEFT JOIN` en filtros y proyecciones; `JOIN … ON` con condición propia | Alta (aplicaciones reales) |
| L2 | `UNION`, `INTERSECT`, `EXCEPT` | Media (solo 3.2) |
| L7 | `ESCAPE` en `like`, `NULLIF`, `COALESCE` de n argumentos, `LOCATE`, `SQRT`, `CAST`; paginado por desplazamiento | Baja (agregados chicos) |

Conclusión: JPQL "simple" (lo que usan la mayoría de las aplicaciones y Spring Data) se traduce hoy; **subconsultas y
`LEFT JOIN`** son el trabajo grande en λORM.

### 5.3 Carga perezosa y proxies

La especificación dice que **`FetchType.LAZY` es una sugerencia** ("a hint to the persistence provider runtime"):
cargar en el momento una relación LAZY cumple, y `getReference` puede devolver la entidad leída. Los proxies de
entidad no son obligatorios (el TCK no puede exigirlos).

**Decidido (2026-12-11)** (P5):

1. **Sin proxies de entidad ni bytecode** (al menos al principio): una relación a una entidad (`@ManyToOne`,
   `@OneToOne`) LAZY se carga en el momento, por `include` y por lote (punto 3); `getReference` es `find`. Sin
   ByteBuddy ni `classfile`, sin la restricción de `final` (en §3.4 queda como advertencia), sin problemas de JPMS ni
   conflictos de versiones con Hibernate o Mockito en el classpath. Si el rendimiento lo pide, proxies con ByteBuddy
   *shaded* después (P5b), sin tocar el núcleo.
2. **Colecciones LAZY reales, sin bytecode**: `PersistentList`, `PersistentSet`, `PersistentMap` en el campo
   (implementan la interfaz, cargan al primer acceso); el campo se declara como interfaz (`List`, `Set`, `Collection`,
   `Map`), como exige la especificación, validado al arrancar; la colección sabe si está **cargada** (la marca de §4).
3. **Carga por lote** (contra N+1): cada carga es un viaje a la gateway, más caro que una consulta JDBC. Al cargar
   `order.details` se cargan los `details` de **todas** las `Order` del contexto que no los tienen, en una consulta con
   `in`; lo mismo para las relaciones a entidades del punto 1. Tamaño configurable (`lambdaorm.gateway.batchSize`, 50).
4. **Fuera de la sesión**: una colección no cargada con el `EntityManager` cerrado o la entidad Detached lanza una
   `LazyInitializationException` propia (extiende `PersistenceException`, sin depender de Hibernate). La
   especificación no lo define; todos fallan así.
5. **Jackson** (aplicaciones REST): serializar una colección no cargada la cargaría o fallaría. Después, un módulo
   opcional pequeño (`data-gateway-jpa-jackson`, P5c) que la serializa como ausente.
6. `ProviderUtil` y `PersistenceUnitUtil.isLoaded` dicen `LOADED` / `NOT_LOADED` (si el campo es una colección
   persistente cargada); `PersistenceUnitUtil.load` (3.2) la carga.
7. **Entity graphs** (`fetchgraph`, `loadgraph`, `find` con `EntityGraph` de 3.2): `include` en el plan (P4), como
   `JOIN FETCH`.

### 5.4 SQL nativo, procedimientos y funciones

La gateway **no ejecuta SQL** a propósito: las vistas, los roles y los filtros de filas serían salteables. Verificado
(2026-12-11): λORM tiene la plantilla `callStoredProcedure` en el dialecto SQL, pero ningún código la usa; no hay SQL
crudo en ninguna capa.

**Decidido (2026-12-11, revisado)**:

1. **El SQL enviado por el cliente queda descartado**: rompe con la esencia de λORM (vistas, roles, filtros de filas,
   varias fuentes). No es deuda técnica: no se hace. Tampoco los scripts de DDL en SQL de la generación de esquema
   (§6).
2. **`createNativeQuery` acepta consultas de λORM** (P14): lo nativo de esta gateway es λORM; respeta vistas y roles y
   funciona sobre cualquier fuente. Un texto SQL da un error claro. `@Query(nativeQuery = true)` de Spring Data
   funciona con una consulta de λORM.
3. **El mapeo de resultados en el proveedor** (P14): `resultClass`, `Tuple`, `Object[]`; las entidades por el
   identity map. `@SqlResultSetMapping`, `@EntityResult`, `@ConstructorResult`, `@ColumnResult`: deuda técnica.
4. **Procedimientos almacenados y funciones de la base, sí** (L10, G3, P14), **declarados en el esquema** de λORM
   (nombre, fuente, parámetros `IN`/`OUT`/`INOUT`, resultado, roles que los pueden llamar): la gateway solo llama lo
   declarado, y el control sigue en λORM. λORM los llama por dialecto (la plantilla `callStoredProcedure`;
   `REF_CURSOR` en Postgres y Oracle) y las funciones escalares declaradas se pueden usar dentro de una consulta; la
   gateway expone la llamada con una acción de rol `call`; el proveedor, `StoredProcedureQuery`,
   `@NamedStoredProcedureQuery` y `FUNCTION('nombre', …)` en JPQL (`cb.function` en Criteria) para las funciones
   declaradas.

   **Decidido (2026-12-12)**, el formato, como el de las entidades en sus tres niveles:
   - **Dominio** (`domain.procedures`): lo lógico. `name`, `kind` (`procedure` | `function`), `parameters` (`name`,
     `type`, `mode`: `in` por defecto, `out`, `inout`), `result` (opcional: filas de una entidad, `REF_CURSOR` en
     Postgres y Oracle) y `returns` (el escalar de una función).
   - **Mapping** (`mappings[].procedures`): el nombre en la base (`mapping`, por defecto el del dominio) y el de sus
     parámetros, como las entidades y sus propiedades.
   - **Stage**: en qué fuente está cada procedimiento o función, como las reglas de las fuentes eligen las entidades.
   **Diseño (2026-12-12)**, en este orden, cada paso con sus pruebas:
   1. **λORM, el modelo**: `domain.procedures` (`name`, `kind`: `procedure` | `function`, `parameters` con `name`,
      `type`, `mode` `in`/`out`/`inout`, `result` una entidad o `returns` un tipo); `mappings[].procedures` (`name`,
      `mapping`, `parameters` con su `mapping`); el stage elige la fuente con la regla de sus fuentes, con las
      variables `procedure` (el nombre) y `action == 'call'` (una regla sin condición toma todo). Validado al cargar.
   2. **λORM, la llamada**: `orm.call(nombre, parámetros, opciones)` → `{ out, rows }`; cada adapter de conexión
      implementa `call` (por defecto: "la fuente X no tiene procedimientos"). PostgreSQL (`CALL` con `INOUT`/`OUT`
      en su fila; una función: `SELECT * FROM f(…)` o `SELECT f(…) AS value`), MySQL/MariaDB (`CALL` y los `OUT`
      por variables de sesión; las filas de su result set), SQL Server (`EXEC` con `OUTPUT`), Oracle (`BEGIN … END`
      con binds de salida; `SYS_REFCURSOR`); SQLite, MongoDB, HTTP y gRPC: error claro. Con la base de cada motor de
      `tools/engines`.
   3. **λORM, las funciones en las consultas**: una función declarada se usa por su nombre (`nombre(args)` en el SQL
      con su nombre de la base).
   4. **El λORM de Node**: lo mismo (regla del espejo).
   5. **La gateway (G3)**: `POST /{schema}/call/{nombre}` y por WebSocket/MCP, la acción `call` del rol, el stage y la
      vista de la sesión.
   6. **El cliente de Java y el proveedor (P14)**: `client.call(…)`; `StoredProcedureQuery`,
      `@NamedStoredProcedureQuery`, `FUNCTION()` de JPQL y `cb.function`.
   - Los roles, con una acción `call` sobre el procedimiento en la vista; la gateway, `POST /{schema}/call/{name}`
     (los `in`; da los `out` y las filas); una función declarada se usa en una consulta por su nombre.
   - **Cada adapter de conexión de λORM** (Postgres, MySQL/MariaDB, SQL Server, Oracle, SQLite, MongoDB, HTTP, gRPC)
     dice cómo se ejecutan los procedimientos y las funciones en su base: la llamada (la plantilla del dialecto), los
     parámetros `out`/`inout`, las filas que devuelven (`REF_CURSOR` en Postgres y Oracle, result sets en MySQL y SQL
     Server) y, donde la base no los tiene (SQLite), un error claro.

### 5.5 Consultas nombradas y la API `Query`

Verificado (2026-12-11): λORM pagina por **número de página** (`page(página, filas)`, desplazamiento `(página - 1) ×
filas`); `setFirstResult(5).setMaxResults(10)` de JPA no se expresa: L7 suma el paginado por desplazamiento.

**Decidido (2026-12-11)** (P4):

Consultas nombradas:

1. De `@NamedQuery`, `@NamedNativeQuery`, `@NamedStoredProcedureQuery` (en entidades y superclases mapeadas), del
   `orm.xml` (§3.6) y de `emf.addNamedQuery(name, query)` en ejecución.
2. Nombres únicos en la unidad (repetido: error al arrancar).
3. **Compiladas al arrancar**: las de JPQL a planes (§5.1), en la caché sin desalojo, sus errores con los de §3.4; las
   nativas en λORM, validadas si la gateway puede validar una consulta sin ejecutarla **(a verificar)**; las de SQL, no.
4. Sus `hints` y `lockMode` se aplican en cada ejecución.
5. 3.2: `getNamedQueries(Class)` da `TypedQueryReference`; `createQuery(TypedQueryReference)`; el metamodelo estático
   (`Order_._findByRegion`) las referencia.

La API `Query` / `TypedQuery`, completa:

1. `getSingleResult`: `NoResultException` / `NonUniqueResultException`, pidiendo **2 filas**; `getSingleResultOrNull`
   (3.2).
2. `setFirstResult` / `setMaxResults`: `page` si el desplazamiento es múltiplo del tamaño; si no, el paginado por
   desplazamiento (L7).
3. `getResultStream`: lee **por páginas** a medida que se consume.
4. Parámetros con nombre y posicionales, `Temporal` (3.1), converters; tipos validados contra el plan
   (`IllegalArgumentException`).
5. `executeUpdate` (`UPDATE`/`DELETE` de JPQL, `CriteriaUpdate`/`CriteriaDelete`): `updateAll`/`deleteAll`; exige
   transacción (`TransactionRequiredException`). Sin G1, en el script del commit, **en orden** con lo demás; con G1, en
   el momento. Después, **detach de las entidades del tipo afectado** (más seguro que dejarlas viejas).
6. Timeouts: `setTimeout`, `jakarta.persistence.query.timeout` y `lock.timeout` al `timeout` de la consulta en la
   gateway; vencido: `QueryTimeoutException` (G2).
7. `setLockMode`: con G1 y L6 (§7.4); sin ellos, `UnsupportedOperationException`.
8. *Hints* propios: `lambdaorm.gateway.view`, `stage`, `language`, `source` (§3.5, §5.4); `fetchgraph`, `loadgraph`
   (§5.3).
9. `unwrap` a la consulta de λORM generada (para depurar).

## 6. SQL, dialectos y DDL (doc 05)

Casi todo el doc 05 **no es trabajo del proveedor**: dialectos, tipos, escapado, funciones (λORM), pool de conexiones
(la gateway), IDENTITY (λORM devuelve la fila escrita, hecho), SEQUENCE con `allocationSize` (verificado, §3.2: λORM
pide por bloques), `FOR UPDATE` (§7.4).

**Decidido (2026-12-11)**:

1. **Batching dentro del script** (P15, optimización): las inserciones de una misma entidad que no dependen del id de
   otra del grupo van en un `bulkInsert`; las bajas en un `bulkDelete`. λORM devuelve los ids de un `bulkInsert` con
   autoincrement (visto en el adaptador de MySQL; los demás **(a verificar)**). El `addBatch` de JDBC: menos sentencias
   por commit.
2. **Registro**: cada consulta y script de λORM por `System.Logger` en DEBUG (el `show_sql` de Hibernate), los valores
   enmascarados por defecto (`lambdaorm.gateway.logValues=false`). La traza completa, en la gateway.
3. **Generación de esquema** (P1c, deuda técnica: el esquema se maneja con `dgw`), las propiedades estándar:

| Propiedad | Cómo |
| --- | --- |
| `database.action` = `create` / `drop-and-create` / `drop` | Escribe el yaml por management y aplica `push` (acción `ddl`) o `drop` (`destructive`), con la credencial de management (§3.1) |
| `scripts.action` con `create-target` / `drop-target` | Escribe **el SQL** del DDL (lo que la especificación espera ahí) desde el preview de `push` de la gateway, sin ejecutarlo; opcional, el `lambdaORM.yaml` generado (`lambdaorm.gateway.schemaTarget`) |
| `create-source` / `drop-source` = `script` | Descartado (SQL del cliente, §5.4): error claro al arrancar |
| `sql-load-script-source` | Solo un script de λORM, por `executeScript` (credencial de datos); SQL, error claro |
| `create-database-schemas` | Se ignora (los esquemas de la base son de λORM) |
| `generateSchema(…)` del `PersistenceProvider` | El mismo camino, sin crear la fábrica |

**Decidido (2026-12-12)** (P1c, G10): `create-source=metadata` (el default) **genera el esquema desde las anotaciones y
lo sube a la gateway**, solo con el **rol dueño del esquema** (`<esquema>.default.owner`; la gateway lo exige, no solo
el proveedor):

- El proveedor genera el dominio y el mapping de sus clases (P1b) y los manda a la gateway con **el `stage` y la
  `view`** de la unidad.
- La gateway **crea (o reemplaza) las entidades en el dominio** y **sus mappings en el mapping de cada fuente del
  stage** (las fuentes afectadas), guarda el `lambdaORM.yaml` y aplica el DDL de ese stage: `create` → `push`,
  `drop` → `drop` de esas entidades, `drop-and-create` → los dos. Con `scripts.action`, da el SQL del preview sin
  aplicar nada ni guardar el yaml.
- Otro rol: error de autorización, aunque tenga `config.write` y `ddl`.
- **Fuera del alcance** (decidido 2026-12-12): un script como fuente (`create-script-source`, `drop-script-source`,
  `sql-load-script-source`), aunque sea el que generó el proveedor: ejecutar SQL se sale de la definición de λORM.
  Da error al crear la fábrica; las 17 pruebas del TCK que lo piden (las de anotaciones de `se.schemaGeneration` y
  `execute*Script*`) quedan fuera.
- **Se suma, no cambia lo existente**: una ruta nueva de la gateway; `generateSchema` con `lambdaorm.gateway.schemaTarget`,
  los comandos `push`/`drop` y las rutas de hoy quedan como están; sin las propiedades de `schema-generation`, nada
  cambia.

4. **`SchemaManager` (3.2)** (P16; hoy lanza `UnsupportedOperationException`), con la credencial de management:
   `create` → `push` (`ddl`); `drop` → `drop` (`destructive`); `validate` → los niveles 1 y 2 de §3.4 más la
   diferencia de `fetch` de la gateway entre el esquema y la base (`SchemaValidationException`); `truncate` → borrar
   las filas de las entidades de la unidad en orden de dependencias, en un script (`destructive`).

## 7. Transacciones, concurrencia y caché (doc 06)

### 7.1 G1: transacciones interactivas en la gateway

Es la **dependencia central** de JPA completo: sin ella no hay `FlushModeType.AUTO` (consultas que ven lo propio),
flush que escriba, IDENTITY inmediato en `persist`, bloqueos pesimistas, `lock.timeout`, JTA real.

Verificado (2026-12-11): la transacción de λORM (`Transaction<'o>`, `lambdaorm/src/orm/application/execute.rs`) toma
prestado el `Orm` y se usa dentro de `within(...)` (`pub(crate)`): no se puede guardar entre requests tal cual; sus
conexiones sí se comparten (`Arc<SourceConnections>`). La gateway corre con varias réplicas y su estado compartido
(`state.source`); una transacción tiene conexiones abiertas: **vive en una réplica**.

**Decidido (2026-12-11)**:

**λORM (L11)**: un *handle* de transacción **propio** (`'static`, sobre `Arc<Orm>`): `begin`, `execute`,
`execute_script`, `commit`, `rollback`, que serializa sus sentencias; reusa las conexiones compartidas, el outbox y
los eventos del commit.

**Gateway (G1)**:

- API: `POST /{schema}/transactions` `{stage, view, timeout}` → `{id, expiresAt}`; `execute` y `script` con el id
  (header `X-Data-Gateway-Transaction`, la opción `transaction` en WebSocket); `POST …/{id}/commit`, `…/{id}/rollback`.
  HTTP y WebSocket; **no MCP** (un agente no debe dejar transacciones abiertas).
- **Doble opt-in**, como los scripts: `transactions: { enabled, idleTimeout: 30s, maxLifetime: 5m, maxPerUser,
  maxTotal }` en la configuración **y** una acción de rol `transaction` (retiene conexiones y bloqueos).
- **Dueño**: solo la credencial que la abrió la usa; para otra no existe (404).
- **Stage y vista fijos** desde el `begin`; una sentencia con otro scope: 400.
- **Una sentencia por vez**: una segunda concurrente sobre la misma transacción: 409.
- **Limpieza**: inactividad o vida máxima → rollback y liberar conexiones; también al apagar la gateway. Métricas de
  transacciones abiertas y su duración (Prometheus).
- **Réplicas**: el id lleva la réplica; otra réplica responde 421 diciendo dónde está. Afinidad: **WebSocket** (una
  conexión: el transporte recomendado para JPA) o, por HTTP, un ingress que reparta por el header.
- **Fuentes sin transacciones**: error en el `begin` (capacidades, G5). Con varias fuentes en el stage, el commit es
  atómico por fuente, no global (como los scripts hoy); documentado.

**Cliente de Java**: `client.begin(options)` → `Transaction` con `execute`, `script`, `commit`, `rollback`.

**Proveedor**: no pagar G1 si no hace falta. `lambdaorm.gateway.transactions`:

- **`auto`** (por defecto): la transacción empieza como hoy, sin abrir nada en la gateway; se abre una interactiva
  **recién cuando la semántica lo exige** (un `flush()` explícito, una consulta que toca entidades con cambios
  pendientes, un `lock`, un `executeUpdate` seguido de una consulta). Si no, el commit es **un script en un viaje**,
  como ahora: la mayoría de las transacciones de JPA nunca necesita más.
- **`interactive`**: se abre en `begin()`; IDENTITY se inserta en `persist`.
- **`script`**: nunca (lo de hoy).

### 7.2 JTA

Puntos: la gateway **no es un recurso XA** (sin `prepare` de dos fases); con `@PersistenceContext` el contenedor llama
`createEntityManager(SynchronizationType)` (hoy lanza `IllegalStateException`) y usa `joinTransaction()` /
`isJoinedToTransaction()`; el TCK se puede correr en **modo Java SE** con `RESOURCE_LOCAL`; la mayoría de las
aplicaciones Spring Boot usan `RESOURCE_LOCAL` con `JpaTransactionManager`, que ya funciona con `EntityTransaction`.

**Decidido (2026-12-11)** (P17):

1. **JTA por `Synchronization`, sobre G1**: una unidad `transaction-type="JTA"` encuentra el
   `TransactionSynchronizationRegistry` por JNDI (`java:comp/TransactionSynchronizationRegistry`) o por la propiedad
   `lambdaorm.gateway.jta.registry` (una instancia o un nombre JNDI: Narayana, Atomikos fuera de un servidor). El
   `EntityManager` se une a la transacción JTA en su primer uso y registra una `Synchronization`:
   - `beforeCompletion`: el flush y **el commit de la transacción de la gateway**, lo último; si falla, la
     transacción JTA queda *rollback-only* y los demás recursos hacen rollback;
   - `afterCompletion`: con commit, los snapshots al día; con rollback, el contexto limpio (y rollback de la
     transacción de la gateway si seguía abierta).
   `getTransaction()` lanza `IllegalStateException` en unidades JTA; `createEntityManager(SynchronizationType
   .SYNCHRONIZED | UNSYNCHRONIZED)`, `joinTransaction()`, `isJoinedToTransaction()` implementados.
2. **La gateway es un recurso de una fase** (documentado): si es el único recurso de la transacción (lo habitual), la
   atomicidad es completa; con otros recursos XA, si falla nuestro commit los demás hacen rollback, pero si el nuestro
   funciona y otro falla después en su fase 2 queda una ventana de inconsistencia (la de cualquier recurso no XA en
   *last resource commit*). XA real (`PREPARE TRANSACTION` en la gateway y λORM, por fuente): fuera de alcance.
3. **Sin dependencia obligatoria**: la API de JTA es `provided` y opcional; sus clases solo se cargan en una unidad JTA.
4. **Orden**: el TCK primero en modo SE (`RESOURCE_LOCAL`); JTA después, probado en un servidor (WildFly u Open
   Liberty) y con Spring + Narayana.

### 7.3 Bloqueo optimista (`@Version`)

Verificado (2026-12-11): en λORM **`update` y `delete` devuelven las filas afectadas** (`self.update(...)
.map(Value::Int)` en el executor); un script puede hacer `n = orm.execute("Orders.update(...)", w); if (n == 0) throw
{...}`, y la gateway devuelve el status de un `throw` (9.3.0). **L5 está hecho.**

**Decidido (2026-12-11)** (P18):

1. Tipos: `int`, `Integer`, `short`, `Short`, `long`, `Long`, `Timestamp`; en 3.2 también `Instant`, `LocalDateTime`.
   Los numéricos suben de a 1; los de tiempo, el reloj de la JVM (como Hibernate por defecto).
2. **En el script del commit, sin G1**: el `update`/`delete` de una entidad versionada se filtra por la clave **y la
   versión leída** y escribe la nueva; si `n == 0`, `throw { status: 409, name: "OptimisticLockError", entity, key }`
   y la gateway deshace todo. La sintaxis del `update` con filtro en λORM **(a verificar)**; la capacidad existe.
3. Excepciones: en el commit, `RollbackException` con causa `OptimisticLockException` (con la entidad, `getEntity()`);
   con G1, en el flush, `OptimisticLockException` y la transacción *rollback-only*.
4. La versión sube cuando cambia la fila (incluidas sus claves foráneas) o una colección que le pertenece (element
   collection, many-to-many del lado dueño); después del commit, la nueva queda en el objeto.
5. **Los modos optimistas funcionan sin G1** (hoy `lock()` falla salvo `NONE`): `OPTIMISTIC` (`READ`) verifica en el
   script que la versión de una entidad leída y no modificada no cambió; `OPTIMISTIC_FORCE_INCREMENT` (`WRITE`) sube la
   versión sin otros cambios. Solo los pesimistas necesitan G1 (§7.4).
6. Bulk updates (`executeUpdate`): no tocan la versión salvo que la consulta lo haga (como dice la especificación).
7. Opcional, después (L12): una propiedad `version` en el esquema de λORM, para que la verificación la haga λORM y
   sirva a todos los clientes; el proveedor no lo necesita.

### 7.4 Bloqueo pesimista

Verificado (2026-12-11): ningún dialecto de λORM tiene `FOR UPDATE`, `FOR SHARE`, `NOWAIT` ni `SKIP LOCKED` (solo un
`WITH (HOLDLOCK)` interno del `MERGE` de SQL Server).

**Decidido (2026-12-11)**:

1. **λORM (L6)**: un modificador `lock` de la consulta (`.lock('write', {wait: 'nowait'})`) por dialecto:

| Dialecto | `write` / `read` | Sin espera / saltear | Timeout |
| --- | --- | --- | --- |
| PostgreSQL | `FOR UPDATE` / `FOR SHARE` | `NOWAIT`, `SKIP LOCKED` | `SET LOCAL lock_timeout` |
| MySQL 8 | `FOR UPDATE` / `FOR SHARE` | `NOWAIT`, `SKIP LOCKED` | `innodb_lock_wait_timeout` de la sesión |
| Oracle | `FOR UPDATE` (sin compartido: `read` = `write`) | `NOWAIT`, `SKIP LOCKED` | `WAIT n` |
| SQL Server | `WITH (UPDLOCK, ROWLOCK)` / `WITH (HOLDLOCK)` | `READPAST` | `SET LOCK_TIMEOUT` |
| SQLite | sin bloqueo por fila: se ignora (documentado) | — | — |
| Mongo, HTTP, gRPC | no: G5 lo informa, el proveedor da un error claro | — | — |

   El bloqueo es de la tabla de la entidad raíz (`FOR UPDATE OF` en Postgres), no de lo que trae `include`; con
   `PessimisticLockScope.EXTENDED`, también las tablas de unión y de colecciones. En PostgreSQL (donde cualquier error
   aborta la transacción) la sentencia con bloqueo va en un **`SAVEPOINT`**, para poder fallar solo ella.
2. **Necesita G1** (el bloqueo vive en la transacción); en `auto`, un `lock` abre la interactiva (§7.1).
3. **Proveedor (P6)**: `em.lock(entity, mode)`, `find`/`refresh` con modo, `query.setLockMode` usan la consulta con
   `lock`; `em.lock` sobre una entidad ya leída la relee con bloqueo y **verifica su versión** (P18);
   `PESSIMISTIC_FORCE_INCREMENT` = bloqueo + subir la versión.
4. **Timeout**: `jakarta.persistence.lock.timeout` (ms): `0` = `NOWAIT`; `> 0` = la espera del dialecto; sin valor, el
   de la base.
5. **La excepción correcta**: `LockTimeoutException` si solo falla la sentencia (la transacción sigue),
   `PessimisticLockException` si se deshace la transacción. La gateway informa un código estable (G2): `LOCK_TIMEOUT`
   frente a `DEADLOCK` / `LOCK_FAILED`; el proveedor elige por él.

### 7.5 Caché de segundo nivel

Verificado (2026-12-11): el cliente de Java tiene `subscribe(SubscribeTarget.entity("Orders"), …)` por WebSocket
(cada escritura de la entidad: la acción, las claves que ve la vista, la cantidad), pero en la gateway de Rust las
suscripciones responden **501** (pendiente en `../DATA_GATEWAY.md`).

**Decidido (2026-12-11)** (P19):

1. **Por defecto `NONE`**, también con `UNSPECIFIED` (la especificación lo deja al proveedor).
2. **Un puerto en el núcleo (`SecondLevelCache`)** con un adapter **en memoria** (acotado LRU, TTL, `ReentrantLock`)
   y, después, uno **JCache (JSR-107)** opcional (Caffeine, Hazelcast…).
3. **Qué guarda**: la fila deshidratada (el JSON de λORM), nunca instancias; entidades por id (no colecciones ni
   resultados de consultas, al principio). **Clave: (stage, vista, entidad raíz, id)**: dos vistas pueden ver filas o
   propiedades distintas; compartir la entrada mostraría a una lo que su rol no ve.
4. **Consistencia transaccional**: se escribe recién después de un commit exitoso; durante la transacción las
   entidades escritas salen de la caché; un rollback no toca nada; `executeUpdate` y los procedimientos invalidan todo el
   tipo afectado.
5. **Invalidación entre procesos** (G6): la caché se suscribe a las entidades que guarda y con cada evento quita las
   claves; si la suscripción se corta, vacía todo. Sin suscripciones (o sin WebSocket), la caché **solo con un TTL
   explícito** (`lambdaorm.gateway.cache.ttl`) y una advertencia al arrancar.
6. **La API**: `SharedCacheMode` (`ALL`, `ENABLE_SELECTIVE`, `DISABLE_SELECTIVE`, `NONE`) con `@Cacheable`;
   `CacheRetrieveMode`/`CacheStoreMode` por `EntityManager`, `find` y consulta; `Cache` (`contains`, `evict`,
   `evictAll`, `unwrap`; hoy es una caché vacía).
7. Vale para datos de referencia (catálogos, países, configuración) leídos por id: cada acierto, un viaje menos.

## 8. Eventos y Bean Validation (doc 06 §6.4)

**Decidido (2026-12-11)** (P7):

1. **Cuándo**:

| Callback | Especificación | Aquí |
| --- | --- | --- |
| `@PrePersist` | al llamar `persist()` (y en su cascada), en el momento | en `persist()` |
| `@PreRemove` | al llamar `remove()`, en el momento | en `remove()` |
| `@PreUpdate` | antes del update en la base (en el flush) | al armar el script (o en el flush con G1); **el dirty checking se recalcula después**, para escribir lo que el callback cambie |
| `@PostPersist`, `@PostUpdate`, `@PostRemove` | después de la operación en la base, en el flush o el commit (las dos valen) | sin G1, después de un commit exitoso, con los ids generados ya puestos; con G1, después del flush |
| `@PostLoad` | al entrar al contexto (`find`, consulta, `refresh`, carga perezosa) | igual |

   Una excepción en un callback marca la transacción para rollback.
2. **Diseño**: el núcleo no conoce las anotaciones; el `EntityDescriptor` trae, por evento, la lista ordenada de
   callbacks; los adapters (`JakartaAnnotations`, `OrmXml`) la arman y la invocan por `MethodHandle`. Orden de la
   especificación: listeners por defecto del `orm.xml`; `@EntityListeners` de la superclase a la subclase; los de la
   entidad de la superclase a la subclase; `@ExcludeDefaultListeners`, `@ExcludeSuperclassListeners`; un método
   sobrescrito reemplaza al de la superclase. Los listeners se crean por su constructor sin argumentos; con CDI
   (`jakarta.persistence.bean.manager`, en un servidor EE) los da el `BeanManager` (opcional, sin dependencia
   obligatoria).
3. **Bean Validation**, dependencia opcional (`jakarta.validation`): `jakarta.persistence.validation.mode` `AUTO` (por
   defecto: si hay un proveedor en el classpath), `CALLBACK` (lo exige: error al arrancar si no hay), `NONE`; el
   `ValidatorFactory` de `jakarta.persistence.validation.factory` si viene (Spring Boot lo pasa). Valida **después** de
   los `Pre*`: `PrePersist` y `PreUpdate` con el grupo `Default`, `PreRemove` con ninguno (`validation.group.pre-*`).
   Falla con `ConstraintViolationException` y rollback. Complementaria a las restricciones de λORM (§3.5).

## 9. Excepciones (doc 07 §7.1)

Verificado (2026-12-11): la gateway ya pasa **el código de la base** (SQLState en Postgres y MySQL, `ORA-xxxxx`, el
número de SQL Server, `11000` de Mongo) y el cliente de Java ya clasifica (`ErrorCode.of`: un 409 con `23505`,
`1062`, `ORA-00001`, `2627` es `UNIQUE`; con `23503`, `ORA-02291` es `FOREIGN_KEY`; `TIMEOUT`, `FORBIDDEN`…). Falta
todo lo de bloqueos y timeouts (Postgres `40001`, `40P01`, `55P03`, `57014`; MySQL `1205`, `1213`; Oracle
`ORA-00054`, `ORA-00060`; SQL Server `1222`, `1205`).

**Decidido (2026-12-11)** (P9):

1. **La clasificación en un lugar** (G2): λORM y la gateway agregan al error una **`category`** (`unique`,
   `foreign_key`, `not_null`, `check`, `lock_timeout`, `deadlock`, `serialization`, `query_timeout`) junto al código
   de la base, y **`entity`** y **`action`** (`insert`, `update`, `delete`) de la sentencia que falló (hoy solo en el
   texto). Para todos los clientes; sus tablas de códigos quedan de respaldo.
2. **La traducción**:

| Error de la gateway | Excepción de JPA | ¿Rollback? |
| --- | --- | --- |
| `unique` en un `insert` sobre la clave primaria | `EntityExistsException` | Sí |
| `unique` en otro caso, `foreign_key`, `not_null`, `check` | `PersistenceException` (categoría y causa) | Sí |
| `OptimisticLockError` (409, §7.3) | `OptimisticLockException` | Sí |
| `lock_timeout` sin abortar la transacción | `LockTimeoutException` | No |
| `deadlock`, `serialization`, `lock_failed` | `PessimisticLockException` | Sí |
| `query_timeout` | `QueryTimeoutException` (si la base abortó la transacción, `PersistenceException` con rollback) | Depende |
| 401 / 403 | `PersistenceException` con la acción que falta | Sí |
| Transacción de G1 vencida o inexistente | `RollbackException` en el commit; `PersistenceException` en otro momento | Sí |
| Red o gateway caída | `PersistenceException` (punto 4) | Sí |

   En el commit, envueltas en `RollbackException`; con G1, el flush lanza la específica. La `GatewayException`
   original queda en la cadena de causas.
3. **Un `update`/`delete` de una entidad gestionada que afecta 0 filas es `OptimisticLockException`, aun sin
   `@Version`**: otra transacción la borró (el mismo mecanismo del script de §7.3; como Hibernate: "Row was updated or
   deleted by another transaction"); no se pierde un cambio en silencio.
4. **Commit con resultado desconocido** (G7): si la conexión se corta mientras corre el script del commit, no se sabe
   si se confirmó, y reintentar podría duplicar inserciones. El proveedor manda un `Idempotency-Key` con el script; la
   gateway recuerda el resultado unos minutos (en su estado compartido, todas las réplicas); un reintento con la misma
   clave devuelve el resultado sin ejecutar otra vez. El proveedor reintenta el commit seguro ante un error de red.
5. `NoResultException`, `NonUniqueResultException`: §5.5.

## 10. Java 17, 21 y 25 (doc 07 §7.2)

Hecho: bytecode 17, `ReentrantLock` en el proveedor, sin `ThreadLocal`, `Automatic-Module-Name` en los jars de JPA,
probado en 21 y 25 (`jpa/scripts/test-jdks.sh`). Verificado (2026-12-11) en el cliente de Java: **6 `synchronized`**
(`GatewayClient`, suscripciones, y **`RpcSocket`**, el transporte WebSocket que se recomienda para JPA con G1): en
Java 21 un `synchronized` alrededor de E/S fija el hilo virtual (*pinning*; desde Java 24 no, JEP 491); y el jar del
cliente **no tiene nombre de módulo** (ni `module-info` ni `Automatic-Module-Name`).

**Decidido (2026-12-11)**:

1. **Cliente de Java** (C1): `ReentrantLock` en lugar de `synchronized` en `RpcSocket` y `GatewayClient`; un nombre de
   módulo estable.
2. **JPMS de verdad** (P20): `module-info.java` en cada jar (con `--release 17`, sin multi-release); el de 3.1 y el de
   3.2 se llaman igual (`io.github.lambdaorm.gateway.jpa`); `provides jakarta.persistence.spi.PersistenceProvider with
   …GatewayPersistenceProvider` (sin él el `ServiceLoader` no lo ve en el module path); `requires static` para lo
   opcional (`jakarta.validation`, `jakarta.transaction`, CDI); el usuario abre el paquete de sus entidades solo al
   módulo que hace la reflexión (`opens com.acme.domain to io.github.lambdaorm.gateway.jpa.core`).
3. Acceso a campos por **`MethodHandle`/`VarHandle`** (`privateLookupIn`) en lugar de `Field.setAccessible`.
4. **Records como `@Embeddable`** (3.2): inmutables, se crean por su constructor canónico (en P2).
5. **Matriz 17, 21 y 25**: Spring Boot 3 exige 17; `test-jdks.sh` suma el 17.
6. Opcional, después: **GraalVM native image** (Spring Boot native, Quarkus): declarar la reflexión sobre las
   entidades (`META-INF/native-image`, *hints* de Spring AOT en el starter).

## 11. Pruebas y TCK (doc 07 §7.3)

**Decidido (2026-12-11)**:

1. **Unitarias** (cada build): el núcleo con puertos en memoria (`SessionTest`); el parser de JPQL con **tablas de
   casos** (JPQL → la consulta de λORM esperada), Criteria contra el mismo árbol; Metamodel; validaciones (§3.4); los
   adapters 3.1 y 3.2 con la gateway HTTP falsa, con **un juego compartido** (un `test-jar` que corren los dos; cada
   versión suma solo lo suyo) en lugar de duplicar `EntityManagerTest`.
2. **Contra la gateway real** (T1): la prueba de punta a punta del scratchpad pasa al repo (`jpa/e2e`: Compose con la
   imagen local de la gateway y la base, `npm run test:e2e`). **Matriz de fuentes**: en cada PR, Postgres; antes de
   cada release, todas las SQL (Postgres, MySQL, SQL Server, Oracle) y Mongo (lo que pueda según G5).
3. **Frameworks** (T3, como labs que también documentan): labs de JPA en data-gateway-labs (Java y Kotlin); Spring
   Boot 3 (3.1) y 4 (3.2) con **Spring Data JPA** (repositorios, consultas derivadas, paginación, `@Transactional`); un
   servidor EE (WildFly u Open Liberty) para JTA con P17.
4. **El TCK como medida, no como criterio** (T2, §14.1): **temprano**, al terminar la fase 2, para una línea base; cada fase se prioriza por sus
   fallas reales. **`TCK_STATUS.md`**: lo que pasa por área (entity, query, criteria, lock…) y su evolución.
   Exclusiones documentadas: `TABLE_PER_CLASS` (opcional), lo de SQL nativo (descartado) y lo que esté en la deuda técnica. Montaje: el TCK crea sus tablas con
   sus scripts de DDL, `dgw introspect` genera el esquema, el proveedor asocia por el mapping (P1a); modo **Java SE**
   (`RESOURCE_LOCAL`); los detalles del *runner* de 3.1 y 3.2: **verificado 2026-12-11** (abajo). "Compatible" solo al 100%; la
   certificación formal de la Eclipse Foundation es otro trámite y no hace falta.
   **El TCK 3.2, verificado (2026-12-11)**: se publica como `jakarta-persistence-tck-3.2.1.zip` en
   download.eclipse.org (no en Maven Central; `jakarta.tck:persistence-platform-tck-*` 11.0.x son los de la plataforma,
   del estilo viejo con `main`). Trae los jars (`persistence-tck-spec-tests`, `-common`, `dbprocedures`, con fuentes, a
   instalar en el repositorio local), el DDL de cada base (`sql/postgresql/postgresql.ddl.persistence.sql`), un
   `bin/pom.xml` de *runner* (failsafe, JUnit 5) y la lista de exclusiones. Cada prueba arma un jar con sus clases y un
   `persistence.xml` de la unidad `JPATCK` que las lista, y lo pone en el class loader del hilo; las propiedades del
   proveedor van en `jpa.provider.implementation.specific.properties` (`clave=valor:…`). Lo que eso pide de este
   proveedor:
   - **El mapping primero** (P1a, P1b, G4): 408 entidades en 833 clases, con 159 nombres, **47 repetidos en paquetes
     distintos** con otra forma, sobre solo 56 tablas (`@Table`): un único esquema de λORM no las sirve; hace falta uno
     por paquete, generado de las anotaciones (P1b) y asociado por tabla y columnas (P1a).
   - **La limpieza es SQL del cliente**: 163 archivos (≈350 `DELETE FROM`, 20 `DROP TABLE`) limpian con
     `createNativeQuery(…).executeUpdate()`, dentro de un `try` que lo registra y sigue. El proveedor no ejecuta SQL
     (§5.4): el *runner* limpia las tablas por JDBC entre prueba y prueba (una extensión de JUnit autodetectada), y las
     pocas pruebas de consultas nativas de SQL quedan excluidas (descartado).
   - El TCK 3.1 (`jakarta-persistence-tck-3.1.0.zip`) es del estilo viejo (JavaTest); el 3.2 es la medida.

5. **Rendimiento** (T4): un lab de JPA sobre el **lab TPC-H** (con su observabilidad): carga por lote contra N+1, el
   commit como script, la caché L2, contra Hibernate sobre la misma base. La medida clave: **los viajes a la gateway**.
6. **CI** (T5): en cada PR que toca `client-java`, las unitarias en 17, 21 y 25 y la punta a punta sobre Postgres; la
   matriz completa antes de cada release.
7. Jakarta Persistence **4.0** (Jakarta EE 12): cuando salga, un tercer adapter de entrada; el núcleo no cambia.

## 12. Lo que hay que construir, por capa

Los ids son estables (el texto de las secciones los usa): uno que se descarta no se reutiliza (P8 quedó dentro de
P19). **Fase**: la de §13; **Deuda**: en [`CLIENT_JAVA_JPA_TECHNICAL_DEBT.md`](./CLIENT_JAVA_JPA_TECHNICAL_DEBT.md).

| Id | Capa | Qué | Depende de | Fase |
| --- | --- | --- | --- | --- |
| G1 | Gateway | Transacciones interactivas (§7.1): API por HTTP y WebSocket, doble opt-in (`transactions.enabled` y la acción `transaction`), dueño, scope fijo, una sentencia por vez, limpieza, afinidad por réplica; `client.begin` en Java | L11, G5 | **Hecho** lo básico (gateway: `transactions` + acción `transaction`, HTTP y WebSocket, dueño, scope fijo, una por vez, vencimiento; cliente de Java `begin`); faltan métricas, 421 entre réplicas, el error de fuentes sin transacciones (G5) en el begin |
| G2 | Gateway | El error con `category` (`unique`, `foreign_key`, `not_null`, `check`, `lock_timeout`, `deadlock`, `serialization`, `query_timeout`), `entity` y `action`; la categoría sale de los códigos de la base que λORM ya pasa (absorbe L4) | — | **Hecho** (fase 3, gateway 9.6: por el código de la base o su texto, también dentro de un script; los clientes la dan con `entity` y `action`; el proveedor traduce `lock_timeout`, `deadlock`, `serialization`, `query_timeout`) |
| G3 | Gateway | Llamar los procedimientos y funciones declarados en el esquema (acción `call`); **sin SQL del cliente** (§5.4) | L10 | **Hecho** (2026-12-12: `POST /call/{name}`, `procedure.call`, la acción `call`) |
| G4 | Gateway | Exponer el mapping de cada entidad (tabla, columnas) a un rol con `infrastructure.read` | — | **Hecho** (fase 3, gateway 9.5): la API de datos ya daba `/mappings/{mapping}/{entity}` con `read`, solo las entidades de la vista; faltaba qué mapping usa cada fuente: `/sources` lo da (nunca la conexión). Con `read`, no `infrastructure.read`: la credencial de datos alcanza |
| G5 | Gateway | Las capacidades de la fuente de cada entidad (transacciones, bloqueos, joins, secuencias) | — | **Hecho** (gateway 9.6: `/sources` con `capabilities` y `entities`; el proveedor advierte sin transacciones y explica el bloqueo pesimista sin bloqueos) |
| G6 | Gateway | Las suscripciones de entidades (`subscribe.*`) en la gateway de Rust (hoy 501); para JPA solo la caché L2 | — | Deuda |
| G8 | Gateway | El dominio de una vista: `GET /entities?view=` (y `/domain`, `schema.entities` por WebSocket) | — | **Hecho** (adelantado de la fase 3 para P11) |
| G9 | Gateway | Propagar `traceparent` (la gateway y los clientes): hoy ninguno lo hace | — | **Hecho** (gateway 9.6: continúa la traza, `traceresponse`, `trace=` en el log; cliente de Java `traceparent(Supplier)`; JPA `lambdaorm.gateway.traceparent`, también `opentelemetry`; los otros clientes y exportar los spans, en `docs/pending/DATA_GATEWAY.md`) |
| G7 | Gateway | Idempotencia del script del commit (`Idempotency-Key`, resultado recordado en el estado compartido) | — | Deuda |
| C1 | Cliente de Java | `ReentrantLock` en lugar de `synchronized` (`RpcSocket`, `GatewayClient`); nombre de módulo estable | — | **Hecho** (fase 1) |
| L1 | λORM (lambdaorm-rust) | Subconsultas (`exists`, `in` con consulta, `all/any`) | — | **Hecho** (lambdaorm-rust `ce5a827`: `exists`, `in`, `all`, `some` y valor, correlacionadas, en la fuente de su consulta; el proveedor traduce EXISTS, IN, ALL/ANY/SOME, IS EMPTY, MEMBER OF, SIZE, también las de Criteria) |
| L2 | λORM (lambdaorm-rust) | Operaciones de conjuntos (`union`, `intersect`, `except`) | — | Deuda |
| L4 | λORM (lambdaorm-rust) | ~~Clasificar errores en categorías~~ **En G2** (la gateway clasifica por los códigos que λORM ya pasa) | — | — |
| L5 | λORM (lambdaorm-rust) | ~~Filas afectadas de un `update`/`delete` en el script~~ **Hecho** (verificado, §7.3) | — | — |
| L6 | λORM (lambdaorm-rust) | El modificador `lock` (`write`/`read`, `nowait`, `skipLocked`, timeout) por dialecto; solo la raíz; `SAVEPOINT` en PostgreSQL | L11 | **Hecho** (lambdaorm-rust `859eeb8`: `.lock('write'|'read', 'nowait'|'skipLocked')`, `FOR UPDATE/SHARE OF`; SQL Server y MongoDB, error; sin `SAVEPOINT` en PostgreSQL) |
| L7 | λORM (lambdaorm-rust) | `ESCAPE` en `like` (Spring Data lo usa en `Containing`/`StartingWith`; SQL Server y Oracle no tienen escape por defecto) y paginado por desplazamiento; el resto (`LOCATE`, `SQRT`, `CAST`…), deuda | — | **Hecho** el escape (lambdaorm-rust `33b97b4`: `like(v, p, escape)`; el proveedor lo usa salvo `'\\'`); el paginado por desplazamiento no alineado, deuda (el proveedor lee de más y descarta) |
| L8 | λORM (lambdaorm-rust) | Un tipo binario (`@Lob byte[]`): existe `buffer` (`BLOB`, `BYTEA`); falta verificar cómo viajan sus valores (¿base64?) | — | **Hecho** (lambdaorm-rust `0a45f56`: se escriben desde base64, lista de bytes o Buffer de Node; se leen como base64) |
| L13 | λORM (lambdaorm-rust) | `uuid` y `number` sin tipo de columna en los dialectos SQL: `push` falla (`Undefined type`); un bug | — | **Hecho** (lambdaorm-rust `bbdfc9e`: `number` DOUBLE PRECISION, `uuid` VARCHAR(36), UUID en PostgreSQL, UNIQUEIDENTIFIER en SQL Server) |
| L15 | λORM (lambdaorm-rust) | No es un bug: con `filter`, `update()`/`delete()` usan ese filtro **en lugar** del de la clave (no los combinan), como en Node; `update()` escribe todas las propiedades del dato. El proveedor lo tiene en cuenta (la clave en el filtro, `update(p => {version: version})`). Documentarlo en la wiki cuando se retome (en pausa) | Hecho | 4 |
| L16 | λORM (lambdaorm-rust) | Hecho en lambdaorm-rust `7723835`: el script que falla por el error de un `orm.execute` da ese error como es (`Error::Execution` con el código de la base); uno que lo atrapa sigue. La gateway responde entonces 409 `unique` como fuera de un script | Hecho | 4 |
| L17 | λORM (lambdaorm-rust) | `time()` falla en PostgreSQL (el SQL sale con `{0}`); `sqrt`, `coalesce`, `nullif`, `locate` y el ternario no se traducen a SQL; `.map(...).distinct()` no quita repetidos (`distinct(p => …)` sí); en un mismo `map`, `count(1)` junto a `count(distinct(x))` da el valor del segundo (por separado andan). Verificado 2026-12-11 con la gateway: sí andan los filtros por rutas de relaciones a uno **y a listas** (un `JOIN` de JPQL), `in` con una lista (vacía también), `now()`, `today()`, `year()`, `round`, `nvl2`, `update(...).filter(...)`, `updateAll` | — | **Hecho** (lambdaorm-rust `ff1f82a`: `sqrt`, `coalesce`, `nullif`, `iif` y el ternario como CASE WHEN, `positionOf`, `.map().distinct()`; `time()` del proveedor era `curTime()`; los dos `count` en un `map` dan bien en el SQL) |
| L18 | λORM (lambdaorm-rust) | `pull` (y `introspect` sobre una base) arma la relación de cada FK con el nombre de la entidad leída y al fusionar el esquema lo vuelve a pasar por el pluralizador (`matching.rs`: `entity_name(&relation.entity)`): `People` → `Peoples`; con `names`, la entidad toma el nombre dado y sus relaciones no. El esquema queda con relaciones a entidades que no existen (`Entity Peoples not found`). Verificado 2026-12-11 con la base del TCK; el *runner* del TCK arma el esquema desde el catálogo (`jpa/tck/catalog.py`) mientras tanto | — | **Hecho** (lambdaorm-rust `9cf80ea`: la relación leída conserva el nombre de su entidad) |
| L14 | λORM (lambdaorm-rust) | `drop` quitaba las FKs del modelo pero no las que solo tiene la base (una relación que el esquema ya no tiene, o una del DDL del TCK): la tabla a la que apuntan no se podía borrar. Hecho en lambdaorm-rust `cddbb0a`: se quitan por su nombre en la base antes que las tablas. `push` no borra lo que solo tiene la base (tampoco columnas): por diseño, no un bug | Hecho | 4 |
| L9 | λORM (lambdaorm-rust) | `LEFT JOIN` en filtros, proyecciones y orden (Spring Data ordena por asociaciones opcionales con `LEFT JOIN`); `JOIN … ON` con condición propia. Verificado 2026-12-11: λORM recorre una relación a uno en `filter`, `sort` y `map` como un inner join (las filas sin la relación se pierden), y una a listas como un `EXISTS` (no repite filas). El proveedor ya acepta el `LEFT JOIN` donde da las filas de un inner join (una condición de `WHERE` que rechaza nulos unida por `AND`; el id de la relación); falta el resto (orden, `OR`, `IS NULL`, `SELECT`) | — | 4 |
| L10 | λORM (lambdaorm-rust) | Procedimientos y funciones de la base **declarados en el esquema** (`IN`/`OUT`/`INOUT`, `REF_CURSOR`), desde la plantilla `callStoredProcedure`; funciones escalares declaradas usables en consultas | — | **Hecho** (2026-12-12: el modelo, la llamada en PostgreSQL, MySQL, MariaDB, SQL Server y Oracle, las funciones en las consultas; falta el espejo en Node) |
| L11 | λORM (lambdaorm-rust) | Una transacción propia (`'static`, sobre `Arc<Orm>`) usable entre requests | — | **Hecho** (lambdaorm-rust `62dac09`: `OwnedTransaction`, `Orm::begin_owned`) |
| L12 | λORM (lambdaorm-rust) | Una propiedad `version` en el esquema, verificada por λORM | — | Deuda |
| P1a | Proveedor | Asociar las clases por el mapping (`@Table`, `@Column`), además de por el dominio (migrar proyectos JPA existentes) | G4 | **Hecho** (fase 3: `MappingResolver`; e2e: las clases de `gen` sobre el esquema `intro`, de otros nombres) |
| P1b | Proveedor | Generar el `lambdaORM.yaml` desde las anotaciones, revisable (Maven o `dgw`) | P2 | **Hecho** (fase 3: `SchemaGeneration` con su `main` y `generateSchema`; el goal de Maven y `dgw` cuando hagan falta; `@MappedSuperclass` se aplana, sin `extends`) |
| P1c | Proveedor | `database.action` / `scripts.action`: el esquema de las anotaciones subido a la gateway con el `stage` y la `view`, solo con el rol dueño (decidido 2026-12-12) | P1b, G10 | Deuda |
| G10 | Gateway | Recibir entidades del dominio y sus mappings, ponerlos en el dominio y en el mapping de cada fuente del stage, y aplicar su DDL (`push`/`drop`) o dar su SQL; solo el rol dueño del esquema | — | Deuda |
| P2 | Proveedor | Mapeo (§3.2): generación de ids, claves compuestas, embebidos aplanados (records en 3.2), converters y enums, element collections, many-to-many sobre `intermediate`, colecciones ordenadas, herencia `SINGLE_TABLE` y `JOINED`, acceso por propiedad; `@Lob byte[]` en la fase 4 | L8 (byte[]) | **Hecho** (fase 1; `@MapsId`, deuda; el acceso por propiedad, hecho en la fase 3 por el TCK) |
| P3 | Proveedor | Metamodel compartido en `adapters` (Spring Data lo usa: tipo del id, versión), la interfaz `Metamodel` por versión, completar las `@StaticMetamodel` | P2 | **Hecho** (fase 1) |
| P3b | Proveedor | `dgw build --jpa` genera también el metamodelo estático (`Order_`) | P3 | Deuda |
| P4 | Proveedor | Parser de JPQL a mano, árbol semántico, plan, caché LRU de planes, consultas nombradas compiladas al arrancar, la API `Query`/`TypedQuery` (§5.5); paginado por desplazamiento resuelto en el proveedor hasta L7; subconsultas y `LEFT JOIN` en la fase 4 (error claro hasta entonces) | L1, L7, L9 (fase 4) | **Hecho** (fase 2; subconsultas, `LEFT JOIN`, `CASE`, `NULLIF`, `LOCATE` esperan a λORM) |
| P5 | Proveedor | Colecciones persistentes con marca de carga, carga por lote (`batchSize`), `LazyInitializationException`, `isLoaded`/`load`, entity graphs como `include`; sin proxies de entidad | — | **Hecho** (fase 2) |
| P5b | Proveedor | Proxies de entidad con ByteBuddy *shaded* | P5 | Deuda |
| P5c | Proveedor | Módulo de Jackson para colecciones no cargadas | P5 | Deuda |
| P6 | Proveedor | Bloqueos pesimistas (§7.4): `lock`, `find`/`refresh`/consultas con modo, verificación de versión, `PESSIMISTIC_FORCE_INCREMENT`, `lock.timeout` | L6, G1, P18 | **Hecho** `lock`/`find`/`refresh` con modo pesimista, versión, FORCE_INCREMENT, `lock.timeout` 0 = NOWAIT; también `setLockMode` de una consulta de entidades |
| P7 | Proveedor | Callbacks y listeners (§8) en sus momentos, dirty checking recalculado tras `@PreUpdate`, orden de la especificación; Bean Validation opcional (modos, grupos); CDI, deuda | — | **Hecho** (fase 1; CDI, deuda) |
| P9 | Proveedor | Traducción de errores (§9) con lo que el cliente ya clasifica (unicidad, FK, conflicto, timeout, 403) y 0 filas como `OptimisticLockException`; completa con G2 en la fase 3 | G2 (fase 3) | **Hecho** (fase 1, con la clasificación por el texto; completo con G2 o L16) |
| P10 | Proveedor | Validaciones al arrancar (§3.4): niveles 1 (reglas de JPA) y 2 (esquema de λORM) en la fase 1; nivel 3 (permisos por `/admin/me`) en la fase 3; `persistence.xml` validado | G4 (nivel 3) | **Hecho** (niveles 1 y 2 en la fase 1; el 3 en la fase 3, por el `access` de `/whoami` —el `/admin/me` es del `management`— y el dominio de la vista) |
| P11 | Proveedor | Vistas (§3.5): no escribir las propiedades ocultas; el snapshot desde la fila devuelta; *hints* de vista y stage; propagar `traceparent` | — | **Hecho** (fase 1: el dominio de la vista por G8; los *hints* por consulta en la fase 2; `traceparent` con la gateway, fase 3) |
| P12 | Proveedor | `orm.xml` (§3.6): adapter `OrmXml` compuesto con las anotaciones, 2.2–3.2 | P2 | **Hecho** (2026-12-12: lo que declara se lee como las anotaciones (`Meta`), `metadata-complete`, clases sin `@Entity`, listeners por defecto y callbacks, consultas nombradas; sin validar contra el XSD, converters ni generadores del XML) |
| P13 | Proveedor | Contexto (§4): marca de colección no cargada, clave por la raíz de la jerarquía, cascadas completas (`REFRESH`), vínculos en el orden de escritura; con G1 (fase 5): flush que escribe, `AUTO` por entidades tocadas, IDENTITY en `persist` | G1 (fase 5) | **Hecho** (fase 1 sin G1; el flush que escribe con G1 en la fase 5: **hecho**, `lambdaorm.gateway.transactions` `interactive`/`auto`; las colecciones persistentes, P5) |
| P14 | Proveedor | `createNativeQuery` con consultas de λORM, `resultClass`/`Tuple`/`Object[]` (fase 2); `StoredProcedureQuery`, `@NamedStoredProcedureQuery`, `FUNCTION()` sobre lo declarado (fase 4); `@SqlResultSetMapping`, deuda | G3, L10 (fase 4) | **Hecho** (2026-12-12: `StoredProcedureQuery` y `@NamedStoredProcedureQuery` por el nombre del dominio, parámetros por nombre o posición, `FUNCTION()`/`cb.function`; la llamada en su propia conexión de la gateway) |
| P15 | Proveedor | Batching en el script (`bulkInsert`, `bulkDelete`); registro de consultas y scripts por `System.Logger` | — | **Hecho** (λORM no tiene `bulkDelete`: un `delete().filter(in(…))`) |
| P16 | Proveedor | `SchemaManager` (3.2): `create`, `drop`, `validate`, `truncate` por management | P1c | Deuda |
| P17 | Proveedor | JTA (§7.2): `Synchronization` sobre G1, `SynchronizationType`, `joinTransaction` | G1 | Deuda |
| P18 | Proveedor | `@Version` (§7.3) en el script: filtro por versión, `throw` 409, `OptimisticLockException`; `lock(OPTIMISTIC)` y `OPTIMISTIC_FORCE_INCREMENT` sin G1 | — | **Hecho** (fase 1) |
| P19 | Proveedor | Caché L2 (§7.5): puerto `SecondLevelCache`, en memoria, JCache, clave con stage y vista, invalidación por suscripciones o TTL | G6 | Deuda |
| P20 | Proveedor | `MethodHandle`/`VarHandle`, matriz 17/21/25 (fase 1); `module-info` por jar y GraalVM native image, deuda | C1 | 1 |
| P21 | Proveedor | Criteria API (`CriteriaBuilder`, `CriteriaQuery`, `CriteriaUpdate`/`Delete`) sobre el árbol de P4; lo de 3.2 en su adapter (sin `union`/`intersect`: deuda con L2). Spring Data arma sus consultas derivadas con Criteria | P3, P4 | **Hecho** (fase 2: escrito como JPQL y planificado igual) |
| S1 | Spring | Starter `data-gateway-jpa-spring-boot-starter` (Boot 3 con 3.1, Boot 4 con 3.2), en este repo junto a `jpa/`: autoconfiguración por `spring.lambdaorm.gateway.*`, `JpaVendorAdapter` y `JpaDialect` propios, listeners creados por Spring (`AuditingEntityListener`), Spring Data JPA sin tocar nada | P3, P4, P21 | **Hecho** (fase 2; `jpa/spring`, lab `jpa/e2e/spring`; el orden por una relación opcional espera L9) |
| T1 | Pruebas | Unitarias con un juego compartido 3.1/3.2; `jpa/e2e` en el repo; matriz de fuentes (Postgres por PR, todas antes de release) | — | **Hecho en parte** (`jpa/e2e` en el repo con PostgreSQL y el juego compartido 3.1/3.2; falta la matriz de fuentes, antes del release) |
| T2 | Pruebas | TCK 3.2 como medida (el 3.1 es del estilo viejo): línea base después de P1b, P1a y G4 (§11.4: un esquema por paquete, la limpieza por JDBC en el *runner*), `TCK_STATUS.md`, exclusiones (descartado y deuda) | P1a, P1b, G4 | **Línea base** (2026-12-11, `jpa/tck/TCK_STATUS.md`): 96 de 2130 (4%); con el acceso por propiedad y las relaciones de las clases en el esquema del *runner*, 358 (16%). Lo que bloquea: el acceso por propiedad (1432 pruebas, la mitad de las entidades: está en la deuda) y las relaciones que la base no declara (el DDL del TCK no tiene FK para muchas columnas de clave: el esquema leído de la base no tiene esas relaciones) |
| T3 | Pruebas | Labs de JPA (Java, Kotlin), Spring Boot 3 y 4 con Spring Data JPA; uno por fase | S1 | **Hecho** para Spring (`jpa/e2e/spring`, Boot 3 y 4); Kotlin sigue en su lab |
| T4 | Pruebas | Lab de rendimiento de JPA sobre TPC-H, contra Hibernate | — | **Hecho** (`lab/tpch/jpa`, `RESULT_2026-12-12.md`: el proveedor gana en viajes —LAZY a uno en la consulta, colecciones por lote, el commit en una petición—; un request cuesta más que una sentencia; encontró el límite de `scripts.maxLength` en commits grandes, arreglado) |
| T5 | Pruebas | Workflow por PR: unitarias 17/21/25 + e2e Postgres; matriz completa antes de release | T1 | 1 |

## 13. Fases

**Criterios (del usuario, 2026-12-11)**: primero lo estrictamente necesario y que se usa en los proyectos (una
aplicación Spring Boot con Spring Data JPA); lo eventual o de poco uso se descarta por ahora, salvo que sea simple; lo
muy complejo o innecesario va a la deuda técnica ([`CLIENT_JAVA_JPA_TECHNICAL_DEBT.md`](./CLIENT_JAVA_JPA_TECHNICAL_DEBT.md)).
Por capa: **primero el cliente de Java** (proveedor y cliente), **después la gateway**, **al final lambdaorm-rust**.

1. **Fase 1 — El núcleo correcto** (solo Java): C1, P2, P3, P7, P9 (con lo que el cliente ya clasifica), P10 (niveles
   1 y 2), P11, P13 (sin flush), P18, P20 (`MethodHandle`, matriz 17/21/25), T1, T5. Mapeo completo, Metamodel,
   `@Version`, callbacks y Bean Validation, errores, vistas.
2. **Fase 2 — Consultas y Spring** (solo Java): P4, P21, P5, P14 (λORM), P15, S1, T3 (**hecha**, 2026-12-11; T2 pasó a la fase 3). JPQL,
   Criteria, la API `Query`, colecciones LAZY con carga por lote, el starter. **Al terminarla corre una aplicación
   Spring Boot con Spring Data JPA** (repositorios, consultas derivadas y `@Query`, paginación, auditoría,
   `@Transactional`).
3. **Fase 3 — La gateway**: G2 (+ P9 completo), G4 + P1a + P1b (migrar proyectos JPA existentes: asociar por el
   mapping, generar el yaml), T2 (la línea base del TCK, en cuanto estén P1b, P1a y G4), G5, P10 nivel 3, T4.
4. **Fase 4 — λORM, consultas y tipos**: L9 y L1 (+ el resto de P4), L7 (`ESCAPE`, desplazamiento), L8 (+ `byte[]` en
   P2), L10 + G3 + P14 (procedimientos y funciones declarados).
5. **Fase 5 — λORM y la gateway, transacciones interactivas**: L11, G1, P13 (flush), L6, P6. Lo más complejo y lo
   último: hasta acá el modo script.

**Hasta la fase 5 (modo script), los límites conocidos**, documentados en el README del proveedor:

- Dentro de un `@Transactional` externo, un id numérico generado (IDENTITY o secuencia de la base) se conoce **en el
  commit**, no en `persist`/`save` (sin `@Transactional` externo, cada `save` de Spring Data es su propia transacción
  y vuelve con el id); los UUID se generan en el proveedor, al momento.
- `flush()` / `saveAndFlush` no escriben; una consulta no ve los cambios pendientes de la transacción.
- Sin bloqueos pesimistas (`@Lock(PESSIMISTIC_*)` da un error claro); los optimistas funcionan (P18).
- Las lecturas de la transacción no están aisladas; las escrituras son atómicas (un script).

Cada fase termina con sus pruebas (T1, y su lab T3) y una versión publicada de los artefactos.

## 14. Decisiones

1. ~~¿El TCK es el criterio de "completo"?~~ **Decidido** (§13): el criterio es lo que usan los proyectos (Spring Boot
   y Spring Data JPA, los labs); el TCK es la medida (`TCK_STATUS.md`), con sus exclusiones: lo descartado y la deuda
   técnica.
2. ~~¿Modo JPA primero?~~ **Decidido** (§3.1): una sola fuente de verdad, el `lambdaORM.yaml`; asociar por el
   mapping, generar el yaml revisable, escribir el esquema solo por opt-in y con un rol específico.
3. ~~¿G1 primero?~~ **Decidido** (§13): **no, al final** (fase 5), porque necesita λORM (L11); hasta entonces el modo
   script con sus límites conocidos. Su diseño (§7.1): doble opt-in, WebSocket para JPA, y en el proveedor
   `transactions` = `auto` / `interactive` / `script`.
4. ~~¿SQL nativo?~~ **Decidido** (§5.4): el SQL enviado por el cliente, **descartado** (rompe con la esencia de λORM);
   `createNativeQuery` con λORM; procedimientos y funciones de la base, sí, declarados en el esquema (L10, G3).
5. ~~¿ByteBuddy?~~ **Decidido** (§5.3): sin proxies de entidad (LAZY es una sugerencia); colecciones LAZY sin
   bytecode; ByteBuddy, deuda (P5b).
6. ~~¿Los cambios de λORM en lambdaorm-rust?~~ **Decidido**: sí (core está congelado), en las fases 4 y 5.
7. ~~¿Qué fuentes?~~ **Decidido** (§11): Postgres en cada PR; todas las SQL y Mongo antes de cada release.
8. Anotado (§7.2): con JTA la gateway sería un recurso de **una fase**; JTA está en la deuda técnica.
