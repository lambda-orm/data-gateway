# PF9 en el gateway: lecturas en streaming (plan)

> 2026-12-06. Sobre `orm.executeStream(query, data, { batchSize })` de `@lambdaorm/lib` 7.1.0 (core
> `docs/roadmap/PERFORMANCE.md` PF9): lotes de a lo sumo `batchSize` filas (1 000 por defecto), cada uno como lo da
> `execute` (con sus includes), un cursor por motor, memoria de un lote; cortar la iteración cierra el cursor. Una
> escritura, o una consulta entre sources o con transformación, es un error de λORM.

## Qué cambia para un cliente

Una lectura grande se puede pedir **en streaming**: el gateway manda las filas a medida que λORM las lee, sin tener el
resultado entero en memoria (ni en el worker, ni en el edge, ni en el cliente), y la primera fila llega antes.

| | Qué |
| --- | --- |
| **HTTP** | El mismo `POST /[<schema>/]execute`, con `Accept: application/x-ndjson`. El cuerpo, el de siempre; `options.batchSize` (1–10 000, por defecto 1 000) elige el tamaño de los lotes. Sin ese `Accept`, nada cambia. |
| **Formato** | `Content-Type: application/x-ndjson`: **una fila por línea**, cada una el JSON que daría `execute`. Al final, una línea `{"@end":{"rows":<n>}}`. Un nombre de propiedad de λORM no empieza con `@`: esa línea no se confunde con una fila. |
| **WebSocket** | El método `query.stream` (los parámetros de `query.execute`): notificaciones `query.rows` con `{ id, rows: [...] }` (un lote cada una) y al final la respuesta del pedido, `{ rows: <n> }`. `query.cancel` con el `id` lo corta. |
| **MCP** | Sin método nuevo. `orm_execute` y las consultas con nombre leen con `executeStream` cuando pueden: traen a lo sumo `mcp.maxRows + 1` filas y cortan como hoy (`{ rows, truncated: true, … }`, el contrato de los clientes), en vez de traer todo para cortar después. |

## Errores

- **Antes de la primera fila** (permiso, sintaxis, una escritura, una consulta entre sources): la respuesta de error de
  siempre (status y cuerpo JSON), porque el gateway espera el primer lote antes de mandar los headers.
- **A mitad del stream** (la base se cae, `TooManyRowsError` por el `maxRows` del rol, un timeout): una última línea
  `{"@error":{"error":…,"message":…,"status":…}}` y el fin de la respuesta. Una respuesta sin `@end` ni `@error` (se
  cortó la conexión) está incompleta: el cliente la da como error.
- `maxRows` vale igual que en `execute` (λORM: una fila de más es `TooManyRowsError`). `server.maxResponseBytes` no
  aplica: el stream no junta el resultado.

## Canal edge ↔ worker

- Un pedido con `stream: true`: el worker itera `executeStream` y manda cada lote como `{ type: 'chunk', id, json }` (las
  filas ya en NDJSON, en bytes: el edge las escribe tal cual, como PF2), y al final la respuesta de siempre.
- **Contrapresión:** el worker no lee el lote siguiente hasta que el edge pide más (`{ type: 'pull', id }`), y el edge
  pide más cuando el socket del cliente drenó (`res.write` devolvió `true` o llegó `drain`). Memoria: un lote por stream
  en cada lado.
- **Cancelación:** el cliente cierra la conexión (HTTP), manda `query.cancel` o se cierra el socket (WebSocket): el edge
  manda `{ type: 'cancel', id }`, el worker corta la iteración y λORM cierra el cursor.
- **Timeout:** `server.timeout` vale hasta el primer lote y entre lote y lote (no para el total: un stream largo es lo
  normal).
- Con `runtime.workers > 1`, el stream queda en el worker que lo empezó.

## Compresión

Con `Accept-Encoding` (`br` o `gzip`, PF7): el stream va comprimido, con un flush después de cada lote para que el
cliente reciba las filas a medida que llegan. El umbral (`server.compression.threshold`) no aplica: no se sabe el
tamaño.

## Clientes y conformidad

Hecho:

1. Node: `client.stream()` / `streamBatches()` → `AsyncIterable`; cortar el `for await` cancela.
2. La suite de conformidad: `cases/10-stream.json` (la operación `stream`, con `take` para cortar del lado del
   cliente): las mismas filas que `execute`, los 77 productos en lotes, cortar y seguir en la misma conexión, la vista
   del token, un error antes de la primera fila y otro después (`maxRows`), una escritura, un `batchSize` fuera de
   rango, MCP `unsupported`. El runner de referencia la pasa.
3. Go (`Stream`: `Next`/`Batch`/`Decode`/`Err`/`Close`), Rust (`RowStream::next_batch`), C# (`StreamBatchesAsync`,
   `IAsyncEnumerable`), Java (`RowStream.nextBatch`, `AutoCloseable`) y `dgw stream` (NDJSON por defecto, `--limit`):
   todos pasan la suite (307 de 307 cada uno).

## Fuera de esto

- Escrituras en streaming (bulk insert por lotes desde el cliente).
- Consultas con nombre en streaming por REST (`/queries/:name`): después, con el mismo mecanismo.
