# CLAUDE.md

Trainiq: planificación y análisis de entrenamiento (estilo TrainingPeaks) con web, futura
app móvil y servidor MCP. Monorepo pnpm en TypeScript. Idioma del repo: español (UI,
docs, comentarios y commits en imperativo).

## Mapa

- `packages/core` — dominio puro: esquemas zod, constructor por pasos, fuerza, TSS, PMC,
  fechas. Sin dependencias de servidor ni de navegador. Toda regla de cálculo va aquí.
- `packages/client` — cliente HTTP tipado (web y móvil). Sus tipos reflejan las
  respuestas de la API: si cambia una respuesta, actualizarlos.
- `apps/api` — Fastify + Drizzle. `src/services/*` tiene la lógica; `src/app.ts` (REST) y
  `src/mcp/server.ts` (MCP) solo validan y llaman a servicios. Toda consulta filtra por
  `ctx.userId`.
- `apps/web` — React + Vite + TanStack Query + Recharts.
- `apps/mobile` — app de iOS con Expo SDK 58 + Expo Router (`docs/movil.md`). Dependencias
  nativas con las versiones de `expo/bundledNativeModules.json`. Sin `ios/` en git (CNG).
- `apps/garmin-bridge` — puente Python sin estado con Garmin Connect (`garminconnect`,
  como MapRide). La API lo llama desde `services/garmin.ts`; tokens cifrados con `crypto.ts`.
- `apps/web-e2e` — pruebas de la web en un navegador (Playwright), en escritorio y móvil. Van en el
  job `smoke` de la CI. Pantalla nueva de la web: añadirla a `tests/pantallas.spec.ts` (`docs/web-e2e.md`).
- `DESIGN.md` — guía de diseño (colores, tipografía, iconos, tarjetas, qué sí y qué no) para toda
  pantalla nueva de la web o la app. Leerla antes de tocar interfaz.
- `docs/` — arquitectura, MCP, roadmap, despliegue, coach (`docs/coach.md`: cerebro y prompts del MCP),
  TrainerPlan (`docs/trainerplan.md`: importación de los entrenos de la entrenadora),
  MapRide (`docs/mapride.md`: entrenos de bici para la app de rodillo, por OAuth),
  correo diario (`docs/correo.md`: entreno del día por SMTP con Resend),
  Atleta IA (`docs/ia.md`: análisis de forma, semana y actividades con la API de Anthropic),
  material (`docs/material.md`: zapatillas y neumáticos con sus km),
  nutrición (`docs/nutricion.md`: diario de comidas, Ciqual, Open Food Facts y recetas),
  Inicio (`docs/inicio.md`: la sesión de hoy, el relieve 3D de fondo y de dónde salen sus datos),
  calendario (`docs/calendario.md`: la semana como cordillera, la temporada y las demás semanas),
  peso y báscula Xiaomi (`docs/bascula.md`: lectura por Bluetooth, composición estimada),
  admin (`docs/admin.md`: plataforma cerrada, invitaciones, rol de admin y gestión de usuarios),
  agentes (`docs/agentes.md`: Claude probando la app en iPhone simulados, a mano)
  y la web en un navegador (`docs/web-e2e.md`).

## Comandos

```bash
pnpm install
pnpm typecheck && pnpm test && pnpm build    # lo mismo que la CI
pnpm --filter @trainiq/api seed:demo          # demo@trainiq.local / demodemo
pnpm dev                                      # API :8080 (PGlite) + web :5173
pnpm --filter @trainiq/mobile start           # app de iOS con Expo Go
pnpm --filter @trainiq/api db:generate        # tras cambiar src/db/schema.ts
pnpm --filter @trainiq/web build && pnpm --filter @trainiq/web-e2e e2e   # web en el navegador
cd apps/garmin-bridge && pip install -e '.[dev]' && pytest -q   # puente de Garmin
```

Los tests de la API usan PGlite en memoria (sin Docker). La prueba de la imagen de
producción contra PostgreSQL real se puede hacer arrancando `apps/api/dist/server.mjs`
fuera del repo con `DATABASE_URL=postgres://...`.

## Reglas

- Migraciones: nunca editar una ya commiteada; generar una nueva.
- Ids del catálogo de ejercicios (`apps/api/src/data/exercises.ts`) estables: los entrenos
  de fuerza los referencian.
- Nada de secretos en git. En producción, `TRAINIQ_JWT_SECRET` y la base de datos llegan
  por Secret (1Password + External Secrets en `Pliksys/helm`).
- Herramientas MCP nuevas: anotar `readOnlyHint`/`destructiveHint` y documentarlas en
  `docs/mcp.md`.
- Versiones de dependencias fijadas (sin `^`).
- Versión única para web, API y app de iOS: la del `package.json` raíz (la app la lee en
  `apps/mobile/app.config.js`). Releases: subirla en un PR; al fusionar, la CI publica las
  imágenes, crea el tag y la release y lanza la app de iOS (`.github/workflows/ci.yaml`): si no cambia
  nada nativo, actualización en caliente (EAS Update, `docs/movil.md`); si no, build a TestFlight. Y la despliega sola: el job `deploy`
  abre en `Pliksys/helm` el PR que sube `appVersion`, lo fusiona al pasar su CI y helm la
  comprueba (y revierte si falla). No hace falta tocar helm salvo para cambiar values.
- Dependencias: Renovate (`renovate.json`) abre los lunes un PR con las minor/patch y lo
  fusiona solo si pasa toda la CI, incluido el job `smoke` (arranca las imágenes contra
  PostgreSQL y prueba la web en un navegador). Si cambian dependencias de las imágenes (PR con etiqueta `release:patch`),
  el propio PR sube la versión patch (`bumpVersions`) y, al fusionarse, la CI publica imágenes y release (sin build de iOS) y
  la despliega: PR de `appVersion` en Pliksys/helm (secreto `HELM_DEPLOY_TOKEN`), que
  helm comprueba y revierte si falla (`docs/despliegues.md` en Pliksys/helm).
  Expo/React Native y versiones mayores: PR aparte para revisar (`npx expo install --fix`).
  Si un cambio rompe el smoke, arreglarlo: es lo que deja pasar las actualizaciones.

## Infraestructura

Se despliega en el clúster de Pliksys, gestionado por GitOps en `Pliksys/helm` (privado).
Antes de tocar despliegue, red, DNS, secretos o almacenamiento, usar la skill
`infra-pliksys` o leer `plugins/infra-pliksys/skills/infra-pliksys/SKILL.md` de ese repo
(añadirlo a la sesión si falta). Nunca secretos en git; nada de `kubectl apply`.
