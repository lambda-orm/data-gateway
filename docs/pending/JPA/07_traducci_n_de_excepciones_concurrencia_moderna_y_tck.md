# 7. Traducción de Excepciones, Concurrencia Moderna y Conformidad (TCK)

## 7.1. Jerarquía y Traducción de Excepciones
La especificación exige que el proveedor capture excepciones internas y de JDBC (`SQLException`) y las traduzca a la jerarquía estándar de `jakarta.persistence.PersistenceException`:

| Excepción Estándar | Cuándo debe lanzarse | ¿Marca la transacción para Rollback? |
| :--- | :--- | :---: |
| **`EntityExistsException`** | Al llamar a `persist()` sobre una entidad ya existente o al violar una clave primaria/única durante la inserción. | Sí |
| **`EntityNotFoundException`** | Al inicializar un proxy (`getReference`) o hacer `refresh()` sobre un registro que no existe en la base de datos. | Sí |
| **`OptimisticLockException`** | Cuando falla la comprobación de `@Version` o la fila fue modificada/borrada concurrentemente. | Sí |
| **`PessimisticLockException`** | Cuando falla la adquisición de un bloqueo pesimista y la base de datos revierte la transacción. | Sí |
| **`LockTimeoutException`** | Cuando expira el tiempo de espera (`jakarta.persistence.lock.timeout`) al intentar obtener un bloqueo pesimista sin revertir la transacción. | No |
| **`QueryTimeoutException`** | Cuando una consulta excede el tiempo configurado en `jakarta.persistence.query.timeout` (`Statement.setQueryTimeout`). | No |
| **`NoResultException`** | Cuando `Query.getSingleResult()` no encuentra ningún registro. | No |
| **`NonUniqueResultException`** | Cuando `Query.getSingleResult()` devuelve más de un registro. | No |
| **`TransactionRequiredException`** | Al intentar ejecutar `flush()`, `lock()`, `persist()`, `merge()`, `remove()` o consultas `UPDATE/DELETE` fuera de una transacción activa. | N/A |
| **`RollbackException`** | Cuando `EntityTransaction.commit()` falla (incluyendo fallos de validación o bloqueos optimistas). | Sí |

### Clasificación de `SQLException` por SQLState y Código de Error
Dado que cada motor JDBC reporta códigos de error propietarios (`errorCode`) distintos, el `SqlDialect` debe traducirlos inspeccionando primero los códigos estándar **SQLState** (ej. prefijo `23` para violaciones de integridad referencial/unicidad, `40` para *serialization failure* / *deadlocks*, `57` o códigos específicos para *query cancelled / timeout*) y complementándolos con mapas de códigos específicos por motor.

---

## 7.2. Compatibilidad con Hilos Virtuales y Java 25+
Al desarrollar un nuevo proveedor en Java 25, es fundamental diseñarlo sin los cuellos de botella históricos de los ORM antiguos:

1. **Evitar *Pinning* en Hilos Virtuales (`Virtual Threads`)**:
   * Aunque Java 24/25 mejora la sincronización de monitores en hilos virtuales, sigue siendo una buena práctica reemplazar bloques `synchronized` que envuelven operaciones de red o JDBC por `java.util.concurrent.locks.ReentrantLock` en estructuras compartidas (caché L2, pools de metadatos, generadores de secuencias).
2. **Uso de `ScopedValue` / Contextos ligeros**:
   * Evitar abusar de `ThreadLocal` pesados para contextos de sesión o rastreo de transacciones cuando haya miles o millones de hilos virtuales efímeros; preferir pasar el contexto explícitamente o usar `ScopedValue` cuando el alcance esté bien delimitado.
3. **Reflexión moderna y generación de *bytecode***:
   * Usar `java.lang.invoke.MethodHandles.Lookup` y `VarHandle` para acceder a campos y métodos de entidades en lugar de `java.lang.reflect.Field.setAccessible(true)` repetitivo, logrando un rendimiento cercano al acceso nativo y mejor compatibilidad con el sistema de módulos JPMS.
   * Si se genera *bytecode* en tiempo de ejecución, evaluar la API estándar de clases (`java.lang.classfile` introducida en Java 24) o librerías actualizadas compatibles con Java 25+.

---

## 7.3. Estrategia de Pruebas y Certificación con el TCK
Para garantizar que el proveedor es un reemplazo real y compatible de Hibernate o EclipseLink:

1. **Batería de pruebas unitarias e integración multi-base de datos**:
   * Ejecutar pruebas automatizadas contra múltiples motores reales usando contenedores (PostgreSQL, MySQL, MariaDB, Oracle, SQL Server) para validar cada `SqlDialect`.
2. **Pruebas de integración con Frameworks**:
   * Validar el proveedor como *persistence provider* en **Spring Boot / Spring Data JPA** (configurando `LocalContainerEntityManagerFactoryBean` con tu `PersistenceProvider` y un `JpaVendorAdapter` propio) y en un servidor compatible con Jakarta EE (como WildFly, Open Liberty o Payara).
3. **Ejecución del Jakarta Persistence TCK (*Technology Compatibility Kit*)**:
   * Descargar el TCK oficial de Jakarta Persistence correspondiente a la versión objetivo (3.1, 3.2 o 4.0).
   * Configurar el entorno de ejecución del TCK apuntando a tu JAR del proveedor y a su clase `PersistenceProvider`.
   * El TCK ejecuta miles de pruebas estandarizadas que verifican cada esquina de la especificación (semántica de `merge`, cascadas, consultas JPQL complejas, criterios, bloqueos, conversiones y manejo de excepciones). Superar el 100% de las pruebas obligatorias del TCK es el criterio definitivo de conformidad.