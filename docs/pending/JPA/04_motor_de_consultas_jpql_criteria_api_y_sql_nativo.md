# 4. Motor de Consultas (JPQL, *Criteria API* y SQL Nativo)

## 4.1. Arquitectura Unificada de Procesamiento de Consultas
Un proveedor robusto no duplica el generador de SQL para JPQL y para Criteria API. En su lugar, utiliza una arquitectura en cuatro etapas con una representación intermedia común:

```text
[Cadena JPQL] ──> Lexer/Parser ──┐
                                 ├──> [Árbol Sintáctico Semántico (SQM / AST)] ──> Traductor SQL ──> [Plan SQL + Parámetros]
[Criteria API] ─────────────────┘
```

### Caché de planes de consulta (*Query Plan Cache*)
Analizar texto JPQL y resolver rutas de entidades es costoso. El `EntityManagerFactory` debe mantener una caché LRU (*Least Recently Used*) indexada por `(cadena JPQL, tipo de retorno, configuración de EntityGraph/hints)` que reutilice el AST y la plantilla SQL generada.

---

## 4.2. Analizador de JPQL (*Lexer* y *Parser*)
Puede implementarse mediante ANTLR4 o un parser descendente recursivo escrito a mano. Debe soportar la gramática completa de Jakarta Persistence:

* **Cláusulas principales**: `SELECT`, `FROM`, `WHERE`, `GROUP BY`, `HAVING`, `ORDER BY`, `UPDATE`, `DELETE`.
* **Navegación de rutas (*Path Expressions*)**:
  * Expresiones como `SELECT p.departamento.empresa.nombre FROM Empleado p` deben traducirse automáticamente a los `INNER JOIN` o `LEFT JOIN` correspondientes sin que el usuario los escriba explícitamente.
* **Joins explícitos y Fetch Joins**:
  * `JOIN`, `LEFT [OUTER] JOIN`, `FETCH JOIN` (`JOIN FETCH p.pedidos`), `TREAT(p AS Subclase)` para downcast polimórfico.
  * Con `JOIN FETCH`, el proveedor debe poblar en una sola consulta SQL tanto la entidad raíz como la colección o asociación solicitada, evitando el problema de consultas $N+1$ y marcando la asociación como inicializada en el contexto de persistencia.
* **Expresiones y operadores**:
  * Parámetros posicionales (`?1`) y nombrados (`:nombre`), `IN`, `BETWEEN`, `LIKE ... ESCAPE`, `IS [NOT] NULL`, `IS [NOT] EMPTY`, `MEMBER OF`, subconsultas con `EXISTS`, `ALL`, `ANY`, `SOME`, expresiones `CASE WHEN ... THEN ... ELSE ... END`.
* **Funciones estándar JPQL**:
  * Cadenas: `CONCAT`, `SUBSTRING`, `TRIM`, `LOWER`, `UPPER`, `LENGTH`, `LOCATE`.
  * Numéricas: `ABS`, `SQRT`, `MOD`, `SIZE`, `INDEX`, `CEILING`, `FLOOR`, `EXP`, `LN`, `POWER`, `ROUND`, `SIGN`.
  * Fecha/hora: `CURRENT_DATE`, `CURRENT_TIME`, `CURRENT_TIMESTAMP`, `LOCAL DATE`, `LOCAL TIME`, `LOCAL DATETIME`, `EXTRACT`.
  * Agregación y constructor: `COUNT`, `SUM`, `AVG`, `MIN`, `MAX`, `SELECT NEW com.ejemplo.Dto(p.id, p.nombre)`.

---

## 4.3. Implementación de `CriteriaBuilder` y `CriteriaQuery`
La `Criteria API` es una interfaz fluida de construcción programática de consultas:

* **`CriteriaBuilder`**: Fábrica de expresiones (`equal`, `notEqual`, `gt`, `lt`, `like`, `and`, `or`, `not`, `conjunction`, `disjunction`, `parameter`, `literal`, funciones y agregaciones).
* **`CriteriaQuery<T>`**: Contenedor mutable que acumula raíces (`from`), proyecciones (`select`, `multiselect`, `construct`), predicados (`where`), agrupaciones (`groupBy`, `having`) y ordenaciones (`orderBy`).
* **`CriteriaUpdate<T>` y `CriteriaDelete<T>`**: Operaciones masivas (*bulk updates/deletes*) que se ejecutan directamente en base de datos sin cargar las entidades en memoria. **Importante**: tras ejecutar una operación masiva, el proveedor debe tener en cuenta que el contexto de persistencia en memoria puede quedar desincronizado si contenía entidades afectadas.

---

## 4.4. Traducción a SQL y Hidratación de Resultados
Al convertir el AST semántico a SQL:

1. **Generación de alias únicos**: Asignar alias deterministas (`t0_`, `t1_`, `c0_`) a cada tabla y columna proyectada para evitar colisiones en consultas con múltiples *joins* o auto-referencias.
2. **Deshidratación y lectura del `ResultSet`**:
   * Para proyecciones de entidades, leer primero las columnas de la clave primaria.
   * Consultar si el `EntityKey` ya existe en el contexto de persistencia actual:
     * Si **ya existe**, devolver la instancia gestionada existente en memoria (manteniendo la garantía de identidad y sin sobrescribir cambios locales no volcados).
     * Si **no existe**, instanciar la entidad, poblar sus atributos, registrar su *snapshot* inicial e incorporarla al contexto en estado *Managed*.
   * Cuando hay `JOIN FETCH` sobre colecciones (`@OneToMany`), el `ResultSet` contendrá filas duplicadas de la entidad padre por cada hijo; el hidratador debe deduplicar las instancias raíz en memoria.
3. **Paginación (`setFirstResult` y `setMaxResults`)**:
   * Delegar al dialecto SQL (`LIMIT/OFFSET` o `OFFSET ... FETCH NEXT ... ROWS ONLY`).
   * **Caso especial con `JOIN FETCH` de colecciones**: Paginar en SQL sobre un `JOIN` 1-a-N corta los hijos de una entidad padre y altera el número real de entidades raíz devueltas. El proveedor debe advertirlo o resolverlo mediante subconsulta de IDs / paginación controlada.

---

## 4.5. Consultas Nativas y Procedimientos Almacenados
* **`createNativeQuery(sqlString, resultClass)`**: Ejecuta SQL directo sin traducción JPQL, mapeando las columnas del `ResultSet` a los atributos de `resultClass` por nombre de columna o alias.
* **`@SqlResultSetMapping`**: Permite mapear resultados SQL complejos que devuelven múltiples entidades simultáneas, columnas escalares y constructores DTO (`@EntityResult`, `@FieldResult`, `@ColumnResult`, `@ConstructorResult`).
* **`StoredProcedureQuery`**: Gestión de parámetros `IN`, `OUT`, `INOUT` y `REF_CURSOR` mediante `java.sql.CallableStatement`.
* **Consultas Nombradas (`@NamedQuery`, `@NamedNativeQuery`)**: Deben validarse y precompilarse durante la creación del `EntityManagerFactory` para detectar errores de sintaxis en el arranque.