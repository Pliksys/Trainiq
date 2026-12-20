# TrainerPlan

TrainerPlan es la app donde la entrenadora crea los entrenos. Trainiq los **importa solo**
con la clave de la API de TrainerPlan del atleta (`tp_live_…`, o la URL de su conector MCP
entera) en Ajustes → Conexiones → TrainerPlan, sin escribir nunca en TrainerPlan.

Trainiq habla con el endpoint MCP de TrainerPlan del atleta
(`https://api.trainerplan.co/api/v1/mcp/{clave}`, el mismo que usa Claude) y solo llama a
sus herramientas de lectura `get_me` y `list_workouts` (con `include: steps`).

- **Reglas**: qué días de la semana se importan de cada disciplina (carrera, natación, bici).
  Por ejemplo, toda la carrera, la natación del viernes y la bici del sábado. La fuerza y el
  resto no se importan.
- **Ventana**: de una semana atrás (para el cumplimiento) a cuatro semanas por delante, cada
  30 minutos (`TRAINIQ_TRAINERPLAN_SYNC_MINUTES`), al conectar, al cambiar las reglas y con
  «Importar ahora».
- **Duplicados**: TrainerPlan puede tener la copia del plan (`plan_workout`) y la del atleta
  (`workout`) del mismo entreno; se usa la del atleta. Los saltados no se importan.
- **Estructura**: los pasos con repeticiones y zonas (ritmo, FC o potencia) pasan a la
  estructura de Trainiq (zonas del propio Trainiq); natación y bici suelen venir en un paso
  con la distancia o el tiempo y el entreno en la descripción.
- **Cambios**: si la entrenadora cambia un entreno, se actualiza en Trainiq; si lo quita (o ya
  no cumple las reglas), se borra en Trainiq salvo que ya esté hecho. Si el atleta borra uno
  en Trainiq, no se vuelve a importar.
- **Garmin**: Trainiq es el calendario maestro y «Enviar los entrenos al reloj» envía todo lo
  del calendario, también lo importado de TrainerPlan (con los cambios que se le hagan en
  Trainiq). Hay que desactivar en TrainerPlan su envío de entrenos a Garmin (no la importación
  de actividades) para que no se dupliquen en el reloj. (`garmin_connections.push_trainerplan`
  ya no se usa.)
- **Planificar al llegar**: tras cada importación periódica se lanzan las propuestas de Coach ›
  Planificar que esperaban a que la entrenadora publicara la semana (`docs/ia.md`).
- **Sin TrainerPlan** (otros atletas): nada de esto aplica. Planificar solo lee TrainerPlan si
  el atleta lo tiene conectado; si no, no hay plan de entrenador/a ni nada «de TrainerPlan».

La clave se guarda cifrada (AES-GCM con `TRAINIQ_ENCRYPTION_SECRET`).
`TRAINIQ_TRAINERPLAN_API_URL` cambia la URL base (por defecto
`https://api.trainerplan.co/api/v1`; `off` desactiva la opción).

API: `GET/PUT/DELETE /api/trainerplan`, `PATCH /api/trainerplan/rules`,
`POST /api/trainerplan/sync`. Lógica en `apps/api/src/services/trainerplan.ts` y conversión en
`packages/core/src/trainerplan.ts`.
