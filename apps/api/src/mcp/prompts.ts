import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

/**
 * Prompts del MCP: el «coach» es el Claude del propio atleta (con su suscripción) usando
 * este conector. Cada prompt arranca una tarea habitual con las mismas reglas que el
 * cerebro: leer antes de opinar, no inventar datos, proponer sin escribir.
 */
const RULES = `Reglas:
- Trainiq es el calendario maestro: lo planificado es lo que hay en get_calendar (si el cerebro dice que es TrainingPeaks, manda Trainiq). Lo que se acuerde se crea o cambia aquí, siempre con confirmación.
- Consulta antes de opinar: get_athlete_profile, get_calendar (con las notas del día que deja el atleta: tenlas en cuenta), get_period_summary, get_fitness, get_performance (y las métricas de Garmin que trae get_calendar). Si el atleta tiene cerebro conectado (list_cerebro_files), lee primero su CLAUDE.md y respeta sus reglas; luego el bloque actual (operaciones/bloques/bloque_actual.md), las decisiones vigentes y las reglas de planificación.
- No inventes datos (umbrales, marcas, FC, disponibilidad, molestias, fechas): si falta algo, «Pendiente de completar» o «Por confirmar».
- Separa hechos (con fecha y fuente) de inferencias, y di las incertidumbres.
- Integra carrera, bici, natación, fuerza, movilidad y pliometría como carga total.
- No diagnostiques lesiones ni des consejo médico.
- No crees, cambies ni borres nada (ni en Trainiq ni en el cerebro) sin que el atleta lo confirme expresamente; propón los cambios de forma concreta.
- Español de España, Markdown sencillo, fechas YYYY-MM-DD y semanas ISO YYYY-Sww.`;

const week = z.string().regex(/^\d{4}-S\d{2}$/).optional().describe("Semana ISO YYYY-Sww (por defecto, la última terminada)");

export function registerPrompts(server: McpServer) {
  const text = (body: string) => ({ messages: [{ role: "user" as const, content: { type: "text" as const, text: `${body}\n\n${RULES}` } }] });

  server.registerPrompt(
    "estado_semana",
    { title: "¿Cómo va la semana?", description: "Planificado frente a hecho en la semana actual, carga y forma, y qué queda." },
    () =>
      text(
        "Revisa cómo va mi semana actual: compara lo planificado con lo hecho sesión a sesión (cumplimiento, TSS, sensaciones y notas), cómo están la carga y la forma (CTL/ATL/TSB), el sueño, la VFC y la Body Battery, y qué queda hasta el domingo. Si tengo bloque actual en el cerebro, contrástalo con él y con sus sesiones clave.",
      ),
  );

  server.registerPrompt(
    "revision_semanal",
    {
      title: "Revisión semanal",
      description: "Borrador de la revisión de una semana con la plantilla del cerebro (si la hay).",
      argsSchema: { semana: week },
    },
    ({ semana }) =>
      text(
        `Prepara la revisión semanal de ${semana ?? "la última semana terminada"}. Si mi cerebro tiene plantilla de revisión semanal (operaciones/semanas/plantilla_revision_semanal.md) y revisiones anteriores, síguelas en estructura y estilo. Incluye planificado frente a realizado, carga, métricas de recuperación, sesiones clave, cambios y motivos, y lo que hay que decidir para la semana siguiente. Es un borrador para que yo lo valide: no lo guardes en ningún sitio.`,
      ),
  );

  server.registerPrompt(
    "proponer_semana",
    {
      title: "Proponer la semana siguiente",
      description: "Propuesta de sesiones para la próxima semana según el bloque, las decisiones y la disponibilidad.",
      argsSchema: { semana: week },
    },
    ({ semana }) =>
      text(
        `Propón ${semana ? `la semana ${semana}` : "la semana que viene"}: sesiones por día (disciplina, duración, intensidad y objetivo), cuáles son clave y cuáles flexibles, y el TSS orientativo. Basa la propuesta en el bloque actual, las decisiones vigentes, las reglas de planificación, la disponibilidad y el estado de forma, y en lo que ya haya planificado en el calendario. No crees los entrenos: si te digo que sí, créalos después uno a uno enseñándome antes cada uno.`,
      ),
  );

  server.registerPrompt(
    "pasar_plan_entrenadora",
    {
      title: "Pasar el plan de la entrenadora",
      description: "Lleva a Trainiq los entrenos que la entrenadora ha publicado (p. ej. en TrainerPlan, con su conector).",
      argsSchema: { semana: week },
    },
    ({ semana }) =>
      text(
        `Pasa a Trainiq el plan que mi entrenadora ha publicado para ${semana ? `la semana ${semana}` : "la semana que viene"}: léelo con el conector de su plataforma (p. ej. TrainerPlan, solo lectura) y compáralo con lo que ya hay en get_calendar (si tengo la importación automática de TrainerPlan activa, parte ya estará: revisa solo lo que falte o no cuadre). Para cada sesión, enséñame cómo quedaría en Trainiq (fecha, título, disciplina, duración, estructura por pasos con intensidades relativas al umbral y descripción) y qué ajustarías según el bloque actual y mi disponibilidad. No crees nada hasta que te lo confirme; después, crea solo lo confirmado (create_workout o create_strength_workout) y sin duplicar lo que ya esté.`,
      ),
  );

  server.registerPrompt(
    "preparar_competicion",
    { title: "Preparar la próxima competición", description: "Cómo llego a la próxima competición y qué ajustar hasta entonces." },
    () =>
      text(
        "Analiza cómo llego a mi próxima competición (list_events y el cerebro): tendencia de forma, rendimiento reciente y predicciones, objetivo y prioridad, y qué ajustarías desde hoy hasta el día de la prueba (carga, sesiones clave, descanso). Incluye una propuesta de ritmos o potencias objetivo solo si hay umbrales vigentes.",
      ),
  );
}
