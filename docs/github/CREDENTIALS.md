# Credenciales de GitHub Actions

**Todo se publica desde los workflows, nada desde una máquina.** Las claves viven solo en los environments de GitHub.

1. [Las claves](#1-las-claves-que-hay-que-obtener) y de dónde se sacan.
2. [Los environments](#2-configurar-todos-los-environments) y [cómo quedan](#24-cómo-deben-quedar-los-repositorios).
3. [Qué publica cada workflow](#3-qué-publica-cada-workflow).

Estado al 2026-12-31: todo configurado y probado, menos `maven-central` (en pausa) y la confianza de npm para `@lambdaorm/ui`. Lo abierto
está en [PENDINGS.md](../pending/PENDINGS.md) (R8 a R11).

> No escribir aquí ningún valor: el repositorio es público.

## 1. Las claves que hay que obtener

Cada valor se muestra una sola vez: conviene tener abierta la página del environment (§2) y pegarlo directo.

### 1.1 Docker Hub

- **Desde**: <https://app.docker.com/settings/personal-access-tokens> → *Generate new token*, con el usuario `flaviorita`.
- **Descripción**: `github-data-gateway`. **Permiso**: *Read & Write*. **Vencimiento**: anotarlo.
- **Se guarda como**: `DOCKERHUB_TOKEN`.

### 1.2 GitHub (el pull request de versiones)

- **Desde**: <https://github.com/settings/personal-access-tokens/new> (*fine-grained*).
- **Resource owner**: `lambda-orm`. **Repository access**: *Only select repositories* → `data-gateway`.
- **Permisos**: *Contents* y *Pull requests*, los dos en *Read and write*. **Vencimiento**: anotarlo.
- **Se guarda como**: `CHANGESET_TOKEN`.

### 1.3 Maven Central (en pausa)

> Java y JPA quedan en 0.12.0 y 0.5.0 por ahora: §1.3, §1.4 y `maven-central` se hacen al retomarlo (`docs/pending/PENDINGS.md`, R9).

- **Desde**: <https://central.sonatype.com/usertoken> → *Generate User Token*.
- Da **dos** valores, un usuario y una contraseña. **Vencimiento**: anotarlo.
- **Se guardan como**: `MAVEN_USERNAME` y `MAVEN_PASSWORD`.

### 1.4 Clave GPG (firma lo de Maven)

- Se crea una **nueva**, con frase.
- **Desde**: una terminal. Pide la frase al crearla:

  ```bash
  gpg --quick-generate-key "Nombre <correo>" rsa4096 sign 3y
  gpg --list-secret-keys --keyid-format long                        # la nueva: su huella, de 40 caracteres
  gpg --keyserver keyserver.ubuntu.com --send-keys HUELLA           # Maven Central la busca ahí
  gpg --armor --export-secret-keys HUELLA | xclip -selection clipboard   # en Wayland: | wl-copy
  ```

- Pegarla directo en GitHub, **sin pasar por un archivo**. Guardar una copia y la frase en el gestor de contraseñas.
- **Se guardan como**: `GPG_PRIVATE_KEY` y `GPG_PASSPHRASE`.

### 1.5 Las que ya no hacen falta

npm, crates.io, PyPI y NuGet **no necesitan clave**: se les dice en su página que confíen en un workflow (*trusted publishing*), y
le dan un permiso de minutos en cada publicación. Se hace en cada environment de §2.

De NuGet solo hace falta el **nombre de perfil** (no el correo): <https://www.nuget.org/account>.

La única excepción es la primera versión de un crate o de un paquete de npm **nuevo**: necesita un token temporal.

## 2. Configurar todos los environments

### 2.1 Cómo se crea cada uno

1. Abrir la página de environments del repositorio → *New environment* → el nombre exacto, en minúsculas → *Configure environment*.
2. *Deployment branches and tags* → *Selected branches and tags* → *Add deployment branch or tag rule* → *Ref type*: *Branch*, nombre `main`.
3. *Required reviewers* y *Wait timer*: sin marcar.
4. Los secrets con *Add environment secret* y las variables con *Add environment variable*, **en esa misma página**, no en los del
   repositorio. Un secret no se puede volver a leer; una variable queda visible.

### 2.2 lambda-orm/data-gateway

Página: <https://github.com/lambda-orm/data-gateway/settings/environments>

#### 1. `dockerhub`

- [x] Environment creado, limitado a `main`
- [x] Secret `DOCKERHUB_TOKEN`: el token de §1.1
- [x] Variable `DOCKERHUB_USERNAME`: `flaviorita`

#### 2. `changesets`

- [x] Environment creado, limitado a `main`
- [x] Secret `CHANGESET_TOKEN`: el token de §1.2

#### 3. `maven-central` (en pausa)

- [x] Environment creado, limitado a `main`
- [ ] Secret `MAVEN_USERNAME`: el usuario de §1.3
- [ ] Secret `MAVEN_PASSWORD`: la contraseña de §1.3
- [ ] Secret `GPG_PRIVATE_KEY`: la clave de §1.4, entera, con las líneas `BEGIN` y `END`
- [ ] Secret `GPG_PASSPHRASE`: la frase de esa clave 

#### 4. `npm`

- [x] Environment creado, limitado a `main`
- [x] Sin secrets ni variables
- [ ] Confianza en los dos paquetes (falta `ui`): <https://www.npmjs.com/package/@lambdaorm/ui/access> y
  <https://www.npmjs.com/package/@lambdaorm/data-gateway-client-node/access>
  → owner `lambda-orm`, repositorio `data-gateway`, workflow `release.yml`, environment `npm`; en *Allowed actions*, permitir `npm publish`

`client-node`: hecho, publicó la 0.16.0. `ui`: cargarla justo antes de su próxima versión, porque npm da unos 2 días para la primera publicación.

#### 5. `crates-io`

- [x] Environment creado, limitado a `main`
- [x] Confianza en crates.io (publicó Rust 0.13.0): owner `lambda-orm`, repositorio `data-gateway`, workflow `clients-release.yml`,
  environment `crates-io`

#### 6. `pypi`

- [x] Environment creado, limitado a `main`
- [x] Sin secrets ni variables
- [x] Confianza en PyPI (usuario `lambdaorm`): <https://pypi.org/manage/project/lambdaorm-data-gateway-client/settings/publishing/>
  → owner `lambda-orm`, repositorio `data-gateway`, workflow `clients-release.yml`, environment `pypi`

#### 7. `nuget`

- [x] Environment creado, limitado a `main`
- [x] Variable `NUGET_USER`: `flaviolrita`
- [x] Confianza en NuGet: nuget.org → el usuario → *Trusted Publishing* → nueva política
  → owner `lambda-orm`, repositorio `data-gateway`, workflow `clients-release.yml`, environment `nuget`

### 2.3 lambda-orm/lambdaorm-rust

Un environment con **un solo secret**, que sirve para los 10 crates.

- [ ] Environment `crates-io`, limitado a `main`: <https://github.com/lambda-orm/lambdaorm-rust/settings/environments>

- [x] Token nuevo: <https://crates.io/settings/tokens> → *New Token*. Nombre `github-lambdaorm-rust`; scopes `publish-new` y
  `publish-update`; *Crates* vacío (todos). Anotar el vencimiento.
- [x] Secret `CARGO_REGISTRY_TOKEN` con ese valor, en el environment `crates-io` (*Add environment secret*)
- [x] Actions habilitado: <https://github.com/lambda-orm/lambdaorm-rust/settings/actions>

### 2.4 Cómo deben quedar los repositorios

Todos los environments: *Selected branches and tags* con una sola regla, la rama `main`; sin *Required reviewers* ni *Wait timer*.

**lambda-orm/data-gateway: 7 environments**

| Listo | Environment | Secrets | Variables | Confianza dada de alta en el registro | Lo usa |
| --- | --- | --- | --- | --- | --- |
| [x] | `dockerhub` | `DOCKERHUB_TOKEN` | `DOCKERHUB_USERNAME` = `flaviorita` | – | `data-gateway-image.yml`, `data-gateway-node-image.yml`, `ide-image.yml` |
| [x] | `changesets` | `CHANGESET_TOKEN` | – | – | `release.yml` |
| [ ] | `maven-central` | `MAVEN_USERNAME`, `MAVEN_PASSWORD`, `GPG_PRIVATE_KEY`, `GPG_PASSPHRASE` | – | – | `clients-release.yml` |
| [ ] | `npm` | – | – | npm: `@lambdaorm/ui` y `@lambdaorm/data-gateway-client-node` | `release.yml` |
| [x] | `crates-io` | – | – | crates.io: `lambdaorm-data-gateway-client` | `clients-release.yml` |
| [x] | `pypi` | – | – | PyPI: `lambdaorm-data-gateway-client` | `clients-release.yml` |
| [x] | `nuget` | – | `NUGET_USER` = `flaviolrita` | NuGet: `LambdaOrm.*` | `clients-release.yml` |

Secrets y variables **de repositorio**: ningún workflow los usa.

**lambda-orm/lambdaorm-rust: 1 environment**

| Listo | Environment | Secrets | Variables | Lo usa |
| --- | --- | --- | --- | --- |
| [ ] | `crates-io` | `CARGO_REGISTRY_TOKEN` | – | `release.yml`, para los 10 crates |

## 3. Qué publica cada workflow

| Repositorio | Workflow | Publica | Environment | Cuándo |
| --- | --- | --- | --- | --- |
| data-gateway | `data-gateway-image.yml` | imagen `flaviorita/data-gateway` | `dockerhub` | versión nueva en `main` |
| data-gateway | `ide-image.yml` | imagen `flaviorita/data-gateway-ide` | `dockerhub` | versión nueva en `main` |
| data-gateway | `data-gateway-node-image.yml` | imagen `flaviorita/data-gateway-node` (archivada) | `dockerhub` | a mano, desde Actions |
| data-gateway | `ide-desktop.yml` | el IDE de escritorio, release `ide-v<versión>` | – | versión nueva en `main` |
| data-gateway | `release.yml` | el pull request de versiones | `changesets` | changesets en `main` |
| data-gateway | `release.yml` | `@lambdaorm/ui` y `@lambdaorm/data-gateway-client-node` | `npm` | al mergear ese pull request |
| data-gateway | `clients-release.yml` | cliente de Rust | `crates-io` | versión nueva en `main` |
| data-gateway | `clients-release.yml` | cliente de Python | `pypi` | versión nueva en `main` |
| data-gateway | `clients-release.yml` | cliente de C# | `nuget` | versión nueva en `main` |
| data-gateway | `clients-release.yml` | cliente de Java y proveedores JPA | `maven-central` | a mano, desde Actions, con `java` |
| data-gateway | `clients-release.yml` | cliente de Go (tag) y `dgw` (release con los binarios) | – | versión nueva en `main` |
| lambdaorm-rust | `release.yml` | los 10 crates de λORM y el tag | `crates-io` | a mano, desde Actions |

Los que no tienen environment usan el `GITHUB_TOKEN` que da GitHub en cada ejecución: no se configura.
