import { z } from "zod";

/**
 * Cerebro en Trainiq: estructura de archivos (la misma que la de un cerebro en GitHub, para
 * que Atleta IA y Claude lo lean igual) y el asistente «Crear mi cerebro».
 */

/** Archivos del cerebro y para qué sirve cada uno. */
export const CEREBRO_STRUCTURE = [
  { path: "CLAUDE.md", title: "Reglas del cerebro", purpose: "Qué es este cerebro, cómo debe usarlo la IA (Atleta IA, Claude) y reglas que no se pueden saltar." },
  { path: "wiki/perfil_del_atleta.md", title: "Perfil del atleta", purpose: "Quién es: deportes, nivel, historial deportivo, umbrales y marcas de referencia." },
  { path: "wiki/objetivos_y_calendario.md", title: "Objetivos y calendario", purpose: "Objetivos de la temporada y competiciones con prioridad (A, B, C) y objetivo de cada una." },
  { path: "wiki/salud_molestias_y_alertas.md", title: "Salud, molestias y alertas", purpose: "Lesiones pasadas, molestias actuales y señales de alarma." },
  { path: "wiki/reglas_de_planificacion.md", title: "Reglas de planificación", purpose: "Disponibilidad semanal, sesiones fijas, días de descanso, límites de carga y preferencias." },
  { path: "wiki/decisiones_vigentes.md", title: "Decisiones vigentes", purpose: "Decisiones tomadas que siguen en pie (con fecha y por qué)." },
  { path: "operaciones/bloques/bloque_actual.md", title: "Bloque actual", purpose: "El bloque de entrenamiento en curso: objetivo, fechas, semanas tipo y criterios." },
] as const;

/** Preguntas del asistente. */
export const CEREBRO_QUESTIONS = [
  { key: "goals", label: "Objetivos y competiciones", placeholder: "Qué quieres conseguir esta temporada, carreras con fecha y objetivo (p. ej. media maratón de Aspe el 20/12 en 1h40)." },
  { key: "history", label: "Historial deportivo", placeholder: "Desde cuándo entrenas, qué deportes, volumen habitual, mejores marcas." },
  { key: "health", label: "Lesiones y molestias", placeholder: "Lesiones pasadas, molestias ahora, cosas a vigilar." },
  { key: "availability", label: "Disponibilidad", placeholder: "Días y horas por semana, sesiones fijas (p. ej. natación con el club el jueves), días de descanso." },
  { key: "preferences", label: "Cómo te gusta entrenar", placeholder: "Rodillo o calle, sesiones que te gustan o no, fuerza, si vas con grupo…" },
  { key: "coach", label: "Entrenador/a o plan", placeholder: "Si tienes entrenador/a o sigues un plan, y cómo encaja (p. ej. publica la semana el lunes en TrainerPlan)." },
] as const;
export type CerebroQuestionKey = (typeof CEREBRO_QUESTIONS)[number]["key"];

export const CerebroCreateInput = z.object({
  answers: z.record(z.string(), z.string().max(4000)).default({}),
  /** true: la IA escribe el cerebro con las respuestas y los datos de Trainiq; false: plantilla. */
  useAi: z.boolean().default(true),
});
export type CerebroCreateInput = z.infer<typeof CerebroCreateInput>;

export const CerebroFileInput = z.object({
  path: z.string().min(4).max(200),
  content: z.string().max(200_000),
  message: z.string().max(300).optional(),
});

const PENDING = "_Pendiente de completar._";
const block = (text: string | undefined) => (text?.trim() ? text.trim() : PENDING);

/** Cerebro inicial sin IA: la estructura con las respuestas del asistente. */
export function cerebroTemplate(answers: Partial<Record<CerebroQuestionKey, string>>, athlete: { name: string; athleteType?: string | null }): { path: string; content: string }[] {
  const a = answers;
  return [
    {
      path: "CLAUDE.md",
      content: `# Cerebro de ${athlete.name}

Este es el cerebro de entrenamiento de ${athlete.name}, guardado en Trainiq. Atleta IA (análisis y planificación de Trainiq) y Claude (con el conector de Trainiq) lo leen antes de opinar.

## Reglas para la IA

- Lee primero este archivo, el perfil, los objetivos, la salud y las reglas de planificación.
- Trainiq es el calendario maestro: lo que se planifica se crea allí, siempre con confirmación del atleta.
- No inventes datos: si falta algo, «Pendiente de completar».
- Sin consejo médico: ante dolor o señales raras, prudencia y consultar.
- Cada semana, el planificador guarda el cierre y el plan en \`operaciones/semanas/AAAA-Sww.md\`.
`,
    },
    { path: "wiki/perfil_del_atleta.md", content: `# Perfil del atleta\n\n- Nombre: ${athlete.name}\n- Tipo de atleta: ${athlete.athleteType ?? "pendiente"}\n\n## Historial deportivo\n\n${block(a.history)}\n\n## Preferencias\n\n${block(a.preferences)}\n` },
    { path: "wiki/objetivos_y_calendario.md", content: `# Objetivos y calendario\n\n${block(a.goals)}\n` },
    { path: "wiki/salud_molestias_y_alertas.md", content: `# Salud, molestias y alertas\n\n${block(a.health)}\n` },
    { path: "wiki/reglas_de_planificacion.md", content: `# Reglas de planificación\n\n## Disponibilidad\n\n${block(a.availability)}\n\n## Entrenador/a o plan\n\n${block(a.coach)}\n` },
    { path: "wiki/decisiones_vigentes.md", content: `# Decisiones vigentes\n\n${PENDING}\n` },
    { path: "operaciones/bloques/bloque_actual.md", content: `# Bloque actual\n\n${PENDING}\n` },
  ];
}

/** Esquema JSON de la respuesta de la IA al crear el cerebro. */
export const CEREBRO_AI_SCHEMA = {
  type: "object",
  properties: {
    files: {
      type: "array",
      items: {
        type: "object",
        properties: { path: { type: "string" }, content: { type: "string" } },
        required: ["path", "content"],
        additionalProperties: false,
      },
    },
  },
  required: ["files"],
  additionalProperties: false,
} as const;
