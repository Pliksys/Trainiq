# Despliegue

Trainiq corre en el clúster de Pliksys (Argo CD, GitOps en `Pliksys/helm`):

- Chart propio `charts/trainiq` y app `apps/trainiq` (namespace `trainiq`).
- Imagen `ghcr.io/pliksys/trainiq:<versión>` con API, MCP (`/mcp`) y web, puerto 8080,
  usuario sin privilegios (uid 1000) y sistema de ficheros de solo lectura.
- Sidecar `ghcr.io/pliksys/trainiq-garmin-bridge:<versión>` en el mismo pod, solo en
  `127.0.0.1:8081`: habla con Garmin Connect. No guarda nada: los tokens viven cifrados en
  PostgreSQL con la clave del item `trainiq-garmin`.
- PostgreSQL con CloudNativePG (`trainiq-db`); la app lee la `uri` del Secret
  `trainiq-db-app` y aplica las migraciones al arrancar. Copia diaria con `pg_dump` a un PVC.
- `https://trainiq.pliksys.com`: en la LAN/VPN por el entrypoint interno y desde internet
  por Cloudflare (entrypoint `public`, ver `docs/traefik.md` en `Pliksys/helm`).
  `publicUrl` del chart → `TRAINIQ_PUBLIC_URL` (URL anunciada en la metadata OAuth).

## Primera puesta en marcha

1. **1Password** (vault `kubernetes`): item `trainiq` de tipo *Credencial de API* con
   `credential` = 32+ caracteres aleatorios (firma de sesiones). El item `ghcr-pull` ya
   existe (lo usa MapRide). Item `trainiq-garmin`, también *Credencial de API*, con
   `credential` = 32+ caracteres aleatorios (cifra los tokens de Garmin; si se pierde hay
   que volver a conectar Garmin).
2. **Imagen**: merge a `master` en este repo con `version` 0.1.0 en `package.json`; la CI
   crea la release `v0.1.0` y publica
   `ghcr.io/pliksys/trainiq:0.1.0` y `ghcr.io/pliksys/trainiq-garmin-bridge:0.1.0` (`linux/amd64`).
3. **Pliksys/helm**: merge del PR con `charts/trainiq` y `apps/trainiq` (el merge a
   `main` despliega). Comprobar la app en Argo CD.
4. Abrir `https://trainiq.pliksys.com` y registrarse: el primer usuario es el dueño y el
   registro se cierra.
5. Configuración → umbrales (FTP, LTHR, ritmo umbral, CSS) y añadir el conector MCP en Claude
   (`docs/mcp.md`).
6. Configuración → Garmin Connect: correo, contraseña y, si lo pide, el código de verificación.
   Importa los últimos 30 días; para más historia, «Importar historial».

## CI

El repo es **público**: todos los jobs corren en runners de GitHub (`ubuntu-latest` y, para
iOS, `macos-latest`), que son gratis en repos públicos. **Nada corre en los runners del
clúster** (`skynet`): así el código de un PR ajeno nunca se ejecuta dentro del clúster.
Salvaguardas del repo: aprobación obligatoria de los workflows de PRs externos (Settings →
Actions), permisos mínimos por job (`packages: write` solo en el de las imágenes) y los
secretos no llegan nunca a PRs de forks. La build de iOS va por defecto en un Mac de GitHub
(*builder = github*, o la variable `IOS_BUILDER`); *builder = eas* usa los servidores de Expo
(cupo mensual del plan gratuito).

## Nuevas versiones

1. PR que sube `version` en el `package.json` de la raíz (semver) y merge a `master`. La
   CI ve que no existe el tag `vX.Y.Z`, publica las dos imágenes con esa versión y crea
   el tag y la release con notas automáticas, y lanza la build de iOS de esa misma versión
   a TestFlight (`ios-testflight.yml` sobre el tag). Sin cambio de versión, cada merge solo
   publica `:sha-<commit>`. (Un tag `vX.Y.Z` empujado a mano también publica las imágenes.)
2. Se despliega sola: el job `deploy` de la CI abre en `Pliksys/helm` el PR que sube
   `appVersion` (y `version`) en `charts/trainiq/Chart.yaml` y lo fusiona cuando pasa su CI;
   helm pide a Argo CD refrescar y comprueba el despliegue (y abre un PR de reversión si
   falla). Hace falta el secreto `HELM_DEPLOY_TOKEN` (sin él, el job avisa y hay que subir
   `appVersion` a mano). Unos 6-7 min desde que se fusiona el PR de la versión.
3. Dependencias de las imágenes: el PR de Renovate con `release:patch` ya sube la versión patch
   (`bumpVersions` en `renovate.json`), así que al fusionarse sigue el mismo camino, sin app de iOS.
   La CI no hace commits en `master`: está protegida y solo admite PRs con `test` y `smoke` en verde.
