import type { ActivitySummary, CalendarWorkout, TrainingEvent } from "@trainiq/client";
import { SPORT_LABELS } from "@trainiq/core";
import { router } from "expo-router";
import { Pressable, useColorScheme, View } from "react-native";
import { fmt } from "../lib/format";
import { COMPLIANCE, sportColor, useColors, type ComplianceKey } from "../lib/theme";
import { SportDot, T } from "./ui";

/** Gris pendiente; rojo no hecho; hecho en verde/amarillo/naranja según el cumplimiento. */
export function workoutLook(w: Pick<CalendarWorkout, "status" | "compliance">) {
  if (w.status === "missed") return { key: "missed" as ComplianceKey, label: "No hecho" };
  if (w.status === "planned") return { key: null, label: "Planificado" };
  const pct = w.compliance?.pct;
  return { key: (w.compliance?.color ?? "green") as ComplianceKey, label: pct != null ? `Hecho · ${pct} %` : "Hecho" };
}

/** Entreno del calendario: barra del deporte, título y plan o realizado, con el color de cumplimiento. */
export function WorkoutItem({ w }: { w: CalendarWorkout }) {
  const c = useColors();
  const dark = useColorScheme() === "dark";
  const look = workoutLook(w);
  const tone = look.key ? COMPLIANCE[look.key] : null;
  const a = w.activity;
  return (
    <Pressable
      onPress={() => router.push(`/workout/${w.id}`)}
      style={({ pressed }) => ({
        backgroundColor: tone ? (dark ? tone.bgDark : tone.bg) : c.panel,
        borderRadius: 12,
        padding: 12,
        paddingLeft: 14,
        borderLeftWidth: 4,
        borderLeftColor: sportColor(w.sport),
        gap: 3,
        opacity: pressed ? 0.6 : 1,
      })}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <T bold numberOfLines={1} style={{ flex: 1 }}>{w.title}</T>
        <T small style={{ color: tone ? (dark ? "#fff" : tone.fg) : c.muted, fontWeight: "600" }}>{look.label}</T>
      </View>
      <T muted small style={tone && dark ? { color: "#e5e7eb" } : undefined}>
        {a
          ? `${fmt.dur(a.durationS)}${a.distanceM ? ` · ${fmt.dist(a.distanceM)}` : ""} · ${fmt.tss(a.tss)} TSS`
          : `${SPORT_LABELS[w.sport]} · ${fmt.dur(w.plannedDurationS)}${w.plannedDistanceM ? ` · ${fmt.dist(w.plannedDistanceM)}` : ""} · ${fmt.tss(w.plannedTss)} TSS`}
      </T>
    </Pressable>
  );
}

/** Actividad suelta (sin entreno planificado). */
export function ActivityItem({ a, showDate }: { a: ActivitySummary; showDate?: boolean }) {
  const c = useColors();
  return (
    <Pressable
      onPress={() => router.push(`/activity/${a.id}`)}
      style={({ pressed }) => ({ backgroundColor: c.panel, borderRadius: 12, padding: 12, gap: 3, opacity: pressed ? 0.6 : 1 })}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <SportDot sport={a.sport} />
        <T bold numberOfLines={1} style={{ flex: 1 }}>{a.title ?? SPORT_LABELS[a.sport]}</T>
        {showDate && <T muted small>{fmt.short(a.startTime)}</T>}
      </View>
      <T muted small>
        {fmt.dur(a.durationS)}
        {a.distanceM ? ` · ${fmt.dist(a.distanceM)}` : ""} · {fmt.tss(a.tss)} TSS
        {a.avgHr ? ` · ${Math.round(a.avgHr)} ppm` : ""}
      </T>
    </Pressable>
  );
}

const PRIO_COLORS = { A: "#dc2626", B: "#d97706", C: "#64748b" } as const;

export function EventItem({ e, daysToGo }: { e: TrainingEvent; daysToGo?: number }) {
  const c = useColors();
  const color = PRIO_COLORS[e.priority ?? "C"];
  return (
    <View style={{ backgroundColor: c.panel, borderRadius: 12, padding: 12, flexDirection: "row", gap: 12, alignItems: "center" }}>
      <View style={{ width: 46, alignItems: "center", borderRadius: 8, borderWidth: 1.5, borderColor: color, paddingVertical: 3 }}>
        <T small style={{ color, fontWeight: "700" }}>{fmt.short(e.date).split(" ")[1]!.toUpperCase()}</T>
        <T style={{ fontSize: 18, fontWeight: "700" }}>{Number(e.date.slice(8))}</T>
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <T bold numberOfLines={1}>{e.name}</T>
        <T muted small numberOfLines={1}>
          {[e.priority && `Prioridad ${e.priority}`, e.distanceM && fmt.dist(e.distanceM), e.location, daysToGo != null && `en ${daysToGo} d`]
            .filter(Boolean)
            .join(" · ")}
        </T>
      </View>
    </View>
  );
}
