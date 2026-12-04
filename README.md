# Trainiq

Plataforma de planificación y análisis de entrenamiento al estilo TrainingPeaks:
calendario de entrenos y eventos, constructor de entrenos estructurados (carrera,
ciclismo, natación y más), constructor de fuerza con base de datos de ejercicios,
análisis de actividades (.fit / Garmin) y portada con fitness, fatiga y forma.
Incluye un servidor **MCP** para que una IA lea los datos, analice y cree entrenos.

## Estado

Fase 1 (este repo, hoy):

- [x] Dominio compartido: deportes, estructura por pasos, fuerza, TSS y PMC (CTL/ATL/TSB).
- [x] API (Fastify + PostgreSQL) con usuarios, tokens personales y todos los recursos.
- [x] Importación de ficheros `.fit` (Garmin, Wahoo, Coros, Zwift…) con TSS por potencia,
      ritmo, natación, pulso o RPE, y vinculación automática con el entreno planificado.
- [x] Web: portada, calendario (arrastrar para mover), constructor de entrenos, constructor
      de fuerza, actividades con gráficos y vueltas, biblioteca de ejercicios y ajustes.
- [x] Servidor MCP en `/mcp` (18 herramientas).
- [ ] Sincronización automática con Garmin Connect → [roadmap](docs/roadmap.md).
- [ ] App móvil (Expo / React Native) → [roadmap](docs/roadmap.md).

## Estructura

```
packages/core     Dominio puro (zod + cálculos), compartido por todo
packages/client   Cliente HTTP tipado de la API (web y móvil)
apps/api          API REST + MCP + sirve la web compilada (una sola imagen)
apps/web          Web (React + Vite)
docs/             Arquitectura, modelo de datos, MCP y roadmap
```

Ver [docs/arquitectura.md](docs/arquitectura.md) y [docs/mcp.md](docs/mcp.md).

## Desarrollo

Requisitos: Node 22 y pnpm 10 (`corepack enable`).

```bash
pnpm install
pnpm --filter @trainiq/api seed:demo   # opcional: usuario demo@trainiq.local / demodemo
pnpm dev                               # API en :8080 y web en :5173
```

Sin `DATABASE_URL`, la API usa PostgreSQL embebido (PGlite) en `apps/api/data/`: no hace
falta instalar nada. Con `DATABASE_URL=postgres://...` usa un PostgreSQL real.

```bash
pnpm typecheck && pnpm test && pnpm build
```

Tras cambiar `apps/api/src/db/schema.ts`: `pnpm --filter @trainiq/api db:generate` y
commitear la migración de `apps/api/drizzle/`. Se aplican solas al arrancar.

## Configuración (variables de entorno de la API)

| Variable | Descripción |
|---|---|
| `DATABASE_URL` | `postgres://...` (en el clúster, la `uri` del Secret de CloudNativePG). |
| `TRAINIQ_JWT_SECRET` | Secreto de las sesiones (≥ 32 caracteres). **Obligatorio** en producción. |
| `TRAINIQ_ALLOW_SIGNUP` | `true` para permitir registros después del primer usuario. |
| `TRAINIQ_WEB_DIR` | Carpeta de la web compilada (en la imagen, `/app/web`). |
| `TRAINIQ_CORS_ORIGINS` | Orígenes permitidos, separados por comas (solo si la web va aparte). |
| `PORT` | Puerto (8080). |

El primer usuario que se registra es el dueño; después el registro queda cerrado.

## Despliegue

Imagen única `ghcr.io/pliksys/trainiq:<versión>` (API + MCP + web en el puerto 8080),
publicada por la CI al crear un tag `vX.Y.Z`. Se despliega en el clúster de Pliksys con
el chart `charts/trainiq` de `Pliksys/helm` (PostgreSQL con CloudNativePG y secretos en
1Password). Ver [docs/despliegue.md](docs/despliegue.md).
