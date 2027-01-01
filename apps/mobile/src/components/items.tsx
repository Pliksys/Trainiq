import type { ActivitySummary, CalendarNote, CalendarWorkout, TrainingEvent } from "@trainiq/client";
import { SPORT_LABELS, activityLabel, isVirtualRide, eventCountdown, eventKindLabel, formatDuration, liveCounts } from "@trainiq/core";
import { router } from "expo-router";
import { Pressable, View } from "react-native";
import { fmt } from "../lib/format";
import { elapsedOf, useInProgress, useTick, type InProgress } from "../lib/liveWorkout";
import { sportColor, useColors, useCompliance, type ComplianceKey } from "../lib/theme";
import { StepStrip } from "./Session";
import { SportDot, T } from "./ui";
import { Icon } from "./Icon";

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
  const compliance = useCompliance();
  const look = workoutLook(w);
  const tone = look.key ? compliance[look.key] : null;
  const a = w.activity;
  const exercises = detailed ? (w.strength?.blocks ?? []).flatMap((b) => b.exercises.map((e) => e.name ?? e.exerciseId)) : [];
  // Entreno de fuerza en curso en este móvil: tocarlo vuelve al entrenamiento.
  const live = useInProgress(w.activity ? undefined : w.id);
  return (
    <Pressable
      onPress={() => (live ? router.push({ pathname: "/workout/train", params: { id: w.id } }) : router.push(`/workout/${w.id}`))}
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
        {live ? null : <T small style={{ color: tone ? tone.fg : c.muted, fontWeight: "600" }}>{look.label}</T>}
      </View>
      {live && <LiveBadge p={live} />}
      {detailed ? (
        <>
          <T style={{ fontSize: 15 }}>
            <T bold style={{ fontSize: 15 }}>{fmt.dur(a ? a.durationS : w.plannedDurationS)}</T>
            {(a ? a.distanceM : w.plannedDistanceM) ? `  ${fmt.dist((a ? a.distanceM : w.plannedDistanceM)!)}` : ""}
            {(a ? a.tss : w.plannedTss) != null ? `  ${fmt.tss(a ? a.tss : w.plannedTss)} TSS` : ""}
            {(w.parts?.length ?? 0) > 1 ? `  · ${w.parts!.length} partes` : ""}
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
                    <T style={{ color: "#fff", fontSize: 11, fontWeight: "700" }}>{String.fromCharCode(65 + i)}</T>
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

/** Etiqueta «EN CURSO» con el tiempo que lleva y las series hechas. */
export function LiveBadge({ p }: { p: InProgress }) {
  const c = useColors();
  const now = useTick(p.pausedAt == null);
  const n = liveCounts(p.live);
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6, backgroundColor: "rgba(24,232,143,0.16)" }}>
        <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: c.progress }} />
        <T style={{ color: c.progress, fontSize: 11, fontWeight: "800", letterSpacing: 0.6, fontVariant: ["tabular-nums"] }}>
          EN CURSO · {formatDuration(Math.round(elapsedOf(p, now)))}{p.pausedAt != null ? " (pausa)" : ""}
        </T>
      </View>
      <T muted small>{n.done} de {n.total} series</T>
    </View>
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
        <T bold numberOfLines={1} style={{ flex: 1 }}>{a.title ?? activityLabel(a)}</T>
        {showDate && <T muted small>{fmt.short(a.startTime)}</T>}
      </View>
      <T muted small>
        {fmt.dur(a.durationS)}
        {a.distanceM ? ` · ${fmt.dist(a.distanceM)}` : ""} · {fmt.tss(a.tss)} TSS
        {a.avgHr ? ` · ${Math.round(a.avgHr)} ppm` : ""}
        {isVirtualRide(a) ? " · Virtual" : ""}
      </T>
    </Pressable>
  );
}

// La A con el cian de marca (oscuro, para el texto blanco): el rojo queda para «no hecho».
const PRIO_COLORS = { A: "#0e7490", B: "#d97706", C: "#64748b" } as const;
const EVENT_BLUE = "#1d4ed8";

const localToday = () => {
  const t = new Date();
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`;
};

/**
 * Evento: tarjeta azul con banderín (mes y día), cuenta atrás y título en mayúsculas, para
 * que se distinga de un vistazo de los entrenos. Tocarlo lo edita.
 */
export function EventItem({ e }: { e: TrainingEvent; daysToGo?: number }) {
  const c = useColors();
  const today = localToday();
  const meta = [eventKindLabel(e.sport, e.subtype), e.priority && `Prioridad ${e.priority}`, e.location].filter(Boolean).join(" · ");
  return (
    <Pressable
      onPress={() => router.push({ pathname: "/event/edit", params: { id: e.id } })}
      style={({ pressed }) => ({
        backgroundColor: pressed ? c.eventBgPressed : c.eventBg,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: c.eventBorder,
        flexDirection: "row",
        gap: 12,
        paddingLeft: 10,
        paddingRight: 12,
        opacity: e.date < today ? 0.6 : 1,
        shadowColor: "#1e40af",
        shadowOpacity: 0.15,
        shadowRadius: 4,
        shadowOffset: { width: 0, height: 1 },
      })}
    >
      <View style={{ width: 54, alignItems: "center" }}>
        <View style={{ width: 54, backgroundColor: EVENT_BLUE, alignItems: "center", paddingTop: 4, paddingBottom: 4 }}>
          <T style={{ color: "white", fontSize: 11, fontWeight: "700", letterSpacing: 0.4 }}>{fmt.short(e.date).split(" ")[1]!.toUpperCase()}</T>
          <T style={{ color: "white", fontSize: 26, fontWeight: "800", lineHeight: 28 }}>{Number(e.date.slice(8))}</T>
        </View>
        {/* Punta del banderín */}
        <View style={{ flexDirection: "row" }}>
          <View style={{ width: 0, height: 0, borderTopWidth: 10, borderTopColor: EVENT_BLUE, borderRightWidth: 27, borderRightColor: "transparent" }} />
          <View style={{ width: 0, height: 0, borderTopWidth: 10, borderTopColor: EVENT_BLUE, borderLeftWidth: 27, borderLeftColor: "transparent" }} />
        </View>
      </View>
      <View style={{ flex: 1, gap: 3, paddingVertical: 10 }}>
        <T style={{ color: c.eventAccent, fontWeight: "800", fontSize: 13, textTransform: "uppercase" }}>{eventCountdown(e.date, today)}</T>
        <T style={{ fontWeight: "800", fontSize: 17, textTransform: "uppercase", color: c.eventInk }} numberOfLines={3}>
          {e.name}
        </T>
        {meta ? <T small style={{ color: c.eventMuted }}>{meta}</T> : null}
      </View>
      {e.priority && (
        <View style={{ position: "absolute", top: 8, right: 8, backgroundColor: PRIO_COLORS[e.priority], borderRadius: 5, paddingHorizontal: 6, paddingVertical: 1 }}>
          <T style={{ color: "white", fontSize: 11, fontWeight: "800" }}>{e.priority}</T>
        </View>
      )}
    </Pressable>
  );
}

/** Nota del día (para la entrenadora o la IA): pósit amarillo. Tocarla la edita. */
export function NoteItem({ n }: { n: CalendarNote }) {
  const c = useColors();
  return (
    <Pressable
      onPress={() => router.push({ pathname: "/note/edit", params: { id: n.id } })}
      style={({ pressed }) => ({
        backgroundColor: pressed ? c.noteBgPressed : c.noteBg,
        borderRadius: 10,
        borderWidth: 1,
        borderColor: c.noteBorder,
        borderLeftWidth: 4,
        borderLeftColor: "#eab308",
        padding: 10,
        gap: 2,
      })}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}><Icon name="note.text" color={c.noteInk} size={15} glyph="📝" /><T bold style={{ color: c.noteInk, flexShrink: 1 }} numberOfLines={1}>{n.title}</T></View>
      {n.body ? <T small style={{ color: c.noteInk }} numberOfLines={4}>{n.body}</T> : null}
    </Pressable>
  );
}
