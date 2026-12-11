# Plan: una implementación de JPA sobre la Data Gateway

> **Superado (2026-12-11)**: el plan vigente es [`JPA/CLIENT_JAVA_JPA_ANALISYS.md`](./JPA/CLIENT_JAVA_JPA_ANALISYS.md)
> (fases en su §13) y la deuda técnica en [`JPA/CLIENT_JAVA_JPA_TECHNICAL_DEBT.md`](./JPA/CLIENT_JAVA_JPA_TECHNICAL_DEBT.md).
> De este documento sigue valiendo el §7 (lo hecho en J1); sus fases (§5) y decisiones (§6) ya no.

> 2026-12-11. Pedido del usuario: ver cómo hacer una implementación de JPA para el cliente de Java (y Kotlin). Este
> documento es el análisis y la propuesta. Decidido por el usuario: el camino A, en un **módulo aparte dentro de
> `packages/client-java`** (`jpa/`), con **arquitectura limpia y adapters**, para **Java 21 y 25** (dos versiones si
> hace falta: una por versión de la API de JPA). **Hecho: J1** (§7). Lo que ya hay: el cliente de Java
> (`packages/client-java`) con `Repository<T>`, su `Query<T>` de textos de λORM y `AdminClient`, y `dgw build -l java`
> (`ClientCodeBuilder` de lambdaorm-base), que genera una clase por entidad y un repositorio por entidad.

## 1. Qué es "implementar JPA" acá

JPA (Jakarta Persistence 3.x) es una especificación: un API (`jakarta.persistence.*`: `EntityManager`, `@Entity`,
JPQL, Criteria, transacciones…) que implementa un **proveedor** (Hibernate, EclipseLink). Hay tres caminos para que una
aplicación de Java use la gateway "con JPA":

| Camino | Cómo | Veredicto |
| --- | --- | --- |
| A. Un proveedor de JPA propio | `jakarta.persistence.spi.PersistenceProvider` cuyo `EntityManager` traduce cada operación a una consulta de λORM que corre la gateway (con el cliente de Java) | **Recomendado**, por fases: un subconjunto útil del API, no el TCK entero |
| B. Hibernate con un driver JDBC hacia la gateway | Hibernate genera SQL; un driver JDBC lo mandaría a la gateway | No: la gateway no corre SQL sino consultas de λORM sobre el dominio (vistas, permisos, varias fuentes, Mongo…). Habría que parsear el SQL de Hibernate de vuelta a λORM, y se perdería todo lo que λORM agrega |
| C. Hibernate OGM / un persister propio de Hibernate | Extender Hibernate para otro almacenamiento | No: OGM está abandonado y los SPI de persisters de Hibernate 6 son internos e inestables |

El camino A deja a λORM y a la gateway en el centro (el esquema, las vistas, los permisos y las fuentes siguen siendo
los del `lambdaORM.yaml`) y le da a la aplicación el API que ya conoce: `@Entity`, `EntityManager`, JPQL.

## 2. El diseño (camino A)

Los artefactos `io.github.lambda-orm:data-gateway-jpa-3.1` y `-3.2` (`packages/client-java/jpa`, §7), que dependen del cliente de
Java y de `jakarta.persistence-api` 3.1.

### 2.1 Las entidades: `dgw build -l java --jpa`

El dominio de λORM es la fuente de verdad. `ClientCodeBuilder` agrega una variante JPA de las clases que ya genera:

```java
@Entity(name = "Countries")          // el nombre de la entidad en el dominio de λORM
public class Country {
    @Id
    private String iso3;
    private String name;
    @OneToMany(mappedBy = "country")  // relation manyToOne de λORM (la lista)
    private List<State> states;
    // getters y setters
}

@Entity(name = "States")
public class State {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)   // autoIncrement
    private Long id;
    @ManyToOne @JoinColumn(name = "countryCode")              // relation oneToMany de λORM (la entidad)
    private Country country;
}
```

- `@Entity(name)` es el nombre de la entidad de λORM; `@Table` y `@Column` no hacen falta: el mapeo a tablas y columnas
  (y la fuente, y el dialecto) lo resuelve λORM en la gateway. Si la aplicación los pone, se ignoran.
- Las relaciones se traducen: `manyToOne` de λORM (la lista) → `@OneToMany`; `oneToMany` (la entidad) → `@ManyToOne`;
  `oneToOne` → `@OneToOne`. `composite: true` → `cascade = ALL, orphanRemoval = true`.
- `@Version` (bloqueo optimista) solo si la entidad tiene una propiedad de versión (§4).

El proveedor también acepta clases escritas a mano con esas anotaciones: lee el metamodelo de las anotaciones al
crear el `EntityManagerFactory` y lo valida contra el dominio de la gateway (`client.schema().entities()`): una entidad
o propiedad que la gateway no tiene es un error al arrancar, no en la primera consulta.

### 2.2 La configuración: `persistence.xml` o propiedades

```xml
<persistence-unit name="lab">
  <provider>io.github.lambdaorm.gateway.jpa.GatewayPersistenceProvider</provider>
  <class>countries.domain.Country</class>
  <class>countries.domain.State</class>
  <properties>
    <property name="lambdaorm.gateway.url" value="http://localhost:9291/lab"/>
    <property name="lambdaorm.gateway.apiKey" value="${env.LAB_API_KEY}"/>
    <property name="lambdaorm.gateway.view" value="lab.reader"/>     <!-- opcional -->
    <property name="lambdaorm.gateway.stage" value="default"/>       <!-- opcional -->
  </properties>
</persistence-unit>
```

`Persistence.createEntityManagerFactory("lab")` abre la conexión (`GatewayClient`), arma el metamodelo y lo valida.
`jakarta.persistence.schema-generation.*` no hace nada: el esquema lo crea `dgw push`.

### 2.3 El `EntityManager`: el contexto de persistencia y la unidad de trabajo

| Operación de JPA | Lo que corre en la gateway |
| --- | --- |
| `find(Country.class, "ARG")` | `Countries.first().filter(p => p.iso3 == id)` (y los `include` de las relaciones `EAGER`) |
| `persist(e)` | queda en la unidad de trabajo; al hacer flush, `Countries.insert()` (con `include` de las relaciones en cascada); las claves `IDENTITY` vuelven del insert |
| `merge(e)` | `Countries.update()` (o `merge()` si no está en el contexto) |
| `remove(e)` | `Countries.delete()` |
| `commit()` | todas las escrituras pendientes, **en un solo script de λORM** (`executeScript`): o se escriben todas, o ninguna. `flush()` revisa la unidad de trabajo (cascadas, huérfanos, entidades no gestionadas) pero no escribe: si escribiera, un rollback posterior no podría deshacerlo (§7) |
| `createQuery(jpql)` | la traducción de JPQL a una consulta de λORM (§2.4) |
| `getReference`, `detach`, `clear`, `contains`, `refresh` | sobre el contexto de persistencia (un mapa de identidad por clave primaria) |

El contexto de persistencia es un mapa de identidad: una misma fila es el mismo objeto dentro de un `EntityManager`.
Al hacer flush, el proveedor compara cada entidad gestionada con la instantánea que tomó al cargarla (dirty checking por
comparación de valores, sin bytecode) y escribe solo lo que cambió.

### 2.4 JPQL → λORM

Un parser de un subconjunto de JPQL (ANTLR o a mano) que produce el texto de λORM:

| JPQL | λORM |
| --- | --- |
| `SELECT c FROM Countries c WHERE c.region = :region ORDER BY c.name` | `Countries.filter(c => c.region == region).sort(c => c.name)` |
| `SELECT c FROM Countries c JOIN FETCH c.states s WHERE s.name LIKE 'B%'` | `Countries.include(c => c.states.filter(s => s.name.startsWith('B')))` |
| `SELECT c.region, COUNT(c) FROM Countries c GROUP BY c.region HAVING COUNT(c) > 5` | `Countries.map(c => { region: c.region, count: count(1) }).having(c => count(1) > 5)` |
| `setFirstResult(20).setMaxResults(10)` | `.page(3, 10)` (o `skip/take` si λORM los agrega) |
| `UPDATE Countries c SET c.name = :n WHERE c.iso3 = :id` | `Countries.updateAll(c => { name: n }).filter(c => c.iso3 == id)` |
| `DELETE FROM States s WHERE s.countryCode = :c` | `States.deleteAll().filter(s => s.countryCode == c)` |

Los parámetros `:nombre` y `?1` son las variables de la consulta de λORM (`?1` → `p1`). `@NamedQuery` se traduce al
arrancar (un error de traducción falla al crear el `EntityManagerFactory`). Las consultas nombradas de la gateway (los
`queries` de `application`) se exponen como `createNamedQuery("countries.byRegion")` → `client.query(name, params)`.

Fuera del subconjunto: subconsultas correlacionadas, `TREAT`, funciones que λORM no tiene, consultas nativas
(`createNativeQuery`: la gateway no corre SQL, es `UnsupportedOperationException`).

### 2.5 Criteria API

Sobre el mismo árbol al que se traduce JPQL: `CriteriaBuilder` construye ese árbol y comparte el generador de λORM. Es
lo que pide Spring Data JPA para los métodos derivados (`findByRegionOrderByName`), así que va antes de Spring Data.

### 2.6 Las relaciones LAZY

JPA carga perezosamente las colecciones por defecto. Dos fases:

1. **Primero, todo explícito**: una relación `LAZY` que no se trajo con `JOIN FETCH` o un entity graph queda `null`
   (o una lista vacía no modificable) y su acceso es un `LazyInitializationException` claro. Es lo que hace Hibernate
   fuera de una sesión, y es predecible.
2. **Después, colecciones perezosas**: una `List` propia (`GatewayLazyList`) que el proveedor pone en el campo y que al
   primer acceso corre `States.filter(s => s.countryCode == id)`. Para `@ManyToOne` perezoso hace falta un proxy de la
   clase (ByteBuddy): queda para el final, si hace falta.

Los entity graphs (`@NamedEntityGraph`, `jakarta.persistence.fetchgraph`) se traducen a `include`: es la forma
natural de λORM.

## 3. Las transacciones: lo que falta en la gateway

La gateway no tiene transacciones interactivas por su API: cada `execute` es su propia transacción, y `executeScript`
corre un script entero en una sola. Con eso, el proveedor puede:

- **Escrituras atómicas** (lo que más importa): el commit manda la unidad de trabajo como **un script**. Es atómico.
- **Leer lo que escribió antes del commit**: no se puede contra la base, porque el flush es el commit. El proveedor lo
  resuelve en memoria: una consulta primero hace flush de lo pendiente **solo si no hay una transacción abierta**; si la
  hay, combina el resultado con el contexto (las entidades nuevas o cambiadas que coinciden). Es una diferencia con JPA
  que hay que documentar.
- **Bloqueos** (`LockModeType.PESSIMISTIC_WRITE`, `SELECT … FOR UPDATE`): no se pueden sin una transacción abierta.

Para tener la semántica completa, la gateway necesitaría **transacciones interactivas**, una tarea de la gateway (y de
λORM en Rust), independiente de JPA y útil para todos los clientes:

- `POST /transactions` → `{ id, expiresAt }`, con un tiempo máximo (por ejemplo 30 s) y un límite por credencial;
- `execute` con `options.transaction: id`: corre en esa transacción (la misma conexión de la fuente);
- `POST /transactions/{id}/commit` y `/rollback`; vencida, rollback;
- solo con una fuente (o fuentes que λORM pueda coordinar), y con el mismo rol de la vista en toda la transacción.

Con eso el `EntityTransaction` del proveedor abre una transacción de la gateway en `begin()`, el flush escribe en ella y
el commit la confirma: la semántica de JPA, incluidos los bloqueos.

## 4. Otros puntos

- **`@Version`**: el bloqueo optimista es `Countries.updateAll(...).filter(p => p.iso3 == id && p.version == v)` y
  un `OptimisticLockException` si la cantidad de filas es 0. No necesita nada de la gateway.
- **Claves generadas**: `IDENTITY` es el `autoIncrement` de λORM (el insert devuelve la clave). `SEQUENCE` y `TABLE`
  no se soportan (λORM no las expone).
- **Eventos** (`@PrePersist`, `@PostLoad`…): del lado del proveedor, simples. Los `listeners` de λORM siguen corriendo en
  la gateway.
- **Spring**: Spring Data JPA necesita `EntityManager`, `CriteriaBuilder` y el `Metamodel`. Con las fases 1 a 3 se
  prueba `SimpleJpaRepository`; un starter (`data-gateway-spring-boot-starter`) arma el `EntityManagerFactory` desde
  `application.yaml`. Spring `@Transactional` funciona sobre `JpaTransactionManager` con el `EntityTransaction` del
  proveedor.
- **Kotlin**: usa el mismo proveedor; las clases JPA de Kotlin necesitan `open` y un constructor sin argumentos (los
  plugins `kotlin-jpa` y `allopen` de Gradle), o `dgw build -l kotlin --jpa` las genera así.

## 5. Fases propuestas

| Fase | Qué | Resultado |
| --- | --- | --- |
| J1 | `dgw build -l java --jpa` (anotaciones de JPA en las clases) y `client-java-jpa` con `PersistenceProvider`, `EntityManagerFactory`, el metamodelo de las anotaciones validado contra la gateway, `find`, `persist`, `merge`, `remove`, el contexto de persistencia y `EntityTransaction` con la unidad de trabajo en un script | CRUD de JPA sobre la gateway, atómico al commit |
| J2 | JPQL (el subconjunto de §2.4), `TypedQuery`, parámetros, paginación, `@NamedQuery`, las consultas nombradas de la gateway, `UPDATE` y `DELETE` masivos, `@Version` | Consultas de JPA |
| J3 | Criteria API sobre el mismo árbol, entity graphs → `include`, colecciones `LAZY` (`GatewayLazyList`) | Lo que pide Spring Data |
| J4 | Spring Data JPA (`JpaRepository` con métodos derivados) y un starter de Spring Boot; los labs de Java y Kotlin con JPA | Una aplicación Spring típica sobre la gateway |
| G1 (gateway, aparte) | Transacciones interactivas (§3) en la gateway en Rust y en λORM | La semántica completa de JPA (leer lo propio antes del commit, bloqueos) |

Cada fase con sus tests unitarios (una gateway falsa, como los del cliente de Java) y un lab en `data-gateway-labs`
(`labs/java/2x-jpa-…`), corrido de punta a punta como los demás.

## 6. Decisiones que hacen falta del usuario

1. ¿Subconjunto de JPA (lo de este plan) o apuntar al TCK de Jakarta Persistence? El TCK entero es un proveedor
   completo (Hibernate tiene cientos de miles de líneas); el plan apunta a lo que usan las aplicaciones y Spring Data.
2. ¿Las transacciones interactivas en la gateway (G1) entran ahora o después de J1–J2? Sin ellas JPA funciona con la
   diferencia de §3.
3. ¿El nombre de los artefactos (`data-gateway-jpa-3.1`, `data-gateway-jpa-3.2`) y si el starter de Spring va en este
   repo.

## 7. J1: lo hecho (2026-12-11)

`packages/client-java/jpa` (0.1.0, sin publicar), rama `feature/client-java-jpa`. **La arquitectura**: un proyecto de
Maven con cuatro módulos.

| Módulo (artefacto) | Capa |
| --- | --- |
| `core` (`data-gateway-jpa-core`) | Dominio (`EntityDescriptor`, `DomainEntity`, `EntityModel`, `PersistenceError`) y aplicación (`SessionFactory`, `Session`, el contexto de persistencia, la unidad de trabajo como un script), con los puertos `Gateway` y `EntityMetadata`. Sin Jakarta Persistence ni el cliente: solo Jackson |
| `adapters` (`data-gateway-jpa-adapters`) | Los adapters de salida: `ClientGateway` (el cliente de Java), `JakartaAnnotations` (las anotaciones, iguales en 3.1 y 3.2), `Bootstrap` (propiedades, `persistence.xml`, conexión), `JakartaErrors` |
| `jakarta31` (`data-gateway-jpa-3.1`) | El adapter de entrada para Jakarta Persistence 3.1 (Jakarta EE 10, Spring Boot 3) |
| `jakarta32` (`data-gateway-jpa-3.2`) | El adapter de entrada para 3.2 (Jakarta EE 11, Spring Boot 4): `runInTransaction`, `PersistenceConfiguration`, las opciones de `find`, el timeout de la transacción (el del script)… |

**Por qué dos versiones, y no por Java**: 3.2 agrega ~40 métodos abstractos a `EntityManager`, `EntityManagerFactory`,
`PersistenceProvider`, `PersistenceUnitUtil` y `EntityTransaction`; una clase compilada contra 3.1 no los tiene
(`AbstractMethodError` en una aplicación de 3.2). Java 21 y 25 no necesitan versiones distintas: el bytecode es de Java
17, y lo que importa de 21/25 está en el código (`ReentrantLock` y no `synchronized`, para los hilos virtuales;
`Automatic-Module-Name` en cada jar y el mensaje de `opens` para JPMS). `jpa/scripts/test-jdks.sh` corre los tests en
21 y 25.

Lo que hace:

- `GatewayPersistenceProvider` (por el ServiceLoader: `Persistence.createEntityManagerFactory("unidad")`, y
  `createContainerEntityManagerFactory` para Spring), `persistence.xml` con `${env.NOMBRE}`, y `GatewayPersistence`
  sin `persistence.xml` (con una url o con un `GatewayClient`).
- El modelo de las anotaciones validado contra `GET /entities` al crear la fábrica: entidades, propiedades, relaciones
  (su tipo y su entidad), la clave primaria, `@GeneratedValue` solo sobre un `autoIncrement`. Los errores, todos juntos.
- `find` (con `include` de las relaciones `EAGER`, anidadas, sin volver a una entidad del camino), `getReference`,
  `persist`, `merge`, `remove`, `refresh`, `detach`, `contains`, `clear`, las cascadas y `orphanRemoval`.
- El contexto de persistencia: mapa de identidad, la fila leída y una instantánea; al commit, los inserts ordenados por
  dependencia, los updates solo de lo que cambió y los deletes en orden inverso, en **un script**. Un id `IDENTITY`
  pasa a las entidades que lo referencian dentro del script (`w1.orderId = r0.id;`).
- `GatewayEntityManager.query(Clase, "consulta de λORM", datos)`: entidades gestionadas de una consulta de λORM.
- 24 tests: 6 del núcleo sobre puertos en memoria, 8 del adapter 3.1 y 10 del 3.2 sobre una gateway HTTP falsa; en
  Java 21 y 25. Y una prueba de punta a punta contra la imagen 9.3.0 con Postgres, con 3.1 y 3.2, en Java 21 y 25 (inserts con
  cascada, ids generados, lectura `EAGER` y `LAZY`, updates, huérfanos, un commit que falla y no deja nada escrito,
  deletes en cascada): pasa entera.

Lo que se aprendió en la prueba real:

- La gateway necesita **`scripts: { enabled: true }`**: el commit es un script. Sin eso, el commit falla con
  `scripts are disabled in this gateway`.
- `orm.execute("X.insert()", fila)` en un script devuelve **la fila escrita con su id**, no el id solo.
- Las asignaciones a una propiedad (`w1.orderId = r0.id;`) funcionan en los scripts de 3xpr.

- `dgw build -l java --jpa` y `-l kotlin --jpa` (lambdaorm-rust `ClientCodeOptions.jpa`, rama
  `feature/client-code-jpa`): las clases con las anotaciones de §2.1; el nombre de un campo en el dominio es su
  `@JsonProperty`. En Kotlin, una clase (no `data`) con las anotaciones en el campo (`@field:`).

Pendiente de lo que sigue: J2 (JPQL, `@Version`), J3 (Criteria, entity graphs, colecciones LAZY), J4 (Spring Data), G1.
