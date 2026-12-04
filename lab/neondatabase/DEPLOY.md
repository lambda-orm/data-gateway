# Accesos del lab neondatabase

Todas las herramientas del lab, dónde están y con qué se entra. **Es un lab local** que se levanta para una prueba y
se baja después: sus credenciales son **fijas y públicas**, a propósito, las mismas en Kubernetes y en Docker, y no
cambian entre una subida y otra. Solo sirven contra servicios en `127.0.0.1` / `*.localhost`.

> Están en `terraform/modules/lab-secrets` (los valores por defecto de sus variables) y en `compose.yaml`. Un destino que
> no sea un lab (un Azure compartido) pasa las suyas a esas variables; nunca estas.

Todos los comandos, desde `lab/neondatabase`.

## Kubernetes (k3s en k3d)

Arriba con `make infra deploy`, abajo con `make destroy`. Traefik publica los ingresses en el puerto **8081** de esta
máquina (`*.localhost` es 127.0.0.1 en el navegador).

### Credenciales

| Para qué | Usuario | Contraseña / key |
| --- | --- | --- |
| Gateway: `admin` (todo el schema, y administra la gateway) | `admin` | `neon-lab-admin-key` |
| Gateway: `reader` (vista `directory`: sin `Salaries`) | `reader` | `neon-lab-reader-key` |
| Grafana | `admin` | `neon-lab-grafana` |
| Postgres (base `neon`, schema `employees`) | `neon` | `neon-lab-postgres` |

Las keys de la gateway van en el header `X-Api-Key`.

### Herramientas

| Herramienta | Dónde | Cómo se entra |
| --- | --- | --- |
| **IDE** | http://ide.neondatabase.localhost:8081 | Nueva conexión: protocolo `REST · http`, dirección `data-gateway:9292`, autenticación `API key`, header `X-Api-Key`, la key de `admin` o de `reader` |
| **API REST** de la gateway | http://api.neondatabase.localhost:8081/employees/execute | header `X-Api-Key` |
| **Swagger** | http://api.neondatabase.localhost:8081/doc | header `X-Api-Key` (botón Authorize) |
| **MCP** (Streamable HTTP) | `make` no lo publica: `kubectl … port-forward svc/data-gateway 9293` → http://localhost:9293/employees/mcp | header `X-Api-Key` |
| **WebSocket** | `kubectl … port-forward svc/data-gateway 9294` → ws://localhost:9294/employees | header `X-Api-Key` |
| **Grafana** | http://grafana.neondatabase.localhost:8081 | `admin` / su contraseña. Dashboards: `neondatabase lab` (carpeta neondatabase), `PostgreSQL Database` (carpeta Postgres) y los de Kubernetes |
| **Prometheus** | `kubectl --kubeconfig .secrets/k3s.kubeconfig -n monitoring port-forward svc/monitoring-kube-prometheus-prometheus 9090` → http://localhost:9090 | sin usuario |
| **Postgres** (psql en el pod) | `kubectl --kubeconfig .secrets/k3s.kubeconfig -n neondatabase exec -it postgres-0 -c postgres -- psql -U neon -d neon` | sin contraseña (local en el pod) |
| **Postgres** (DBeaver, psql desde esta máquina) | `kubectl --kubeconfig .secrets/k3s.kubeconfig -n neondatabase port-forward svc/postgres 15432:5432` → `localhost:15432` | `neon` / su contraseña, base `neon` |
| **k9s** | `make k9s` | el kubeconfig del lab; `:ns monitoring` para Prometheus y Grafana |
| **kubectl** | `export KUBECONFIG=$PWD/.secrets/k3s.kubeconfig` | contexto `k3d-neondatabase` |
| **helm** | `helm --kubeconfig .secrets/k3s.kubeconfig list -A` | releases: `postgres`, `data-gateway`, `data-gateway-ide` (namespace `neondatabase`), `monitoring` (namespace `monitoring`) |
| **Terraform** | `terraform -chdir=terraform/envs/k3s output` (`-raw <nombre>` para un secreto) | estado local en `terraform/envs/k3s` |
| **Ansible** | `make deploy` (todo), `make deploy-lab` (solo los tres releases) | lee las salidas de Terraform |

`kubectl …` es `kubectl --kubeconfig .secrets/k3s.kubeconfig -n neondatabase`.

### Una consulta

```bash
curl -s http://api.neondatabase.localhost:8081/employees/execute \
  -H 'X-Api-Key: neon-lab-admin-key' -H 'Content-Type: application/json' \
  -d '{"query":"DepartmentEmployees.map(p => { department: p.department.name, employees: count(p.employeeId) })"}'
```

Si `curl` no resuelve `*.localhost`: `--resolve api.neondatabase.localhost:8081:127.0.0.1`.

## Docker (compose)

Arriba con `make local-up`, abajo con `make local-down`. Las mismas credenciales que en Kubernetes (`admin` /
`neon-lab-admin-key`, `reader` / `neon-lab-reader-key`, Postgres `neon` / `neon-lab-postgres`).

| Herramienta | Dónde |
| --- | --- |
| **IDE** | http://127.0.0.1:18080 (conexión: dirección `data-gateway:9292`, header `X-Api-Key`) |
| **API REST** | http://127.0.0.1:19291/employees/execute (Swagger en http://127.0.0.1:19291/doc) |
| **MCP** | http://127.0.0.1:19293/employees/mcp |
| **WebSocket** | ws://127.0.0.1:19294/employees |
| **Postgres** | `docker exec -it neondatabase-lab-postgres-1 psql -U neon -d neon` (no publicado hacia esta máquina) |

En Docker no hay Prometheus ni Grafana: son del destino Kubernetes.
