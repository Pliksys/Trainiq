# Coach y cerebro

Pestaña **Coach** (web y app):

- **Seguimiento**: el «cerebro» del atleta, un repositorio de GitHub con su conocimiento de
  entrenamiento en Markdown (wiki, bloque actual, decisiones, revisiones semanales). Muestra el
  bloque actual, la última revisión semanal, las decisiones vigentes, los objetivos y las alertas de
  salud, y deja abrir cualquier archivo (los enlaces relativos entre archivos funcionan).
- **Con Claude**: tareas de coach (cómo va la semana, revisión semanal, proponer la semana
  siguiente, pasar el plan de la entrenadora, preparar la próxima competición). Cada una tiene:
  - **Copiar instrucción**: el texto completo de la tarea con sus reglas (el mismo que el
    prompt del MCP), para pegarlo en una sesión de Claude Code en el repo del cerebro, que sí
    puede guardar la revisión, las decisiones y el log (con PR). No depende de que el cliente
    muestre los prompts del MCP como comandos (`/mcp__…`), que con el conector de claude.ai no
    aparecen.
  - **Abrir en Claude**: una conversación nueva en el chat de Claude con la misma instrucción
    (`https://claude.ai/new?q=…`). Sirve para consultas; el chat lee el cerebro pero no puede
    escribir en él.

## Claude con tu suscripción (Coach) y Atleta IA

Además de esto, Trainiq tiene **Atleta IA** (`docs/ia.md`): análisis breves dentro de la web y la
app (forma, semana, cada actividad y el consejo del correo) con la API de Anthropic y la clave del
servidor. El Coach de esta pestaña sigue siendo el Claude de cada atleta, para conversar,
revisar semanas y proponer planes.

El coach es el Claude de cada atleta, con **su propia suscripción**, usando el conector MCP de
Trainiq (`/mcp`, OAuth). Trainiq no guarda ninguna clave de IA ni paga por uso, y cada usuario solo
ve sus datos y su cerebro. Las mismas tareas están en el MCP como **prompts**
(`estado_semana`, `revision_semanal`, `proponer_semana`, `pasar_plan_entrenadora`,
`preparar_competicion`; textos y reglas en `packages/core/src/coach.ts`, que usan también la web y
la app) con reglas comunes: leer antes de opinar (y el `CLAUDE.md` del
cerebro), no inventar datos, separar hechos de inferencias, carga total, sin consejo médico y
no escribir nada sin confirmación.

**Trainiq es el calendario maestro**: lo planificado es lo que hay en Trainiq (no en
TrainingPeaks) y lo que el atleta acepta se crea aquí con el MCP, siempre tras confirmarlo. El plan
de la entrenadora (p. ej. TrainerPlan) se trae con `pasar_plan_entrenadora`.

### Proyecto de Claude

Lo recomendado es llevar todas las conversaciones del coach en un **proyecto de Claude**
(«Trainiq») con el conector de Trainiq y las instrucciones de `CLAUDE_PROJECT_INSTRUCTIONS`
(`packages/core/src/coach.ts`; botón «Copiar instrucciones del proyecto» en Coach › Con Claude),
un chat por tarea o por semana.

- Trainiq no puede crear el proyecto (Claude no tiene API para ello): el atleta lo crea una vez
  y pega su enlace en Coach › Con Claude (`users.claude_project_url`, `PATCH /api/me`
  `claudeProjectUrl`, solo `https://claude.ai/project/…`).
- Con el enlace puesto, «Abrir en Claude», «Afinar con Claude» y «Comentar con Claude» copian la tarea y abren el
  proyecto para pegarla en un chat nuevo (`claudeOpen` en `packages/client`): un enlace no puede
  dejar el texto escrito dentro de un proyecto. Sin enlace, abren un chat nuevo con la tarea
  escrita (`claude.ai/new?q=…`), como antes.

## Cerebro

Hay dos sitios para el cerebro:

- **En Trainiq** (para quien no usa GitHub): Coach › Seguimiento › «Crear mi cerebro». Un
  asistente pregunta objetivos, historial, lesiones, disponibilidad, preferencias y si hay
  entrenador/a, y Atleta IA escribe los archivos iniciales con esas respuestas y los datos de
  Trainiq (o se crea con una plantilla, sin IA). Misma estructura que en GitHub
  (`CEREBRO_STRUCTURE` en `packages/core/src/cerebro.ts`): `CLAUDE.md`, `wiki/…`,
  `operaciones/bloques/bloque_actual.md` y `operaciones/semanas/`. Se guarda en
  `cerebro_files`, cada cambio en `cerebro_versions` (quién: atleta, Atleta IA o Claude), y desde la
  web se edita, se ve el historial y se restaura. Al aplicar una propuesta, el planificador escribe
  directamente el cierre de la semana pasada, el bloque actual (archivando el anterior) y el log
  ([ia.md](ia.md#coach--planificar)), y
  Claude, con `write_cerebro_file` (MCP), puede guardar revisiones y decisiones.
  API: `POST /api/cerebro/create`, `PUT`/`DELETE /api/cerebro/files`, `GET /api/cerebro/history`,
  `GET /api/cerebro/versions/:id`, `POST /api/cerebro/versions/:id/restore`, `DELETE /api/cerebro/local`.
- **En GitHub**: un repositorio del atleta, como hasta ahora. Para crearlo, la tarea «Crear mi
  cerebro en GitHub» de Con Claude (para Claude Code).

### Pasar de GitHub a Trainiq y descargar

- **Importar a Trainiq** (Configuración › Conexiones › Cerebro, y en la app en Coach ›
  Seguimiento): copia los `.md` que Trainiq lee del repo (sin `raw/` ni `.github/`; máx. 500
  archivos de 200 KB) al cerebro en Trainiq, con el autor «atleta» y el mensaje «Importado de
  GitHub (repo@rama)», y quita la conexión con GitHub (se borra el token). El repositorio no se
  toca: queda como copia, pero ya no se sincroniza. Lo que no cabe o tiene un nombre no admitido
  se lista en la respuesta. `POST /api/cerebro/import`.
- **Descargar (.zip)**: todo el cerebro (de GitHub o de Trainiq) dentro de una carpeta
  `cerebro/`. Sirve de copia y para volver a GitHub. `GET /api/cerebro/export.zip`.
- **Buscar** en el contenido (sin mayúsculas ni tildes): `GET /api/cerebro/search?q=` y
  `search_cerebro` en el MCP.

Cada usuario conecta el suyo en la web, Configuración → Conexiones → Cerebro, con el repo
(`propietario/nombre`), la rama (por defecto la principal) y un **token fine-grained** de GitHub
limitado a ese repo con «Contents: Read-only». El token se guarda cifrado (AES-GCM con
`TRAINIQ_ENCRYPTION_SECRET`, como los de Garmin). Trainiq solo escribe en el repo con un PR, y solo
si se pide al aplicar una propuesta de Planificar.

- Para que Coach › Planificar pueda guardar en el cerebro (cierre, bloque actual y log, en un solo PR, nunca en la
  rama principal), el token necesita además «Contents» y «Pull requests» de lectura y escritura
  (`docs/ia.md`). Es lo único que Trainiq escribe en el repo.
- Solo se leen archivos `.md` (máx. 300 KB) y nunca `raw/` ni `.github/`.
- El árbol del repo se cachea 2 min; el contenido, por SHA.
- Secciones de Seguimiento (si existen): `operaciones/bloques/bloque_actual.md`, la última
  `operaciones/semanas/AAAA-Sss.md`, `wiki/decisiones_vigentes.md`,
  `wiki/objetivos_y_calendario.md` y `wiki/salud_molestias_y_alertas.md`.
- En el MCP: `list_cerebro_files`, `read_cerebro_file` y `search_cerebro` (solo lectura). Las de
  escritura (`write_cerebro_file`, `edit_cerebro_file`, `move_cerebro_file`,
  `delete_cerebro_file`) y `cerebro_history` son solo para el cerebro en Trainiq.

API: `GET/PUT/DELETE /api/cerebro`, `GET /api/cerebro/overview`, `GET /api/cerebro/file?path=`.

## Siguientes fases

- Enviar los entrenos estructurados de Trainiq al reloj (Garmin Connect), como hace
  TrainingPeaks, para que el calendario maestro llegue también al reloj.
- Revisión semanal y propuestas de plan que se puedan aplicar desde Trainiq o como PR al
  cerebro, siempre con confirmación del atleta.
