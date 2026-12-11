# 6. Transacciones, Concurrencia, Caché L2 y Eventos

## 6.1. Gestión de Transacciones (`RESOURCE_LOCAL` y `JTA`)

### A. Transacciones Locales (`EntityTransaction`)
Cuando `PersistenceUnitTransactionType.RESOURCE_LOCAL` está activo:
* El usuario controla la transacción mediante `em.getTransaction().begin()`, `commit()` y `rollback()`.
* **`begin()`**: Obtiene una conexión JDBC, desactiva el autocommit (`connection.setAutoCommit(false)`) y marca la transacción como activa.
* **`commit()`**:
  1. Si `setRollbackOnly()` fue marcado, ejecuta `rollback()` y lanza `RollbackException`.
  2. Ejecuta `em.flush()` (a menos que `FlushModeType.COMMIT` esté desactivado).
  3. Ejecuta `connection.commit()`, restaura `autoCommit` y libera la conexión al pool.
* **`rollback()`**: Ejecuta `connection.rollback()`, limpia el estado transaccional pendiente y **desvincula (`detach`)** las entidades del contexto de persistencia, ya que su estado en memoria ya no refleja la base de datos.

### B. Integración con JTA (Contenedores Enterprise)
Cuando `PersistenceUnitTransactionType.JTA` está activo:
* Llamar a `em.getTransaction()` **debe lanzar `IllegalStateException`**.
* El proveedor localiza el `TransactionManager` / `TransactionSynchronizationRegistry` via JNDI (`java:comp/TransactionSynchronizationRegistry`).
* Registra un `jakarta.transaction.Synchronization` en la transacción JTA activa:
  * En `beforeCompletion()`: ejecuta el `flush()` automático del contexto de persistencia.
  * En `afterCompletion(int status)`: si `status == Status.STATUS_COMMITTED`, confirma las actualizaciones de la caché L2; si hubo rollback, invalida las entradas afectadas y limpia el contexto.

### C. Modos de *Flush* (`FlushModeType`)
* **`FlushModeType.AUTO` (por defecto)**: Antes de ejecutar cualquier consulta JPQL o Criteria, el proveedor debe comprobar si existen cambios pendientes en el contexto que puedan afectar al resultado de dicha consulta y, en tal caso, ejecutar un `flush()` previo.
* **`FlushModeType.COMMIT`**: Solo sincroniza cambios al hacer `commit()` de la transacción o al invocar explícitamente `em.flush()`.

---

## 6.2. Control de Concurrencia y Bloqueos (`LockModeType`)

### Bloqueo Optimista (`@Version`)
* Soporta atributos anotados con `@Version` de tipo `int`, `Integer`, `long`, `Long`, `short`, `Short` o `Timestamp`/`Instant`.
* En cada `UPDATE` o `DELETE` de una entidad versionada, el proveedor añade la condición del valor anterior en el `WHERE` e incrementa la versión en el `SET`:
  ```sql
  UPDATE cuenta SET saldo = ?, version = ? WHERE id = ? AND version = ?
  ```
* Si el número de filas actualizadas es `0`, otro proceso modificó o eliminó el registro concurrentemente: lanzar `OptimisticLockException` y marcar la transacción como *rollback-only*.
* **`LockModeType.OPTIMISTIC_FORCE_INCREMENT`**: Incrementa la columna de versión en el `flush()` incluso si ningún otro atributo de la entidad fue modificado.

### Bloqueo Pesimista
* **`LockModeType.PESSIMISTIC_READ`**: Genera bloqueo compartido en base de datos (`FOR SHARE` o equivalente del dialecto).
* **`LockModeType.PESSIMISTIC_WRITE`**: Genera bloqueo exclusivo (`FOR UPDATE`).
* **`LockModeType.PESSIMISTIC_FORCE_INCREMENT`**: Ejecuta `FOR UPDATE` e incrementa además el campo `@Version`.
* **Timeouts**: Respetar la propiedad `jakarta.persistence.lock.timeout`:
  * `0`: añadir `NOWAIT` en el SQL y traducir el fallo inmediato a `LockTimeoutException`.
  * `> 0`: configurar el tiempo de espera del dialecto/statement y lanzar `LockTimeoutException` (si no revierte la transacción) o `PessimisticLockException` (si fuerza el rollback).

---

## 6.3. Caché de Segundo Nivel (`jakarta.persistence.Cache`)
A diferencia de la caché L1 (ligada a un `EntityManager`), la caché L2 es compartida por todo el `EntityManagerFactory`:

* **Qué almacenar**: Almacenar datos deshidratados (*arrays* de valores primitivos/básicos), **nunca instancias de entidades directamente**, para evitar problemas de concurrencia entre hilos y fugas de contextos de persistencia.
* **Políticas de `SharedCacheMode`**:
  * `NONE`: Deshabilitada.
  * `ALL`: Cachea todas las entidades.
  * `ENABLE_SELECTIVE`: Cachea solo las entidades anotadas con `@Cacheable(true)`.
  * `DISABLE_SELECTIVE`: Cachea todas excepto las anotadas con `@Cacheable(false)`.
* **Control por operación (`CacheRetrieveMode` y `CacheStoreMode`)**:
  * `USE`, `BYPASS`, `REFRESH` configurables mediante `hints` en `find()` y `Query`.
* **Consistencia transaccional**: Las modificaciones o eliminaciones realizadas en una transacción **no deben ser visibles** en la caché L2 para otras transacciones hasta que la transacción realice `commit` exitosamente.

---

## 6.4. Eventos del Ciclo de Vida y Bean Validation
El proveedor debe mantener un despachador de eventos (*Event Listener Registry*) que invoque métodos en orden estricto:

1. **Orden de ejecución**:
   1. Listeners por defecto definidos en `orm.xml` (`<default-entity-listeners>`).
   2. Clases definidas en `@EntityListeners` (en orden de superclase a subclase, salvo que se use `@ExcludeSuperclassListeners` o `@ExcludeDefaultListeners`).
   3. Métodos callback definidos dentro de la propia jerarquía de la entidad (de superclase a subclase).
2. **Eventos soportados**:
   * `@PrePersist` / `@PostPersist`
   * `@PreUpdate` / `@PostUpdate`
   * `@PreRemove` / `@PostRemove`
   * `@PostLoad`
3. **Integración con Jakarta Bean Validation**:
   * Si `ValidationMode` es `AUTO` (y existe un proveedor de Bean Validation en el classpath) o `CALLBACK`:
   * Obtener el `Validator` desde `ValidatorFactory` y ejecutar `validator.validate(entity, groups)` en los eventos `PrePersist`, `PreUpdate` y `PreRemove` según las propiedades `jakarta.persistence.validation.group.pre-persist`, `pre-update` y `pre-remove`.
   * Si hay violaciones, lanzar `jakarta.validation.ConstraintViolationException`.