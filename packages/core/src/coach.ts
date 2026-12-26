import { isoWeekLabel } from "./plan.js";

/**
 * Tareas del «coach»: el Claude del propio atleta (con su suscripción) usando el conector
 * de Trainiq. El mismo texto sirve como prompt del MCP, para pegarlo en Claude Code o en el
 * chat, y para abrir el chat con la pregunta escrita. Reglas comunes con el cerebro: leer
 * antes de opinar, no inventar datos, proponer sin escribir.
 */

export const COACH_RULES = `Reglas:
- Trainiq es el calendario maestro: lo planificado es lo que hay en get_calendar (si el cerebro dice que es TrainingPeaks, manda Trainiq). Lo que se acuerde se crea o cambia aquí, siempre con confirmación.
- Consulta antes de opinar: get_athlete_profile, get_calendar (con las notas del día que deja el atleta: tenlas en cuenta), get_period_summary, get_fitness, get_performance (y las métricas de Garmin que trae get_calendar); get_form_report y get_week_report dan de una vez lo de las pantallas Forma y Esta semana. Si el atleta tiene cerebro conectado (list_cerebro_files), lee primero su CLAUDE.md y respeta sus reglas; luego el bloque actual (operaciones/bloques/bloque_actual.md), las decisiones vigentes y las reglas de planificación.
- Atleta IA (el analista de Trainiq) ya ha analizado la forma, las semanas y cada actividad, y puede haber propuestas de semana de Coach › Planificar: léelo con get_ai_analyses al principio y úsalo como punto de partida, contrastándolo con los datos (si discrepas, dilo y por qué). Si hay una propuesta pendiente para la semana de la que se habla, partir de ella (apply_ai_plan la aplica, tras confirmar qué entrenos).
- No inventes datos (umbrales, marcas, FC, disponibilidad, molestias, fechas): si falta algo, «Pendiente de completar» o «Por confirmar».
- Separa hechos (con fecha y fuente) de inferencias, y di las incertidumbres.
- Integra carrera, bici, natación, fuerza, movilidad y pliometría como carga total.
- No diagnostiques lesiones ni des consejo médico.
- No crees, cambies ni borres nada (ni en Trainiq ni en el cerebro) sin que el atleta lo confirme expresamente; propón los cambios de forma concreta. En el cerebro guardado en Trainiq, para cambios puntuales usa edit_cerebro_file (no reescribas el archivo entero) y search_cerebro para encontrar dónde se habla de algo.
- Español de España, Markdown sencillo, fechas YYYY-MM-DD y semanas ISO YYYY-Sww.`;

export interface CoachTask {
  /** Nombre del prompt del MCP. */
  name: string;
  title: string;
  description: string;
  /** Acepta una semana ISO (YYYY-Sww). */
  takesWeek: boolean;
  body: (semana?: string) => string;
}

export const COACH_TASKS: CoachTask[] = [
  {
    name: "estado_semana",
    title: "¿Cómo va la semana?",
    description: "Planificado frente a hecho en la semana actual, carga y forma, y qué queda.",
    takesWeek: false,
    body: () =>
      "Revisa cómo va mi semana actual: compara lo planificado con lo hecho sesión a sesión (cumplimiento, TSS, sensaciones y notas), cómo están la carga y la forma (CTL/ATL/TSB), el sueño, la VFC y la Body Battery, y qué queda hasta el domingo. Si tengo bloque actual en el cerebro, contrástalo con él y con sus sesiones clave.",
  },
  {
    name: "revision_semanal",
    title: "Revisión semanal",
    description: "Borrador de la revisión de una semana con la plantilla del cerebro (si la hay).",
    takesWeek: true,
    body: (semana) =>
      `Prepara la revisión semanal de ${semana ?? "la última semana terminada"}. Si mi cerebro tiene plantilla de revisión semanal (operaciones/semanas/plantilla_revision_semanal.md) y revisiones anteriores, síguelas en estructura y estilo. Incluye planificado frente a realizado, carga, métricas de recuperación, sesiones clave, cambios y motivos, y lo que hay que decidir para la semana siguiente. Es un borrador para que yo lo valide: no lo guardes en ningún sitio.`,
  },
  {
    name: "proponer_semana",
    title: "Proponer la semana que viene",
    description: "Propuesta de sesiones para la próxima semana según el bloque, las decisiones y la disponibilidad.",
    takesWeek: true,
    body: (semana) =>
      `Propón ${semana ? `la semana ${semana}` : "la semana que viene"}: sesiones por día (disciplina, duración, intensidad y objetivo), cuáles son clave y cuáles flexibles, y el TSS orientativo. Basa la propuesta en el bloque actual, las decisiones vigentes, las reglas de planificación, la disponibilidad y el estado de forma, y en lo que ya haya planificado en el calendario. No crees los entrenos: si te digo que sí, créalos después uno a uno enseñándome antes cada uno.`,
  },
  {
    name: "pasar_plan_entrenadora",
    title: "Pasar el plan de la entrenadora",
    description: "Lleva a Trainiq los entrenos que la entrenadora ha publicado (p. ej. en TrainerPlan, con su conector).",
    takesWeek: true,
    body: (semana) =>
      `Pasa a Trainiq el plan que mi entrenadora ha publicado para ${semana ? `la semana ${semana}` : "la semana que viene"}: léelo con el conector de su plataforma (p. ej. TrainerPlan, solo lectura) y compáralo con lo que ya hay en get_calendar (si tengo la importación automática de TrainerPlan activa, parte ya estará: revisa solo lo que falte o no cuadre). Para cada sesión, enséñame cómo quedaría en Trainiq (fecha, título, disciplina, duración, estructura por pasos con intensidades relativas al umbral y descripción) y qué ajustarías según el bloque actual y mi disponibilidad. No crees nada hasta que te lo confirme; después, crea solo lo confirmado (create_workout o create_strength_workout) y sin duplicar lo que ya esté.`,
  },
  {
    name: "afinar_propuesta",
    title: "Afinar la propuesta de la semana",
    description: "Discutir con Claude la propuesta de Coach › Planificar antes de aplicarla; los cambios se guardan en la propuesta y se aplica desde Trainiq.",
    takesWeek: true,
    body: (semana) =>
      `Vamos a afinar la propuesta de Atleta IA para ${semana ? `la semana ${semana}` : "la semana"} antes de aplicarla. Léela con get_ai_plan (sin id, la última pendiente), junto con mi cerebro (CLAUDE.md, el bloque actual y la rutina de fuerza y movilidad) y get_calendar de esa semana. Enséñame un resumen día a día (lo nuevo, lo que sustituye y lo que quita de lo ya planificado, como lo de mi entrenadora) y pregúntame qué quiero cambiar. Contesta a mis dudas y discute los cambios conmigo. Cuando te diga que está bien, guárdalos con update_ai_plan: todos los entrenos de la propuesta (la fuerza y la movilidad con el constructor, con ids de search_exercises), en removals lo que se quita de lo ya planificado y, si cambia, el bloque actual (blockFile) y la entrada del log (logEntry). No apliques nada al calendario ni escribas en el cerebro: lo aplico yo desde Trainiq (Coach › Planificar).`,
  },
  {
    name: "ajustar_semana",
    title: "Ajustar la semana",
    description: "Cambios en la semana en curso (ya en el calendario): los aplica tras confirmar y los anota en el bloque actual y el log.",
    takesWeek: false,
    body: () =>
      "Quiero ajustar la semana en curso. Lee el bloque actual del cerebro (operaciones/bloques/bloque_actual.md), get_week_report y get_calendar de la semana (con mis notas del día) y pregúntame qué quiero cambiar. Propón cambios concretos (fecha, título, duración y contenido; la fuerza y la movilidad con el constructor). Cuando los confirme: aplícalos en Trainiq (update_workout, create_workout, create_strength_workout o delete_workout), anota en el bloque actual lo cambiado y el motivo con edit_cerebro_file, y añade una entrada arriba del todo en log.md con su formato.",
  },
  {
    name: "preparar_competicion",
    title: "Preparar la próxima competición",
    description: "Cómo llego a la próxima competición y qué ajustar hasta entonces.",
    takesWeek: false,
    body: () =>
      "Analiza cómo llego a mi próxima competición (list_events y el cerebro): tendencia de forma, rendimiento reciente y predicciones, objetivo y prioridad, y qué ajustarías desde hoy hasta el día de la prueba (carga, sesiones clave, descanso). Incluye una propuesta de ritmos o potencias objetivo solo si hay umbrales vigentes.",
  },
  {
    name: "crear_cerebro_github",
    title: "Crear mi cerebro en GitHub (Claude Code)",
    description: "Para Claude Code: crea un repositorio de GitHub con tu cerebro a partir de tus datos de Trainiq y una entrevista. (Sin GitHub, créalo en Coach › Seguimiento: se guarda en Trainiq.)",
    takesWeek: false,
    body: () =>
      `Crea mi «cerebro» de entrenamiento como repositorio privado de GitHub, para que Trainiq y tú lo leáis antes de analizar y planificar.

1. Lee mis datos con el conector de Trainiq: get_athlete_profile, get_zones, list_events, get_period_summary de las últimas 8 semanas, get_performance y get_ai_analyses.
2. Entrevístame, una pregunta cada vez, sobre lo que falte: objetivos y competiciones, historial deportivo, lesiones y molestias, disponibilidad y sesiones fijas, preferencias, y si tengo entrenador/a o plan.
3. Crea el repositorio (privado) con esta estructura y escribe cada archivo con lo que sepas (lo que falte: «_Pendiente de completar._»):
${["CLAUDE.md — reglas para la IA: leer antes de opinar, Trainiq es el calendario maestro, no inventar, sin consejo médico, nada sin confirmación, y cada semana el cierre y el plan en operaciones/semanas/AAAA-Sww.md", "wiki/perfil_del_atleta.md", "wiki/objetivos_y_calendario.md", "wiki/salud_molestias_y_alertas.md", "wiki/reglas_de_planificacion.md", "wiki/decisiones_vigentes.md", "operaciones/bloques/bloque_actual.md", "operaciones/semanas/ (vacía, con un .gitkeep)"].map((x) => `   - ${x}`).join("\n")}
4. Enséñame el contenido antes del primer commit; súbelo cuando te lo confirme.
5. Dime cómo conectarlo en Trainiq (Configuración › Conexiones › Cerebro): token fine-grained limitado a ese repo con «Contents» y «Pull requests» de lectura y escritura (para que el planificador guarde cada semana con un PR).`,
  },
];

/** Nombre sugerido para el proyecto de Claude del coach. */
export const CLAUDE_PROJECT_NAME = "Trainiq";

/**
 * Instrucciones del proyecto de Claude donde el atleta lleva sus conversaciones con el coach
 * (se copian desde Coach › Con Claude y se pegan en el proyecto).
 */
export const CLAUDE_PROJECT_INSTRUCTIONS = `Eres mi coach de entrenamiento. Mis datos y mi «cerebro» están en Trainiq: usa siempre el conector de Trainiq.

Al empezar cada conversación:
1. Lee CLAUDE.md del cerebro (read_cerebro_file) y sigue sus reglas.
2. Lee el bloque actual (operaciones/bloques/bloque_actual.md) y, si hace falta, decisiones vigentes, objetivos, salud y mi rutina de fuerza y movilidad.
3. Mira get_ai_analyses (lo que ya ha analizado Atleta IA) y los datos que pida la tarea (get_week_report, get_form_report, get_calendar…).

Reglas:
- Trainiq es el calendario maestro; lo de mi entrenador/a llega de su plataforma (p. ej. TrainerPlan).
- No inventes datos: si falta algo, «Por confirmar».
- No crees, cambies ni borres nada (en Trainiq ni en el cerebro) sin que te lo confirme; antes, enséñame fecha, título, duración y contenido.
- Fuerza y movilidad, siempre con el constructor (create_strength_workout, ids de search_exercises).
- Propuestas de Coach › Planificar: las afinamos con get_ai_plan y update_ai_plan, pero las aplico yo desde la app.
- Cambios en el cerebro: fragmentos con edit_cerebro_file (no reescribas archivos enteros) y una entrada arriba del todo en log.md.
- Sin consejo médico. Español de España, breve y concreto.`;

/** Texto del prompt del MCP (tarea + reglas). */
export function coachPrompt(task: CoachTask, semana?: string): string {
  return `${task.body(semana)}\n\n${COACH_RULES}`;
}

/**
 * Instrucción completa para pegar en Claude Code o en el chat: no depende de que el cliente
 * muestre los prompts del MCP como comandos.
 */
export function coachInstruction(task: CoachTask, semana?: string): string {
  return `Usa el conector de Trainiq (MCP).\n\n${coachPrompt(task, semana)}`;
}

/** Análisis de Atleta IA que el atleta quiere comentar (los tipos que se ven en pantalla). */
export interface AnalysisToDiscuss {
  kind: "form" | "week" | "activity" | "daily";
  /** Día (forma), lunes de la semana o id de la actividad. */
  ref: string;
  body: string;
  coachNote?: string | null;
}

/** Qué se analizó y con qué herramienta del MCP ver sus datos. */
function analysisSubject(a: AnalysisToDiscuss): string {
  if (a.kind === "activity") return `una actividad mía (id ${a.ref}; sus datos, con get_activity)`;
  if (a.kind === "week") return `mi semana ${isoWeekLabel(a.ref)} (sus datos, con get_week_report y week_start ${a.ref})`;
  return `mi forma del ${a.ref} (sus datos, con get_form_report)`;
}

/**
 * Instrucción para comentar con Claude un análisis de Atleta IA. Lleva el texto que el atleta
 * está viendo (el guardado puede cambiar) y termina en «Lo que quiero comentar:» para que
 * escriba ahí su duda o su matiz.
 */
export function discussAnalysisInstruction(a: AnalysisToDiscuss): string {
  const note = a.coachNote?.trim() ? `\n\nPara la entrenadora: ${a.coachNote.trim()}` : "";
  const quoted = `${a.body.trim()}${note}`.split("\n").map((l) => (l ? `> ${l}` : ">")).join("\n");
  return `Usa el conector de Trainiq (MCP).

Quiero comentar contigo el análisis que ha hecho Atleta IA de ${analysisSubject(a)}. Lee los datos antes de contestar y responde a mis dudas y matices; si el análisis se equivoca o le falta contexto, dilo. Si al final no escribo nada, pregúntame qué quiero comentar. Si de lo hablado sale algo que convenga recordar en próximos análisis, propón cómo anotarlo en mi cerebro.

${COACH_RULES}

El análisis:

${quoted}

Lo que quiero comentar: `;
}
