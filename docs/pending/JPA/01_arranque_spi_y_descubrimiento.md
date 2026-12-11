# 1. Arranque, SPI y Descubrimiento (`PersistenceProvider` y `EntityManagerFactory`)

## 1.1. Mecanismo de Descubrimiento (`ServiceLoader` y JPMS)
La clase `jakarta.persistence.Persistence` actúa como punto de entrada estándar para las aplicaciones Java SE. Para que localice un nuevo proveedor sin acoplamiento directo en el código cliente:

1. **Classpath tradicional (`META-INF/services`)**:
   Crear el archivo `META-INF/services/jakarta.persistence.spi.PersistenceProvider` cuyo contenido sea el nombre completamente cualificado de la implementación:
   ```text
   com.miprovider.jpa.spi.CustomPersistenceProvider
   ```
2. **Sistema de Módulos de Java (`module-info.java`)**:
   Si el proveedor se distribuye como módulo Java (recomendado en Java 25+), declarar:
   ```java
   module com.miprovider.jpa {
       requires transitive jakarta.persistence;
       requires java.sql;
       requires java.naming;

       provides jakarta.persistence.spi.PersistenceProvider
           with com.miprovider.jpa.spi.CustomPersistenceProvider;
   }
   ```
3. **Filtro por nombre de proveedor**:
   Cuando existen múltiples proveedores en el classpath (por ejemplo, Hibernate y el tuyo), `Persistence.createEntityManagerFactory("miUnidad")` invoca a todos los proveedores descubiertos. Cada proveedor **debe comprobar** el elemento `<provider>` en `persistence.xml` o la propiedad `jakarta.persistence.provider`. Si no coincide con su propia clase y no está vacío, debe devolver `null` inmediatamente sin lanzar excepciones.

---

## 1.2. Implementación de `PersistenceProvider`
La interfaz `jakarta.persistence.spi.PersistenceProvider` exige implementar cinco responsabilidades clave:

### A. Arranque en entorno Java SE (`createEntityManagerFactory`)
```java
@Override
public EntityManagerFactory createEntityManagerFactory(String emName, Map properties)
```
* **Localización de recursos**: Buscar todos los recursos `META-INF/persistence.xml` en el `ClassLoader` actual (o el indicado en `jakarta.persistence.classloader`).
* **Parseo y validación XML**: Validar contra el esquema XSD oficial de Jakarta Persistence y localizar la etiqueta `<persistence-unit name="...">` que coincida con `emName`. Si `emName` es `null` o vacío y solo existe una unidad de persistencia, seleccionarla; si hay varias, devolver `null` o fallar según la especificación.
* **Fusión de propiedades**: Las propiedades pasadas en el `Map` tienen precedencia sobre las definidas en `<properties>` de `persistence.xml`.
* **Configuración programática (Jakarta Persistence 3.2+)**: Implementar también la sobrecarga que recibe `PersistenceConfiguration`, permitiendo configurar entidades, conexión JDBC y propiedades sin necesidad de `persistence.xml`.

### B. Arranque en Contenedor (`createContainerEntityManagerFactory`)
```java
@Override
public EntityManagerFactory createContainerEntityManagerFactory(PersistenceUnitInfo info, Map properties)
```
En servidores Jakarta EE o frameworks como Spring:
* **No se lee `persistence.xml` manualmente**: El contenedor ya lo ha parseado y entrega un objeto `PersistenceUnitInfo`.
* **Fuentes de datos**: Usar `info.getJtaDataSource()` cuando `info.getTransactionType() == PersistenceUnitTransactionType.JTA`, o `info.getNonJtaDataSource()` para `RESOURCE_LOCAL`.
* **Transformación de clases (`ClassTransformer`)**: Si el proveedor realiza *bytecode enhancement* en tiempo de carga para *lazy loading* o *dirty checking*, debe registrar su `ClassTransformer` llamando a `info.addTransformer(transformer)` antes de cargar las clases de entidades.
* **ClassLoaders**: Usar `info.getNewTempClassLoader()` para inspeccionar anotaciones sin inicializar estáticamente las clases reales antes de aplicar transformaciones de bytecode, y usar `info.getClassLoader()` en tiempo de ejecución.

### C. Generación de Esquema (`generateSchema`)
* `generateSchema(PersistenceUnitInfo info, Map map)` y `generateSchema(String persistenceUnitName, Map map)` permiten ejecutar operaciones DDL sin necesidad de construir ni mantener activo un `EntityManagerFactory` completo.
* Debe procesar las propiedades estándar `jakarta.persistence.schema-generation.database.action` y `jakarta.persistence.schema-generation.scripts.action` (`none`, `create`, `drop-and-create`, `drop`).

### D. Utilidad de Inspección (`getProviderUtil`)
Devuelve una instancia sin estado (*stateless*) de `jakarta.persistence.spi.ProviderUtil`:
* `LoadState isLoadedWithoutReference(Object entity, String attributeName)`: Devuelve `LOADED`, `NOT_LOADED` o `UNKNOWN` inspeccionando el estado interno del proxy o del bytecode mejorado sin disparar consultas SQL.
* `LoadState isLoadedWithReference(Object entity, String attributeName)`: Comprueba el estado de un atributo que podría ser en sí mismo un proxy sin inicializar.
* `LoadState isLoaded(Object entity)`: Verifica si la referencia a la entidad en sí está inicializada.

---

## 1.3. Ciclo de Vida de `EntityManagerFactory`
Una vez creada la fábrica, debe cumplir los siguientes requisitos arquitectónicos:

1. **Seguridad entre hilos (*Thread-Safety*)**: `EntityManagerFactory` es compartido por toda la aplicación. Todos sus cachés internos (metadatos, planes de consulta compilados, caché de segundo nivel) deben ser seguros frente a acceso concurrente.
2. **Propiedades estándar obligatorias a soportar**:
   * Conexión JDBC: `jakarta.persistence.jdbc.driver`, `jakarta.persistence.jdbc.url`, `jakarta.persistence.jdbc.user`, `jakarta.persistence.jdbc.password`.
   * Bloqueos y timeouts: `jakarta.persistence.lock.timeout`, `jakarta.persistence.query.timeout`.
   * Caché compartida: `jakarta.persistence.sharedCache.mode` (`ALL`, `NONE`, `ENABLE_SELECTIVE`, `DISABLE_SELECTIVE`, `UNSPECIFIED`).
   * Validación: `jakarta.persistence.validation.mode` (`AUTO`, `CALLBACK`, `NONE`) y `jakarta.persistence.validation.factory`.
3. **Cierre controlado (`close()` e `isOpen()`)**:
   * Al invocar `close()`, marcar el estado como cerrado de forma atómica.
   * Cualquier llamada posterior a `createEntityManager()`, `getMetamodel()`, `getCriteriaBuilder()` o `getCache()` debe lanzar `IllegalStateException`.
   * Liberar el pool de conexiones (si lo creó el proveedor), limpiar la caché L2 y notificar al contenedor si aplica.