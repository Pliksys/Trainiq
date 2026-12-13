# Atleta IA

Análisis escritos por Claude dentro de Trainiq, con la API de Anthropic y la clave del
servidor (se paga por uso). Son de solo lectura: la IA no tiene herramientas, no cambia el
calendario ni el cerebro y sus recomendaciones son propuestas.

| Dónde | Tipo (`kind`) | Referencia | Cuándo se genera |
| --- | --- | --- | --- |
| Forma (Hoy › Forma) | `form` | hoy | al abrir la pantalla, si no hay o los datos cambiaron |
| Esta semana | `week` | lunes de la semana | al abrir la pantalla, ídem |
| Actividad («Atleta IA») | `activity` | id de la actividad | al importarse sola de Garmin (y su resumen va en el aviso «Actividad cargada») o al abrirla |
| Correo diario | `daily` | día | al enviar el correo (bloque «Consejo de Atleta IA») |

## Cómo funciona

- `apps/api/src/services/insights.ts` calcula, sin IA, lo que muestran Forma y Esta semana
  (`GET /api/form`, `GET /api/week`): estado según el TSB, frase de resumen, proyección hasta
  los eventos con lo planificado y si se llega en el rango bueno (`packages/core/src/form.ts`),
  recuperación de Garmin y carga por deporte.
- `apps/api/src/services/ai.ts` monta el contexto con esos mismos datos (y, en la actividad,
  sus vueltas, lo planificado y sesiones parecidas) más extractos del cerebro (bloque actual,
  última revisión, decisiones, objetivos, salud) y pide a Claude un JSON
  `{ summary, body, coachNote }` (salida estructurada).
- Modelo `claude-opus-5-5` con esfuerzo `medium`, caché del prompt de sistema y del cerebro, y
  `fallbacks: "default"` (si el modelo declina por sus filtros, la API reintenta con otro).
- Cada análisis se guarda en `ai_analyses` con un hash de sus datos. `GET /api/ai/analysis`
  devuelve el guardado y si está desfasado; la web y la app lo piden con `POST` solo si no hay
  o cambió, y «↻ Actualizar» lo rehace (`force`). Así no se paga cada vez que se abre una
  pantalla. Qué cuenta para el hash (`hashInput` en `services/ai.ts`):
  - Actividad: la actividad y lo planificado (no la fecha de hoy, los días a la próxima
    carrera, la forma de hoy ni el W/kg, que sale del peso actual).
  - Semana: sus datos, sin la fecha de hoy.
  - Forma y consejo del día (uno por día): la forma en enteros, los eventos con su TSB
    proyectado, las noches (sueño y VFC), la carga y el plan; no la FC en reposo ni la Body
    Battery de hoy, que Garmin refina y Trainiq relee cada 2 h, ni la curva diaria del PMC.
  - Los hashes llevan prefijo de versión (`v3:`); los guardados con uno anterior se dan por
    buenos una vez y se actualizan, sin rehacer el análisis.
  - Lo que se genera solo: el análisis de cada actividad importada en segundo plano (como mucho
    tres por pasada, para el aviso) y el consejo del día del correo. Planificar y «Crear mi
    cerebro» solo con su botón.
- Las llamadas a la API van en streaming (`client.beta.messages.stream(...).finalMessage()`):
  Planificar y «Crear mi cerebro» piden hasta 32.000 tokens de salida y el SDK rechaza esas
  peticiones sin streaming («Streaming is required for operations that may take longer than
  10 minutes»).
- Cada llamada queda en `ai_usage` (tokens): Configuración › IA muestra el consumo del mes y
  su coste aproximado. Límite de llamadas por usuario en 24 h (30 por defecto).
- Cada usuario puede apagarla en Configuración › IA (`users.ai_enabled`).

API: `GET /api/ai` (estado y consumo), `PUT /api/ai` `{ enabled }`,
`GET /api/ai/analysis?kind=&ref=`, `POST /api/ai/analysis` `{ kind, ref?, force? }`.

## Configuración

| Variable | Uso |
| --- | --- |
| `TRAINIQ_ANTHROPIC_API_KEY` | Clave de la API de Anthropic. Sin ella, la IA sale como no disponible. |
| `TRAINIQ_AI_MODEL` | Modelo por defecto para analizar (por defecto `claude-opus-5-5`). |
| `TRAINIQ_AI_PLAN_MODEL` | Modelo por defecto para planificar y crear el cerebro (por defecto `claude-opus-5-5`). |
| `TRAINIQ_AI_SERVER_KEY_USERS` | Correos (separados por comas) que pueden usar la clave del servidor. Vacío: solo el dueño (el primer usuario registrado). |
| `TRAINIQ_AI_DAILY_LIMIT` | Análisis por usuario en 24 h (por defecto 30). |

En Pliksys la clave está en 1Password, ítem **`trainiq-anthropic`** (Credencial de API, campo
`credential`), y el chart `trainiq` de `Pliksys/helm` la pasa con `ai.enabled`. La cuenta de la
Console de Anthropic tiene saldo prepago y un límite de gasto mensual.

Coste orientativo con Opus 5.5 (4 $ / 20 $ por millón de tokens de entrada / salida): unos
0,05–0,10 $ por análisis; con una actividad al día, más forma y semana, unos 5 $ al mes.

## Cada atleta, su IA

- **Clave**: la clave del servidor (`TRAINIQ_ANTHROPIC_API_KEY`) es del dueño. El resto de atletas
  pone la suya en Configuración › IA (`PUT /api/ai/key`): se comprueba con la API, se guarda
  cifrada (`users.ai_key_enc`, AES-GCM con `TRAINIQ_ENCRYPTION_SECRET`) y nunca sale (ni en
  `/api/me` ni en el MCP). Sin clave, la IA sale como «añade tu clave». La suscripción de Claude
  no sirve para la API; sí para «Con Claude».
- **Modelos**: uno para analizar (forma, semana, actividades, consejo del correo) y otro para
  planificar (propuestas y crear el cerebro), por atleta (`users.ai_analysis_model`,
  `users.ai_plan_model`): Opus 5.5, Sonnet 5.5 o Haiku 5.5. Configuración › IA enseña el coste
  mensual estimado de cada opción (`estimateMonthlyCost`, en `packages/core/src/ai-models.ts`, con
  un uso normal: 68 análisis, 30 consejos y 4 propuestas al mes) y lo gastado en el mes con su
  proyección a fin de mes. Opus para todo ronda los 8 $/mes; Sonnet para analizar y Opus para
  planificar, unos 5 $.

## Coach › Planificar

Atleta IA propone la semana (por defecto, la que viene) con entrenos estructurados día a día:

1. El atleta elige la disponibilidad por día (libre, minutos o descanso), escribe una nota
   para el coach y decide si se respeta lo ya planificado y si entra fuerza y movilidad
   (`PlanRequest` en `packages/core/src/plan.ts`).
2. `POST /api/ai/plans` crea la propuesta (`ai_plans`, estado `generating`) y la genera en
   segundo plano (~1 min, sin pasar el límite de 100 s de Cloudflare); la web y la app la
   consultan cada 3 s. Contexto: umbrales y zonas, forma, eventos, recuperación, las tres
   semanas anteriores, lo ya planificado y las notas de la semana, los últimos análisis de
   Atleta IA y el cerebro. Esfuerzo `high`, salida estructurada (`PLAN_AI_SCHEMA`).
3. Los pasos de la IA se convierten a `WorkoutStructure` (con repeticiones) y se validan; el
   TSS, el tiempo y la distancia se recalculan como los calcula Trainiq. Se descarta lo que no
   cae en la semana y se calcula la forma prevista el día del evento (o el domingo).
4. El atleta marca los que quiere y `POST /api/ai/plans/:id/apply` los crea en el calendario
   (y se envían a Garmin si está activado). Si la propuesta no respetaba lo planificado, quita
   antes lo pendiente de la semana. También se puede descartar o preparar otra.

Además:

- **Semana**: esta o la que viene; nunca se planifican días pasados (`firstDay`).
- **Deportes**: por defecto los del tipo de atleta (`defaultPlanSports`: a una corredora solo
  carrera) y se pueden cambiar; la IA no propone otros (salvo fuerza y movilidad si se pide).
- **Cierre**: la IA cierra antes la semana anterior a la planificada (`closingWeek` → `review`,
  que se ve en la propuesta) y lo tiene en cuenta.
- **Entrenador/a en TrainerPlan**: lee su plan de esa semana, todas las disciplinas aunque no se
  importen (`TrainerPlanService.planFor`), como referencia; si aún no lo ha publicado (p. ej.
  lo publica el lunes), la pantalla lo avisa.
- **Cerebro**: además de lo de Seguimiento, lee `CLAUDE.md` y las reglas de planificación. Con
  cerebro, la IA escribe también el archivo de la semana (`operaciones/semanas/AAAA-Sww.md`, con
  el formato de la última revisión semanal) y, al aplicar con «Guardar la semana en el cerebro»,
  Trainiq abre un PR con él (`CerebroService.proposeFile`: rama nueva, archivo y PR; nunca
  escribe en la rama principal). Requiere un token con «Contents» y «Pull requests» de lectura y
  escritura; con uno de solo lectura, todo funciona salvo el PR (y la propuesta lo dice).

Coste orientativo: 0,30–0,60 $ por propuesta con Opus 5.5.

## Con Claude (MCP)

La herramienta `get_ai_analyses` (solo lectura, sin coste) da al Claude del atleta los análisis
guardados y las últimas propuestas, y las reglas de las tareas del coach (`COACH_RULES`) le
piden leerlos al empezar y contrastarlos con los datos.
