# El laboratorio neondatabase

> **Estado: en construcción.** Este README describe el laboratorio terminado; lo que falta y en qué orden está en
> [`PLAN.md`](PLAN.md). Hoy anda **el lab en Docker** (F1, [abajo](#en-docker-f1)); los comandos de Kubernetes son los
> que va a haber, no los que hay.

La Data Gateway y su IDE **en Kubernetes, con Helm**, sobre un Postgres con la base de ejemplo `employees` de Neon
([`neondatabase/postgres-sample-dbs`](https://github.com/neondatabase/postgres-sample-dbs), `employees.sql.gz`). La
infraestructura se crea con **Terraform** y se configura con **Ansible**; el destino es **Azure**, y se ensaya primero
sobre **[floci-az](https://github.com/floci-io/floci-az)** (un emulador local de Azure) y sobre **k3s** local (con k3d, en Docker).

Lo que se despliega en el cluster (namespace `neondatabase`):

| Release de Helm | Qué es |
| --- | --- |
| `postgres` | Postgres 17 (StatefulSet con su volumen), y un Job que carga `employees.sql.gz` una sola vez |
| `data-gateway` | La gateway (`flaviorita/data-gateway`), con el schema `employees` de λORM y sus usuarios |
| `data-gateway-ide` | El IDE (`flaviorita/data-gateway-ide`), que llega a la gateway por su puerto `management`, dentro del cluster |

## Los tres destinos

| Destino | Cluster | Infraestructura | Para qué |
| --- | --- | --- | --- |
| `k3s` | k3s en Docker con [k3d](https://k3d.io), creado por Ansible: no toca el host | sin Terraform | el ciclo corto: probar los charts |
| `floci` | el AKS de floci-az: un contenedor `rancher/k3s` creado por el emulador | Terraform (`azurerm`) contra floci-az | ensayar Terraform y Ansible de Azure sin cuenta ni costo |
| `azure` | AKS de verdad | Terraform (`azurerm`) contra Azure | el destino |

Los charts son los mismos en los tres; cambian sus `values` (`helm/values/<destino>.yaml`) y el inventario de Ansible
(`ansible/inventories/<destino>`).

## Estructura

| Carpeta / archivo | Qué es |
| --- | --- |
| `PLAN.md` | El plan: decisiones, fases, pendientes |
| `terraform/modules/` | Los módulos: `network` (VNet, subnets), `aks`, `keyvault` (y, en el destino `azure`, `postgres-flexible`, opcional) |
| `terraform/envs/floci/`, `terraform/envs/azure/` | La raíz de cada destino: su provider, sus variables, su estado |
| `ansible/inventories/{k3s,floci,azure}/` | Los inventarios y sus variables |
| `ansible/playbooks/` | `k3d.yaml` (crea o borra el cluster k3d `neondatabase`), `kubeconfig.yaml` (trae el kubeconfig del cluster), `secrets.yaml` (los Secrets de Kubernetes), `deploy.yaml` (los tres releases de Helm), `destroy.yaml` |
| `helm/postgres/`, `helm/data-gateway/`, `helm/data-gateway-ide/` | Los charts |
| `helm/values/{k3s,floci,azure}.yaml` | Los values de cada destino |
| `workspace/employees/lambdaORM.yaml` | El schema de λORM de la base `employees`: sus entidades, sus vistas (`default`, `directory`) y sus roles |
| `data-gateway.config.yaml` | La configuración de la gateway: el schema, sus usuarios (`admin`, `reader`) y sus transportes; todo lo que cambia entre destinos sale de variables |
| `scripts/seed.sh` | La carga de `employees` (bajar y verificar; `pg_restore`), igual en Docker y en el Job de Kubernetes |
| `scripts/smoke.mjs` | La prueba de humo: consultas, relaciones y vistas, contra la API REST (Node ≥ 18) |
| `compose.yaml` | El lab en Docker (F1): Postgres, la carga, la gateway y el IDE |
| `Makefile` | Los comandos de abajo |

## Lo que necesita

- `kubectl`, `helm` (≥ 3.14), `ansible-core` (≥ 2.16, con las colecciones de `ansible/requirements.yaml`) y, para
  `floci` y `azure`, `terraform` (≥ 1.6, u OpenTofu).
- `k3s`: Docker y `k3d` (≥ 5.6).
- `floci`: Docker. floci-az corre con el socket de Docker montado (crea el k3s del AKS y los Postgres como
  contenedores) y **con TLS**: el provider `azurerm` lo exige (PLAN.md §3.2).
- `azure`: una suscripción y `az login` (o un service principal en `ARM_*`). **Cuesta dinero mientras está arriba**:
  `make destroy TARGET=azure` al terminar.

Ninguna contraseña se escribe en el repositorio: la del Postgres, `DATA_SECRET_KEY` y las API keys de los usuarios las
genera Terraform (en el Key Vault) o, en `k3s`, Ansible (en `.secrets/`, ignorado por git).

## En Docker (F1)

Sin Kubernetes: el mismo schema, la misma configuración y la misma carga, con `docker compose`. Desde esta carpeta:

```bash
make local-up      # genera .secrets/local.env (la contraseña y las keys) la primera vez, y levanta todo
make local-test    # la prueba de humo contra http://127.0.0.1:19291
make local-keys    # las API keys de admin y reader
make local-down    # todo abajo, la base también
```

| Qué | Dónde |
| --- | --- |
| La API REST | `http://127.0.0.1:19291/employees/…` (Swagger en `/doc`) |
| MCP (Streamable HTTP) | `http://127.0.0.1:19293/employees/mcp` |
| WebSocket | `ws://127.0.0.1:19294/employees` |
| El IDE | `http://127.0.0.1:18080`: la conexión es `http://data-gateway:9292` (el puerto `management`, solo dentro de la red de Docker) con una de las keys |

La primera vez la carga baja el dump (~ 35 MB) y lo restaura en unos segundos; después, `public.lab_seed` dice que ya
está y no hace nada.

## En Kubernetes

Desde esta carpeta (`lab/neondatabase`), con `TARGET=k3s|floci|azure` (por defecto `k3s`):

```bash
make infra   TARGET=floci     # terraform apply (floci, azure) o el playbook k3d.yaml (k3s)
make deploy  TARGET=floci     # kubeconfig, Secrets, y los tres releases de Helm
make seed    TARGET=floci     # vuelve a correr la carga de employees (la hace deploy la primera vez)
make status  TARGET=floci     # los pods, los releases y la cantidad de filas de employees
make destroy TARGET=floci     # helm uninstall y terraform destroy (o borra el cluster k3d)
```

floci-az, antes de `make infra TARGET=floci`:

```bash
make floci-up      # docker run floci/floci-az con TLS, y su certificado en el almacén del sistema
make floci-down
```

## Entrar

Por port-forward (en los tres destinos; el ingress, cuando esté, en PLAN.md §3.6):

```bash
kubectl -n neondatabase port-forward svc/data-gateway-ide 8080:8080   # el IDE: http://localhost:8080
kubectl -n neondatabase port-forward svc/data-gateway 9291:9291       # la API REST de la gateway
```

En el IDE, la conexión a la gateway es `http://data-gateway.neondatabase.svc:9292` (su puerto `management`, que no
sale del cluster) y el usuario `admin`, con su API key:

```bash
kubectl -n neondatabase get secret data-gateway-keys -o jsonpath='{.data.admin}' | base64 -d
```

Una consulta por REST (los empleados por departamento):

```bash
curl -s localhost:9291/employees/execute -H "X-Api-Key: $KEY" -H 'Content-Type: application/json' \
  -d '{"query":"DepartmentEmployees.map(p => { department: p.department.name, employees: count(p.employeeId) })"}'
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
