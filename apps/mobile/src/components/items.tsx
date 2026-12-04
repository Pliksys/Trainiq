import type { ActivitySummary, CalendarWorkout, TrainingEvent } from "@trainiq/client";
import { SPORT_LABELS } from "@trainiq/core";
import { router } from "expo-router";
import { Pressable, View } from "react-native";
import { fmt } from "../lib/format";
import { sportColor, useColors } from "../lib/theme";
import { SportDot, T } from "./ui";

const STATUS: Record<CalendarWorkout["status"], { label: string; color: (c: ReturnType<typeof useColors>) => string }> = {
  planned: { label: "Planificado", color: (c) => c.muted },
  completed: { label: "Hecho", color: (c) => c.ok },
  partial: { label: "Parcial", color: (c) => c.warn },
  missed: { label: "No hecho", color: (c) => c.missed },
};

/** Entreno del calendario: barra de color del deporte, título, plan o realizado. */
export function WorkoutItem({ w }: { w: CalendarWorkout }) {
  const c = useColors();
  const st = STATUS[w.status];
  const a = w.activity;
  return (
    <Pressable
      onPress={() => router.push(`/workout/${w.id}`)}
      style={({ pressed }) => ({
        backgroundColor: c.panel,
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
        <T small style={{ color: st.color(c), fontWeight: "600" }}>{st.label}</T>
      </View>
      <T muted small>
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
