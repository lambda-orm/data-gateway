# Accesos del lab neondatabase

Una sección por herramienta, con todos sus datos de conexión juntos.

**Es un lab local** que se levanta para una prueba y se baja después. Por eso las credenciales son **fijas y públicas**:
son las mismas en Kubernetes y en Docker, y no cambian entre una subida y otra. Solo sirven en esta máquina
(`127.0.0.1`, `*.localhost`). Están definidas en `terraform/modules/lab-secrets` y en `compose.yaml`.

Todos los comandos se corren desde `lab/neondatabase`. Para levantar el lab: `make infra deploy`. Para bajarlo:
`make destroy`.

| Para | Comando |
| --- | --- |
| Las colecciones de Ansible (una vez) | `make tools` |
| Levantar el cluster y desplegar todo (Kubernetes) | `make infra deploy` |
| Volver a desplegar solo el lab (cambió un chart, la configuración o el schema) | `make deploy-lab` |
| Ver qué está corriendo | `make status` |
| Las direcciones y las credenciales | `make urls`, `make keys` |
| Probar que anda (smoke test) | `make test` |
| Bajar todo (borra el cluster y sus datos) | `make destroy` |
| Levantar sin Kubernetes (Docker) | `make local-up` ([Docker (sin Kubernetes)](#docker-sin-kubernetes)) |
| Bajar el de Docker (borra la base) | `make local-down` |

### Usuarios y roles

Los mismos en Kubernetes y en Docker:

| Usuario | Roles | Qué puede | Key |
| --- | --- | --- | --- |
| `admin` | `employees.default.owner`, `gateway_admin` | Lee y escribe todo `employees` y administra la gateway (todas las acciones) | `neon-lab-admin-key` |
| `reader` | `employees.directory.reader` | Solo lee la vista `directory`: `Employees`, `Departments`, `DepartmentEmployees`, `DepartmentManagers`, `Titles` (sin `Salaries`) | `neon-lab-reader-key` |

`employees.default.reader` (lee todo, `Salaries` incluido) está en el schema pero ningún usuario lo tiene.

---

## Data Gateway IDE

| Dato | Valor |
| --- | --- |
| **Dirección** | http://ide.neondatabase.localhost:8081 |
| **Name** | `neondatabase` (cualquier nombre) |
| **Protocol** | `REST · http` |
| **Management address** | `data-gateway:9292` |
| **Authentication** | `API key` |
| **Header** | `X-Api-Key` |
| **Key** (usuario `admin`: todo) | `neon-lab-admin-key` |
| **Key** (usuario `reader`: solo lectura, sin `Salaries`) | `neon-lab-reader-key` |

Pasos: abrir la dirección → **New connection** → completar los campos de la tabla → **Test** → **Connect**.

- **Management address** va sin `http://` y sin `localhost`: `data-gateway:9292` es la gateway dentro del cluster.
- Si aparece `String contains non ISO-8859-1 code point`, la key tiene un carácter invisible: escribirla a mano. Si la
  conexión ya estaba guardada, borrarla y crearla de nuevo.

---

## Data Gateway

| Dato | Valor |
| --- | --- |
| **API REST** | http://api.neondatabase.localhost:8081/employees/execute |
| **Swagger** | http://api.neondatabase.localhost:8081/doc (botón **Authorize** → la key) |
| **MCP** (Streamable HTTP) | http://localhost:9293/employees/mcp (con el port-forward de abajo) |
| **WebSocket** | ws://localhost:9294/employees (con el port-forward de abajo) |
| **Management** (solo para el IDE) | `data-gateway:9292`, dentro del cluster |
| **Schema** | `employees` |
| **Header** | `X-Api-Key` |
| **Usuario `admin`** (lee y escribe todo, administra la gateway) | key `neon-lab-admin-key` |
| **Usuario `reader`** (solo la vista `directory`: sin `Salaries`) | key `neon-lab-reader-key` |

Una consulta:

```bash
curl -s http://api.neondatabase.localhost:8081/employees/execute \
  -H 'X-Api-Key: neon-lab-admin-key' -H 'Content-Type: application/json' \
  -d '{"query":"Departments.include(p => p.managers)"}'
```

Si `curl` no resuelve `*.localhost`, agregar `--resolve api.neondatabase.localhost:8081:127.0.0.1`.

MCP y WebSocket no tienen ingress. Se abren con un port-forward, en otra terminal:

```bash
kubectl --kubeconfig .secrets/k3s.kubeconfig -n neondatabase port-forward svc/data-gateway 9293:9293 9294:9294
```

MCP en Claude Code:

```bash
claude mcp add --transport http neondatabase http://localhost:9293/employees/mcp --header "X-Api-Key: neon-lab-admin-key"
```

---

## Grafana

| Dato | Valor |
| --- | --- |
| **Dirección** | http://grafana.neondatabase.localhost:8081 |
| **Usuario** | `admin` |
| **Contraseña** | `neon-lab-grafana` |
| **Recursos de Postgres** | **neondatabase / Postgres**: http://grafana.neondatabase.localhost:8081/d/neondatabase-postgres |
| **Recursos de la Data Gateway** | **neondatabase / Data Gateway**: http://grafana.neondatabase.localhost:8081/d/neondatabase-data-gateway |
| **Recursos del Data Gateway IDE** | **neondatabase / Data Gateway IDE**: http://grafana.neondatabase.localhost:8081/d/neondatabase-data-gateway-ide |
| **Todo junto** | **neondatabase lab**: http://grafana.neondatabase.localhost:8081/d/neondatabase-lab |
| **Postgres de grafana.com** | **PostgreSQL Database**, en la carpeta `Postgres` |
| **Dashboards del cluster** | **Kubernetes / Compute Resources / …**, en la carpeta `General` |

El dashboard del lab muestra datos cuando se usa la gateway: unas consultas desde el IDE alcanzan.

---

## Prometheus

| Dato | Valor |
| --- | --- |
| **Dirección** | http://localhost:9090 (con el port-forward de abajo) |
| **Usuario** | sin usuario |
| **Contraseña** | sin contraseña |
| **Targets del lab** | `data-gateway` y `postgres` (en **Status → Targets**, tienen que estar `UP`) |

```bash
kubectl --kubeconfig .secrets/k3s.kubeconfig -n monitoring port-forward svc/monitoring-kube-prometheus-prometheus 9090:9090
```

---

## Postgres

| Dato | Valor |
| --- | --- |
| **Host** | `localhost` |
| **Puerto** | `15432` (con el port-forward de abajo) |
| **Base** | `neon` |
| **Schema** | `employees` |
| **Usuario** | `neon` |
| **Contraseña** | `neon-lab-postgres` |
| **Dentro del cluster** | `postgres.neondatabase.svc:5432` |

Port-forward, en otra terminal (para DBeaver o `psql` desde esta máquina):

```bash
kubectl --kubeconfig .secrets/k3s.kubeconfig -n neondatabase port-forward svc/postgres 15432:5432
```

Sin port-forward, `psql` dentro del pod (no pide contraseña):

```bash
kubectl --kubeconfig .secrets/k3s.kubeconfig -n neondatabase exec -it postgres-0 -c postgres -- psql -U neon -d neon
```

---

## k9s

| Dato | Valor |
| --- | --- |
| **Comando** | `make k9s` |
| **Kubeconfig** | `.secrets/k3s.kubeconfig` (no toca tu kubeconfig por defecto) |
| **Contexto** | `k3d-neondatabase` |
| **Namespace del lab** | `neondatabase`: `postgres-0`, `data-gateway`, `data-gateway-ide`, el Job `postgres-seed` |
| **Namespace del monitoreo** | `monitoring` (en k9s: `:ns monitoring`) |
| **Guía** | [`K9S.md`](K9S.md): los comandos para ver los recursos de Postgres, la gateway y el IDE |

---

## kubectl y helm

| Dato | Valor |
| --- | --- |
| **Kubeconfig** | `export KUBECONFIG=~/personal/lambdaorm/data-gateway/lab/neondatabase/.secrets/k3s.kubeconfig` |
| **Contexto** | `k3d-neondatabase` |
| **Pods** | `kubectl -n neondatabase get pods` |
| **Consumo** | `kubectl -n neondatabase top pods` |
| **Releases** | `helm list -A`: `postgres`, `data-gateway`, `data-gateway-ide` (namespace `neondatabase`), `monitoring` (namespace `monitoring`) |

---

## Terraform y Ansible

| Dato | Valor |
| --- | --- |
| **Levantar el cluster** (Terraform) | `make infra` |
| **Desplegar todo** (Ansible) | `make deploy` |
| **Desplegar solo el lab** (Ansible) | `make deploy-lab` |
| **Bajar todo** (Terraform) | `make destroy` |
| **Salidas de Terraform** | `terraform -chdir=terraform/envs/k3s output` |
| **Estado de Terraform** | `terraform/envs/k3s/terraform.tfstate` (local, no va a git) |

---

## Docker (sin Kubernetes)

El mismo lab con `docker compose`, sin Prometheus ni Grafana. **Mismas credenciales.** Para levantarlo:
`make local-up`. Para bajarlo: `make local-down`.

| Herramienta | Dirección | Usuario | Contraseña / key |
| --- | --- | --- | --- |
| **Data Gateway IDE** | http://127.0.0.1:19698 (Management address `data-gateway:9292`, Authentication `API key`, Header `X-Api-Key`) | `admin` / `reader` | `neon-lab-admin-key` / `neon-lab-reader-key` |
| **API REST** | http://127.0.0.1:19691/employees/execute (Swagger en `/doc`) | `admin` / `reader` | `neon-lab-admin-key` / `neon-lab-reader-key` |
| **MCP** | http://127.0.0.1:19693/employees/mcp | `admin` / `reader` | `neon-lab-admin-key` / `neon-lab-reader-key` |
| **MCP HTTP SSE** | http://127.0.0.1:19693/employees/sse | `admin` / `reader` | `neon-lab-admin-key` / `neon-lab-reader-key` |
| **MCP WebSocket** | ws://127.0.0.1:19695/employees/mcp | `admin` / `reader` | `neon-lab-admin-key` / `neon-lab-reader-key` |
| **WebSocket** | ws://127.0.0.1:19694/employees | `admin` / `reader` | `neon-lab-admin-key` / `neon-lab-reader-key` |
| **Postgres** | `docker exec -it neondatabase-lab-postgres-1 psql -U neon -d neon` | `neon` | `neon-lab-postgres` |

### Junto al lab TPC-H, con la gateway de la rama

`make branch-up` levanta esta gateway con la imagen que hace `../tpch/vault.sh build`, para verla en el IDE del lab
TPC-H (http://127.0.0.1:18398) al lado de la otra. En el IDE, **+** › Nueva conexión: `http`, `127.0.0.1:19692`,
API key `X-Api-Key` y la key de `admin`.

- No tiene vault ni repositorio de configuración: se pueden configurar desde el IDE.
- Su configuración y su workspace se copian a volúmenes la primera vez: lo que se cambia desde el IDE no toca los
  archivos de esta carpeta.
- `make branch-stop` la detiene y conserva todo. `make local-down` borra la base.
