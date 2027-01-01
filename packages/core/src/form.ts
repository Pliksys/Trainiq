/**
 * Lectura de la forma sin IA: estado según el TSB, frase de resumen, ritmo de subida del
 * fitness y cómo se llega a un evento. Lo usan la web, la app y el contexto de la IA.
 */

export type FormStatus = "fresh" | "neutral" | "optimal" | "high_risk" | "transition";

/** Interpretación del TSB al estilo de TrainingPeaks. */
export function formStatus(tsb: number): FormStatus {
  if (tsb > 25) return "transition";
  if (tsb > 5) return "fresh";
  if (tsb > -10) return "neutral";
  if (tsb > -30) return "optimal";
  return "high_risk";
}

export const FORM_STATES: Record<FormStatus, { label: string; color: string; hint: string }> = {
  transition: { label: "Transición", color: "#64748b", hint: "Muy descansado: se empieza a perder forma" },
  fresh: { label: "Fresco", color: "#16a34a", hint: "Listo para competir o para una sesión clave" },
  neutral: { label: "Neutro", color: "#0ea5e9", hint: "Carga y descanso equilibrados" },
  optimal: { label: "Cargado", color: "#ea580c", hint: "Construyendo forma: fatiga productiva" },
  high_risk: { label: "Sobrecarga", color: "#dc2626", hint: "Fatiga muy alta: vigila la recuperación" },
};

const n0 = (x: number) => Math.round(x);
const signed = (x: number, d = 0) => `${x > 0 ? "+" : x < 0 ? "−" : ""}${Math.abs(x).toFixed(d).replace(".", ",")}`;

/** Ritmo de subida del fitness (CTL por semana). */
export function rampSummary(ramp: number): { level: "drop" | "stable" | "healthy" | "fast" | "too_fast"; text: string } {
  if (ramp < -2) return { level: "drop", text: `El fitness baja (${signed(ramp, 1)}/semana)` };
  if (ramp < 1) return { level: "stable", text: `Fitness estable (${signed(ramp, 1)}/semana)` };
  if (ramp <= 6) return { level: "healthy", text: `Fitness ${signed(ramp, 1)}/semana: subida sana` };
  if (ramp <= 8) return { level: "fast", text: `Fitness ${signed(ramp, 1)}/semana: subida rápida, vigila la fatiga` };
  return { level: "too_fast", text: `Fitness ${signed(ramp, 1)}/semana: subida demasiado rápida, riesgo de lesión` };
}

/** Frase con el estado de forma de hoy, que sale del fitness y la fatiga de ayer (no de los de hoy). */
export function formSummary(f: { ctl: number; atl: number; tsb: number; rampRate: number }): string {
  const s = formStatus(f.tsb);
  const gap = Math.abs(n0(f.tsb));
  const lead: Record<FormStatus, string> = {
    transition: `Estás muy descansado (forma ${signed(n0(f.tsb))}): si no hay competición cerca, toca volver a cargar.`,
    fresh: `Estás fresco (forma ${signed(n0(f.tsb))}): buen momento para competir o para una sesión clave.`,
    neutral: `Carga y descanso equilibrados (forma ${signed(n0(f.tsb))}).`,
    optimal: `Estás cargado: ayer acabaste con la fatiga ${gap} puntos por encima del fitness. Es fatiga productiva; ojo si se alarga.`,
    high_risk: `Fatiga muy alta: ayer acabó ${gap} puntos por encima del fitness. Prioriza recuperar unos días.`,
  };
  return `${lead[s]} ${rampSummary(f.rampRate).text}.`;
}

/** Rango de forma (TSB) recomendado el día de un evento según su prioridad. */
export function eventFormTarget(priority: "A" | "B" | "C" | null | undefined): { min: number; max: number } | null {
  if (priority === "A") return { min: 5, max: 25 };
  if (priority === "B") return { min: 0, max: 20 };
  return null;
}

/** Cómo se llega a un evento con la forma prevista ese día. */
export function eventOutlook(
  projected: { ctl: number; tsb: number } | null | undefined,
  priority: "A" | "B" | "C" | null | undefined,
): { level: "good" | "tired" | "too_fresh" | "unknown"; text: string } {
  if (!projected) return { level: "unknown", text: "Sin previsión: planifica los días hasta el evento para verla." };
  const t = eventFormTarget(priority);
  const head = `Llegarías con fitness ~${n0(projected.ctl)} y forma ~${signed(n0(projected.tsb))}`;
  if (!t) return { level: "good", text: `${head}. Evento C: entrénalo sin descargar.` };
  if (projected.tsb < t.min) return { level: "tired", text: `${head}: algo cargado (lo ideal es ${signed(t.min)} a ${signed(t.max)}). Conviene descargar más los días previos.` };
  if (projected.tsb > t.max) return { level: "too_fresh", text: `${head}: demasiado descansado (lo ideal es ${signed(t.min)} a ${signed(t.max)}). Puedes mantener algo más de carga.` };
  return { level: "good", text: `${head}: dentro del rango bueno (${signed(t.min)} a ${signed(t.max)}).` };
}

/** Qué es cada métrica, para la leyenda. */
export const FORM_LEGEND = [
  { key: "ctl", label: "Fitness (CTL)", color: "#2563eb", text: "Tu condición física: la carga media de las últimas ~6 semanas (42 días). Sube despacio cuando entrenas con constancia." },
  { key: "atl", label: "Fatiga (ATL)", color: "#db2777", text: "El cansancio acumulado: la carga media de la última semana. Sube y baja deprisa." },
  { key: "tsb", label: "Forma (TSB)", color: "#ea580c", text: "Fitness menos fatiga. Negativa: estás construyendo (cargado). Positiva: estás descansado. Para competir, entre +5 y +25." },
  { key: "tss", label: "Carga (TSS)", color: "#94a3b8", text: "El estrés de cada sesión: 100 = una hora a tu umbral." },
] as const;

/** El texto de la previsión sin «Llegarías con fitness ~X y forma ~Y», para enseñarlo junto a esa cifra. */
export function outlookRest(text: string): string {
  const rest = text.replace(/^Llegarías con [^:.]*[:.]\s*/, "");
  return rest ? rest[0]!.toUpperCase() + rest.slice(1) : text;
}
