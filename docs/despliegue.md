# Despliegue

Trainiq corre en el clúster de Pliksys (Argo CD, GitOps en `Pliksys/helm`):

- Chart propio `charts/trainiq` y app `apps/trainiq` (namespace `trainiq`).
- Una imagen: `ghcr.io/pliksys/trainiq:<versión>` con API, MCP (`/mcp`) y web, puerto 8080,
  usuario sin privilegios (uid 1000) y sistema de ficheros de solo lectura.
- PostgreSQL con CloudNativePG (`trainiq-db`); la app lee la `uri` del Secret
  `trainiq-db-app` y aplica las migraciones al arrancar. Copia diaria con `pg_dump` a un PVC.
- Interno: `https://trainiq.pliksys.com` (LAN y VPN).

## Primera puesta en marcha

1. **1Password** (vault `kubernetes`): item `trainiq` de tipo *Credencial de API* con
   `credential` = 32+ caracteres aleatorios (firma de sesiones). El item `ghcr-pull` ya
   existe (lo usa MapRide).
2. **Imagen**: merge a `master` en este repo y crear el tag `v0.1.0`; la CI publica
   `ghcr.io/pliksys/trainiq:0.1.0` (`linux/amd64`).
3. **Pliksys/helm**: merge del PR con `charts/trainiq` y `apps/trainiq` (el merge a
   `main` despliega). Comprobar la app en Argo CD.
4. Abrir `https://trainiq.pliksys.com` y registrarse: el primer usuario es el dueño y el
   registro se cierra.
5. Ajustes → umbrales (FTP, LTHR, ritmo umbral, CSS) y crear un token para el MCP.

## Nuevas versiones

1. Tag `vX.Y.Z` en este repo → la CI publica la imagen.
2. En `Pliksys/helm`: subir `appVersion` (y `version`) en `charts/trainiq/Chart.yaml`.
