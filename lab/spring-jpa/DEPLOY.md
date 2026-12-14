# Accesos del lab Spring

Una sección por herramienta, con todos sus datos de conexión juntos.

**Es un lab local** que corre una vez y se baja solo: `run.sh` levanta Postgres y la gateway (`compose.yaml`), corre la
tienda de Spring sobre el proveedor de la Data Gateway y sobre Hibernate, escribe el reporte y borra todo. Para que
quede arriba y conectarse, `KEEP=1`. Todo escucha solo en `127.0.0.1`. Las contraseñas y la API key de acá son
**fijas y públicas** (`.env`).

Lo que necesita (la primera vez): Docker, y el proveedor de JPA instalado en el repositorio de Maven de
`packages/client-java/scripts/mvn.sh` (`npm test` de `client-java`, o `scripts/mvn.sh -f jpa/pom.xml install`). Maven
corre en Docker.

Todos los comandos se corren desde `lab/spring-jpa`.

| Para | Comando |
| --- | --- |
| Correr todo (gateway auto, script, interactive, Hibernate, reporte) y bajarlo | `./run.sh` |
| Lo mismo con otra imagen de la gateway | `DATA_GATEWAY_IMAGE=flaviorita/data-gateway:<tag> ./run.sh` |
| Solo algunas corridas | `./run.sh gateway report` (`gateway`, `gateway-script`, `gateway-interactive`, `hibernate`, `report`) |
| Correr y **dejar arriba** Postgres y la gateway | `KEEP=1 ./run.sh` |
| Ver qué está corriendo | `docker compose ps` |
| Ver los logs de la gateway | `docker compose logs -f data-gateway` |
| Bajar todo (y borrar las bases) | `docker compose down -v` |

- **Cuándo está lista la gateway:** cuando http://127.0.0.1:19591/health responde `200`.
- **Para conectarse, `KEEP=1`:** el schema `shop` (`workspace/lambdaORM.yaml`, que no se versiona) y sus tablas los
  crea `run.sh` (las entidades de JPA → λORM → el push por la administración). El estado de λORM está en memoria (un
  tmpfs): si se recrea la gateway, volver a correr `KEEP=1 ./run.sh`.
- **Resultados:** `results/<corrida>.json` y el reporte `results/RESULT_<hora>.md` ([README.md](README.md)).

---

## Data Gateway

| Dato | Valor |
| --- | --- |
| **API REST** | http://127.0.0.1:19591/shop/execute |
| **Swagger** | http://127.0.0.1:19591/doc/ (botón **Authorize** → la key) |
| **Management** (la administración: el push del schema) | `127.0.0.1:19592` |
| **Health** | http://127.0.0.1:19591/health |
| **Schema** | `shop` (`workspace/lambdaORM.yaml`, generado por `run.sh` desde las entidades de JPA) |
| **Header** | `X-Api-Key` |
| **Transacciones interactivas** | sí, hasta 32 por credencial y 64 en total |
| **Scripts** | sí (el commit de JPA es un script) |
| **Configuración** | `data-gateway.config.yaml` |

No tiene MCP ni WebSocket, ni IDE.

### Usuarios

| Usuario | Rol | Qué puede | Key |
| --- | --- | --- | --- |
| `shop` | `shop.default.owner` | Todo el schema `shop`: lee y escribe todas las entidades | `shop-lab-api-key` (`SHOP_API_KEY` de `.env`) |

Es el único usuario: el de la aplicación de Spring (`spring.lambdaorm.gateway.api-key`).

Una consulta:

```bash
curl -s http://127.0.0.1:19591/shop/execute \
  -H 'X-Api-Key: shop-lab-api-key' -H 'Content-Type: application/json' \
  -d '{"query":"Products.map(p => [p.name, p.price]).page(1, 10)"}'
```

---

## Postgres

| Dato | Valor |
| --- | --- |
| **Host** | `127.0.0.1` |
| **Puerto** | `55462` |
| **Usuario** | `shop` |
| **Contraseña** | `shop-lab-password` |
| **Base de la gateway** | `shop` |
| **Base de Hibernate** | `shop_hibernate` (`initdb/hibernate.sql`; Hibernate crea y borra sus tablas en cada corrida) |
| **URL** | `postgresql://shop:shop-lab-password@127.0.0.1:55462/shop` |
| **Conexión de λORM** (`CNN_POSTGRES`, dentro de la red de compose) | `{"host":"postgres","port":5432,"user":"shop","password":"shop-lab-password","database":"shop"}` |

`psql` dentro del contenedor (no pide contraseña):

```bash
docker compose exec postgres psql -U shop -d shop
```

---

## Docker

| Contenedor | Qué es | Puerto |
| --- | --- | --- |
| `lambdaorm-spring-jpa-lab-postgres-1` | Postgres 16 (`shop`, `shop_hibernate`) | 55462 |
| `lambdaorm-spring-jpa-lab-data-gateway-1` | La gateway (`DATA_GATEWAY_IMAGE`, por defecto `flaviorita/data-gateway:latest`) | 19591 REST, 19592 management |

La aplicación de Spring no es un contenedor del lab: corre dentro de Maven (en Docker, red del host) mientras dura
cada corrida, en un puerto al azar.

### Si algo no anda

| Síntoma | Qué revisar |
| --- | --- |
| `run.sh` termina con los logs de la gateway | No llegó a `/health` en 60 s: `docker compose logs data-gateway` |
| Maven no encuentra `data-gateway-jpa…` | Falta instalar el proveedor: `npm test` en `packages/client-java` |
| `address already in use` | Otro lab usa 55462, 19591 o 19592: `docker ps` |
| El contexto de Spring no arranca (`BadJpqlGrammarException`) | Una `@Query` en HQL que no es JPQL ([README.md](README.md), *Findings*) |
