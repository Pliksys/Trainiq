# Atleta IA

Análisis escritos por Claude dentro de Trainiq, con la API de Anthropic y la clave del
servidor (se paga por uso). Son de solo lectura: la IA no tiene herramientas, no cambia el
calendario ni el cerebro y sus recomendaciones son propuestas.

| Dónde | Tipo (`kind`) | Referencia | Cuándo se genera |
| --- | --- | --- | --- |
| Forma (Inicio › Forma) | `form` | hoy | al abrir la pantalla, si no hay o los datos cambiaron; y una vez al día al abrir Inicio o Coach, si aún no hay |
| Esta semana | `week` | lunes de la semana | al abrir la pantalla, ídem |
| Actividad («Atleta IA») | `activity` | id de la actividad | al importarse sola de Garmin (y su resumen va en el aviso «Actividad cargada») o al abrirla |
| Correo diario | `daily` | día | al enviar el correo (bloque «Consejo de Atleta IA») |

**Cómo se enseña:** el `summary` (una conclusión de 140 caracteres como mucho) en grande y el `body` debajo, sin
repetirlo. En Inicio y en Coach sale solo el `summary` de Forma (`CoachPhrase`); si los datos cambian durante el
día no se rehace ahí, sino al abrir Forma. Es, como mucho, un análisis de Forma al día por cada persona que
entra. Sin IA, o si falla, la frase no sale.

## Cómo funciona

- `apps/api/src/services/insights.ts` calcula, sin IA, lo que muestran Forma y Esta semana
  (`GET /api/form`, `GET /api/week`): estado según el TSB, frase de resumen, proyección hasta
  los eventos con lo planificado y si se llega en el rango bueno (`packages/core/src/form.ts`),
  recuperación de Garmin y carga por deporte.
- `apps/api/src/services/ai.ts` monta el contexto con esos mismos datos (y, en la actividad,
  sus vueltas, lo planificado y sesiones parecidas) más extractos del cerebro (bloque actual,
  última revisión, decisiones, objetivos, salud) y pide a Claude un JSON
  `{ summary, body, coachNote }` (salida estructurada).
- Último modelo de la familia elegida (por defecto Opus; ver «Modelos») con esfuerzo `medium`, caché del prompt de sistema y del cerebro, y
  `fallbacks: "default"` (si el modelo declina por sus filtros, la API reintenta con otro).
- Cada análisis se guarda en `ai_analyses` con un hash de sus datos. `GET /api/ai/analysis`
  devuelve el guardado y si está desfasado; la web y la app lo piden con `POST` solo si no hay
  o cambió, y «Actualizar» lo rehace (`force`). Así no se paga cada vez que se abre una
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
| `TRAINIQ_AI_MODEL` | Familia por defecto para analizar: `opus` (por defecto), `sonnet` o `haiku`. Si es un modelo (`claude-opus-5-5`), vale como su familia: se usa el último. |
| `TRAINIQ_AI_PLAN_MODEL` | Lo mismo, para planificar y crear el cerebro. |
| `TRAINIQ_AI_SERVER_KEY_USERS` | Correos (separados por comas) que pueden usar la clave del servidor. Vacío: solo el dueño (el primer usuario registrado). |
| `TRAINIQ_AI_DAILY_LIMIT` | Análisis por usuario en 24 h (por defecto 30). |

En Pliksys la clave está en 1Password, ítem **`trainiq-anthropic`** (Credencial de API, campo
`credential`), y el chart `trainiq` de `Pliksys/helm` la pasa con `ai.enabled`. La cuenta de la
Console de Anthropic tiene saldo prepago y un límite de gasto mensual.

Coste orientativo con Opus 5.6 (4 $ / 20 $ por millón de tokens de entrada / salida): unos
0,05–0,10 $ por análisis; con una actividad al día, más forma y semana, unos 5 $ al mes.

## Cada atleta, su IA

- **Clave**: la clave del servidor (`TRAINIQ_ANTHROPIC_API_KEY`) es del dueño. El resto de atletas
  pone la suya en Configuración › IA (`PUT /api/ai/key`): se comprueba con la API, se guarda
  cifrada (`users.ai_key_enc`, AES-GCM con `TRAINIQ_ENCRYPTION_SECRET`) y nunca sale (ni en
  `/api/me` ni en el MCP). Sin clave, la IA sale como «añade tu clave». La suscripción de Claude
  no sirve para la API; sí para «Con Claude».
- **Modelos**: uno para analizar (forma, semana, actividades, consejo del correo) y otro para
  planificar (propuestas y crear el cerebro), por atleta (`users.ai_analysis_model`,
  `users.ai_plan_model`): Opus, Sonnet o Haiku, siempre en su última versión. Configuración › IA enseña el coste
  mensual estimado de cada opción (`estimateMonthlyCost`, en `packages/core/src/ai-models.ts`, con
  un uso normal: 68 análisis, 30 consejos y 4 propuestas al mes) y lo gastado en el mes con su
  proyección a fin de mes. Opus para todo ronda los 8 $/mes; Sonnet para analizar y Opus para
  planificar, unos 5 $.

### Modelos: siempre el último

- El atleta elige una familia y Trainiq usa su último modelo. `services/aiModels.ts` pregunta a la
  API de Anthropic qué modelos hay (`GET /v1/models`, gratis) con la clave que se usa, como mucho
  cada 12 h, y coge la versión más alta que no esté retirada y admita salida estructurada y
  esfuerzo. Si no se puede preguntar, los de `AI_KNOWN_MODELS` (`packages/core/src/ai-models.ts`).
- Si la API rechaza el modelo nuevo (400 o 404: cambios de la API o la cuenta no lo tiene), se
  repite la petición con el anterior y se sigue con él hasta la siguiente consulta.
- La API no da precios: hasta añadir el modelo nuevo a `AI_PRICES`, su coste se calcula con el del
  último conocido de su familia, y Configuración › IA lo avisa.
- Cambiar de modelo no rehace los análisis guardados.
- Opus 5.6 exige que la cuenta de Anthropic guarde los datos 30 días (lo normal salvo que se haya
  contratado retención cero); si no, la API lo rechaza y se usa el anterior.

## Plan de nutrición

Nutrición › Semana reparte las kcal con el modelo de planificar (uso `nutrition`): qué decide la IA y qué
calcula Trainiq, en `docs/nutricion.md`. El menú de casa y «Ajustar el resto del día» usan el mismo modelo (uso `menu`).

## Coach › Planificar

Atleta IA propone la semana (esta o la que viene) con entrenos estructurados día a día, el
atleta la ajusta hasta que le convence y la aplica él:

1. **Pedir**: disponibilidad por día (libre, minutos o descanso), deportes (Carrera, Ciclismo,
   Natación, **Fuerza** y **Movilidad**; por defecto los del tipo de atleta) y una nota «Para el
   coach» con sus indicaciones de la semana (`PlanRequest` en `packages/core/src/plan.ts`).
2. `POST /api/ai/plans` crea la propuesta (`ai_plans`, estado `generating`) y la genera en
   segundo plano (1-2 min); la web y la app la consultan cada 3 s. Contexto: umbrales y zonas,
   forma, eventos, recuperación, las tres semanas anteriores (con notas), lo ya planificado de la
   semana con su id y origen (`trainerplan` o `trainiq`), el plan de la entrenadora en
   TrainerPlan, el catálogo de ejercicios (y los propios), las últimas sesiones de fuerza y
   movilidad, los últimos análisis de Atleta IA y el cerebro. Esfuerzo `high`, salida
   estructurada (`PLAN_AI_SCHEMA`), hasta 64.000 tokens en streaming.
3. **Fuerza y movilidad, con el constructor**: sesiones `strength` con bloques del constructor
   (`strengthFromAi`): solo ejercicios que existen (catálogo y propios; los demás se descartan),
   siguiendo la rutina del cerebro (`wiki/*fuerza*.md`) y la evolución de las últimas sesiones.
   La IA los escribe en plano, uno por ejercicio, con las series en texto («3x10 @16kg rir2
   desc90», «2x45s», o serie a serie «10@16kg, 8@18kg»; `parseSets`) y una letra de grupo para
   superseries y circuitos: con objetos anidados la gramática de la salida estructurada era
   demasiado grande. Si aun así la API rechaza el esquema («grammar»/«schema»), `ai.json`
   repite la petición sin salida estructurada, con el esquema en las instrucciones, y valida el
   JSON.
4. **Lo ya planificado** (también lo de la entrenadora) se queda salvo lo que la propuesta marque:
   `removals` (quitar, con motivo) o `replacesId` (el entreno nuevo sustituye al existente y se
   modifica en su sitio, conservando el id). El atleta acepta o no cada cambio. TrainerPlan no
   vuelve a crear lo que se quita ni pisa lo cambiado salvo que la entrenadora cambie esa sesión.
5. **Ajustar** antes de aplicar, de dos formas:
   - «Ajustar propuesta» (`POST /api/ai/plans/:id/revise`): lo que dice el atleta se añade a la
     conversación (`options.revisions`) y Atleta IA rehace la propuesta con ella y la propuesta
     actual, y contesta en `reply` (unos 0,30 $ por vuelta). Si falla, la propuesta queda como
     estaba con el error.
   - «Afinar con Claude»: abre Claude con la tarea `afinar_propuesta` y el id; Claude la lee con
     `get_ai_plan` y guarda los cambios con `update_ai_plan` (sin aplicarla), y la pantalla
     muestra la versión nueva.
6. **Aplicar** (`POST /api/ai/plans/:id/apply`, `indexes` y `removals`): crea lo nuevo, modifica
   lo sustituido y quita lo marcado (y se envía a Garmin si está activado).
7. **Cerebro**, con «Guardar en el cerebro» al aplicar (en Trainiq directamente; con GitHub, un
   solo PR):
   - el cierre de la semana pasada en `operaciones/semanas/AAAA-Sww.md`, con el formato de la
     última revisión (no se pisa si ya existe);
   - el bloque actual anterior se archiva en `operaciones/bloques/AAAA-Sww_tema.md`;
   - el nuevo `operaciones/bloques/bloque_actual.md` con la semana, con su formato; donde va el
     estado, la IA escribe `{{ESTADO}}` y al aplicar queda «aplicada por el usuario el
     AAAA-MM-DD», con lo que no se aplicó anotado al final;
   - una entrada arriba del todo en `log.md`, con su formato.

Además:

- **Semana**: al abrir Planificar se propone esta semana (el domingo, la siguiente:
  `defaultWeekStart`); nunca se planifican días pasados (`firstDay`). «Esta semana» el lunes, cuando la
  entrenadora ya ha publicado; si aún no lo ha hecho, la pantalla lo avisa.
- **Al llegar TrainerPlan**: si la entrenadora aún no ha publicado la semana (p. ej. el domingo,
  porque publica el lunes a las 00:00), «Preparar al llegar TrainerPlan» guarda la petición
  (`waitForTrainerplan`) como propuesta en estado `waiting`, sin llamar a la IA. Después de
  cada importación de TrainerPlan (cada 30 min), `launchWaitingPlans` mira si ya hay entrenos
  suyos esa semana; si los hay, la prepara con lo ya importado y avisa al móvil
  («Propuesta de la semana lista», abre Coach › Planificar). «Preparar ya» (o una propuesta
  nueva de esa semana) la sustituye; si la semana termina sin plan, queda en error. Si ya ha
  publicado al pedirla, se prepara en el momento.
- **Esbozo en el bloque actual**: lo que el atleta deje escrito en el bloque actual para la
  semana siguiente (p. ej. «Pasa a la 2026-S52»: citas, disponibilidad, propuestas sin decidir)
  es el punto de partida de la propuesta, junto con el plan de la entrenadora.
- **Cierre**: la IA mira antes la semana anterior (`closingWeek` → `review`, que se ve en la
  propuesta).
- **Durante la semana** (ya aplicada), los cambios se hacen en el calendario o con Claude
  (tarea `ajustar_semana`, que también anota el bloque actual y el log).
- Las propuestas de antes (con `weekFile`) se siguen aplicando como entonces.

Coste orientativo: 0,40–0,70 $ por propuesta con Opus 5.6 (más con el cerebro entero), y unos
0,30 $ por ajuste.

## Con Claude (MCP)

«Comentar con Claude», al pie de cada análisis (Forma, Esta semana y actividad, en web y app), abre
Claude con ese texto, la referencia de sus datos y las reglas del coach
(`discussAnalysisInstruction`, `packages/core/src/coach.ts`) para preguntar o matizar, con la
suscripción del atleta. Se abre como el resto de tareas ([coach.md](coach.md#proyecto-de-claude)).
El análisis guardado no cambia; lo que convenga recordar, Claude propone anotarlo en el cerebro,
que Atleta IA lee en los siguientes.

La herramienta `get_ai_analyses` (solo lectura, sin coste) da al Claude del atleta los análisis
guardados y las últimas propuestas, y las reglas de las tareas del coach (`COACH_RULES`) le
piden leerlos al empezar y contrastarlos con los datos.
