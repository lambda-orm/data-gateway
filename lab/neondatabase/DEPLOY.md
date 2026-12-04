# Accesos del lab neondatabase

Cada herramienta del lab, con su dirección, su usuario y su contraseña.

**Es un lab local** que se levanta para una prueba y se baja después. Por eso sus credenciales son **fijas y públicas**:
son las mismas en Kubernetes y en Docker, y no cambian entre una subida y otra. Solo sirven contra servicios de esta
máquina (`127.0.0.1`, `*.localhost`). Están definidas en `terraform/modules/lab-secrets` y en `compose.yaml`.

Todos los comandos se corren desde `lab/neondatabase`.

## Resumen

| Herramienta | Dirección | Usuario | Contraseña / key |
| --- | --- | --- | --- |
| Data Gateway IDE | http://ide.neondatabase.localhost:8081 | `admin` | `neon-lab-admin-key` |
| Data Gateway IDE (solo lectura) | http://ide.neondatabase.localhost:8081 | `reader` | `neon-lab-reader-key` |
| Data Gateway, API REST | http://api.neondatabase.localhost:8081/employees/execute | `admin` | `neon-lab-admin-key` |
| Grafana | http://grafana.neondatabase.localhost:8081 | `admin` | `neon-lab-grafana` |
| Prometheus | http://localhost:9090 (con port-forward) | — | — |
| Postgres | `localhost:15432` (con port-forward) | `neon` | `neon-lab-postgres` |
| k9s / kubectl / helm | `.secrets/k3s.kubeconfig` | — | — |

Antes de entrar, el lab tiene que estar arriba:

```bash
make infra deploy      # levantar (unos 5 minutos la primera vez)
make destroy           # bajar
```

---

## Data Gateway IDE

**Dirección:** http://ide.neondatabase.localhost:8081

El IDE no tiene usuario propio: se conecta a la gateway con una **API key**.

### Crear la conexión

1. Abrir http://ide.neondatabase.localhost:8081.
2. Clic en **New connection**.
3. Completar el formulario así:

   | Campo | Valor |
   | --- | --- |
   | **Name** | `neondatabase` (cualquier nombre) |
   | **Protocol** | `REST · http` |
   | **Management address** | `data-gateway:9292` |
   | **Authentication** | `API key` |
   | **Header** | `X-Api-Key` (ya viene escrito; no tocarlo) |
   | **Key** | `neon-lab-admin-key` |
   | Remember the key in this browser | marcarlo, para no escribirla cada vez |

4. Clic en **Test**: tiene que responder sin error.
5. Clic en **Connect**.

### Los dos usuarios

| Usuario | Key | Qué puede hacer |
| --- | --- | --- |
| `admin` | `neon-lab-admin-key` | Todo: leer y escribir las 6 entidades, y administrar la gateway (usuarios, roles, observabilidad) |
| `reader` | `neon-lab-reader-key` | Solo leer la vista `directory`: empleados, departamentos, cargos; **no** ve `Salaries` |

Para probar con `reader`: otra conexión con su key.

### Si falla

- **Management address** es `data-gateway:9292`, sin `http://` y sin `localhost`: es el nombre de la gateway dentro del
  cluster, y la conexión la hace el servidor del IDE, no el navegador.
- Error `String contains non ISO-8859-1 code point`: la key tiene un carácter invisible pegado. Escribirla a mano. Si
  la conexión ya estaba guardada, borrarla y crearla de nuevo.
- Si Chrome ofrece autocompletar una contraseña guardada en el campo **Key**, rechazarlo.

---

## Grafana

**Dirección:** http://grafana.neondatabase.localhost:8081

| Campo | Valor |
| --- | --- |
| **Usuario** | `admin` |
| **Contraseña** | `neon-lab-grafana` |

### Dashboards

En el menú **Dashboards**:

| Dashboard | Carpeta | Qué muestra |
| --- | --- | --- |
| **neondatabase lab** | `neondatabase` | La gateway (requests, errores, latencias, sesiones del IDE, schemas), λORM (consultas), el pool de la base, Postgres (conexiones, tamaño, cache, filas) y los pods (CPU, memoria, reinicios del IDE, la gateway y Postgres) |
| **PostgreSQL Database** | `Postgres` | Postgres en detalle (el dashboard 9628 de grafana.com) |
| **Kubernetes / Compute Resources / …** | `General` | El cluster, los namespaces y los pods (los de kube-prometheus-stack) |

Para ver datos en el dashboard hay que usar la gateway: unas consultas desde el IDE alcanzan.

---

## Data Gateway (API, MCP, WebSocket)

Todas las llamadas llevan el header **`X-Api-Key`** con una de las keys:

| Usuario | `X-Api-Key` |
| --- | --- |
| `admin` | `neon-lab-admin-key` |
| `reader` | `neon-lab-reader-key` |

### API REST

**Dirección:** http://api.neondatabase.localhost:8081/employees/execute

```bash
curl -s http://api.neondatabase.localhost:8081/employees/execute \
  -H 'X-Api-Key: neon-lab-admin-key' -H 'Content-Type: application/json' \
  -d '{"query":"Departments.include(p => p.managers)"}'
```

Si `curl` no resuelve `*.localhost`, agregar `--resolve api.neondatabase.localhost:8081:127.0.0.1`.

### Swagger

**Dirección:** http://api.neondatabase.localhost:8081/doc. Para probar desde ahí: botón **Authorize**, key
`neon-lab-admin-key`.

### MCP y WebSocket

No tienen ingress. Se abren con un port-forward, en otra terminal:

```bash
kubectl --kubeconfig .secrets/k3s.kubeconfig -n neondatabase port-forward svc/data-gateway 9293:9293 9294:9294
```

| Transporte | Dirección | Header |
| --- | --- | --- |
| MCP (Streamable HTTP) | http://localhost:9293/employees/mcp | `X-Api-Key: neon-lab-admin-key` |
| WebSocket | ws://localhost:9294/employees | `X-Api-Key: neon-lab-admin-key` |

Con Claude Code, por ejemplo:

```bash
claude mcp add --transport http neondatabase http://localhost:9293/employees/mcp --header "X-Api-Key: neon-lab-admin-key"
```

---

## Prometheus

No tiene usuario ni ingress. En otra terminal:

```bash
kubectl --kubeconfig .secrets/k3s.kubeconfig -n monitoring port-forward svc/monitoring-kube-prometheus-prometheus 9090:9090
```

**Dirección:** http://localhost:9090. En **Status → Targets** tienen que aparecer `data-gateway` y `postgres` en `UP`.

---

## Postgres

| Campo | Valor |
| --- | --- |
| **Host** | `localhost` |
| **Puerto** | `15432` (con el port-forward de abajo) |
| **Base** | `neon` |
| **Schema** | `employees` |
| **Usuario** | `neon` |
| **Contraseña** | `neon-lab-postgres` |

Desde DBeaver u otro cliente, primero el port-forward, en otra terminal:

```bash
kubectl --kubeconfig .secrets/k3s.kubeconfig -n neondatabase port-forward svc/postgres 15432:5432
```

Sin port-forward, con `psql` dentro del pod (no pide contraseña):

```bash
kubectl --kubeconfig .secrets/k3s.kubeconfig -n neondatabase exec -it postgres-0 -c postgres -- psql -U neon -d neon
```

Dentro del cluster, la gateway lo ve como `postgres.neondatabase.svc:5432`.

---

## k9s, kubectl y helm

El lab no toca tu kubeconfig por defecto: el suyo es **`.secrets/k3s.kubeconfig`** (contexto `k3d-neondatabase`).

| Herramienta | Cómo |
| --- | --- |
| **k9s** | `make k9s` (abre en el namespace `neondatabase`; `:ns monitoring` para Prometheus y Grafana) |
| **kubectl** | `export KUBECONFIG=$PWD/.secrets/k3s.kubeconfig` y después `kubectl -n neondatabase get pods` |
| **helm** | `helm --kubeconfig .secrets/k3s.kubeconfig list -A` |

| Namespace | Qué hay |
| --- | --- |
| `neondatabase` | `postgres-0`, `data-gateway`, `data-gateway-ide`, el Job `postgres-seed` |
| `monitoring` | Prometheus, Grafana, kube-state-metrics, node-exporter, el operator |

---

## Terraform y Ansible

| Herramienta | Comando | Qué hace |
| --- | --- | --- |
| Terraform | `make infra` | Crea el cluster k3d y deja las credenciales en sus salidas |
| Terraform | `terraform -chdir=terraform/envs/k3s output` | Las salidas (`-raw admin_key`, por ejemplo, para una) |
| Ansible | `make deploy` | Secrets, Prometheus + Grafana y los tres releases del lab |
| Ansible | `make deploy-lab` | Solo los tres releases, después de cambiar un chart, la configuración o el schema |
| Terraform | `make destroy` | Borra el cluster entero |

---

## Docker (sin Kubernetes)

El mismo lab con `docker compose`, sin Prometheus ni Grafana. **Mismas credenciales.**

```bash
make local-up       # levantar
make local-down     # bajar
```

| Herramienta | Dirección | Usuario | Contraseña / key |
| --- | --- | --- | --- |
| Data Gateway IDE | http://127.0.0.1:18080 | `admin` / `reader` | `neon-lab-admin-key` / `neon-lab-reader-key` |
| API REST | http://127.0.0.1:19291/employees/execute | `admin` | `neon-lab-admin-key` |
| Swagger | http://127.0.0.1:19291/doc | — | — |
| MCP | http://127.0.0.1:19293/employees/mcp | `admin` | `neon-lab-admin-key` |
| WebSocket | ws://127.0.0.1:19294/employees | `admin` | `neon-lab-admin-key` |
| Postgres | `docker exec -it neondatabase-lab-postgres-1 psql -U neon -d neon` | `neon` | `neon-lab-postgres` |

La conexión en el IDE es la misma que en Kubernetes: **Management address** `data-gateway:9292`, **Authentication**
`API key`, **Key** `neon-lab-admin-key`.
