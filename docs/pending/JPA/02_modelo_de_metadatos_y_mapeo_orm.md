# 2. Modelo de Metadatos y Mapeo ORM (`Metamodel` y *Binding*)

## 2.1. Fase de Descubrimiento y Fusión de Metadatos
El motor de metadatos transforma clases Java y archivos XML en un modelo interno inmutable que describe cómo cada objeto se traduce a estructuras relacionales.

### Fuentes de metadatos y orden de precedencia
1. **Descriptores XML (`META-INF/orm.xml` y archivos en `<mapping-file>`)**:
   * Deben leerse primero.
   * Si `<persistence-unit-metadata><xml-mapping-metadata-complete/></persistence-unit-metadata>` está presente, **se ignoran todas las anotaciones JPA** en las clases.
   * En caso contrario, el XML actúa como sobrescritura (*override*) puntual sobre las anotaciones Java.
2. **Clases anotadas**:
   * Clases listadas explícitamente en `<class>` dentro de `persistence.xml` o `PersistenceUnitInfo.getManagedClassNames()`.
   * Escaneo automático del classpath raíz (`PersistenceUnitInfo.getPersistenceUnitRootUrl()`) si `<exclude-unlisted-classes>` es `false`.
   * Procesamiento de superclases (`@MappedSuperclass` o jerarquías de entidades) aunque no estén listadas directamente si son heredadas por una entidad gestionada.

---

## 2.2. Construcción del Modelo Interno (*Metadata Binding*)
Para cada clase gestionada se debe construir un descriptor completo que resuelva:

### A. Identidad y Claves Primarias
* **Clave simple (`@Id`)**: Tipo básico, soporte para `@GeneratedValue` (`TABLE`, `SEQUENCE`, `IDENTITY`, `UUID`, `AUTO`).
* **Clave compuesta con clase externa (`@IdClass`)**: Múltiples campos marcados con `@Id` en la entidad que coinciden en nombre y tipo con una clase serializable que implementa `equals` y `hashCode`.
* **Clave compuesta embebida (`@EmbeddedId`)**: Un único atributo de tipo `@Embeddable` con soporte para `@MapsId` (claves derivadas de relaciones `@ManyToOne` o `@OneToOne`).

### B. Estrategia de Acceso (*AccessType*)
* **Acceso por campo (`AccessType.FIELD`)**: Se determina cuando `@Id` o `@EmbeddedId` está sobre un atributo. El proveedor lee y escribe directamente mediante reflexión (`Field` / `VarHandle`) o *bytecode*, ignorando *getters/setters*.
* **Acceso por propiedad (`AccessType.PROPERTY`)**: Se determina cuando `@Id` está sobre el método *getter*. El proveedor debe invocar *getters* y *setters* para leer y poblar el estado.
* Soporte para sobrescritura por atributo mediante `@Access(AccessType.FIELD / PROPERTY)`.

### C. Mapeo de Atributos Básicos y Conversores
* Tipos primitivos y wrappers, `String`, `BigDecimal`, `BigInteger`, `byte[]`, `java.time.*` (`LocalDate`, `LocalDateTime`, `Instant`, `OffsetDateTime`, `ZonedDateTime`), `java.util.Date`/`Calendar` (con `@Temporal`), `Enum` (con `@Enumerated(ORDINAL | STRING)`), `@Lob`.
* **Conversores (`AttributeConverter<X, Y>`)**:
  * Registrar clases anotadas con `@Converter(autoApply = true)` para aplicarlas automáticamente a todos los atributos del tipo `X`.
  * Aplicar `@Convert(converter = ..., disableConversion = ...)` a nivel de atributo o ruta embebida.

### D. Relaciones y Asociaciones
El proveedor debe distinguir claramente entre el **lado propietario (*owning side*)** y el **lado inverso (`mappedBy`)**:
* **`@ManyToOne` y `@OneToOne`**: Gestión de columnas de clave foránea (`@JoinColumn`, `@JoinColumns`), nulabilidad (`optional`), e integridad referencial.
* **`@OneToMany` y `@ManyToMany`**:
  * Soporte para colecciones estándar: `List`, `Set`, `Collection`, `Map` (con `@MapKey`, `@MapKeyColumn`, `@MapKeyJoinColumn`).
  * Ordenación en memoria y SQL: `@OrderBy` y `@OrderColumn` (mantenimiento automático del índice numérico en listas persistentes).
  * Tablas de unión (`@JoinTable`) para relaciones muchos-a-muchos o uno-a-muchos unidireccionales.

### E. Jerarquías de Herencia (`@Inheritance`)
1. **`SINGLE_TABLE`** (por defecto): Todas las subclases comparten una única tabla con una columna discriminadora (`@DiscriminatorColumn` y `@DiscriminatorValue`). Las columnas exclusivas de subclases deben ser *nullable* en la base de datos.
2. **`JOINED`**: Tabla base con los atributos comunes y tablas secundarias por cada subclase unidas mediante clave primaria/foránea (`@PrimaryKeyJoinColumn`). Requiere `INNER JOIN` o `LEFT OUTER JOIN` en consultas polimórficas.
3. **`TABLE_PER_CLASS`**: Cada clase concreta tiene su propia tabla completa. Las consultas polimórficas sobre la superclase requieren sentencias `UNION ALL`.

---

## 2.3. Exposición de la API `jakarta.persistence.metamodel.Metamodel`
La especificación exige que el proveedor exponga un modelo reflexivo fuertemente tipado, usado tanto por el usuario como por la `Criteria API` y los generadores de metamodelo estático (`Entity_`):

* **`EntityType<X>`**: Representa una entidad; expone su nombre JPQL (`getName()`), tipo de identificador (`getIdType()`), atributos de versión y superclase gestionada.
* **`EmbeddableType<X>`**: Representa clases anotadas con `@Embeddable`.
* **`MappedSuperclassType<X>`**: Representa superclases mapeadas no instanciables como entidades independientes.
* **Jerarquía de Atributos**:
  * `SingularAttribute<X, T>` (básicos, embebidos y relaciones a uno).
  * `CollectionAttribute<X, E>`, `SetAttribute<X, E>`, `ListAttribute<X, E>`, `MapAttribute<X, K, V>`.
  * Cada atributo debe informar su `PersistentAttributeType` (`BASIC`, `EMBEDDED`, `MANY_TO_ONE`, `ONE_TO_ONE`, `ONE_TO_MANY`, `MANY_TO_MANY`, `ELEMENT_COLLECTION`), si es opcional y si es una asociación.

## 2.4. Validaciones en Tiempo de Arranque (*Fail-Fast*)
Antes de devolver el `EntityManagerFactory`, el proveedor debe validar la coherencia del modelo y lanzar `PersistenceException` si detecta errores estructurales:
* Entidad sin constructor sin argumentos (`public` o `protected`).
* Entidad declarada como `final` o con métodos persistentes `final` (impide la generación de *proxies* dinámicos).
* Entidad sin `@Id` ni `@EmbeddedId`.
* Relaciones bidireccionales donde ambos lados declaran `mappedBy` o ninguno lo declara cuando corresponde.
* Tipos no serializables en claves compuestas o atributos incompatibles con el dialecto SQL.