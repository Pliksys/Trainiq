import type { Activity, Workout } from "@trainiq/client";
import {
  RECORD_LABELS,
  describeDoneSet,
  formatDuration,
  muscleDistribution,
  strengthBlockRounds,
  strengthDone,
  summarizeStrength,
  type MuscleGroup,
  type MuscleInfo,
  type StrengthAnalysis,
  type StrengthExerciseEntry,
  type StrengthSet,
  type StrengthWorkout,
} from "@trainiq/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Exercise } from "@trainiq/client";
import { router } from "expo-router";
import type { ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { api } from "../lib/api";
import { fmt } from "../lib/format";
import { muscleLabel } from "../lib/labels";
import { useColors } from "../lib/theme";
import { openVideo } from "../lib/video";
import { BodyMap } from "./BodyMap";
import { ExerciseThumb, useExercises } from "./ExerciseThumb";
import { Icon } from "./Icon";
import { Button, Card, ErrorText, Row, T } from "./ui";

/** Miles con punto, como en español: 8.115. */
export const kgLabel = (n: number) => `${String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ".")} kg`;

/**
 * Una serie planificada teniendo en cuenta cómo se apunta el ejercicio: «2 × 20 kg» (por
 * mancuerna), «8 reps/lado» (por lado), además de RPE, tempo y descanso.
 */
export function describePlannedSet(s: StrengthSet, ex: Pick<StrengthExerciseEntry, "perDumbbell" | "perSide">): string {
  const side = ex.perSide ? "/lado" : "";
  const parts: string[] = [];
  if (s.reps) parts.push(`${s.reps} reps${side}`);
  if (s.durationS) parts.push(`${formatDuration(s.durationS)}${side}`);
  if (s.distanceM) parts.push(fmt.dist(s.distanceM));
  if (s.load?.type === "kg") parts.push(`${ex.perDumbbell ? "2 × " : ""}${String(s.load.value).replace(".", ",")} kg`);
  else if (s.load?.type === "pct_1rm") parts.push(`${Math.round(s.load.value * 100)} % 1RM`);
  else if (s.load?.type === "bodyweight") parts.push("peso corporal");
  else if (s.load?.type === "rir") parts.push(`RIR ${s.load.value}`);
  if (s.rpe) parts.push(`RPE ${s.rpe}`);
  if (s.tempo) parts.push(`tempo ${s.tempo}`);
  if (s.restS) parts.push(`desc. ${formatDuration(s.restS)}`);
  return parts.join(" · ") || "—";
}

/** Etiquetas «mancuernas ×2» y «por lado» junto al nombre del ejercicio. */
export function ExerciseTags({ ex }: { ex: { perDumbbell?: boolean; perSide?: boolean } }) {
  const c = useColors();
  if (!ex.perDumbbell && !ex.perSide) return null;
  return (
    <Row style={{ gap: 4 }}>
      {ex.perDumbbell && <Chip color={c.accent} bg={c.accentSoft}>×2</Chip>}
      {ex.perSide && <Chip color={c.accent} bg={c.accentSoft}>/lado</Chip>}
    </Row>
  );
}

function Chip({ children, color, bg }: { children: ReactNode; color: string; bg: string }) {
  return (
    <View style={{ backgroundColor: bg, borderRadius: 6, paddingHorizontal: 6, paddingVertical: 1 }}>
      <T style={{ color, fontSize: 12, fontWeight: "700" }}>{children}</T>
    </View>
  );
}

/**
 * Abre la ficha del ejercicio (mapa muscular, material, instrucciones, vídeo, historial y
 * récords). `from: "train"` desde el modo entrenamiento (la ficha muestra «Volver al entreno»).
 */
export const openExercise = (id: string, name?: string, from?: "train") =>
  router.push({ pathname: "/exercise/[id]", params: { id, name: name ?? "", ...(from ? { from } : {}) } });

/** Catálogo id → músculos, para el reparto muscular de una sesión. */
export function muscleCatalog(map: Map<string, Exercise>): Map<string, MuscleInfo> {
  const out = new Map<string, MuscleInfo>();
  for (const [id, e] of map) out.set(id, { primaryMuscles: e.primaryMuscles as MuscleGroup[], secondaryMuscles: e.secondaryMuscles as MuscleGroup[] });
  return out;
}

function Kpi({ label, value, unit }: { label: string; value: ReactNode; unit?: string }) {
  return (
    <View style={{ width: "33.33%", paddingVertical: 4 }}>
      <T style={{ fontSize: 22, fontWeight: "700" }}>
        {value}
        {unit ? <T muted small> {unit}</T> : null}
      </T>
      <T muted small>{label}</T>
    </View>
  );
}

/**
 * Cabecera de un entreno de fuerza planificado (sin distancia): duración, TSS, ejercicios,
 * series, repeticiones y volumen («—» hasta que esté hecho; sin carga en kg, no sale).
 */
export function StrengthKpis({ workout: w }: { workout: Workout }) {
  const s = summarizeStrength(w.strength!);
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
      <Kpi label="Duración" value={fmt.dur(w.plannedDurationS ?? s.durationS)} />
      <Kpi label="TSS" value={fmt.tss(w.plannedTss)} />
      <Kpi label="Ejercicios" value={s.exerciseIds.length} />
      <Kpi label="Series" value={s.totalSets} />
      <Kpi label="Repeticiones" value={s.totalReps || "—"} />
      {s.volumeKg > 0 && <Kpi label="Volumen" value="—" />}
    </View>
  );
}

const BLOCK_LABELS = { single: "", superset: "Superserie", circuit: "Circuito" } as const;

/**
 * Bloques planificados: cada ejercicio con su miniatura (tocarla o el nombre abre su ficha)
 * y sus series. Con `muscles`, arriba la tarjeta con el mapa muscular de la sesión.
 */
export function StrengthBlocks({ strength, muscles }: { strength: StrengthWorkout; muscles?: boolean }) {
  const c = useColors();
  const ids = [...new Set(strength.blocks.flatMap((b) => b.exercises.map((e) => e.exerciseId)))];
  const exs = useExercises(ids);
  return (
    <>
      {muscles && exs.data && <SessionMuscles strength={strength} catalog={exs.map} />}
      {strength.blocks.map((b, i) => (
        <Card key={i} title={[b.name, BLOCK_LABELS[b.type] && `${BLOCK_LABELS[b.type]} · ${strengthBlockRounds(b)} rondas`].filter(Boolean).join(" · ") || undefined}>
          {b.exercises.map((e, j) => {
            const ex = exs.map.get(e.exerciseId);
            const name = e.name ?? ex?.name ?? e.exerciseId;
            return (
              <Row key={j} style={{ alignItems: "flex-start", gap: 10 }}>
                <ExerciseThumb name={name} images={ex?.images} size={48} onPress={() => openExercise(e.exerciseId, name)} />
                <View style={{ flex: 1, gap: 3 }}>
                  <Row>
                    <Pressable onPress={() => openExercise(e.exerciseId, name)} hitSlop={4} style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                      <T bold>{name}</T>
                      <ExerciseTags ex={e} />
                      <T style={{ color: c.faint, fontSize: 18 }}>›</T>
                    </Pressable>
                    {ex?.videoUrl && (
                      <Pressable onPress={() => void openVideo(ex.videoUrl!)} hitSlop={8}>
                        <T small style={{ color: c.accent, fontWeight: "600" }}>▶ Vídeo</T>
                      </Pressable>
                    )}
                  </Row>
                  {e.sets.map((s, k) => (
                    <Row key={k} style={{ alignItems: "flex-start" }}>
                      <T muted small style={{ width: 20 }}>{k + 1}.</T>
                      <T small style={{ flex: 1, color: s.setType === "warmup" ? c.muted : c.text }}>
                        {s.setType === "warmup" ? "Calentamiento · " : s.setType === "amrap" ? "AMRAP · " : s.setType === "failure" ? "Al fallo · " : ""}
                        {describePlannedSet(s, e)}
                      </T>
                    </Row>
                  ))}
                  {e.notes && <T muted small>{e.notes}</T>}
                </View>
              </Row>
            );
          })}
          {b.restBetweenRoundsS ? <T muted small>Descanso entre rondas: {fmt.dur(b.restBetweenRoundsS)}</T> : null}
        </Card>
      ))}
    </>
  );
}

/** Mapa muscular de una sesión planificada (principales y secundarios de sus ejercicios). */
function SessionMuscles({ strength, catalog }: { strength: StrengthWorkout; catalog: Map<string, Exercise> }) {
  const shares = muscleDistribution(strengthDone(strength).exercises, muscleCatalog(catalog));
  if (!shares.length) return null;
  const levels: Partial<Record<MuscleGroup, number>> = {};
  for (const m of shares) levels[m.muscle] = m.level;
  const main = shares.filter((m) => m.level > 1).map((m) => muscleLabel(m.muscle));
  return (
    <Card title="Músculos de la sesión">
      <BodyMap levels={levels} height={230} />
      {main.length > 0 && <T muted small style={{ textAlign: "center" }}>{main.join(" · ")}</T>}
    </Card>
  );
}

// ── Sesión de fuerza hecha ─────────────────────────────────────────────────────────

/**
 * Análisis de una sesión de fuerza hecha (`GET /api/workouts/:id/strength`), apilado:
 * Zona 1 (duración, volumen, récords y cada ejercicio con sus series) y Zona 2 (mapa
 * corporal, grupos musculares y series por rangos de repeticiones).
 */
export function StrengthDone({ workout: w, activity: a, pulse }: { workout: Workout; activity?: Activity; pulse?: ReactNode }) {
  const q = useQuery({
    queryKey: ["workout-strength", w.id, w.strengthResult?.finishedAt ?? null, w.activityId],
    queryFn: () => api.workouts.strength(w.id),
  });
  if (q.isPending) return <Card><T muted>Analizando la sesión…</T></Card>;
  if (q.error || !q.data) return <ErrorText error={q.error} />;
  const r = q.data;
  return (
    <>
      <SendToGarmin w={w} />
      <StrengthDoneBody r={r} durationS={r.durationS ?? a?.movingTimeS ?? a?.durationS ?? null} pulse={pulse} />
    </>
  );
}

/** Enviar a Garmin una sesión completada en Trainiq sin el reloj (o decir que ya está allí). */
function SendToGarmin({ w }: { w: Workout }) {
  const qc = useQueryClient();
  const key = ["workout-garmin", w.id, w.activityId];
  const q = useQuery({ queryKey: key, queryFn: () => api.workouts.garminStatus(w.id) });
  const send = useMutation({
    mutationFn: () => api.workouts.sendToGarmin(w.id),
    onSuccess: (r) => {
      qc.setQueryData(key, r);
      void qc.invalidateQueries({ queryKey: ["garmin"] });
    },
  });
  if (q.data?.state === "uploaded") return <T muted small style={{ paddingHorizontal: 4 }}>✓ Enviada a Garmin</T>;
  if (q.data?.state !== "pending") return null;
  return (
    <Card>
      <Button title="Enviar a Garmin" kind="plain" loading={send.isPending} onPress={() => send.mutate()} />
      <T muted small>Como actividad de Fuerza, sin pulso ni calorías.</T>
      <ErrorText error={send.error} />
    </Card>
  );
}

function StrengthDoneBody({ r, durationS, pulse }: { r: StrengthAnalysis; durationS: number | null; pulse?: ReactNode }) {
  const exs = useExercises(r.exercises.map((e) => e.exerciseId));
  return (
    <>
      {r.source === "planned" && (
        <T muted small style={{ paddingHorizontal: 4 }}>Sin series apuntadas: se muestra lo planificado.</T>
      )}
      <DoneSummary r={r} durationS={durationS} />
      {pulse}
      {r.exercises.map((e, i) => <DoneExercise key={i} e={e} images={exs.map.get(e.exerciseId)?.images} />)}
      <Breakdown r={r} />
      <MuscleGroups r={r} />
      <RepRanges r={r} />
    </>
  );
}

function DoneSummary({ r, durationS }: { r: StrengthAnalysis; durationS: number | null }) {
  const records = r.exercises.reduce((n, e) => n + e.records.length, 0);
  return (
    <Card>
      <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
        <Kpi label="Duración" value={durationS ? fmt.dur(durationS) : "—"} />
        <Kpi label="Volumen" value={r.totals.volumeKg > 0 ? kgLabel(r.totals.volumeKg).replace(" kg", "") : "—"} unit={r.totals.volumeKg > 0 ? "kg" : undefined} />
        <Kpi label="Récords" value={records ? String(records) : "—"} />
      </View>
    </Card>
  );
}

function DoneExercise({ e, images }: { e: StrengthAnalysis["exercises"][number]; images?: string[] }) {
  const c = useColors();
  return (
    <Card>
      <Pressable onPress={() => openExercise(e.exerciseId, e.name)} style={({ pressed }) => [{ gap: 6 }, pressed && { opacity: 0.6 }]}>
        <Row style={{ alignItems: "flex-start", gap: 10 }}>
          <ExerciseThumb name={e.name} images={images} size={48} />
          <View style={{ flex: 1, gap: 2 }}>
            <Row style={{ gap: 6, flexWrap: "wrap" }}>
              <T bold>{e.name}</T>
              <ExerciseTags ex={e} />
            </Row>
            {e.notes ? <T muted small>{e.notes}</T> : null}
          </View>
          <T style={{ color: c.faint, fontSize: 20 }}>›</T>
        </Row>
        {e.sets.map((s, k) => (
          <Row key={k} style={{ borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border, paddingTop: 5 }}>
            <T muted small style={{ width: 22 }}>{k + 1}</T>
            <T style={{ flex: 1, color: s.setType === "warmup" ? c.muted : c.text }}>
              {s.setType === "warmup" ? "Calentamiento · " : ""}
              {describeDoneSet(s, e)}
            </T>
            {s.maxHr ? (
              <Row style={{ gap: 4 }}>
                <Icon name="heart.fill" glyph="♥" color={c.heart} size={12} />
                <T muted small>máx. {s.maxHr}</T>
              </Row>
            ) : null}
            {s.volumeKg > 0 && <T muted small style={s.maxHr ? { minWidth: 58, textAlign: "right" } : undefined}>{kgLabel(s.volumeKg)}</T>}
          </Row>
        ))}
        {e.records.length > 0 && (
          <Row style={{ gap: 6, flexWrap: "wrap" }}>
            {e.records.map((rec) => (
              <Chip key={rec.kind} color={c.warn} bg={c.noteBg}>
                {RECORD_LABELS[rec.kind]} {kgLabel(rec.valueKg)}
              </Chip>
            ))}
          </Row>
        )}
      </Pressable>
    </Card>
  );
}

function Breakdown({ r }: { r: StrengthAnalysis }) {
  const levels: Partial<Record<MuscleGroup, number>> = {};
  for (const m of r.muscles) levels[m.muscle] = m.level;
  return (
    <Card title="Desglose del entrenamiento">
      <BodyMap levels={levels} height={230} />
      <View style={{ flexDirection: "row", marginTop: 4 }}>
        <Kpi label="Ejercicios" value={r.totals.exercises} />
        <Kpi label="Series" value={r.totals.sets} />
        <Kpi label="Volumen" value={r.totals.volumeKg > 0 ? kgLabel(r.totals.volumeKg).replace(" kg", "") : "—"} unit={r.totals.volumeKg > 0 ? "kg" : undefined} />
      </View>
    </Card>
  );
}

function Bar({ value, max, color }: { value: number; max: number; color: string }) {
  const c = useColors();
  return (
    <View style={{ height: 8, borderRadius: 4, backgroundColor: c.panel2, overflow: "hidden" }}>
      <View style={{ width: `${max > 0 ? Math.max(2, (value / max) * 100) : 0}%`, height: 8, borderRadius: 4, backgroundColor: color }} />
    </View>
  );
}

function MuscleGroups({ r }: { r: StrengthAnalysis }) {
  const c = useColors();
  if (!r.muscles.length) return null;
  const byVolume = r.muscles.some((m) => m.volumeKg > 0);
  const max = Math.max(...r.muscles.map((m) => (byVolume ? m.volumeKg : m.sets)));
  return (
    <Card title="Grupos musculares · volumen y series">
      {r.muscles.map((m) => (
        <View key={m.muscle} style={{ gap: 4 }}>
          <Row style={{ justifyContent: "space-between" }}>
            <T small bold>{muscleLabel(m.muscle)}</T>
            <T muted small>
              {byVolume ? `${kgLabel(m.volumeKg)} · ` : ""}
              {String(m.sets).replace(".", ",")} series
            </T>
          </Row>
          <Bar value={byVolume ? m.volumeKg : m.sets} max={max} color={c.accentFill} />
        </View>
      ))}
      <T muted small>Las series cuentan entero para los músculos principales y la mitad para los secundarios.</T>
    </Card>
  );
}

function RepRanges({ r }: { r: StrengthAnalysis }) {
  const c = useColors();
  const max = Math.max(0, ...r.repRanges.map((x) => x.sets));
  if (!max) return null;
  return (
    <Card title="Series por repeticiones">
      {r.repRanges.map((x) => (
        <View key={x.key} style={{ gap: 4 }}>
          <Row style={{ justifyContent: "space-between" }}>
            <T small bold>{x.label}</T>
            <T muted small>{x.sets} {x.sets === 1 ? "serie" : "series"}</T>
          </Row>
          <Bar value={x.sets} max={max} color={c.progress} />
        </View>
      ))}
    </Card>
  );
}
