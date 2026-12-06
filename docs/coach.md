# Coach y cerebro

Pestaña **Coach** (web y app):

- **Seguimiento**: el «cerebro» del atleta, un repositorio de GitHub con su conocimiento de
  entrenamiento en Markdown (wiki, bloque actual, decisiones, revisiones semanales). Muestra el
  bloque actual, la última revisión semanal, las decisiones vigentes, los objetivos y las alertas de
  salud, y deja abrir cualquier archivo (los enlaces relativos entre archivos funcionan).
- **Con Claude**: tareas de coach (cómo va la semana, revisión semanal, proponer la semana
  siguiente, pasar el plan de la entrenadora, preparar la próxima competición) que abren una conversación nueva en Claude con la
  pregunta escrita (`https://claude.ai/new?q=…`).

## Por qué Claude y no una IA dentro de Trainiq

El coach es el Claude de cada atleta, con **su propia suscripción**, usando el conector MCP de
Trainiq (`/mcp`, OAuth). Trainiq no guarda ninguna clave de IA ni paga por uso, y cada usuario solo
ve sus datos y su cerebro. Las mismas tareas están en el MCP como **prompts**
(`estado_semana`, `revision_semanal`, `proponer_semana`, `pasar_plan_entrenadora`,
`preparar_competicion`, en
`apps/api/src/mcp/prompts.ts`) con reglas comunes: leer antes de opinar (y el `CLAUDE.md` del
cerebro), no inventar datos, separar hechos de inferencias, carga total, sin consejo médico y
no escribir nada sin confirmación.

**Trainiq es el calendario maestro**: lo planificado es lo que hay en Trainiq (no en
TrainingPeaks) y lo que el atleta acepta se crea aquí con el MCP, siempre tras confirmarlo. El plan
de la entrenadora (p. ej. TrainerPlan) se trae con `pasar_plan_entrenadora`.

## Cerebro

Cada usuario conecta el suyo en la web, Ajustes → Conexiones → Cerebro, con el repo
(`propietario/nombre`), la rama (por defecto la principal) y un **token fine-grained** de GitHub
limitado a ese repo con «Contents: Read-only». El token se guarda cifrado (AES-GCM con
`TRAINIQ_ENCRYPTION_SECRET`, como los de Garmin). Trainiq nunca escribe en el repo.

- Solo se leen archivos `.md` (máx. 300 KB) y nunca `raw/` ni `.github/`.
- El árbol del repo se cachea 2 min; el contenido, por SHA.
- Secciones de Seguimiento (si existen): `operaciones/bloques/bloque_actual.md`, la última
  `operaciones/semanas/AAAA-Sss.md`, `wiki/decisiones_vigentes.md`,
  `wiki/objetivos_y_calendario.md` y `wiki/salud_molestias_y_alertas.md`.
- En el MCP: `list_cerebro_files` y `read_cerebro_file` (solo lectura).

API: `GET/PUT/DELETE /api/cerebro`, `GET /api/cerebro/overview`, `GET /api/cerebro/file?path=`.

## Siguientes fases

- Enviar los entrenos estructurados de Trainiq al reloj (Garmin Connect), como hace
  TrainingPeaks, para que el calendario maestro llegue también al reloj.
- Revisión semanal y propuestas de plan que se puedan aplicar desde Trainiq o como PR al
  cerebro, siempre con confirmación del atleta.
