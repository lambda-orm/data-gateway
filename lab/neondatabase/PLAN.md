# Plan: el laboratorio neondatabase

La Data Gateway y su IDE en Kubernetes con Helm, sobre la base `employees` de Neon, con la infraestructura en Terraform y
Ansible: primero sobre k3s local y floci-az, después sobre Azure. Lo que el laboratorio es y cómo se usa está en
[`README.md`](README.md); acá, las decisiones, las fases y lo pendiente.

Rama: `feat/lab-neondatabase`.

## 1. Objetivos

1. Un despliegue de la gateway y del IDE **en Kubernetes con Helm**, reproducible, que sirva de referencia para quien
   los despliegue (hoy solo hay `docker-compose` en `lab/ilusor` y las imágenes de Docker Hub).
2. **La misma infraestructura como código para Azure y para el ensayo local**: Terraform (`azurerm`) contra floci-az
   antes que contra Azure; Ansible que no sabe contra qué corre salvo por su inventario.
3. Un **dataset real y mediano** (`employees`: ~ 300 mil empleados, ~ 2,8 millones de salarios) para mirar la gateway
   con datos que no son de juguete: paginación, agregados, consultas con joins, tiempos.
4. Un camino **local con k3s** (en Docker, con k3d) sin Terraform, para iterar sobre los charts en minutos.

Fuera de alcance (por ahora): alta disponibilidad, autoscaling, observabilidad (el workstream de logs/métricas/traces
va por su lado), CI que despliegue en Azure.

## 2. Arquitectura

```
                  ┌──────────────────────── namespace neondatabase ───────────────────────┐
  port-forward /  │                                                                       │
  ingress ───────►│  data-gateway-ide (Deployment, :8080) ──► data-gateway (Deployment)   │
                  │     DATA_GATEWAY_IDE_TARGETS=              http 9291, mcpHttp 9293,   │
                  │     http://data-gateway:9292               webSocket 9294,            │
  port-forward ──►│                                            management 9292 (interno)  │
                  │                                                 │                     │
                  │  postgres (StatefulSet, PVC) ◄──────────────────┘                     │
                  │     └─ Job postgres-seed: employees.sql.gz → schema employees         │
                  └───────────────────────────────────────────────────────────────────────┘
        cluster:  k3d (Ansible)  |  AKS de floci-az (Terraform → contenedor k3s)  |  AKS (Terraform)
```

- **Gateway**: imagen `flaviorita/data-gateway` (la gateway sobre λORM en Rust, desde 9.0.0; hasta 8.2.1 era la de Node, hoy `flaviorita/data-gateway-node`), con su configuración
  (`data-gateway.config.yaml`) por ConfigMap en `/config` y el schema (`workspace/employees/lambdaORM.yaml`) por
  ConfigMap en `/workspace`; el estado (`orm_state/`) en un `emptyDir` (el lab no lo necesita persistente; §3.7).
  `management` sin Service hacia afuera: solo lo usa el IDE.
- **IDE**: imagen `flaviorita/data-gateway-ide` (hoy 1.13.1), `DATA_GATEWAY_IDE_TARGETS` con el Service de la gateway.
- **Postgres**: chart propio y mínimo (imagen oficial `postgres:17`), §3.4.
- **Secretos**: un Secret `postgres-credentials` (usuario de la base y su contraseña), `data-gateway-env`
  (`ORM_EMPLOYEES_CNX`, `DATA_SECRET_KEY`) y `data-gateway-keys` (las API keys de los usuarios). Los crea Ansible a
  partir del Key Vault (floci, azure) o de `.secrets/` (k3s); los charts solo los referencian (`existingSecret`).

## 3. Decisiones

### 3.1 Dónde vive

`lab/neondatabase/`, en la raíz del repositorio y no en `packages/`: no es un paquete de pnpm (no tiene `package.json`
ni entra en `pnpm -r build|lint|test`), y no lo necesita. Si más adelante hay más labs de infraestructura, van al lado
(`lab/<nombre>`). Los comandos, en un `Makefile` (Terraform, Ansible y Helm no son de Node).

Las imágenes las baja el cluster de Docker Hub: `k3d image import` falló con la imagen de la gateway (`ctr: content
digest … not found`, con el almacén de imágenes de containerd de Docker), y se dejó.

### 3.2 floci-az como Azure local

[floci-az](https://github.com/floci-io/floci-az) (`floci/floci-az`, puerto 4577) emula el Resource Manager (resource
groups, providers), `Microsoft.Network` (VNet, subnets, NSG), **AKS con un k3s real** (un contenedor `rancher/k3s` por
cluster), Postgres Flexible Server (un contenedor `postgres:17-alpine`), Key Vault, Container Registry y Managed
Identity, y es compatible con el provider `azurerm` (3.x y 4.x). Lo que pide:

- **TLS obligatorio** para `azurerm` (pide `https://<host>/metadata/endpoints` antes que nada):
  `FLOCI_AZ_TLS_ENABLED=true`, y su CA (`http://localhost:4577/_floci/tls-cert`) en el almacén del sistema. Lo hace
  `make floci-up`.
- El provider con `environment = "stack"`, `metadata_host = "localhost:4577"`, `use_cli = false` y las credenciales
  fijas del emulador (sus GUIDs de suscripción, tenant y cliente; `client_secret = "floci-az-dev-secret"`). En
  `terraform/envs/floci/providers.tf`, nunca en los módulos.
- El socket de Docker montado: sin él no hay AKS ni Postgres reales.
- **Key Vault** se llama en `https://<vault>.vault.azure.net` (443): entradas en `/etc/hosts` y publicar `443:4577`
  (`make floci-up`): así Terraform escribe y Ansible lee el vault emulado igual que en Azure (§6).
- El kubeconfig del AKS sale de `listClusterAdminCredential` (Terraform: `kube_admin_config_raw`); su servidor es
  `https://localhost:<puerto>`, con el puerto publicado del contenedor k3s (rango 6443–7443).

Lo que floci-az **no** prueba: cuotas, SKUs, costos, la red real de Azure (NSG y private endpoints se guardan pero no se
aplican), RBAC (se guarda, no se hace cumplir). Eso queda para la fase de Azure.

### 3.3 Terraform: módulos y destinos

- `terraform/modules/network`: resource group, VNet, subnet de nodos.
- `terraform/modules/aks`: el cluster (un node pool, `Standard_B2s` × 2 en Azure; en floci el SKU no importa), su
  identidad, y como salida el kubeconfig (`sensitive`).
- `terraform/modules/keyvault`: el vault y los secretos del lab (Postgres, `DATA_SECRET_KEY`,
  las API keys).
- `terraform/modules/postgres-flexible` (opcional, §3.4).
- `terraform/envs/floci` y `terraform/envs/azure`: cada uno su provider, sus `tfvars` y su estado. floci: estado
  local (`terraform.tfstate`, ignorado por git). Azure: backend `azurerm` en una storage account creada aparte (un
  bootstrap de una vez, `terraform/bootstrap`), con bloqueo.

Terraform crea la infraestructura y **nada dentro del cluster**: ni el provider `kubernetes` ni `helm`. Lo de adentro
es de Ansible y Helm.

**Credenciales fijas** (decidido el 2026-12-04): el lab se levanta para una prueba y se baja después, solo en esta
máquina, así que sus credenciales son fijas y públicas ([`DEPLOY.md`](DEPLOY.md)): los valores por defecto de las
variables de `terraform/modules/lab-secrets`, los mismos en `compose.yaml`. Un destino que no sea un lab les pasa los
suyos (`random_password`, un Key Vault).

**También en k3s** (decidido el 2026-12-04): `terraform/envs/k3s` crea el cluster k3d con el CLI de k3d por
`terraform_data` (sin un provider de terceros: se crea en `apply`, se borra en `destroy`) y los secretos con el módulo
`lab-secrets`. Así los tres destinos tienen la misma forma, y **las salidas de Terraform son el
contrato con Ansible**: `kubeconfig_path`, `ingress_base_url`, `postgres_password`, `admin_key`, `reader_key`,
`grafana_password` (`ansible/tasks/terraform-outputs.yaml` las lee con `terraform output -json`).

### 3.4 Postgres: en el cluster

Por defecto, **Postgres dentro del cluster** en los tres destinos, con un chart propio (StatefulSet, PVC, Service,
Secret por referencia, Job de carga) y la imagen oficial `postgres:17`. No el chart de Bitnami: sus imágenes dejaron de
publicarse gratis en Docker Hub en 2025.

Como opción para Azure (`postgres.external: true` en los values y el módulo `postgres-flexible` en Terraform):
**Azure Database for PostgreSQL Flexible Server**, con la carga hecha por el mismo Job contra el host externo. En
floci, el Flexible Server es un contenedor fuera del k3s del AKS: que el pod lo alcance depende de la red de Docker
(§7, pendiente 1), por eso no es el camino por defecto.

### 3.5 La carga de employees

Un Job de Helm (`post-install`, y a mano con `make seed`) en el chart de Postgres:

1. espera a que Postgres responda (`pg_isready`);
2. si existe la tabla `public.lab_seed`, termina (idempotente);
3. baja `employees.sql.gz` de `raw.githubusercontent.com` (URL y checksum SHA-256 en los values), verifica el checksum,
   y lo restaura con `pg_restore --no-owner --no-privileges --single-transaction` (no es SQL ni gzip: es un `pg_dump`
   en formato custom, de un usuario `daniel` que acá no existe);
4. crea `public.lab_seed` con la fecha y el checksum, y corre `analyze`.

Es `scripts/seed.sh`, el mismo en Docker y en Kubernetes, en dos pasos que corren en dos imágenes: `download`
(`curlimages/curl`; en Kubernetes, un initContainer) y `restore` (`postgres:17`), con un volumen entre los dos. El paso
2 lo hace `restore`: la descarga (~ 35 MB) se repite si el Job vuelve a correr, la restauración no.

Sin salida a internet (un cluster cerrado): `make seed-local` copia el archivo al pod con `kubectl cp` y corre
`restore`. El archivo no se guarda en el repositorio.

### 3.6 Acceso

Fase 1: **port-forward** (README). Después, un ingress solo para el IDE y la API REST, con **Traefik** (viene en k3s y
en el k3s del AKS de floci; en AKS se instala con su chart). No ingress-nginx: está retirado desde marzo de 2026.
`management` nunca sale del cluster.

### 3.7 La gateway en Kubernetes

- La configuración por ConfigMap; los puertos por variables (`DATA_GATEWAY_HTTP_PORT`, …, `docs/DATA_GATEWAY.md`
  §2.1), y las credenciales por `envFrom` de los Secrets: el YAML solo nombra variables.
- Probes: `GET /health` en el puerto `http` (readiness y liveness).
- `replicas: 1`. Con más de una, `transports.mcpHttp.stateful: false` (es el valor por defecto) y sesiones de
  `management` que no se comparten entre réplicas: el IDE necesita afinidad o una sola réplica. Fuera de alcance acá.
- `runAsUser: 1000`, `readOnlyRootFilesystem` con `emptyDir` en `/workspace/employees/orm_state` y `/tmp`.

### 3.8 El schema de λORM

`workspace/employees/lambdaORM.yaml` (F1, escrito a mano a partir del DDL del dump): un source `employees`
(PostgreSQL, `ORM_EMPLOYEES_CNX`, con `search_path=employees`), las entidades `Employees`, `Departments`,
`DepartmentEmployees`, `DepartmentManagers`, `Salaries`, `Titles` mapeadas a las tablas de Neon (`employee`,
`department_employee`, …), el enum `Gender` (el tipo `employees.employee_gender`), y las relaciones de las claves
foráneas con su inversa (`target`). Sin stage `ddl`: la base sale del dump, nunca del modelo.

Vistas: `default` (roles `owner` y `reader`) y `directory` (sin `Salaries`, rol `reader`). Usuarios, en
`data-gateway.config.yaml`: `admin` (`employees.default.owner`, que la gateway no deja configurar: es todo, y
`gateway_admin`) y `reader` (`employees.directory.reader`). La conexión se arma en la configuración con
`POSTGRES_HOST`, `POSTGRES_PORT`, `POSTGRES_DB`, `POSTGRES_USER` y `POSTGRES_PASSWORD`, y las keys son
`LAB_ADMIN_KEY` y `LAB_READER_KEY`: el YAML es el mismo en Docker y en Kubernetes.

### 3.9 Imágenes

Las publicadas en Docker Hub (`flaviorita/data-gateway`, `flaviorita/data-gateway-ide`), con el tag fijo en los values
de cada destino; nunca `latest`. Para probar una versión sin publicar en k3s: `k3d image import -c neondatabase`. Un ACR (y su
espejo de las imágenes) solo si Azure lo pide (§7, pendiente 2).

### 3.10 Monitoreo

`kube-prometheus-stack` (Prometheus Operator, Prometheus, Grafana, kube-state-metrics, node-exporter; sin
Alertmanager) en el namespace `monitoring`, instalado por Ansible antes del lab (los `ServiceMonitor` de los charts
necesitan su CRD), con `serviceMonitorSelectorNilUsesHelmValues: false` para que tome los de cualquier release.

- **La gateway**: su `/metrics` en el puerto `http`, abierto (sin key): `data_gateway_*` (requests por transporte,
  método y estado, duraciones, 403, sesiones de `management`, estado de los schemas), `lambdaorm_query_*` (compilar y
  ejecutar), `db_client_*` (operaciones, filas, el pool) y las de Node.js con el prefijo `node_`. `ServiceMonitor` del
  chart `data-gateway`.
- **Postgres**: `postgres_exporter` como sidecar del StatefulSet (puerto 9187), con el mismo usuario; `ServiceMonitor`
  del chart `postgres`.
- **El IDE**: su servidor no publica métricas; se lo ve por las de Kubernetes (CPU, memoria, reinicios, readiness).
- **Grafana**: su contraseña de admin de Terraform (Secret `grafana-admin`); el dashboard `neondatabase lab`
  (`ansible/files/dashboards`: gateway, λORM, pool, Postgres, pods) y el 9628 de grafana.com (Postgres), más los de
  Kubernetes del chart.

## 4. Fases

| Fase | Qué | Hecho cuando |
| --- | --- | --- |
| **F0** | Este PLAN.md y el README.md | revisados y en la rama |
| **F1** ✅ | El schema `employees` de λORM y la configuración de la gateway, probados en Docker (`compose.yaml`, `make local-up`, `make local-test`) | hecho (2026-12-04): `scripts/smoke.mjs` 7/7 (páginas, conteos, `include` de las relaciones, agregados por departamento, la vista `directory` sin `Salaries` → 403); el IDE inicia sesión por su proxy y consulta |
| **F2** ✅ | Los tres charts (`postgres` con su Job de carga y su exporter, `data-gateway`, `data-gateway-ide`) y `helm/values/k3s/` | hecho (2026-12-04): `helm lint` limpio, desplegados en k3d |
| **F3** ✅ | k3s de punta a punta: `terraform/envs/k3s` (cluster k3d y secretos), Ansible (`secrets`, `monitoring`, `deploy`) y el `Makefile` | hecho (2026-12-04): `make infra deploy test` → `smoke.mjs` 7/7 en el cluster; ingresses del IDE, la API y Grafana responden |
| **F4** | floci-az: `make floci-up`, `terraform/envs/floci` con los módulos `network`, `aks`, `keyvault`, y su inventario de Ansible | `make floci-up infra deploy status TARGET=floci`: la gateway en el k3s del AKS emulado, con los secretos del Key Vault emulado; `make destroy` deja todo como estaba |
| **F5** | Azure: `terraform/bootstrap` (estado remoto), `terraform/envs/azure`, su inventario, Traefik y su ingress (§3.6); opcional el Flexible Server | desplegado en una suscripción, accesible por el ingress, y destruido; el costo de una corrida anotado acá |
| **F7** ✅ | Monitoreo (§3.10): Prometheus y Grafana, métricas de la gateway, Postgres y los pods, dashboards | hecho (2026-12-04): Prometheus scrapea `data-gateway` y `postgres` (`up` = 1), el dashboard muestra requests, latencias de λORM y filas leídas |
| **F6** | Calidad y CI: `terraform fmt`/`validate`, `tflint`, `ansible-lint`, `helm lint` en un job del CI (sin desplegar); y el flujo en `scripts/ci-local.sh` (`lab-k8s`) | el job pasa en la PR; el README sin la marca "en construcción" |

Cada fase, sus commits (Conventional Commits, con el ticket en el cuerpo) en esta rama.

## 5. Riesgos

- **floci-az es joven**: lo que emula de `azurerm` puede no alcanzar para un recurso (sobre todo AKS: addons, node
  pools, identidades). Si un recurso no anda, se marca con `count = var.emulated ? 0 : 1` en el módulo y se anota acá;
  no se escriben dos módulos.
- **Recursos de la máquina**: floci-az, el k3s del AKS, Postgres con `employees` (~ 1 GB en disco) y la gateway piden
  ~ 4 GB de RAM libres.
- **La carga** tarda (millones de filas): el Job con `activeDeadlineSeconds` generoso (30 min) y `backoffLimit: 1`.
- **Costo en Azure**: AKS y discos cobran mientras están arriba; `make destroy` y un `tags.expires` en el resource
  group.

## 6. Decididas (2026-12-04)

- **k3s local con k3d**: k3s en Docker, sin tocar el host; Ansible crea y borra el cluster (`k3d.yaml`). k3s en el host
  o en una VM quedan fuera.
- **Secretos en floci desde el Key Vault emulado**, como en Azure: Ansible los lee igual en los dos. `make floci-up`
  publica `443:4577` y agrega a `/etc/hosts` el nombre del vault (`<vault>.vault.azure.net`, el que da Terraform).
- **Postgres en el cluster** en los tres destinos; Flexible Server como opción en Azure (§3.4).
- **Ticket**: lambda-orm/data-gateway#93 (`#93` en el cuerpo de los commits).

## 7. Pendientes

1. **Flexible Server en floci**: ¿el pod en el k3s del AKS alcanza el contenedor de Postgres que crea floci-az? Se
   prueba en F4, solo como curiosidad: el defecto es Postgres en el cluster.
2. **ACR**: ¿hace falta en Azure, o alcanza Docker Hub? Sin ACR, menos Terraform; con ACR, sin depender de Docker Hub.
   Se decide en F5.
3. **Nombre de la rama**: Git Flow del repo usa `feature/`; esta rama es `feat/lab-neondatabase`, como se pidió. Si la
   PR la rechaza por el nombre, se renombra a `feature/lab-neondatabase`.
