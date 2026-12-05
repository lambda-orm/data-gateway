# k9s en el lab neondatabase

[k9s](https://k9scli.io) es una terminal para Kubernetes: pods, consumo, logs y eventos sin escribir `kubectl`. Esta
guía tiene los comandos para ver los recursos de **Postgres**, la **Data Gateway** y el **Data Gateway IDE**.

## Abrir k9s

Desde `lab/neondatabase`, con el lab arriba (`make infra deploy`):

```bash
make k9s
```

Abre en el namespace `neondatabase`, con el kubeconfig del lab (`lab/neondatabase/.secrets/k3s.kubeconfig`). Sin
`make`, desde cualquier carpeta, con la ruta completa:

```bash
KUBECONFIG=~/personal/lambdaorm/data-gateway/lab/neondatabase/.secrets/k3s.kubeconfig k9s -n neondatabase
```

**Si k9s abre vacío** (sin pods, arriba `Context: n/a`, o `user not authorized to list all namespaces`): no encontró el
kubeconfig, casi siempre por correrlo desde otra carpeta con una ruta relativa. Salir con `:q` y usar la ruta
completa de arriba, o `make k9s` desde `lab/neondatabase`. Si el cluster está abajo, también abre vacío: `make infra
deploy`.

`:q` o `Ctrl-C` para salir.

## Lo básico

| Tecla | Qué hace |
| --- | --- |
| `:` | Ir a un tipo de recurso: `:pods`, `:deploy`, `:svc`… (con `Tab` completa) |
| `/` | Filtrar la lista: `/gateway` deja solo lo que dice gateway |
| `Enter` | Entrar (de un pod a sus contenedores, de un deployment a sus pods) |
| `Esc` | Volver |
| `?` | La ayuda: todas las teclas de la vista actual |
| `0` | Todos los namespaces |
| `Ctrl-A` | Todos los recursos que conoce k9s |

## Los namespaces del lab

| Comando | Qué hay |
| --- | --- |
| `:ns` y `Enter` sobre uno | Cambiar de namespace |
| `:pods neondatabase` | `postgres-0`, `data-gateway-…`, `data-gateway-ide-…`, el Job `postgres-seed-…` |
| `:pods monitoring` | Prometheus, Grafana, kube-state-metrics, node-exporter, el operator |
| `:pods kube-system` | Lo de k3s: Traefik, CoreDNS, metrics-server, local-path |

## Ver el consumo

### Pods: CPU y memoria

```
:pods
```

Las columnas del consumo (las da el metrics-server de k3s; tardan un minuto en aparecer después de un arranque):

| Columna | Qué es |
| --- | --- |
| `CPU` | CPU en uso, en milicores (`100m` = una décima de un núcleo) |
| `MEM` | Memoria en uso (working set), en MiB |
| `%CPU/R` | CPU contra lo **pedido** (request) |
| `%CPU/L` | CPU contra el **límite** (`n/a`: sin límite) |
| `%MEM/R` | Memoria contra lo pedido |
| `%MEM/L` | Memoria contra el límite: **cerca de 100 %, Kubernetes mata el contenedor (OOM)** |
| `RESTARTS` | Reinicios: más de 0 es para mirar |

Para ordenar la lista:

| Tecla | Ordena por |
| --- | --- |
| `Shift-C` | CPU |
| `Shift-M` | Memoria |
| `Shift-N` | Nombre |
| `Shift-A` | Antigüedad |
| `Shift-R` | Listos (ready) |

Una vez más la misma tecla invierte el orden.

### Contenedores de un pod

`Enter` sobre un pod muestra sus contenedores, cada uno con su consumo y sus límites. `postgres-0` tiene dos:
`postgres` (la base) y `metrics` (el exporter de Prometheus).

### Nodos

```
:nodes
```

El consumo del nodo entero (k3d tiene uno: `k3d-neondatabase-server-0`), con `%CPU` y `%MEM` de la máquina.

### Pulses: un resumen

```
:pulses
```

Un tablero con el estado del cluster: pods, deployments, statefulsets y eventos, en verde o en rojo.

### Xray: el árbol de un recurso

```
:xray deploy neondatabase
:xray sts neondatabase
```

Cada deployment o statefulset con sus pods, contenedores, ConfigMaps, Secrets y volúmenes, y su estado.

## Por componente

### Postgres

| Para ver | Comando |
| --- | --- |
| El pod y su consumo | `:pods` y `/postgres` |
| El statefulset | `:sts` |
| El volumen (2 GiB, `local-path`) | `:pvc` |
| La carga de employees | `:jobs` (el Job `postgres-seed`); `Enter` y `l` para sus logs |
| Entrar con psql | Sobre `postgres-0`: `s` (shell) → elegir el contenedor `postgres` → `psql -U neon -d neon` |

### Data Gateway

| Para ver | Comando |
| --- | --- |
| El pod y su consumo | `:pods` y `/data-gateway-` (con el guion: sin el IDE, el IDE tiene `-ide`) |
| El deployment | `:deploy` |
| Su configuración y su schema | `:cm` → `data-gateway-config`, `data-gateway-schemas`; `y` para ver el YAML |
| Las keys | `:secrets` → `data-gateway-keys`; `x` las muestra decodificadas |
| Sus puertos | `:svc` → `data-gateway` (9291 http, 9292 management, 9293 MCP, 9294 WebSocket) |

### Data Gateway IDE

| Para ver | Comando |
| --- | --- |
| El pod y su consumo | `:pods` y `/ide` |
| El deployment | `:deploy` |
| Su ingress | `:ing` (`ide.neondatabase.localhost`) |

## Sobre un pod

Con un pod seleccionado en `:pods`:

| Tecla | Qué hace |
| --- | --- |
| `l` | Logs (`0` todo, `1` el último minuto, `2` 5 min, …; `w` corta líneas largas; `s` sigue el final; `Esc` vuelve) |
| `p` | Logs del contenedor anterior: **lo que dijo antes de reiniciarse** |
| `d` | Describe: estado, eventos, límites, probes |
| `y` | El YAML |
| `s` | Una shell dentro del contenedor |
| `Shift-F` | Port-forward (por ejemplo el 9291 de la gateway a esta máquina); `:pf` los lista |
| `Ctrl-K` | Matar el pod: Kubernetes crea otro (pide confirmación) |

## Eventos y problemas

| Comando | Qué muestra |
| --- | --- |
| `:events` | Los eventos del namespace: OOMKilled, probes que fallan, imágenes que no bajan |
| `:pods` y `/!Running` | Los pods que **no** están Running |
| `d` sobre un pod | Sus eventos al final del describe |

## Ir a otra cosa

| Comando | Recurso |
| --- | --- |
| `:pods` / `:po` | Pods |
| `:deploy` / `:dp` | Deployments |
| `:sts` | StatefulSets (Postgres) |
| `:jobs` | Jobs (la carga de employees) |
| `:svc` | Services |
| `:ing` | Ingresses (IDE, API, Grafana) |
| `:pvc` | Volúmenes |
| `:cm` | ConfigMaps |
| `:secrets` | Secrets |
| `:events` / `:ev` | Eventos |
| `:nodes` / `:no` | Nodos |
| `:helm` | Los releases de Helm (`postgres`, `data-gateway`, `data-gateway-ide`, `monitoring`) |

Para el consumo a lo largo del tiempo (k9s muestra el de ahora): los dashboards de Grafana
([`DEPLOY.md`](DEPLOY.md), sección Grafana).
