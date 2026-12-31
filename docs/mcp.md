# Servidor MCP

Trainiq expone un servidor MCP (Streamable HTTP, sin estado) en
`https://trainiq.pliksys.com/mcp`, publicado a internet por Cloudflare. Hay dos formas de
autenticarse:

- **OAuth 2.1** (conectores de claude.ai, app de Claude, móvil): sin tokens que copiar.
- **Token personal** `tiq_…` (Claude Code con cabecera, scripts): Configuración → IA (MCP) →
  Tokens personales. Da acceso completo: tratarlo como una contraseña.

## Conectar

claude.ai o la app de Claude: **Ajustes → Conectores → Añadir conector personalizado**, URL
`https://trainiq.pliksys.com/mcp`. Claude abre Trainiq; se inicia sesión (si hace falta) y
se pulsa **Permitir**. Desde ese momento funciona también en el móvil. La conexión aparece
en Configuración → IA (MCP) → *Aplicaciones conectadas*, donde se revoca.

Claude Code (con OAuth, abre el navegador la primera vez):

```bash
claude mcp add --transport http trainiq https://trainiq.pliksys.com/mcp
```

o con un token personal:

```bash
claude mcp add --transport http trainiq https://trainiq.pliksys.com/mcp \
  --header "Authorization: Bearer tiq_..."
```

### Cómo funciona el OAuth (`apps/api/src/services/oauth.ts`)

| Endpoint | Qué hace |
|---|---|
| `GET /.well-known/oauth-protected-resource` | Metadata del recurso (RFC 9728). `/mcp` sin token responde 401 con `WWW-Authenticate: Bearer resource_metadata=…`. |
| `GET /.well-known/oauth-authorization-server` | Metadata del servidor (RFC 8414). |
| `POST /oauth/register` | Registro dinámico (RFC 7591). Solo clientes públicos; `redirect_uri` https o http en localhost. |
| `GET /oauth/authorize` | Pantalla de consentimiento de la web (pide login si no hay sesión). |
| `POST /oauth/token` | `authorization_code` con PKCE S256 (código de un solo uso, 10 min) y `refresh_token` (rota en cada uso). |

- Token de acceso: `tiq_…` de 1 h guardado (hash) en `api_tokens` con su `client_id`.
- Token de refresco: `tqr_…` de 90 días en `oauth_refresh_tokens`.
- Límites por IP (`cf-connecting-ip`): login y registro 10/min, token 30/min, registro de
  clientes 20/h.
- `TRAINIQ_PUBLIC_URL` fija la URL que se anuncia en la metadata (si no, se deduce de la
  petición).

## Herramientas

| Herramienta | Qué hace |
|---|---|
| `get_athlete_profile` | Umbrales, zona horaria, fecha de hoy y perfil del atleta (género, tipo de atleta, fecha de nacimiento y edad). |
| `get_form_report` | Lo de la pantalla Forma: CTL/ATL/TSB con estado, rampa, próximos eventos con la forma proyectada, recuperación (14 días) y carga por deporte (4 semanas). `series: true` añade la curva PMC. Solo lectura. |
| `get_week_report` | Lo de la pantalla Esta semana: planificado vs hecho por deporte y cada día con entrenos, cumplimiento, lo hecho sin planificar, eventos y notas, y `timeInZones` (minutos por zona hecho y planificado por FC, potencia y ritmo; % en baja, media y alta y tipo de distribución). Solo lectura. |
| `apply_ai_plan` | Aplica lo elegido de una propuesta de Coach › Planificar (por defecto la última pendiente): entrenos nuevos (`indexes`), sustituciones (modifican en su sitio lo ya planificado) y lo que se quita (`removals`); `save_to_cerebro` escribe el cierre de la semana pasada, el bloque actual y el log. Lo normal es aplicarla desde Trainiq. `destructiveHint: true`. |
| `list_gear` | Zapatillas y neumáticos con sus km (inicio + actividades), máximo, aviso, deporte por defecto y si están retirados. Solo lectura. |
| `get_strength_session` | Sesión de fuerza hecha: series con reps y kg (por mancuerna / por lado), volumen, récords frente a sesiones anteriores, reparto por músculo y por rangos de repeticiones, RPE. Solo lectura. |
| `get_ai_plan` | Una propuesta de Planificar (por defecto la última pendiente) en el formato en que se edita: entrenos (pasos de resistencia, fuerza y movilidad con el constructor, `replacesId`), `removals`, la conversación, los archivos del cerebro que escribirá y lo ya planificado de la semana con id y origen. Solo lectura. |
| `update_ai_plan` | Guarda en una propuesta pendiente los cambios acordados con el atleta (lista completa de entrenos, `removals`, y si cambian el bloque actual y la entrada del log), sin aplicarla: la aplica él desde Trainiq. `destructiveHint: false`, idempotente. |
| `write_cerebro_file` | Crea o reescribe un archivo del cerebro guardado en Trainiq, con historial (se puede restaurar). Solo para el cerebro en Trainiq; con GitHub se cambia allí con un PR. `destructiveHint: false`, pide confirmación al atleta. |
| `get_ai_analyses` | Análisis ya hechos por Atleta IA (forma, semanas, actividades con nota para la entrenadora) y las últimas propuestas de semana de Coach › Planificar. Solo lectura y sin coste: no genera análisis nuevos. Los prompts del coach lo consultan al empezar. |
| `get_zones` | Zonas de FC, potencia y ritmo por defecto y por disciplina, con límites absolutos y modelos disponibles. |
| `update_athlete_thresholds` | Cambia umbrales y/o zonas (`zones` reemplaza la configuración entera); opcionalmente recalcula el TSS histórico. |
| `get_dashboard` | Forma (CTL/ATL/TSB, ramp), semana actual, eventos, últimas actividades y Garmin (kcal de hoy y previstas, pasos, minutos de intensidad, disposición, VO₂máx, estado y carga) y último peso con su tendencia. |
| `get_weight` | Peso y composición: pesajes con su media de 7 días, el último y los datos que faltan para estimar grasa y músculo (`docs/bascula.md`). |
| `log_weight` | Apunta un peso a mano; si es el más reciente, pasa a ser el del perfil. |
| `delete_weight` | Borra un pesaje. |
| `get_nutrition` | Diario de comidas de un día (objetivo, comido, lo que queda, entreno y quemadas) o el resumen de varios (`docs/nutricion.md`). |
| `search_food` | Busca alimentos por nombre o por código de barras (Open Food Facts). `openWorldHint`. |
| `log_food` | Apunta alimentos, recetas o una estimación en una comida. |
| `update_food_entry` | Cambia la cantidad, la comida o la fecha de un apunte. |
| `delete_food_entry` | Quita un apunte del diario. `destructiveHint`. |
| `get_usual_foods` | Lo que suele tomar en una comida, la última vez y lo más reciente. |
| `copy_meals` | Copia en el diario una comida o el día entero de otro día. |
| `set_nutrition_targets` | Objetivo diario de macros y si se suma lo que se gasta entrenando. |
| `get_nutrition_plan` | Plan de nutrición de la semana: objetivo, kcal y macros de cada día y revisión con el peso. |
| `set_nutrition_goal` | Bajar, mantener o subir de peso, a qué ritmo, y lo que debe saber la IA; o dejar el plan. |
| `propose_nutrition_plan` | Guarda una propuesta para la semana, dentro de los límites, sin ponerla en marcha. |
| `accept_nutrition_plan` | Pone en marcha la propuesta. |
| `discard_nutrition_plan` | Descarta la propuesta sin aceptar. `destructiveHint`. |
| `get_home_menu` | Lo previsto para comer cada día de la semana, con las raciones ajustadas a su objetivo. |
| `set_home_menu` | Escribe el menú de los días que trae (sustituye lo previsto sin apuntar de esos días). |
| `log_planned_meal` | Apunta en el diario lo previsto de una comida o de un plato. |
| `update_menu_item` | Cambia la cantidad, la comida o los valores de un plato del menú. |
| `delete_menu_item` | Quita un plato del menú. `destructiveHint`. |
| `create_food` | Crea un alimento propio con sus valores por 100 g o ml. |
| `update_food` | Cambia un alimento propio; lo apuntado se conserva. |
| `delete_food` | Borra un alimento propio; lo apuntado se conserva. `destructiveHint`. |
| `list_recipes` | Recetas con ingredientes y valores por ración. |
| `save_recipe` | Crea o cambia una receta. |
| `delete_recipe` | Borra una receta; lo apuntado se conserva. `destructiveHint`. |
| `get_fitness` | CTL/ATL/TSB/TSS diarios en un rango (futuro proyectado). |
| `get_performance` | CP de carrera, FTP de ciclismo, VDOT y predicciones de carrera (90 días), umbrales en uso, evolución y VO₂máx de Garmin. |
| `get_period_summary` | Planificado vs hecho por deporte y cumplimiento. |
| `get_calendar` | Entrenos (estado, cumplimiento y actividad), actividades sueltas, eventos, notas del día y métricas de Garmin (sueño, Body Battery, VFC, FC en reposo) por día (resumen; el resto en `get_daily_metrics`). |
| `get_daily_metrics` | Todo lo que trae Garmin de cada día: sueño (fases, notas, despertares, respiración, SpO2, estrés), VFC con rango personal, FC en reposo, Body Battery, estrés, pasos, calorías, minutos de intensidad y disposición para entrenar. `series: true` (máximo 7 días) añade la noche cada 5 min (hipnograma, FC, VFC, respiración, SpO2) y el estrés y Body Battery del día cada 15 min. Máximo 93 días. Solo lectura. |
| `list_activities` / `get_activity` | Actividades; detalle con vueltas, análisis (mín/media/máx, cadencia de carrera en pasos/min, trabajo, PN, IV, EF, desacople Pw:Hr o Pa:Hr, W/kg, subida/bajada, VAM, temperatura) y series reducidas. Con entreno estructurado vinculado, `stepCompliance`: cada paso planificado frente a lo hecho (emparejado por vueltas o por tiempo), % del tiempo en el objetivo, color y nota global. |
| `get_weather` | Previsión de Open-Meteo en la localidad del atleta para un día de los próximos 14 (por horas de 6 a 22, con consejos si hay entreno de fuera: lluvia, calor, frío, viento) y la diaria de las carreras de los próximos 14 días en su lugar. `readOnlyHint: true`, `openWorldHint: true`. |
| `get_fueling_plan` | Plan de avituallamiento de una carrera (`eventId`) o de un entreno de más de 90' (`workoutId`): g/h de hidratos, ml/h, mg/h de sodio, tramos (triatlón), plan minuto a minuto con los productos del atleta, totales y qué llevar. `readOnlyHint: true`. |
| `set_fueling_plan` | Guarda los ajustes del plan de una carrera (`settings`; `null` = el propuesto) y/o los productos del atleta (`products`, lista completa). `destructiveHint: false`; confirmar antes con el atleta. |
| `get_alerts` | Avisos activos (los de arriba en Inicio y el móvil): fatiga alta, rampa de CTL, afinar antes de la carrera A, entrenos clave sin hacer, tiempo de mañana, material y Garmin sin sincronizar; con los ajustes. `readOnlyHint: true`. |
| `sync_garmin` | Importa ya las actividades nuevas de Garmin Connect (opcional: últimos N días). |
| `update_activity` | Título, notas, RPE, deporte y los datos de lo hecho (tiempo, distancia, desnivel, calorías, pulso, potencia; TSS a mano o calculado); cambiar la distancia o el tiempo recalcula el ritmo medio. |
| `create_workout` | Entreno de resistencia con estructura por pasos. |
| `create_strength_workout` | Entreno de fuerza por bloques (valida los ejercicios). |
| `update_workout` / `copy_workout` / `delete_workout` | Mover, editar, vincular actividades (varias si se hizo en partes: `addActivityId` / `removeActivityId`), duplicar, borrar. |
| `list_library_workouts` | Biblioteca de entrenos: plantillas (carpeta, deporte, pasos o fuerza) con duración, distancia y TSS estimados con los umbrales actuales, y las carpetas (también vacías) con su número de plantillas. Filtros `search`, `folder` (`""` = sin carpeta) y `sport`. `readOnlyHint: true`. |
| `schedule_library_workout` / `save_library_workout` | Poner una plantilla en el calendario en una fecha / guardar en la biblioteca una copia de un entreno del calendario (título y carpeta opcionales). `destructiveHint: false`; confirmar antes con el atleta. |
| `create_library_workout` / `update_library_workout` | Crear una plantilla desde cero, sin fecha (`structure` con intensidades relativas o `strength`, carpeta opcional) / cambiar título, carpeta, descripción, pasos o fuerza de una plantilla. `destructiveHint: false`; confirmar antes con el atleta. |
| `delete_library_workout` | Borrar una plantilla (los entrenos ya puestos no se tocan). `destructiveHint: true`; confirmar antes con el atleta. |
| `create_library_folder` / `rename_library_folder` | Crear una carpeta vacía / cambiar el nombre de una carpeta y de sus plantillas (si existe otra con ese nombre, se juntan). `destructiveHint: false`; confirmar antes con el atleta. |
| `delete_library_folder` | Borrar una carpeta: `templates: "move"` (por defecto) deja sus plantillas sin carpeta; `"delete"` las borra. `destructiveHint: true`; confirmar antes con el atleta. |
| `search_exercises` / `create_exercise` | Base de datos de ejercicios (con sus imágenes; al crear, `imageUrl` y `garmin` opcionales). |
| `search_garmin_exercises` | Catálogo de ejercicios de Garmin Connect (en inglés): pares `category`/`name` para el reloj. `readOnlyHint: true`. |
| `set_exercise_garmin` | Fija el ejercicio de Garmin de un ejercicio propio (`null` = el genérico de su categoría), para que la fuerza llegue al reloj con ese ejercicio. `destructiveHint: false`, idempotente. |
| `list_events` / `create_event` / `update_event` / `delete_event` | Competiciones y eventos (tipo = `sport`, subtipo = `subtype` de `EVENT_KINDS`: `5k`, `10k`, `half`, `marathon`, `triathlon`, `duathlon`, `aquabike`…). |
| `create_note` / `update_note` / `delete_note` | Notas del día en el calendario (para la entrenadora o la IA); salen en `get_calendar` (`days[].notes`). |
| `list_cerebro_files` / `read_cerebro_file` | Solo lectura del «cerebro» del atleta (en Trainiq o en un repo de GitHub, con su wiki y operaciones en Markdown; ver [coach.md](coach.md)). Error si no tiene cerebro. |
| `search_cerebro` | Busca un texto en todo el cerebro (sin mayúsculas ni tildes): archivo, línea y texto (línea 0 = el nombre del archivo). Solo lectura. |
| `edit_cerebro_file` | Sustituye un fragmento exacto (único) de un archivo del cerebro en Trainiq; más seguro que reescribirlo entero. Con historial. `destructiveHint: false`. |
| `move_cerebro_file` | Mueve o renombra un archivo del cerebro en Trainiq (falla si el destino existe). `destructiveHint: false`. |
| `delete_cerebro_file` | Borra un archivo del cerebro en Trainiq; la última versión queda en el historial y se restaura desde la web. `destructiveHint: true`. |
| `cerebro_history` | Cambios del cerebro en Trainiq (autor atleta / atleta-ia / claude, archivo, mensaje y fecha), de todo o de un archivo; con `version_id`, el contenido de esa versión. Solo lectura. |

Las herramientas llevan anotaciones `readOnlyHint` / `destructiveHint`, y las
instrucciones del servidor piden confirmar con el atleta antes de escribir.

## Prompts

Tareas de coach con las reglas del cerebro (leer antes de opinar, no inventar datos, no escribir
sin confirmación) y Trainiq como calendario maestro; ver [coach.md](coach.md).

| Prompt | Para qué |
|---|---|
| `estado_semana` | Planificado frente a hecho en la semana actual, carga, forma y recuperación. |
| `revision_semanal` | Borrador de la revisión de una semana (`semana` opcional, YYYY-Sww) con la plantilla del cerebro. |
| `proponer_semana` | Propuesta de sesiones para la semana siguiente (`semana` opcional); no crea entrenos sin confirmación. |
| `pasar_plan_entrenadora` | Lleva a Trainiq el plan publicado por la entrenadora (p. ej. con el conector de TrainerPlan): enseña cada sesión y crea solo lo confirmado, sin duplicar. |
| `crear_cerebro_github` | Para Claude Code: crea el cerebro del atleta como repositorio privado de GitHub (entrevista + datos de Trainiq) y explica cómo conectarlo. Sin GitHub, el cerebro se crea en Trainiq (Coach › Seguimiento). |
| `afinar_propuesta` | Discutir la propuesta pendiente de Coach › Planificar (`semana` opcional) y guardar los cambios con `update_ai_plan`, sin aplicarla. La abre el botón «Afinar con Claude», con el id. |
| `ajustar_semana` | Cambios en la semana en curso, ya en el calendario: los aplica tras confirmar y los anota en el bloque actual y en `log.md`. |
| `preparar_competicion` | Cómo llega a la próxima competición y qué ajustar. |

## Ejemplo de uso

> «Mira mi semana y mi forma. Tengo la media maratón en 17 días: prepárame la semana que
> viene con dos sesiones de calidad y una de fuerza para corredores.»

La IA llamará a `get_dashboard`, `get_calendar`, `search_exercises` y, tras confirmar,
`create_workout` y `create_strength_workout`.
