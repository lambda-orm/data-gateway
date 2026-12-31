# El laboratorio de concurrencia

Muchas consultas distintas **a la vez** contra la gateway de una imagen, cada vez más, hasta que deja de responder bien:
cuántas llamadas simultáneas aguanta, cuántas responde por segundo y qué consulta es la más lenta. Su propio Postgres (en
memoria) y sus propios datos: una tienda cuyas lecturas traen varias listas cada una (los productos con su categoría, su
proveedor, sus etiquetas, sus características y sus imágenes; los pedidos con su cliente y sus líneas, cada una con su
producto), para que muchas consultas juntas necesiten más conexiones de las que tiene el pool. Es el que encontró que
la 9.34.0 se colgaba con cinco consultas con includes a la vez (λORM 0.1.18).

| Archivo | Qué es |
| --- | --- |
| `lab.sh` | Levanta, carga, corre y baja el laboratorio |
| `docker-compose.yaml` | Postgres (en `127.0.0.1:19432`, solo para crear las tablas) y la gateway de una imagen en `127.0.0.1:19490` |
| `data-gateway.config.yaml` | El schema `shop`, una key (pública: solo para el laboratorio), sin caché ni rate limit |
| `workspace/shop/lambdaORM.yaml` | El modelo de la tienda |
| `seed.mjs` | Los datos, por la API REST de la gateway; siempre los mismos para la misma escala |
| `scenarios.mjs` | Las consultas que trae el laboratorio y sus mezclas |
| `queries.example.json` | Un ejemplo de consultas propias (`--queries`) |
| `load.mjs` | La carga: los pasos de concurrencia, sus tiempos, sus errores y el veredicto |

Solo necesita Docker, Node ≥ 20 y Rust (el CLI de λORM, para crear las tablas: el mismo que usa la suite de
conformidad, `packages/conformance/.cli`, instalado una vez).

## Cómo se usa

```bash
cd lab/concurrency
./lab.sh up                    # la gateway 9.52.2, escala 1 (2 000 productos, 1 000 clientes, 5 000 pedidos)
./lab.sh run                   # todas las consultas mezcladas, 1 → 800 a la vez, 15 s por paso
./lab.sh down
```

`./lab.sh run` pasa sus argumentos a `load.mjs` y al final dice cuánta CPU y memoria usó la gateway.

| Argumento | Por defecto | Qué hace |
| --- | --- | --- |
| `--steps` | `1,2,5,10,20,50,100,200,400,800` | **Cuántas llamadas a la vez** en cada paso. Cada una es un cliente que manda una consulta, espera la respuesta y manda la siguiente |
| `--mix` | `all` | **Qué consultas**: una mezcla de `scenarios.mjs` (`all`, `reads`, `includes`, `writes`) o nombres separados por comas (`wide,deep,insert`). Cada llamada toma la siguiente consulta de la mezcla, con otros valores |
| `--queries` | — | Un JSON con **consultas propias** (ver abajo); sin `--mix`, se usan todas las suyas |
| `--seconds` | `15` | Cuánto dura cada paso |
| `--timeout` | `10` | Segundos sin respuesta para que una llamada cuente como error |
| `--max-errors` | `0.01` | Un paso falla con más de esta proporción de errores |
| `--max-p95` | `2000` | Un paso falla si su p95 pasa estos milisegundos |
| `--label`, `--out` | — | Guarda la corrida entera (cada paso, por consulta) en `<out>/<fecha>_<label>.json` |
| `--url` | `http://127.0.0.1:19490/shop` | Otra gateway (con el mismo schema y la misma key) |

Se detiene en el primer paso que falla y dice hasta cuántas llamadas a la vez respondió bien.

Y por variables de entorno, al levantarlo (`./lab.sh up`):

| Variable | Por defecto | Qué es |
| --- | --- | --- |
| `LAB_IMAGE` | `flaviorita/data-gateway:9.52.2` | La imagen de la gateway (una publicada o una construida aquí) |
| `LAB_POOL` | `10` | Las conexiones del pool de λORM hacia Postgres |
| `LAB_CPUS` | `2` | Los núcleos que puede usar la gateway |
| `LAB_PG_MAX_CONNECTIONS` | `100` | `max_connections` de Postgres |

y el argumento de `up` es la escala de los datos (`./lab.sh up 5`: cinco veces más filas).

### Las consultas del laboratorio

| Nombre | Qué es |
| --- | --- |
| `point` | Una fila por su clave |
| `page` | Una página de una tabla, ordenada |
| `wide` | 50 productos con cinco relaciones cada uno (dos de ellas por fila, tres listas) |
| `deep` | Los pedidos de un cliente, sus líneas, el producto de cada línea con su categoría y sus etiquetas |
| `aggregate` | Toda la tabla de pedidos agrupada por cliente |
| `search` | Una búsqueda de texto |
| `insert` | Un pedido nuevo con sus líneas |
| `update` | Una columna de una fila |

Mezclas: `all` (todas), `reads` (las seis lecturas), `includes` (`wide`, `deep`), `writes` (`insert`, `update`).

### Consultas propias

Un JSON con un nombre por consulta, su expresión de λORM y sus valores (`queries.example.json`):

```json
{
	"product": { "query": "Products.filter(p => p.id == id).include(p => [p.category, p.tags])", "data": { "id": "{{int:1..2000}}" } },
	"by-country": { "query": "Customers.filter(p => p.country == country).page(1, 100)", "data": { "country": "{{one:ESP,ARG,PER,MEX}}" } }
}
```

Un valor `"{{int:1..2000}}"` es un entero de ese rango y `"{{one:a,b,c}}"` una de esas palabras, otro en cada llamada.
Sus nombres se pueden mezclar con los del laboratorio: `--queries mias.json --mix product,wide,insert`.

### Ejemplos

```bash
./lab.sh run --mix includes --steps 5,20,50          # solo las consultas con includes, 5, 20 y 50 a la vez
./lab.sh run --mix point,insert --steps 100 --seconds 60   # un minuto de 100 a la vez, lecturas y escrituras
./lab.sh run --queries mias.json --steps 1,10,100 --label mias --out results
LAB_IMAGE=flaviorita/data-gateway:9.34.0 ./lab.sh up # otra versión (o LAB_POOL=3 para un pool chico)
```

## Resultados

### 9.51.0 contra 9.35.0 (2026-12-30)

Las dos seguidas en la misma máquina (Intel(R) Core(TM) i7-14700HX, con una máquina virtual y otros contenedores corriendo), la gateway
con 2 núcleos y un pool de 10, escala 1, todas las consultas mezcladas (`--steps 1,10,25,100,400,800 --seconds 8`), sin
errores en ningún paso. Una corrida de cada una: la comparación vale entre estas dos columnas, no con la tabla de abajo.

| A la vez | Llamadas/s 9.35.0 | Llamadas/s 9.51.0 | p95 9.35.0 | p95 9.51.0 |
| ---: | ---: | ---: | ---: | ---: |
| 1 | 628 | 806 | 3,2 ms | 2,6 ms |
| 10 | 3 811 | 4 186 | 6,0 ms | 5,3 ms |
| 25 | 3 951 | 4 535 | 20,5 ms | 9,1 ms |
| 100 | 3 912 | 4 352 | 43 ms | 29 ms |
| 400 | 3 661 | 4 313 | 131 ms | 104 ms |
| 800 | 3 431 | 4 202 | 255 ms | 207 ms |

El techo sube un 15 % (4 535 llamadas por segundo, los dos núcleos al 200 %) y con 800 a la vez, un 22 %. Memoria al
final: 151 MB, contra 168 MB.

### 9.35.0 (2026-12-19)

Una máquina de desarrollo (Ryzen 7 8845HS), la gateway con 2 núcleos y un pool de 10, escala 1, 10 s por paso
(2026-12-19):

**9.35.0, todas las consultas mezcladas** (`--steps 1,5,10,25,50,100,200,400,800,1600`):

| A la vez | Llamadas/s | p50 | p95 | p99 | Errores |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 610 | 1,6 ms | 3,1 ms | 3,7 ms | 0 |
| 10 | 3 720 | 2,4 ms | 5,5 ms | 15 ms | 0 |
| 25 | 3 780 | 5,3 ms | 23 ms | 28 ms | 0 |
| 100 | 3 480 | 25 ms | 47 ms | 50 ms | 0 |
| 400 | 3 040 | 128 ms | 154 ms | 161 ms | 0 |
| 800 | 2 840 | 280 ms | 302 ms | 309 ms | 0 |
| 1 600 | 2 745 | 363 ms | 393 ms | 403 ms | 596 de 29 042 sin respuesta en 10 s |

Responde bien hasta 800 a la vez; el techo son unas 3 800 llamadas por segundo (los dos núcleos, al 200 %), a partir de
ahí cada llamada espera su turno. A 1 600, el 2 % no obtiene respuesta en 10 s. Memoria: unos 200 MB.

**Solo `wide` y `deep`**: la 9.34.0 deja de responder con 5 a la vez (todas sin respuesta en 10 s: λORM L65); la 9.35.0
responde hasta 50 a la vez sin errores (unas 1 180 llamadas por segundo, p95 66 ms).
