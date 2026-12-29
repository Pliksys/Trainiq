import { parsePace } from "./format.js";

/** Qué admite un campo numérico: entero, decimal, ritmo (m:ss) o duración (h:mm:ss, o minutos sueltos, también con decimales). */
export type NumFieldMode = "int" | "decimal" | "pace" | "duration";

/** "1:15:00", "45:00", "45" o "50,5" (minutos) → segundos. */
export function parseDuration(text: string): number | null {
  const t = text.trim();
  if (/^\d+([.,]\d+)?$/.test(t)) return Math.round(Number(t.replace(",", ".")) * 60);
  const m = /^(?:(\d+):)?(\d{1,3}):([0-5]\d)$/.exec(t);
  return m ? Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3]) : null;
}

/** Valor de lo escrito en un campo: `null` si está vacío y `undefined` si no vale (texto o negativo). */
export function readNumField(text: string, mode: NumFieldMode): number | null | undefined {
  const t = text.trim();
  if (!t) return null;
  const v = mode === "pace" ? parsePace(t) : mode === "duration" ? parseDuration(t) : Number(t.replace(",", "."));
  if (v == null || !Number.isFinite(v) || v < 0) return undefined;
  return mode === "int" ? Math.round(v) : v;
}
