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
- [x] Web: portada, calendario (arrastrar para mover) con colores de cumplimiento,
      constructor de entrenos y de fuerza, sesión entreno + actividad al estilo de
      TrainingPeaks (cumplimiento, gráfico, vueltas, zonas y máximos), biblioteca de
      ejercicios y ajustes.
- [x] Zonas de FC, potencia y ritmo por disciplina (Friel, Coggan, Stryd, Karvonen, CSS o
      personalizadas) y calculadora de umbrales (20 min, rampa, CP 3/12, Stryd 3/9, CSS…).
- [x] Servidor MCP en `/mcp` (22 herramientas) con OAuth 2.1 para conectores de claude.ai.
- [x] Sincronización con Garmin Connect (no oficial, como MapRide): login con MFA, tokens
      cifrados, importación del `.fit` original cada 10 min, al abrir la app o la web y a demanda (MCP).
- [x] Calendario por semanas: la temporada con las carreras, la semana como una cordillera (una cumbre por
      día, tan alta como su carga), tarjetas con plan y hecho, resumen (CTL/ATL/TSB y por deporte), buscar, importar .fit, sincronizar, «+» en cada día y
      menú con clic derecho (editar, cortar, copiar, pegar, desvincular, eliminar).
- [x] Fuerza y movilidad: vídeo (YouTube, TikTok, Instagram) por ejercicio y por entreno, y
      modo «Iniciar entrenamiento» en la app (serie a serie, con temporizador, descansos, repeticiones y
      cargas; se puede dejar en curso y volver); al finalizar el entreno queda hecho.
- [x] Entrenos al reloj: los entrenos estructurados de carrera, bici y natación de los próximos
      14 días se crean en el calendario de Garmin Connect con objetivos absolutos (W, ppm, ritmo)
      y se actualizan o borran solos al cambiarlos en Trainiq (Ajustes → Garmin). Los de fuerza y
      movilidad van como entreno de Fuerza de Garmin: un paso por serie con el ejercicio del catálogo
      de Garmin (animación y conteo de repeticiones en el reloj), repeticiones o tiempo, peso y
      descansos. La movilidad también va como Fuerza: el deporte «Movilidad» de Garmin no lo
      admiten relojes como el Forerunner 965. Al hacerlo en el reloj, sus series se apuntan solas
      en el entreno de Trainiq.
- [x] Fuerza hecha en Trainiq, a Garmin (Configuración → Garmin, desactivado por defecto): la fuerza y
      movilidad completadas en Trainiq sin grabarlas con el reloj se suben como actividad de Fuerza con
      ejercicios, repeticiones y peso (sin pulso ni calorías; los tiempos de cada serie son estimados).
      Se espera una hora por si llega la del reloj; si llega después, se queda la del reloj y se borra
      de Garmin la que subió Trainiq. Las ya completadas se envían con «Enviar a Garmin» en la sesión
      (web y app), sin esperar y aunque la subida automática esté desactivada.
- [x] Importación automática de TrainerPlan (app de la entrenadora) por disciplina y día
      → [docs/trainerplan.md](docs/trainerplan.md).
- [x] Métricas diarias de Garmin en el calendario: sueño (horas, fases y puntuación), Body
      Battery, VFC y FC en reposo; la tarjeta se abre (web y app) con todo lo demás que da Garmin (estrés, respiración, SpO2,
      pasos, disposición para entrenar, la noche cada 5 min, 28 días de tendencia), también
      en `get_daily_metrics` del MCP.
      Hoy se actualiza cada 30 min (al abrir Inicio, si tiene más de 5) y, por la mañana, cada 10 min hasta que llega la noche;
      hoy y ayer enteros cada 2 h; 60 días al importar el histórico.
- [x] Inicio con la sesión de hoy en grande sobre el relieve en 3D de donde se entrenó (ruta animada, perfil
      y series), recuperación, semana, día y forma, en la web y en la app → [docs/inicio.md](docs/inicio.md).
- [x] Rendimiento: CP de carrera y FTP de ciclismo estimados con el modelo de potencia
      crítica, VDOT y predicciones de carrera, mejores marcas y umbrales que se actualizan
      solos con los entrenos → [docs/rendimiento.md](docs/rendimiento.md).
- [x] Calendario suscribible (.ics): enlace privado para ver entrenos (con pasos, duración y
      TSS), competiciones y notas en el Calendario de Apple, Google Calendar u Outlook
      (Configuración → Conexiones en la web; Configuración → Calendario del iPhone en la app).
      Seis semanas atrás y seis meses adelante; «Cambiar enlace» invalida el anterior.
- [x] Biblioteca de entrenos: plantillas en carpetas (carrera, bici, natación, fuerza y movilidad)
      que se arrastran a un día del calendario o se ponen con «Añadir» → «Biblioteca» (web y app).
      En el móvil (app y web), botón 📚 arriba del Calendario. Se crean también desde cero (constructor
      de pasos o de fuerza, sin fecha), y las carpetas se crean vacías, se renombran y se borran.
      Se guardan desde un entreno (clic derecho, «Guardar en la biblioteca» o 📚 en la app); las intensidades van
      relativas al umbral y la duración y el TSS se recalculan al usarlas. MCP: `list_library_workouts`,
      `schedule_library_workout`, `save_library_workout`, `create/update/delete_library_workout` y
      `create/rename/delete_library_folder`.
- [x] Tiempo en zonas por semana (FC, potencia y ritmo, por deporte): hecho frente a planificado,
      baja/media/alta y tipo de distribución en Semana (web y app), y las últimas 12 semanas en Forma.
      Lo de cada actividad se guarda (`activity_zone_times`) y se rehace si cambian umbrales o zonas.
- [x] Cumplimiento por pasos: pestaña «Pasos» en la sesión (web y app) con cada paso planificado
      frente a lo hecho (emparejado con las vueltas del reloj o por tiempo), la media, el % del
      tiempo en el objetivo y una nota global; también en Atleta IA y en `get_activity`.
- [x] Tiempo (Open-Meteo, sin clave): previsión por horas del entreno de fuera de hoy en Inicio (web
      y app), en el correo diario y en el aviso de la mañana, con consejos (lluvia, calor, frío,
      viento), y la previsión de las carreras de los próximos 14 días en su lugar. Localidad en
      Configuración → Cuenta (solo la ciudad). MCP: `get_weather`.
- [x] Plan de avituallamiento de cada carrera (y propuesto en los entrenos de más de 90'): hidratos,
      líquido y sodio por hora según la duración y el calor previsto, plan minuto a minuto y qué
      llevar con los productos del atleta (Configuración → Avituallamiento). MCP:
      `get_fueling_plan` y `set_fueling_plan`.
- [x] Avisos inteligentes (fatiga, rampa de CTL, afinar antes de la carrera A, entrenos clave sin
      hacer, tiempo de mañana, material y Garmin sin sincronizar): tarjetas arriba en Inicio, un aviso
      al día en el móvil (19:00 por defecto) y cada uno se puede apagar (Configuración → Avisos).
      MCP: `get_alerts`.
- [x] App de iOS (Expo / React Native): hoy, calendario, crear y editar entrenos, feedback, actividades → [docs/movil.md](docs/movil.md).
- [x] Coach: seguimiento del «cerebro» (repo de GitHub en Markdown) y tareas de coach en Claude con el conector MCP → [docs/coach.md](docs/coach.md).

## Estructura

```
packages/core     Dominio puro (zod + cálculos), compartido por todo
packages/client   Cliente HTTP tipado de la API (web y móvil)
apps/api          API REST + MCP + sirve la web compilada (una sola imagen)
apps/web          Web (React + Vite)
apps/mobile       App de iOS (Expo + Expo Router)
apps/garmin-bridge  Puente Python con Garmin Connect (sidecar sin estado)
docs/             Arquitectura, modelo de datos, MCP, móvil y roadmap
```

Ver [docs/arquitectura.md](docs/arquitectura.md) y [docs/mcp.md](docs/mcp.md).

## Desarrollo

Requisitos: Node 22 y pnpm 10 (`corepack enable`).

```bash
pnpm install
pnpm --filter @trainiq/api seed:demo   # opcional: usuario demo@trainiq.local / demodemo
pnpm dev                               # API en :8080 y web en :5173
```

Garmin en local (opcional): arrancar el puente y apuntar la API a él.

```bash
cd apps/garmin-bridge && python -m venv .venv && .venv/bin/pip install -e '.[dev]'
.venv/bin/python -m garmin_bridge                 # :8081
TRAINIQ_GARMIN_BRIDGE_URL=http://127.0.0.1:8081 pnpm dev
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
| `TRAINIQ_PUBLIC_URL` | URL pública (`https://trainiq.pliksys.com`) que anuncia la metadata OAuth del MCP. |
| `TRAINIQ_CORS_ORIGINS` | Orígenes permitidos, separados por comas (solo si la web va aparte). |
| `TRAINIQ_GARMIN_BRIDGE_URL` | URL del puente de Garmin (`http://127.0.0.1:8081`). Sin ella no hay Garmin. |
| `TRAINIQ_ENCRYPTION_SECRET` | Clave (≥ 32) con la que se cifran los tokens de Garmin. Obligatoria en producción con el puente. |
| `TRAINIQ_GARMIN_SYNC_MINUTES` | Cada cuánto se sincroniza a todos (10; `0` = solo a mano). |
| `TRAINIQ_TRAINERPLAN_API_URL` | URL base de la API de TrainerPlan (por defecto `https://api.trainerplan.co/api/v1`; `off` la desactiva) → [docs/trainerplan.md](docs/trainerplan.md). |
| `TRAINIQ_TERRAIN_URL` | Teselas de relieve del fondo de Inicio y Calendario (por defecto, Terrain Tiles en AWS; `off` lo quita) → [docs/inicio.md](docs/inicio.md). |
| `TRAINIQ_STRAVA_CLIENT_ID` / `TRAINIQ_STRAVA_CLIENT_SECRET` | Aplicación de Strava para usarla como aviso de actividades nuevas → [docs/strava.md](docs/strava.md). |
| `PORT` | Puerto (8080). |

El primer usuario que se registra es el dueño; después el registro queda cerrado.

## Despliegue

Imagen `ghcr.io/pliksys/trainiq:<versión>` (API + MCP + web en el puerto 8080) y
`ghcr.io/pliksys/trainiq-garmin-bridge:<versión>` (sidecar), publicadas por la CI al
subir `version` en el `package.json` raíz y fusionar en `master`
(la CI crea el tag y la release `vX.Y.Z`). Se despliega en el clúster de Pliksys con
el chart `charts/trainiq` de `Pliksys/helm` (PostgreSQL con CloudNativePG y secretos en
1Password). Ver [docs/despliegue.md](docs/despliegue.md).
