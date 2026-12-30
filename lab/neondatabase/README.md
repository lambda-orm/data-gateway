# El laboratorio neondatabase

> **Estado: en construcción.** Este README describe el laboratorio terminado; lo que falta y en qué orden está en
> [`PLAN.md`](PLAN.md). Hoy andan **el lab en Docker** (F1) y **el destino `k3s`** con Terraform, Ansible, Helm,
> Prometheus y Grafana (F2, F3, F7); `floci` y `azure` son los que va a haber, no los que hay.

La Data Gateway y su IDE **en Kubernetes, con Helm**, sobre un Postgres con la base de ejemplo `employees` de Neon
([`neondatabase/postgres-sample-dbs`](https://github.com/neondatabase/postgres-sample-dbs), `employees.sql.gz`). La
infraestructura se crea con **Terraform** y se configura con **Ansible**; el destino es **Azure**, y se ensaya primero
sobre **[floci-az](https://github.com/floci-io/floci-az)** (un emulador local de Azure) y sobre **k3s** local (con k3d, en Docker).

Lo que se despliega en el cluster (namespace `neondatabase`):

| Release de Helm | Qué es |
| --- | --- |
| `postgres` | Postgres 17 (StatefulSet con su volumen), y un Job que carga `employees.sql.gz` una sola vez |
| `data-gateway` | La gateway (`flaviorita/data-gateway` 9.51.0, sobre λORM en Rust), con el schema `employees` de λORM y sus usuarios |
| `data-gateway-ide` | El IDE (`flaviorita/data-gateway-ide`), que llega a la gateway por su puerto `management`, dentro del cluster |

Y en el namespace `monitoring`, **Prometheus y Grafana** (`kube-prometheus-stack`): las métricas de la gateway (su
`/metrics`: requests, duraciones, λORM, el pool de la base, Node.js), de Postgres (`postgres_exporter`, sidecar) y de
los pods (CPU, memoria, reinicios: el IDE no tiene métricas propias), con el dashboard `neondatabase lab` y el de
Postgres de grafana.com.

## Los tres destinos

| Destino | Cluster | Infraestructura | Para qué |
| --- | --- | --- | --- |
| `k3s` | k3s en Docker con [k3d](https://k3d.io): no toca el host | Terraform (el CLI de k3d por `terraform_data`, y los secretos) | el ciclo corto: probar los charts |
| `floci` | el AKS de floci-az: un contenedor `rancher/k3s` creado por el emulador | Terraform (`azurerm`) contra floci-az | ensayar Terraform y Ansible de Azure sin cuenta ni costo |
| `azure` | AKS de verdad | Terraform (`azurerm`) contra Azure | el destino |

Los tres con la misma forma: **Terraform** crea el cluster y los secretos (`terraform/envs/<destino>`, sus salidas son
el contrato), **Ansible** lee esas salidas, crea los Secrets y despliega con **Helm** el monitoreo y el lab. Los charts
son los mismos; cambian sus values (`helm/values/<destino>/`) y el inventario (`ansible/inventories/<destino>`).

## Estructura

| Carpeta / archivo | Qué es |
| --- | --- |
| `PLAN.md` | El plan: decisiones, fases, pendientes |
| `DEPLOY.md` | Los accesos de cada herramienta: direcciones, usuarios y contraseñas del lab |
| `K9S.md` | k9s: los comandos para ver los recursos de los pods del lab |
| `terraform/modules/lab-secrets/` | Las credenciales del lab, fijas (DEPLOY.md): la contraseña de Postgres, las keys, la de Grafana |
| `terraform/envs/k3s/` | El destino `k3s`: el cluster k3d (su kubeconfig en `.secrets/k3s.kubeconfig`) y los secretos; sus salidas |
| `terraform/envs/{floci,azure}/`, `terraform/modules/{network,aks,keyvault}/` | Por venir (F4, F5) |
| `ansible/playbooks/` | `site.yaml` = `secrets.yaml` (los Secrets, de las salidas de Terraform) + `monitoring.yaml` (kube-prometheus-stack y los dashboards) + `deploy.yaml` (los tres releases) |
| `ansible/inventories/<destino>/`, `ansible/vars/lab.yaml` | El inventario de cada destino; lo compartido (namespaces, versión del chart de monitoreo) |
| `ansible/files/dashboards/` | Los dashboards de Grafana del lab (un ConfigMap con la etiqueta `grafana_dashboard`): `neondatabase-postgres`, `-data-gateway`, `-data-gateway-ide` (los genera `scripts/dashboards.py`) y `neondatabase-lab` (todo junto) |
| `helm/postgres/`, `helm/data-gateway/`, `helm/data-gateway-ide/` | Los charts (con sus `ServiceMonitor`) |
| `helm/values/<destino>/` | Los values de cada destino: uno por chart, y `monitoring.yaml` (kube-prometheus-stack) |
| `workspace/employees/lambdaORM.yaml` | El schema de λORM de la base `employees`: sus entidades, sus vistas (`default`, `directory`) y sus roles |
| `data-gateway.config.yaml` | La configuración de la gateway: el schema, sus usuarios (`admin`, `reader`) y sus transportes; todo lo que cambia entre destinos sale de variables |
| `scripts/seed.sh` | La carga de `employees` (bajar y verificar; `pg_restore`), igual en Docker y en el Job de Kubernetes |
| `scripts/smoke.mjs` | La prueba de humo: consultas, relaciones y vistas, contra la API REST (Node ≥ 18) |
| `compose.yaml` | El lab en Docker (F1): Postgres, la carga, la gateway y el IDE |
| `Makefile` | Los comandos de abajo |

## Lo que necesita

- `terraform` (≥ 1.6), `ansible-core` (≥ 2.16, con el paquete de Python `kubernetes` y las colecciones de
  `ansible/requirements.yaml`: `make tools`), `kubectl`, `helm` (3 o 4), `k9s` (opcional) y Node ≥ 18 (la prueba de
  humo). Probado con terraform 1.17, ansible-core 2.21, helm 4.3, kubectl 1.37, k3d 5.9, k9s 0.51.
- `k3s`: Docker y `k3d` (≥ 5.6). ~ 4 GB de RAM libres (Prometheus es lo que más pide).
- `floci`: Docker. floci-az corre con el socket de Docker montado (crea el k3s del AKS y los Postgres como
  contenedores) y **con TLS**: el provider `azurerm` lo exige (PLAN.md §3.2).
- `azure`: una suscripción y `az login` (o un service principal en `ARM_*`). **Cuesta dinero mientras está arriba**:
  `make destroy TARGET=azure` al terminar.

**Las credenciales del lab son fijas y públicas** ([`DEPLOY.md`](DEPLOY.md)): un lab local que se levanta para una
prueba y se baja después. Son los valores por defecto de `terraform/modules/lab-secrets` (y los de `compose.yaml`);
un destino que no sea un lab les pasa los suyos. El kubeconfig va a `.secrets/` (ignorado por git).

## En Docker (F1)

Sin Kubernetes: el mismo schema, la misma configuración y la misma carga, con `docker compose`. Desde esta carpeta:

```bash
make local-up      # levanta todo (las credenciales de DEPLOY.md)
make local-test    # la prueba de humo contra http://127.0.0.1:19691
make local-keys    # las API keys de admin y reader
make local-down    # todo abajo, la base también
```

| Qué | Dónde |
| --- | --- |
| La API REST | `http://127.0.0.1:19691/employees/…` (Swagger en `/doc`) |
| MCP (Streamable HTTP) | `http://127.0.0.1:19693/employees/mcp` |
| MCP (HTTP+SSE) | `http://127.0.0.1:19693/employees/sse` |
| MCP (WebSocket) | `ws://127.0.0.1:19695/employees/mcp` |
| WebSocket | `ws://127.0.0.1:19694/employees` |
| El IDE | `http://127.0.0.1:19698`: la conexión es `http://data-gateway:9292` (el puerto `management`, solo dentro de la red de Docker) con una de las keys |

La primera vez la carga baja el dump (~ 35 MB) y lo restaura en unos segundos; después, `public.lab_seed` dice que ya
está y no hace nada.

## En Kubernetes

Desde esta carpeta (`lab/neondatabase`), con `TARGET=k3s|floci|azure` (por defecto `k3s`):

```bash
make tools            # las colecciones de Ansible (una vez)
make infra            # terraform apply: el cluster y los secretos
make deploy           # ansible: los Secrets, Prometheus + Grafana y el lab (espera la carga de employees)
make test             # la prueba de humo, por un port-forward
make urls             # dónde está cada cosa
make keys             # las API keys y la contraseña de Grafana (las de DEPLOY.md)
make k9s              # k9s en el namespace neondatabase (:ns monitoring para el otro)
make status           # releases, pods, servicios, ingresses y consumo
make deploy-lab       # solo los tres releases, después de cambiar un chart, la configuración o el schema
make seed             # la carga de employees otra vez (no hace nada si ya está)
make destroy          # terraform destroy: el cluster entero
```

En `k3s`, Traefik (viene con k3s) publica por el puerto 8081 de esta máquina (`*.localhost` es 127.0.0.1):

| Qué | Dónde |
| --- | --- |
| El IDE | `http://ide.neondatabase.localhost:8081`: protocolo `http`, dirección `data-gateway:9292`, API key `X-Api-Key` |
| La API REST | `http://api.neondatabase.localhost:8081/employees/…` (Swagger en `/doc`) |
| Grafana | `http://grafana.neondatabase.localhost:8081`, usuario `admin`: dashboards `neondatabase lab` (carpeta neondatabase) y `PostgreSQL Database` (carpeta Postgres) |
| kubectl, k9s, helm | `KUBECONFIG=.secrets/k3s.kubeconfig` (el kubeconfig por defecto no se toca) |

Prometheus no tiene ingress: `kubectl -n monitoring port-forward svc/monitoring-kube-prometheus-prometheus 9090`.

floci-az, antes de `make infra TARGET=floci` (F4):

```bash
make floci-up      # docker run floci/floci-az con TLS, y su certificado en el almacén del sistema
make floci-down
```

## La base employees

`employees.sql.gz` no es SQL ni gzip, aunque se llame así: es un `pg_dump` en formato custom, y se carga con
`pg_restore`. Crea el schema `employees` de Postgres; el de λORM lo nombra así:

| Entidad | Tabla | Filas | Relaciones |
| --- | --- | --- | --- |
| `Employees` | `employee` | 300 024 | `departments`, `managedDepartments`, `salaries`, `titles` |
| `Departments` | `department` | 9 | `employees`, `managers` |
| `DepartmentEmployees` | `department_employee` | 331 603 | `employee`, `department` |
| `DepartmentManagers` | `department_manager` | 24 | `employee`, `department` |
| `Salaries` | `salary` | 2 844 047 | `employee` |
| `Titles` | `title` | 443 308 | `employee` |

Las vistas: `default` (todo; sus roles `owner` y `reader`) y `directory` (todo menos `Salaries`; su rol `reader`). El
usuario `admin` es `employees.default.owner` y administra la gateway; `reader` es `employees.directory.reader`.

`scripts/seed.sh` baja el dump, verifica su SHA-256 (fijo en el script: si Neon cambia el archivo, la carga falla y se
actualiza a mano), lo restaura en una sola transacción y deja `public.lab_seed`: si ya está, no hace nada. Bajarlo
requiere salida a internet; sin ella, PLAN.md §3.5.
