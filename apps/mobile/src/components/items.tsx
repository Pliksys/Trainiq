import type { ActivitySummary, CalendarWorkout, TrainingEvent } from "@trainiq/client";
import { SPORT_LABELS, eventKindLabel } from "@trainiq/core";
import { router } from "expo-router";
import { Pressable, View } from "react-native";
import { fmt } from "../lib/format";
import { COMPLIANCE, sportColor, useColors, type ComplianceKey } from "../lib/theme";
import { StepStrip } from "./Session";
import { SportDot, T } from "./ui";

/** Gris pendiente; rojo no hecho; hecho en verde/amarillo/naranja según el cumplimiento. */
export function workoutLook(w: Pick<CalendarWorkout, "status" | "compliance">) {
  if (w.status === "missed") return { key: "missed" as ComplianceKey, label: "No hecho" };
  if (w.status === "planned") return { key: null, label: "Planificado" };
  const pct = w.compliance?.pct;
  return { key: (w.compliance?.color ?? "green") as ComplianceKey, label: pct != null ? `Hecho · ${pct} %` : "Hecho" };
}

/**
 * Entreno del calendario: barra del deporte, título y plan o realizado, con el color de
 * cumplimiento. Con `detailed` (agenda) muestra además descripción, plan frente a hecho,
 * ejercicios de fuerza y el perfil de pasos, como las tarjetas de TrainingPeaks.
 */
export function WorkoutItem({ w, detailed }: { w: CalendarWorkout; detailed?: boolean }) {
  const c = useColors();
  const look = workoutLook(w);
  const tone = look.key ? COMPLIANCE[look.key] : null;
  const a = w.activity;
  const exercises = detailed ? (w.strength?.blocks ?? []).flatMap((b) => b.exercises.map((e) => e.name ?? e.exerciseId)) : [];
  return (
    <Pressable
      onPress={() => router.push(`/workout/${w.id}`)}
      style={({ pressed }) => ({
        backgroundColor: tone ? tone.bg : c.panel,
        borderRadius: 12,
        padding: 12,
        paddingLeft: 14,
        borderLeftWidth: 4,
        borderLeftColor: sportColor(w.sport),
        gap: detailed ? 5 : 3,
        opacity: pressed ? 0.6 : 1,
      })}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <T bold numberOfLines={detailed ? 2 : 1} style={{ flex: 1 }}>{w.title}</T>
        <T small style={{ color: tone ? tone.fg : c.muted, fontWeight: "600" }}>{look.label}</T>
      </View>
      {detailed ? (
        <>
          <T style={{ fontSize: 15 }}>
            <T bold style={{ fontSize: 15 }}>{fmt.dur(a ? a.durationS : w.plannedDurationS)}</T>
            {(a ? a.distanceM : w.plannedDistanceM) ? `  ${fmt.dist((a ? a.distanceM : w.plannedDistanceM)!)}` : ""}
            {(a ? a.tss : w.plannedTss) != null ? `  ${fmt.tss(a ? a.tss : w.plannedTss)} TSS` : ""}
          </T>
          {a && (w.plannedDurationS || w.plannedTss) ? (
            <T muted small>
              Plan: {fmt.dur(w.plannedDurationS)}
              {w.plannedDistanceM ? ` · ${fmt.dist(w.plannedDistanceM)}` : ""}
              {w.plannedTss != null ? ` · ${fmt.tss(w.plannedTss)} TSS` : ""}
            </T>
          ) : null}
          {w.description ? <T muted small numberOfLines={3}>{w.description}</T> : null}
          {exercises.length > 0 && (
            <View style={{ gap: 3 }}>
              {exercises.slice(0, 3).map((n, i) => (
                <View key={i} style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                  <View style={{ width: 18, height: 18, borderRadius: 9, backgroundColor: sportColor(w.sport), alignItems: "center", justifyContent: "center" }}>
                    <T style={{ color: "#fff", fontSize: 10, fontWeight: "700" }}>{String.fromCharCode(65 + i)}</T>
                  </View>
                  <T small numberOfLines={1} style={{ flex: 1 }}>{n}</T>
                </View>
              ))}
              {exercises.length > 3 && <T muted small>{exercises.length - 3} más</T>}
            </View>
          )}
          {w.structure?.items?.length ? <StepStrip structure={w.structure} sport={w.sport} height={26} /> : null}
          {w.rpe != null || w.feel != null ? (
            <T muted small>
              {[w.rpe != null && `RPE ${w.rpe}`, w.feel != null && ["", "Muy débil", "Débil", "Normal", "Fuerte", "Muy fuerte"][w.feel]].filter(Boolean).join(" · ")}
            </T>
          ) : null}
        </>
      ) : (
        <T muted small>
          {a
            ? `${fmt.dur(a.durationS)}${a.distanceM ? ` · ${fmt.dist(a.distanceM)}` : ""} · ${fmt.tss(a.tss)} TSS`
            : `${SPORT_LABELS[w.sport]} · ${fmt.dur(w.plannedDurationS)}${w.plannedDistanceM ? ` · ${fmt.dist(w.plannedDistanceM)}` : ""} · ${fmt.tss(w.plannedTss)} TSS`}
        </T>
      )}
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
    <Pressable
      onPress={() => router.push({ pathname: "/event/edit", params: { id: e.id } })}
      style={({ pressed }) => ({ backgroundColor: c.panel, borderRadius: 12, padding: 12, flexDirection: "row", gap: 12, alignItems: "center", opacity: pressed ? 0.6 : 1 })}
    >
      <View style={{ width: 46, alignItems: "center", borderRadius: 8, borderWidth: 1.5, borderColor: color, paddingVertical: 3 }}>
        <T small style={{ color, fontWeight: "700" }}>{fmt.short(e.date).split(" ")[1]!.toUpperCase()}</T>
        <T style={{ fontSize: 18, fontWeight: "700" }}>{Number(e.date.slice(8))}</T>
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <T bold numberOfLines={1}>{e.name}</T>
        <T muted small numberOfLines={1}>
          {[eventKindLabel(e.sport, e.subtype), e.priority && `Prioridad ${e.priority}`, e.distanceM && fmt.dist(e.distanceM), e.location, daysToGo != null && `en ${daysToGo} d`]
            .filter(Boolean)
            .join(" · ")}
        </T>
      </View>
    </Pressable>
  );
}
