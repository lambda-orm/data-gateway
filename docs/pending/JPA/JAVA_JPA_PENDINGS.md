# Pendientes del proveedor de JPA: lecturas grandes

Escrito el 2026-12-25, con el gateway 9.38.7, el cliente de Java 0.10.0 y los proveedores de JPA 0.2.3.

**Estado:** los puntos 1 y 5 están en la 0.3.0; el 2 y el 3, en la 0.4.0. Falta el 4.

`flat.100k.execute`, el 2026-12-25, con 1 GB de heap (mediana de cada una de 2 corridas; el gateway era el 9.36.0, igual para todas; el cliente de Java, con el 9.38.7):

| Proveedor | Tiempo |
|---|--:|
| 0.3.0 | 2,73 y 2,86 s |
| 0.3.0 con `lazyToOne=true` | 1,78 s (1 corrida) |
| 0.4.0 | 2,40 y 2,43 s |
| 0.4.0 con el hint `readOnly` | 1,74 y 1,87 s |
| 0.4.0 con `lazyToOne=true` | 1,67 y 1,49 s |
| 0.4.0 con los dos | 1,15 y 1,15 s |
| cliente de Java, como referencia | 0,75 s |

Con 512 MB de heap, la 0.3.0 termina con `OutOfMemoryError` (2 de 2) y la 0.4.0 pasa: 2,61 s, y 1,75 s con `readOnly`. Con los
dos ajustes entra en 256 MB, en 1,23 s.

## El problema

Medido por los laboratorios (`data-gateway-labs/test/performance`, gateway 9.38.5, 2 CPU y 4 GB, de los que Java usa 1 GB
de heap):

| Consulta | JPA | Cliente de Java |
|---|--:|--:|
| 100 000 `LineItems` enteras (`flat.100k.execute`) | 2,73 s, 1155 MB | 0,71 s, 1003 MB |
| 10 000 `Orders` con su cliente y sus líneas (`nested.10k.execute`) | 0,86 s, 1022 MB | 0,41 s, 736 MB |
| 100 000 filas de 3 columnas, con `SELECT NEW` (`narrow.100k.execute`) | 0,20 s, 403 MB | 0,17 s, 344 MB |

Está al borde de la memoria: con dos relaciones a uno más en `LineItem` (`part` y `supplier`), `flat.100k.execute` termina
con `OutOfMemoryError`. Comprobado el 2026-12-25: falla con el proveedor 0.2.2 y con el mapeo nuevo, y pasa con el
0.2.3 y el mapeo de antes. Es el mapeo, no la versión.

El gateway no es el límite: en `flat.100k.execute` usa 0,23 núcleos, y el programa 1,55.

## Qué cambiar, en orden

Los nombres de archivos son de `packages/client-java/jpa/core/src/main/java/io/github/lambdaorm/gateway/jpa/core`. Las
mejoras no están medidas: hay que medir cada punto por separado.

### 1. Respetar `LAZY` en las relaciones a uno (hecho: `lambdaorm.gateway.lazyToOne`)

- **Hoy:** `domain/Relation.readWith()` devuelve verdadero para toda relación a uno, diga lo que diga su `fetch`, y
  `Session.include` lo aplica también a las relaciones de la entidad traída. Leer `LineItem` trae su `Order` y el
  `Customer` de cada orden. El README lo dice: sin proxies, una relación a uno se lee con su entidad.
- **Cambio:** no incluir una relación a uno `LAZY`, salvo con `JOIN FETCH`, un entity graph o `find` con ella.
- **Lo que ya ayuda:** `Managed.loaded` distingue "no leída" de "null", y `PersistenceContext.written` conserva la clave
  de la fila cuando la relación no se leyó: un `update` no debería borrarla. Tiene que tener su prueba.
- **Lo que cambia para la aplicación:** la relación queda en `null` hasta leerla; no se lee sola al usarla, como en
  Hibernate, que usa proxies. Por eso, opcional: una propiedad de la unidad, por ejemplo
  `lambdaorm.gateway.lazyToOne=true`, con el comportamiento de hoy por defecto.
- **Hay que resolver:** `Session.load(entity, relation)` y `PersistenceUnitUtil.load` solo leen colecciones
  (`Relation.unread` mira si hay un `Lazy`). Tienen que leer también una relación a uno no leída, por lotes como
  `Session.initialize`; e `isLoaded` tiene que decir que no está.
- **Decidir después:** proxies de verdad. Piden generar clases, no sirven con campos públicos ni clases `final`, y
  agregan una dependencia.

### 2. Consultas de solo lectura (hecho: hint `lambdaorm.gateway.readOnly`)

- **Hoy:** `Session.load` llama a `PersistenceContext.settle` por cada entidad: `written` copia la fila entera y vuelve a
  pasar cada campo a JSON (las fechas también), y quedan guardadas `row` y `snapshot`.
- **Cambio:** un hint de la consulta, por ejemplo `lambdaorm.gateway.readOnly`: sin `row` ni `snapshot`, y el commit
  no mira esas entidades. El mapa de identidad sigue.
- **Hay que resolver:** qué pasa si la entidad ya estaba en el contexto (queda como estaba), si se usa una de sus
  colecciones `LAZY` (`initialize` usa la clave, que sale de la entidad) y si se la borra o se la pasa a `merge`.

### 3. Crear las entidades a medida que se lee la respuesta (hecho: `GatewayClient.forEachRow`)

- **Cómo quedó:** la respuesta llega entera, como bytes (comprimidos si vinieron así), y las filas se leen de esos bytes, de a una.
  No hace falta el texto ni el árbol, y un corte de la conexión falla antes de crear la primera entidad.

- **Hoy:** `RestChannel.call` tiene los bytes, el texto y el árbol de Jackson de toda la respuesta, y `Session.select`
  crea las entidades con el árbol todavía entero en memoria.
- **Cambio:** leer cada fila con el parser de Jackson, desde el cuerpo de la respuesta, y soltarla al crear su entidad.
  Hace falta una lectura por filas en el puerto `application/port/Gateway`, con la de hoy para los transportes que no la
  tengan.
- **Hay que resolver:** un error a mitad de la lectura no puede dejar en el contexto las entidades de una consulta fallida.

### 4. `getResultStream()` de verdad

- **Hoy:** es el de la interfaz de JPA: `getResultList().stream()`, con la lista entera en memoria.
- **Cambio:** usar el `stream` del cliente (`RestChannel.stream`, NDJSON), que cierra la lectura al cerrar el `Stream`.
- **Solo sirve con el punto 2, o con `clear()` cada tantas filas:** si no, el contexto guarda todas las entidades igual.
- **Hay que resolver:** qué pasa dentro de una transacción interactiva.

### 5. Menos memoria por entidad, sin pedir nada (hecho)

- `PersistenceContext.Managed` crea siempre un `HashSet` y tres `HashMap`, casi siempre vacíos: crearlos al usarlos.
- `row` y `snapshot` tienen casi los mismos datos: una sola copia, y la otra solo si es distinta.
- `Session.load` arma además `properties`, que `settle` reemplaza enseguida.
- Además, el resultado suelta cada fila al crear su entidad: una parte del punto 3.

## En el gateway

Nada hace falta para esto. Un formato binario de las respuestas ahorraría parte de interpretar el JSON, pero conviene
medir antes los puntos de arriba.

## Mientras tanto

Para leer mucho con JPA: pedir solo las columnas (`SELECT NEW …`), que no trae relaciones ni guarda entidades; o no mapear
en esa entidad las relaciones que no se usan.

## Cómo probarlo

- Las pruebas del proveedor (`core`, `adapters`, `shared-tests`, `e2e`) y el TCK (`tck`), con la propiedad del punto 1
  apagada y encendida.
- Confirmar la consulta que se envía con el log `io.github.lambdaorm.gateway.jpa.query` en `DEBUG`: con el punto 1,
  `LineItems` no debe llevar `include`.
- En los laboratorios, `test/performance/java-jpa/start --only flat.100k --wait` antes y después de cada punto. La
  versión del proveedor está en `app/Dockerfile` (`CLIENT_VERSION`).
- Las consultas `include` tienen allí sus propias entidades (`app.tree`), porque con todas las relaciones `flat` no entra
  en la memoria. Con el punto 1 se pueden volver a juntar.
