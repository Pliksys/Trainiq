# TrainerPlan

TrainerPlan es la app donde la entrenadora crea los entrenos. Trainiq los **importa solo**
con la clave de la API de TrainerPlan del atleta (Ajustes → Conexiones → TrainerPlan), sin
escribir nunca en TrainerPlan.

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
- Con «Enviar los entrenos al reloj» (Garmin), lo importado llega también al reloj.

La clave se guarda cifrada (AES-GCM con `TRAINIQ_ENCRYPTION_SECRET`). Sin
`TRAINIQ_TRAINERPLAN_API_URL` (URL base de la API de TrainerPlan) la opción no aparece.

API: `GET/PUT/DELETE /api/trainerplan`, `PATCH /api/trainerplan/rules`,
`POST /api/trainerplan/sync`. Lógica en `apps/api/src/services/trainerplan.ts` y conversión en
`packages/core/src/trainerplan.ts`.
