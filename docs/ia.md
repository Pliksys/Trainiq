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
  pantalla.
- Cada llamada queda en `ai_usage` (tokens): Configuración › IA muestra el consumo del mes y
  su coste aproximado. Límite de llamadas por usuario en 24 h (30 por defecto).
- Cada usuario puede apagarla en Configuración › IA (`users.ai_enabled`).

API: `GET /api/ai` (estado y consumo), `PUT /api/ai` `{ enabled }`,
`GET /api/ai/analysis?kind=&ref=`, `POST /api/ai/analysis` `{ kind, ref?, force? }`.

## Configuración

| Variable | Uso |
| --- | --- |
| `TRAINIQ_ANTHROPIC_API_KEY` | Clave de la API de Anthropic. Sin ella, la IA sale como no disponible. |
| `TRAINIQ_AI_MODEL` | Modelo (por defecto `claude-opus-5-5`). |
| `TRAINIQ_AI_DAILY_LIMIT` | Análisis por usuario en 24 h (por defecto 30). |

En Pliksys la clave está en 1Password, ítem **`trainiq-anthropic`** (Credencial de API, campo
`credential`), y el chart `trainiq` de `Pliksys/helm` la pasa con `ai.enabled`. La cuenta de la
Console de Anthropic tiene saldo prepago y un límite de gasto mensual.

Coste orientativo con Opus 5.5 (4 $ / 20 $ por millón de tokens de entrada / salida): unos
0,05–0,10 $ por análisis; con una actividad al día, más forma y semana, unos 5 $ al mes.
