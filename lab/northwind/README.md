# El laboratorio northwind: CQRS en cuatro motores

Una gateway con un solo schema, `northwind`. Cada tabla se escribe en el motor de su área, y PostgreSQL tiene una copia
de todo para leer. Sin Kafka: un listener de λORM escribe la copia dentro de la misma transacción. Es el lab
[08-northwind-cqrs](https://github.com/lambda-orm/data-gateway-labs/tree/main/labs/cli/08-northwind-cqrs), con Oracle y
el northwind completo.

| Source | Motor | Tablas |
| --- | --- | --- |
| `Crm` | Oracle 23 | `Customers`, `Employees`, `Shippers` |
| `Catalog` | MariaDB 11.8 | `Categories`, `Suppliers`, `Products` |
| `Ordering` | MongoDB 7 | `Orders`, con sus `Orders.details` dentro del documento |
| `Insights` | PostgreSQL 17 | todas, para leer |

| Stage | Lee de | Escribe en |
| --- | --- | --- |
| `default` | el motor de cada tabla | el motor de cada tabla, y el listener en `Insights` |
| `insights` | `Insights` | `Insights` |
| `cqrs` | `Insights` | el motor de cada tabla, y el listener en `Insights` |

El listener es `syncInsights`, del proyecto `Sync` (`workspace/northwind/lambdaORM.yaml`). Como corre en la transacción
de la escritura, `insights` está siempre al día, pero si no responde tampoco se puede escribir. Una consulta que no dice
su stage va a `default`.

## Usarlo

```bash
../tpch/vault.sh build   # una vez: la gateway de esta rama
./lab.sh up              # los motores y la gateway; la primera vez, las tablas y los datos
./lab.sh check           # las mismas filas en los dos lados, y altas, cambios y bajas replicados
./lab.sh stop            # todo; los datos quedan
```

La imagen toma el cliente de Oracle de `flaviorita/data-gateway:9.52.1`. Oracle pide unos 2 GB de memoria.

En el IDE del lab TPC-H (http://127.0.0.1:18398), **+** › Nueva conexión: `http`, `127.0.0.1:19792`, API key `X-Api-Key`,
key `northwind-lab-admin-key`. REST está en 19791, MCP en 19793 y WebSocket en 19794. Las claves son públicas: solo para
este lab.

## Sus variables, en el vault

Las cuatro conexiones y la clave de `admin` están en el vault de los labs ([`../vault`](../vault/README.md)), en
`secret/northwind`. La gateway solo recibe dónde está el vault y un token que lee ese secreto. `./lab.sh up` abre el
vault y las carga de `~/.config/data-gateway-lab/northwind.vault.yaml`, que la primera vez es una copia de
[`northwind.vault.yaml`](northwind.vault.yaml). Un valor cambiado en el vault se toma en unos 30 segundos, sin reiniciar,
pero el próximo `up` vuelve a poner el del archivo: cambiarlo en los dos.

También dice ahí dónde está su configuración: en la carpeta `northwind` de
[data-gateway-lab-config](https://github.com/lambda-orm/data-gateway-lab-config), como el lab TPC-H. Mientras esa carpeta
no exista, arranca con la copia de su volumen; la crea el primer push (Administration › Settings › Config repository).

En el IDE, el vault y el repositorio solo se ven: los da el despliegue.

## Los archivos

La configuración y el workspace se copian a volúmenes la primera vez: lo que se cambia desde el IDE no toca los archivos
de esta carpeta.

Los pedidos se numeran de nuevo al cargarlos (1 a 830): su id es autoincremental.
