# 5. Capa de Ejecución SQL, Dialectos y Generación de Esquema (DDL)

## 5.1. Diseño del Sistema de Dialectos SQL
Aunque JDBC estandariza la conexión, cada motor relacional posee sintaxis, tipos de datos y límites distintos. El proveedor debe definir una jerarquía `SqlDialect` (con implementaciones base para ANSI SQL y especializaciones para PostgreSQL, MySQL/MariaDB, Oracle, SQL Server, H2, SQLite):

### Responsabilidades de `SqlDialect`
1. **Mapeo de tipos Java/JDBC a tipos DDL**:
   * Ejemplo: `String` -> `VARCHAR(255)` (o `NVARCHAR`), `Boolean` -> `BOOLEAN` (PostgreSQL) vs `TINYINT(1)` (MySQL) vs `NUMBER(1,0)` (Oracle), `Instant`/`OffsetDateTime` -> `TIMESTAMP WITH TIME ZONE` vs `DATETIME(6)`.
2. **Escapado de identificadores**:
   * Comillas dobles (`"tabla"`) en ANSI/PostgreSQL/Oracle, acentos graves (`` `tabla` ``) en MySQL, corchetes (`[tabla]`) en SQL Server.
3. **Paginación y límites**:
   * Estándar SQL:2008 (`OFFSET ? ROWS FETCH NEXT ? ROWS ONLY`), `LIMIT ? OFFSET ?` (PostgreSQL/MySQL), o subconsultas con `ROWNUM` en versiones antiguas de Oracle.
4. **Cláusulas de bloqueo pesimista**:
   * `FOR UPDATE`, `FOR SHARE` / `FOR NO KEY UPDATE`, `NOWAIT`, `SKIP LOCKED`.
5. **Traducción de funciones JPQL a SQL nativo**:
   * Por ejemplo, concatenación de cadenas (`||` vs `CONCAT(...)`), extracción de partes de fechas (`EXTRACT(...)` vs `DATEPART(...)`), y funciones matemáticas.
6. **Gestión de secuencias y claves autogeneradas**:
   * Sintaxis para obtener el siguiente valor de una secuencia (`SELECT nextval('seq')` vs `SELECT seq.NEXTVAL FROM DUAL`).

---

## 5.2. Estrategias de Generación de Identificadores (`@GeneratedValue`)
El proveedor debe implementar generadores seguros frente a concurrencia:

1. **`GenerationType.IDENTITY`**:
   * Usa columnas autoincrementales (`SERIAL`, `GENERATED ALWAYS AS IDENTITY`, `AUTO_INCREMENT`).
   * Ejecuta `PreparedStatement` con `Statement.RETURN_GENERATED_KEYS` y lee `getGeneratedKeys()`.
   * *Implicación*: Impide el *batching* de `INSERT` y obliga a ejecutar la inserción en el momento de `persist()` para conocer el ID antes del `flush()`.
2. **`GenerationType.SEQUENCE`**:
   * Utiliza objetos `SEQUENCE` de la base de datos (`@SequenceGenerator`).
   * **Optimización obligatoria (`allocationSize`)**: Si `allocationSize = 50` (valor por defecto en JPA), el proveedor pide un valor a la secuencia una sola vez y asigna 50 IDs consecutivos en memoria (usando un bloque sincronizado o `AtomicLong`), reduciendo 50 veces las consultas a la secuencia.
3. **`GenerationType.TABLE`**:
   * Simula secuencias mediante una tabla auxiliar (`@TableGenerator`) usando una transacción independiente o bloqueo pesimista (`SELECT ... FOR UPDATE` + `UPDATE`) para evitar interbloqueos (*deadlocks*) con la transacción principal.
4. **`GenerationType.UUID`**:
   * Generación en memoria de UUID v4 (o v7) antes del `INSERT`, compatible con columnas `UUID` nativas, `VARCHAR(36)` o `BINARY(16)`.
5. **`GenerationType.AUTO`**:
   * Selecciona `UUID` si el atributo es `java.util.UUID`, `SEQUENCE` si el dialecto soporta secuencias, o `IDENTITY`/`TABLE` en caso contrario.

---

## 5.3. Ejecución JDBC y Procesamiento por Lotes (*JDBC Batching*)
* **Gestión de conexiones**: Solicitar conexiones al `DataSource` al iniciar la transacción o al necesitar ejecutar la primera consulta, y devolverlas al pool al cerrar el `EntityManager` o finalizar la transacción.
* **Batching de sentencias**:
  * Agrupar sentencias `INSERT`, `UPDATE` y `DELETE` homogéneas consecutivas usando `PreparedStatement.addBatch()` y `executeBatch()`.
  * Verificar el array de conteo de filas afectadas devuelto por `executeBatch()`: si una fila devuelve `0` en una entidad con `@Version`, lanzar `OptimisticLockException`.
* **Registro y diagnóstico SQL**:
  * Implementar un interceptor configurable para registrar sentencias SQL formateadas, tiempos de ejecución y parámetros vinculados (con opción de enmascarar datos sensibles).

---

## 5.4. Motor de Generación de Esquema (DDL)
Para cumplir con las propiedades `jakarta.persistence.schema-generation.*`:

1. **Orden de creación (`create`)**:
   1. Crear secuencias y tablas auxiliares de `@TableGenerator`.
   2. Crear tablas de entidades y tablas de colección (`@ElementCollection`).
   3. Crear tablas de unión (`@JoinTable`).
   4. Añadir claves primarias (`PRIMARY KEY`) y restricciones de unicidad (`UNIQUE`).
   5. Añadir índices explícitos (`@Index`).
   6. Añadir claves foráneas (`FOREIGN KEY`) al final para evitar problemas de dependencias circulares entre tablas.
2. **Orden de borrado (`drop`)**:
   * Eliminar primero claves foráneas o ejecutar `DROP TABLE ... CASCADE` (si el dialecto lo soporta) en orden inverso al de creación.
3. **Destinos de salida**:
   * Ejecución directa contra la base de datos (`database.action`), escritura en archivos `.sql` (`scripts.action` con `create-target` y `drop-target`), y ejecución de scripts iniciales de carga de datos (`jakarta.persistence.sql-load-script-source`).