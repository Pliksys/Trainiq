# Arquitectura

## Decisiones

- **TypeScript en todo** (API, web, móvil, MCP). El dominio vive una sola vez en
  `packages/core` y lo usan el servidor (para calcular), la web (para estimar en vivo
  mientras se construye un entreno) y, más adelante, la app móvil.
- **Un único servicio** (`apps/api`) que expone la API REST, el MCP en `/mcp` y sirve la
  web. En un clúster casero es una imagen, un Deployment y un Ingress; si un día hace falta
  separar, el MCP solo depende de la capa de servicios.
- **PostgreSQL** (CloudNativePG en el clúster; el almacenamiento es NFS, así que nada de
  SQLite). En desarrollo y tests, **PGlite** (PostgreSQL en WebAssembly) con las mismas
  migraciones: los tests de integración corren sin Docker.
- **Drizzle ORM** con migraciones SQL versionadas en `apps/api/drizzle/`.
- **Capa de servicios** (`apps/api/src/services`): toda la lógica. Las rutas REST y las
  herramientas MCP son envoltorios finos que validan con los esquemas de `core`.

```
            ┌──────────── apps/api (Fastify) ───────────┐
web ───────►│ /api/*  (JWT)      ┐                      │
móvil ─────►│                    ├─► services ─► Drizzle ─► PostgreSQL
IA (MCP) ──►│ /mcp    (tiq_...)  ┘      ▲                │
            │ /  (web estática)         │ core (TSS, PMC, │
            └───────────────────────────┴─ estimaciones) ─┘
                                 │ services/garmin.ts (HTTP, 127.0.0.1)
                                 ▼
                   apps/garmin-bridge (Python, sidecar) ──► Garmin Connect
```

- **Garmin no oficial con un puente Python**: el login de Garmin (SSO, MFA, huella TLS)
  lo resuelve la librería `garminconnect`, la misma que usa MapRide; portarla a TS sería
  frágil. El puente **no tiene estado**: recibe los tokens en cada llamada y devuelve los
  renovados. La API los guarda cifrados (AES-256-GCM, mismo formato que el `crypto.py` de
  MapRide, contexto `garmin:<userId>`), y el estado del MFA viaja cifrado al navegador
  (10 min), así que nada queda a medias en el servidor.

## Modelo de datos

| Tabla | Qué guarda |
|---|---|
| `users` | Atleta y sus umbrales: FTP, LTHR, FC máx/reposo, ritmo umbral (s/km), CSS (s/100 m), peso, zona horaria. |
| `api_tokens` | Tokens del MCP (`tiq_…`), solo el hash SHA-256: personales (sin caducidad) o de acceso OAuth (`client_id`, 1 h). |
| `oauth_clients` | Apps registradas por OAuth (registro dinámico): nombre y `redirect_uris`. |
| `oauth_codes` | Códigos de autorización (hash, PKCE, 10 min, un solo uso). |
| `oauth_refresh_tokens` | Tokens de refresco OAuth (hash, 90 días, rotan). |
| `workouts` | Entreno del calendario: deporte, fecha, `structure` (pasos) o `strength` (bloques) en JSONB, valores planificados (duración, distancia, TSS, IF), actividad vinculada y feedback (RPE, sensaciones, notas). |
| `activities` | Actividad realizada (fit / garmin / manual): métricas resumen, TSS + método, vueltas (JSONB). |
| `activity_streams` | Series a ~1 Hz (FC, potencia, velocidad, cadencia, altitud, distancia, GPS) aparte para no cargarlas al listar. |
| `events` | Competiciones y otros eventos (prioridad A/B/C). |
| `strava_connections` | Atleta de Strava de cada usuario, solo para recibir el aviso de actividades nuevas (webhook) y sincronizar Garmin al momento. |
| `garmin_uploads` | Sesiones de fuerza y movilidad que Trainiq ha subido a Garmin como actividad: para no reimportarlas y quitarlas si llega la del reloj. |
| `garmin_connections` | Conexión con Garmin por usuario: tokens cifrados, estado (`connected` / `reauth`), última sincronización, error e importadas, y la condición según Garmin (`fitness`: VO₂máx, estado y carga de entrenamiento). |
| `exercises` | Catálogo de fuerza: global (`owner_id` nulo, sembrado al arrancar desde `src/data/exercises.ts`) o propio del usuario. |

Un entreno planificado se considera **hecho** cuando tiene `activity_id`. Al importar una
actividad se vincula sola al primer entreno de ese día y familia de deporte sin actividad.

## Entrenos estructurados (`core/src/structure.ts`)

```ts
{ primaryMetric: "power" | "heart_rate" | "pace" | "rpe",
  items: [ Step | { type: "repeat", count, steps: Step[] } ] }

Step = { type: "step", kind: "warmup"|"active"|"recovery"|"rest"|"cooldown"|"other",
         duration: {type:"time",seconds} | {type:"distance",meters} | {type:"open"},
         target?: { metric, unit, low, high }, secondaryTarget?, notes? }
```

Las intensidades son **relativas al umbral** (`pct_ftp`, `pct_lthr`,
`pct_threshold_pace`, `pct_css`…) para que el entreno siga valiendo si cambia el umbral;
también se admiten absolutos (`watts`, `bpm`, `pace`), `rpe` y `zone`. De la estructura se
estiman duración, distancia, IF y TSS (`estimateStructure`).

## Fuerza (`core/src/strength.ts`)

Entreno = bloques. Bloque `single` (un ejercicio, series en orden), `superset` o
`circuit` (en la ronda *r* se hace la serie *r* de cada ejercicio). Cada serie: reps,
tiempo o distancia; carga en kg, % 1RM, RIR o peso corporal; RPE, tempo y descanso.
`summarizeStrength` da duración estimada, series, repeticiones y tonelaje.

Cada ejercicio puede ir `perDumbbell` (los kg son de cada mancuerna y se usan dos: el volumen
cuenta ×2) y `perSide` (repeticiones por lado: repeticiones y volumen ×2). Al añadirlo, los
valores salen del catálogo (`entryDefaults`: mancuernas y bilateral → por mancuerna;
unilateral → por lado) y se cambian en el constructor.

Sesión hecha (`core/src/strengthStats.ts`, `GET /api/workouts/:id/strength`, MCP
`get_strength_session`): lo apuntado en el modo entrenamiento (o lo planificado si no se
apuntó; si en la sesión se añadieron, quitaron u ordenaron ejercicios o series, el resultado
guarda la estructura hecha en `strengthResult.workout` y manda sobre la planificada:
`performedStrength`, `core/src/strengthSession.ts`), volumen, reparto por músculo (principales enteros, secundarios a la mitad) y por
rangos de repeticiones, y récords por ejercicio frente a las sesiones anteriores (peso,
1RM estimado con Epley hasta 12 repeticiones y volumen de la serie; sin historial no hay
récords). El mapa muscular (`core/src/bodyMap.ts`, frente y espalda, hombre y mujer según el
perfil) usa los trazados de react-native-body-highlighter (MIT, licencia en
`core/src/bodyShapes.ts`); lo pintan la web y la app.

Imágenes de los ejercicios: las del catálogo son animaciones (GIF) de ExerciseDB, versión gratuita
de AscendAPI (https://oss.exercisedb.dev: uso personal y no comercial, citando a AscendAPI,
como hacen la web y la app en la ficha). Se enlazan desde su servidor (no se copian al repo,
que es público); el mapeo está en `apps/api/src/data/exerciseImages.ts` (`exercises.images`).
El usuario puede poner a cualquier ejercicio otra animación de ExerciseDB (buscador:
`GET /api/exercises/gif-search?q=`, en local sobre el índice de sus 1.500 ejercicios de
`apps/api/src/data/exercisedbIndex.ts`, porque su API tiene límites estrictos; entiende algunas
palabras en español) o su imagen o GIF
por URL (`PUT /api/exercises/:id/image`, en `exercise_videos.image_url`, junto a su vídeo).

Catálogo: los ejercicios de Trainiq (`data/exercises.ts`) y los de MoveKit (`data/movekitExercises.ts`,
ids `mk-…`, generado con `src/scripts/movekit-catalogo.ts`), con sus nombres, alias y resumen en
español. Son datos CC BY 4.0: se cita a MoveKit en la ficha y en la biblioteca. En las búsquedas van
detrás de los de Trainiq, y Coach › Planificar solo recibe los que el atleta ya usa.
Los vídeos y pósteres de MoveKit **no** entran en esa licencia: las vistas previas con marca de agua
son solo para evaluarlos. Hay una prueba temporal, apagada por defecto y solo para el admin que la
activa (Admin › Sistema, `users.movekit_preview`, `GET/PUT /api/admin/movekit-preview`): enlaza a
`previews.movekit.com` sin copiar nada. Si se compra un pack, nunca en el repo (es público) ni con
URL pública: servirlo con sesión iniciada.

Historial, progreso y récords de un ejercicio: `GET /api/exercises/:id/history` (`exerciseHistory`).

## Zonas (`core/src/zones.ts`)

- Tres tipos: FC, potencia y ritmo. Cada uno tiene una configuración **por defecto** (sus
  umbrales son las columnas del perfil: `ftp`, `lthr`, `max_hr`, `rest_hr`,
  `threshold_pace`, `css`) y **disciplinas** con sus propios umbrales, en `users.zones`
  (JSONB).
- `resolveThresholds(perfil, zonas, deporte)` da los umbrales efectivos de un deporte: su
  disciplina, o la de su familia (BTT → ciclismo, caminar → carrera), o el valor por defecto.
  El FTP por defecto **solo** vale para ciclismo: correr con potencia (Stryd) exige la
  disciplina Carrera con su CP, y entonces el TSS de carrera se calcula por potencia.
- Modelos: Friel (FC carrera/bici y ritmo), Coggan (FC y potencia), % FC máx, Karvonen,
  Stryd, polarizado de 3 zonas, CSS de natación y personalizado (% del umbral).
- `THRESHOLD_FORMULAS`: estimación de umbrales a partir de tests (FTP 20 min/rampa/8 min,
  CP de 2 parámetros 3/12 y Stryd 3/9, LTHR de Friel, FC máx por edad, Riegel, CSS).
- Los pasos con objetivo «zona» usan el centro de la zona del atleta para estimar el TSS.

## Métricas (`core/src/metrics.ts`)

- **TSS** de una actividad, con el mejor dato disponible: potencia normalizada / FTP
  (bici), ritmo / ritmo umbral (carrera, rTSS sin desnivel), velocidad / CSS con IF³
  (natación, con el tiempo nadando: sin los descansos entre series, como TrainingPeaks), pulso muestra a muestra / LTHR (hrTSS), RPE, o estimado.
- **PMC**: CTL (42 d), ATL (7 d), TSB = CTL − ATL del día anterior. Se calcula al vuelo
  con 180 días de calentamiento; los días futuros se proyectan con el TSS planificado.
- Cambiar umbrales permite recalcular el TSS histórico (`POST /api/me/recompute-tss`).

## Autenticación

- Web y móvil: email + contraseña (bcrypt) → JWT de 30 días.
- MCP: OAuth 2.1 con PKCE para conectores (claude.ai) o token personal `tiq_…` para
  scripts; ambos revocables en Configuración → IA (MCP). Detalle en `docs/mcp.md`.
- Expuesta a internet por Cloudflare: límite de intentos por IP en login, registro y OAuth.
- El primer registro crea al dueño; después el registro se cierra salvo
  `TRAINIQ_ALLOW_SIGNUP=true`. Todo está aislado por `user_id`.
