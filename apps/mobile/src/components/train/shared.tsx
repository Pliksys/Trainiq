import type { DoneSet, ExerciseHistory, LiveBlock, LiveExercise, LiveSet } from "@trainiq/core";
import { formatDuration } from "@trainiq/core";
import { Pressable, View } from "react-native";
import { BRAND, useColors } from "../../lib/theme";
import { T } from "../ui";

/** Lo de la última vez que se hizo un ejercicio y sus récords (para «Anterior» y los PR). */
export interface PrevInfo {
  sets: DoneSet[];
  records: { weightKg: number | null; e1rmKg: number | null };
}

/** La sesión más reciente del historial que no sea este mismo entreno. */
export function prevInfo(h: ExerciseHistory | undefined, workoutId: string): PrevInfo | undefined {
  if (!h) return undefined;
  const last = h.sessions.find((s) => s.workoutId !== workoutId && s.source === "result") ?? h.sessions.find((s) => s.workoutId !== workoutId);
  return { sets: last?.sets ?? [], records: { weightKg: h.records.weight?.valueKg ?? null, e1rmKg: h.records.e1rm?.valueKg ?? null } };
}

const num = (n: number) => String(Math.round(n * 100) / 100).replace(".", ",");

/** «20 × 10», «45 s», «12»: una serie hecha, en corto (kg tal como se apuntan). */
export function shortSet(s: { reps?: number | null; loadKg?: number | null; durationS?: number | null } | undefined): string {
  if (!s) return "—";
  const work = s.reps != null ? String(s.reps) : s.durationS != null ? `${Math.round(s.durationS)} s` : null;
  if (s.loadKg) return work ? `${num(s.loadKg)} × ${work}` : `${num(s.loadKg)} kg`;
  return work ?? "—";
}

/** Si el ejercicio se apunta por tiempo (plancha, estiramientos). */
export const isTimed = (ex: LiveExercise) => ex.sets.every((s) => s.set.durationS != null && s.set.reps == null);

/** Etiqueta de la serie: «C» los calentamientos y el resto numeradas. */
export function setLabels(ex: LiveExercise): string[] {
  let n = 0;
  return ex.sets.map((s) => (s.set.setType === "warmup" ? "C" : String(++n)));
}

/** Lo que se ve en un campo vacío: lo planificado; si no hay, lo de la última vez y, para el peso, el de la serie anterior de hoy. */
export function fallbackOf(s: LiveSet, prev: DoneSet | undefined, carriedKg: number | null = null) {
  return {
    reps: s.reps ?? prev?.reps ?? null,
    loadKg: s.loadKg ?? prev?.loadKg ?? carriedKg,
    durationS: s.durationS ?? prev?.durationS ?? null,
  };
}

export const timeLabel = (s: number) => formatDuration(Math.max(0, Math.round(s)));

/** Píldora de texto pulsable (acciones pequeñas). */
export function Pill({ title, onPress, neutral }: { title: string; onPress: () => void; neutral?: boolean }) {
  const c = useColors();
  return (
    <Pressable
      onPress={onPress}
      hitSlop={6}
      style={({ pressed }) => [
        { backgroundColor: neutral ? c.chip : c.accentSoft, borderRadius: 20, minHeight: 40, justifyContent: "center", paddingHorizontal: 16 },
        pressed && { opacity: 0.6 },
      ]}
    >
      <T small style={{ color: neutral ? c.muted : c.accent, fontWeight: "700" }}>{title}</T>
    </Pressable>
  );
}

/** Etiqueta pequeña de color (PR, AÑADIDO). */
export function Badge({ text, color, bg }: { text: string; color: string; bg: string }) {
  return (
    <View style={{ backgroundColor: bg, borderRadius: 5, paddingHorizontal: 5, paddingVertical: 1 }}>
      <T style={{ color, fontSize: 11, fontWeight: "800" }}>{text}</T>
    </View>
  );
}

/** Etiqueta «PR» (récord) en el color de aviso. */
export function PrBadge() {
  const c = useColors();
  return <Badge text="PR" color={c.warn} bg={c.warn + "26"} />;
}

const SUPERSET_LIGHT = ["#0891b2", "#7c3aed", "#c2410c", "#db2777", "#15803d", "#1d4ed8"];
const SUPERSET_DARK = ["#22d3ee", "#a78bfa", "#fbbf24", "#f472b6", "#4ade80", "#60a5fa"];

/**
 * Color y letra de cada superserie (A, B, C…), por orden en la sesión: cada una con un color
 * distinto para distinguirlas cuando hay más de una.
 */
export function useSupersetStyles(blocks: readonly LiveBlock[]): Map<string, { color: string; letter: string }> {
  const c = useColors();
  const palette = c.bg === BRAND.navy ? SUPERSET_DARK : SUPERSET_LIGHT;
  const out = new Map<string, { color: string; letter: string }>();
  let n = 0;
  for (const b of blocks) {
    if (b.exercises.length < 2) continue;
    out.set(b.key, { color: palette[n % palette.length]!, letter: String.fromCharCode(65 + (n % 26)) });
    n++;
  }
  return out;
}
