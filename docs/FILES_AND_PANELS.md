# Archivos y paneles (G6b)

> **Estado (2026-11-26): decisiones de §5 cerradas (las recomendadas, el usuario); fases 1 a 4 hechas** (rama
> `feature/files-panels`). La fase siguiente del backoffice ([`BACKOFFICE.md`](BACKOFFICE.md) §4). La firma de S3
> coincide con el ejemplo de AWS y se probó contra un S3 real (versitygw: MinIO y LocalStack ya no publican imágenes
> libres) y contra Azurite (`tests/integration/files.test.ts`, con `DATA_GATEWAY_TEST_S3` y `DATA_GATEWAY_TEST_AZURITE`);
> el panel, de punta a punta en el IDE sobre el Northwind en SQLite. Lo que cambió o quedó: Azure no deja fijar en una
> SAS el tipo ni el tamaño de una subida (la gateway los controla al firmar; S3 sí los firma); el almacenamiento debe
> permitir el origen del IDE (CORS) para que el navegador suba y lea; la tarjeta de un panel se actualiza cada
> `refresh` o a mano (suscribirse a su consulta, después); una consulta con nombre como tarjeta, después.

## 1. Archivos

Una propiedad de texto guarda la **clave de un objeto** en un almacenamiento (S3 o Azure Blob): la foto de un
producto, el PDF de una factura. La gateway firma URLs de vida corta para subirlo y para verlo; los bytes van directo
entre quien los sube o los ve y el almacenamiento, nunca por la gateway.

```yaml
# data-gateway.config.yaml (global o por schema)
files:
  storages:
    images:
      type: s3                         # s3 (AWS, MinIO, R2…) o azureBlob
      bucket: shop-images
      region: eu-west-1
      endpoint: http://minio:9000      # opcional: otro S3
      accessKeyId: $S3_KEY
      secretAccessKey: $S3_SECRET
      prefix: products/                # las claves que crea van bajo esto
      maxBytes: 10MB
      types: [image/png, image/jpeg]   # opcional
      expires: 5m                      # la vida de una URL
    invoices:
      type: azureBlob
      account: shopfiles
      container: invoices
      accountKey: $AZURE_KEY
  properties:
    Products.photo: images             # la propiedad y su almacenamiento
    Orders.invoice: invoices
```

- `POST /{schema}/files/{Entity}/{property}/upload` `{ name, type, size }` → `{ key, url, method, headers }`: una URL
  para un `PUT` (el tipo y el tamaño, dentro de lo permitido). Después se guarda `key` en la propiedad con un
  `update`, como cualquier valor. Permiso: `write`.
- `GET /{schema}/files/{Entity}/{property}/url?key=…` → `{ url }`: una URL para leerlo. Permiso: `read`, y la
  propiedad debe estar en la vista de quien pide (lo que su vista excluye o enmascara no se firma).
- También por WebSocket (`files.upload`, `files.url`) y en `management` para el IDE.
- **El IDE:** en la pestaña *Data*, una propiedad con almacenamiento muestra el archivo (una miniatura si es imagen, si
  no su nombre con un enlace) y, con `write`, **Subir** y **Quitar** (quitar borra la clave, no el objeto).

## 2. Dashboards

Un **dashboard** es una página de tarjetas en el IDE: cada una, una consulta y cómo se muestra. En el workbench su tipo
sigue siendo `panel` (los archivos de antes se abren igual); en un proyecto de la aplicación, `dashboard`.

- **Dónde se guarda:** en el workbench (`workbench.write`; si no, en el navegador), o en un proyecto de `application`
  (`application.write`), como un elemento más. Esto último necesita el elemento `dashboard` en λORM: uno que no lo
  conoce no carga el esquema, y la gateway lo rechaza antes de escribirlo.
- **La página** tiene 12 columnas y las filas que hagan falta (`at: { x, y, w, h }`, desde 0). Una tarjeta puesta sobre
  otra la empuja hacia abajo; el lugar vacío se respeta. Las tarjetas sin `at` (paneles de antes) se acomodan solas.
- **La consulta** se escribe con las sugerencias del modelo o con el asistente, como en una consulta.
- **El refresco** es de cada tarjeta (`refresh`, en segundos; 0, a mano); sin él, el del dashboard.
- **Encadenadas:** `emits: [{ variable, column }]` dice qué elige un clic en una fila. Las tarjetas cuya consulta usa esa
  variable se vuelven a ejecutar, y se olvida lo que se había elegido en ellas. No hay que declarar quién escucha: lo
  dicen los nombres libres de la consulta. Una tarjeta no se filtra a sí misma y un círculo termina.
- **Filtros** (`variables`): las mismas variables, elegidas sobre la página.
- Corre con la credencial de la connection: su vista y sus permisos.

Pendiente: suscribir una tarjeta a su consulta por WebSocket (G4), exportar un dashboard como imagen, y copiar uno del
workbench a un proyecto.

## 3. Lo que no es

No es un gestor de archivos (no lista un bucket: solo los objetos que una fila nombra).

## 4. Seguridad

Las claves de los almacenamientos quedan en la gateway; una URL firmada vence en `expires` y sirve para ese objeto y
ese método. Una subida no puede elegir la clave: la arma la gateway (`prefix` + un id + la extensión), así nadie pisa
el objeto de otro.

## 5. Decisiones

| # | Tema | Recomendación | Alternativa |
| --- | --- | --- | --- |
| 1 | Los bytes | **URLs firmadas, directo al almacenamiento** | Subir y bajar por la gateway (más simple para el cliente, la gateway carga los bytes) |
| 2 | La firma | **Propia** (SigV4 de S3 y SAS de Azure, sin SDK; probadas contra MinIO y Azurite) | Los SDK de AWS y Azure (varios MB más en la imagen) |
| 3 | Qué propiedad es un archivo | **En la configuración de la gateway** (`files.properties`) | Un atributo en el `lambdaORM.yaml` (core) |
| 4 | Los gráficos | **ECharts** (Apache-2.0), solo los módulos que se usan y cargado al abrir el primer gráfico (240 kB comprimido). Hasta ui 0.23 era SVG propio: barras, líneas y torta | Seguir con SVG propio: cada forma nueva, con sus ejes, tooltips y clics, a mano |

## 6. Fases

1. Firmar: SigV4 (S3) y SAS (Azure), con sus vectores de prueba; la configuración.
2. Las rutas (`upload`, `url`) en `http`, WebSocket y `management`, con permisos y vista; pruebas contra MinIO y
   Azurite en Docker.
3. El IDE: el archivo en la tabla, subir y quitar.
4. Paneles: el modelo, el editor de tarjetas, los gráficos SVG, guardarlos en el workbench, refrescar y suscribirse.
