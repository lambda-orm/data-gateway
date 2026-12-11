# 3. Contexto de Persistencia y Ciclo de Vida (`EntityManager`, *Dirty Checking* y *Lazy Loading*)

## 3.1. Arquitectura del Contexto de Persistencia (Caché de Primer Nivel)
Cada `EntityManager` encapsula un **Contexto de Persistencia** (*Persistence Context*), que actúa como un mapa de identidad (*Identity Map*) y unidad de trabajo (*Unit of Work*):

* **Garantía de identidad**: Dentro de un mismo contexto de persistencia, dos consultas o llamadas a `find()` que recuperen la misma fila de base de datos (misma entidad raíz y mismo ID) **deben devolver exactamente la misma referencia de instancia Java (`e1 == e2`)**.
* **Clave interna de caché (`EntityKey`)**: Compuesta por `(EntityType raíz, Object id)`. Usar la entidad raíz de la jerarquía de herencia evita duplicados cuando se consulta primero por la superclase y luego por la subclase.
* **No *thread-safe***: A diferencia del `EntityManagerFactory`, el `EntityManager` está diseñado para un único hilo/petición.

---

## 3.2. Máquina de Estados de las Entidades
El proveedor debe gestionar las transiciones exactas entre los cuatro estados de una entidad:

| Estado | Descripción | Transiciones de entrada |
| :--- | :--- | :--- |
| **New (Transient)** | Instancia Java recién creada, sin identidad persistente ni registro en el contexto. | `new Entidad()` |
| **Managed** | Asociada al contexto activo; sus cambios se sincronizarán con la BD en el *flush*. | `persist()`, `find()`, `getReference()`, `merge()`, resultado de `Query` |
| **Detached** | Tiene identificador persistente pero ya no está asociada a ningún contexto abierto. | `detach()`, `clear()`, `close()`, serialización |
| **Removed** | Marcada para eliminación; seguirá en el contexto hasta que se ejecute el `DELETE` en el *flush*. | `remove()` |

### Semántica crítica de operaciones
* **`persist(entity)`**:
  * Si es *New*: pasa a *Managed*. Si el ID es `IDENTITY`, debe ejecutarse el `INSERT` inmediatamente para obtener la clave generada; si es `SEQUENCE` o asignado, puede diferirse hasta el `flush()`.
  * Si ya es *Managed*: operación nula (*no-op*), pero debe propagar `CascadeType.PERSIST` a sus relaciones.
  * Si es *Detached*: lanzar `EntityExistsException` (o en el *flush*).
  * Si es *Removed*: vuelve a estado *Managed* (cancela el borrado pendiente).
* **`merge(entity)`**:
  * Si es *Detached*: busca la instancia en el contexto actual (o la carga desde BD mediante `SELECT`), copia el estado de la instancia separada sobre la instancia gestionada y **devuelve la instancia gestionada** (la instancia original sigue *Detached*).
  * Si es *New*: crea una nueva instancia gestionada, copia sus atributos, programa su inserción y la devuelve.
  * Si es *Removed*: lanza `IllegalArgumentException`.
* **`remove(entity)`**:
  * Si es *Managed*: pasa a *Removed* y programa un `DELETE` para el `flush()`. Propaga `CascadeType.REMOVE`.
  * Si es *Detached*: lanza `IllegalArgumentException`.
* **`refresh(entity)`**:
  * Sobrescribe el estado en memoria de una entidad *Managed* con los valores actuales de la base de datos, descartando cambios no volcados. Si la fila ya no existe en BD, lanza `EntityNotFoundException`.
* **Eliminación de huérfanos (`orphanRemoval = true`)**:
  * En relaciones `@OneToOne` o `@OneToMany`, si se desvincula una entidad hija (poniendo a `null` la referencia o eliminándola de la colección padre), el proveedor debe tratarla automáticamente como si se hubiera invocado `remove()` sobre ella.

---

## 3.3. Detección de Cambios (*Dirty Checking*)
Antes de ejecutar un `flush()`, el proveedor debe determinar qué entidades *Managed* han sido modificadas y qué columnas concretas cambiaron. Existen dos estrategias principales:

1. **Basada en *Snapshots* (Estado inicial al cargar/persistir)**:
   * Cuando una entidad entra en estado *Managed*, se guarda una copia profunda de los valores de sus atributos persistentes en una estructura auxiliar (`Object[] loadedState`).
   * Durante el `flush()`, se compara el estado actual de cada atributo con su `loadedState` usando el comparador de igualdad de cada tipo (cuidando tipos mutables como `Date`, arrays o colecciones).
   * *Ventaja*: No requiere modificar el bytecode de las clases del usuario.
   * *Desventaja*: Mayor consumo de memoria y tiempo $O(N)$ recorriendo todas las entidades gestionadas en cada *flush*.
2. **Basada en *Bytecode Enhancement* (Instrumentación de clases)**:
   * Mediante ByteBuddy o ASM (en compilación o mediante `ClassTransformer`), se inyecta una interfaz interna (ej. `SelfDirtinessTracker`) y se intercepta cada escritura de campo (`PUTFIELD`) marcando un *bitset* de campos sucios.
   * *Ventaja*: Detección en tiempo $O(1)$ sin duplicar estado en memoria.

---

## 3.4. Carga Perezosa (*Lazy Loading*)
Para relaciones con `FetchType.LAZY` y llamadas a `EntityManager.getReference(Class, id)`:

* **Proxies de Entidad (`@ManyToOne`, `@OneToOne`, `getReference`)**:
  * Generar dinámicamente una subclase de la entidad que almacene únicamente el `EntityKey` y una referencia al `EntityManager`.
  * Al invocar cualquier método distinto de `getId()` (si el acceso es por propiedad), el proxy intercepta la llamada, verifica que el `EntityManager` siga abierto (si está cerrado, lanza `LazyInitializationException`), carga el estado real desde la BD y delega la llamada al objeto real.
* **Wrappers de Colecciones (`@OneToMany`, `@ManyToMany`, `@ElementCollection`)**:
  * Sustituir `List`, `Set` y `Map` por implementaciones propias (`PersistentList`, `PersistentSet`, `PersistentMap`).
  * Estas colecciones interceptan operaciones de lectura (`size()`, `iterator()`, `get()`, `contains()`) para disparar la carga SQL bajo demanda, y registran modificaciones (`add()`, `remove()`, `clear()`) para el *dirty checking* de relaciones.

---

## 3.5. Algoritmo de Sincronización (`flush()`)
El orden de ejecución de las sentencias SQL durante un `flush()` es crítico para no violar restricciones de clave foránea o unicidad en la base de datos:

1. Ejecutar cascadas pendientes (`PERSIST`, `MERGE`, `REMOVE`) y detectar nuevos huérfanos.
2. Ejecutar callbacks `@PrePersist`, `@PreUpdate`, `@PreRemove` y validaciones de Bean Validation.
3. Ordenar y ejecutar las operaciones SQL en el siguiente orden estricto:
   1. **Inserciones (`INSERT`)** de nuevas entidades (ordenadas topológicamente para insertar padres antes que hijos).
   2. **Actualizaciones (`UPDATE`)** de entidades modificadas.
   3. **Eliminaciones de tablas de unión (`DELETE` en `@JoinTable`)** y desvinculaciones de colecciones.
   4. **Inserciones en tablas de unión (`INSERT` en `@JoinTable`)**.
   5. **Eliminaciones de entidades (`DELETE`)** (ordenadas para borrar hijos antes que padres).
4. Actualizar los *snapshots* internos y disparar callbacks `@PostPersist`, `@PostUpdate` y `@PostRemove`.