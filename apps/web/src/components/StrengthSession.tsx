import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  RECORD_LABELS,
  describeDoneSet,
  describeSet,
  formatDuration,
  strengthBlockRounds,
  summarizeStrength,
  type StrengthAnalysis,
  type StrengthWorkout,
} from "@trainiq/core";
import type { Workout } from "@trainiq/client";
import { useState, type ReactNode } from "react";
import { api } from "../api";
import { MUSCLE_LABELS } from "../labels";
import { BodyMap, sexOf } from "./BodyMap";
import { ExerciseSheet } from "./ExerciseSheet";
import { ExerciseThumb } from "./ExerciseThumb";
import { plannedMuscleLevels, useExerciseCatalog } from "./useExerciseCatalog";
import { ErrorText, Loading } from "./ui";
import { VideoButton } from "./Video";
import { Icon } from "./Icon";

/** «8 reps · 20 kg» → «8 reps/lado · 2 × 20 kg» según cómo se apunta el ejercicio. */
export function describePlannedSet(text: string, e: { perDumbbell?: boolean; perSide?: boolean }): string {
  let t = text;
  if (e.perSide) t = t.replace(/(\d+) reps/, "$1 reps/lado").replace(/^(\d+:\d+)/, "$1/lado");
  if (e.perDumbbell) t = t.replace(/(\d+(?:[.,]\d+)?) kg/, "2 × $1 kg");
  return t;
}

const kg = (n: number) => `${Math.round(n).toLocaleString("es-ES")}`;

function Kpi({ label, value, unit }: { label: string; value: ReactNode; unit?: string }) {
  return (
    <div className="kpi">
      <span className="label">{label}</span>
      <span className="value">
        {value}
        {unit ? <small> {unit}</small> : null}
      </span>
    </div>
  );
}

const Big = ({ label, value, unit }: { label: string; value: ReactNode; unit?: string }) => (
  <div>
    <b>{value}{unit ? ` ${unit}` : ""}</b>
    <span>{label}</span>
  </div>
);

/** Cabecera de un entreno de fuerza: sin distancia; ejercicios, series, repeticiones y volumen (este, al hacerlo). */
export function StrengthHeadline({ workout: w, analysis }: { workout: Workout; analysis?: StrengthAnalysis | null }) {
  const s = summarizeStrength(w.strength!);
  const hasLoad = w.strength!.blocks.some((b) => b.exercises.some((e) => e.sets.some((x) => x.load?.type === "kg")));
  const done = !!w.activityId;
  const t = analysis?.totals;
  const durationS = analysis?.durationS ?? (done ? null : (w.plannedDurationS ?? s.durationS));
  return (
    <div className="hero-kpis">
      <Big label="Duración" value={durationS ? formatDuration(durationS) : done ? "—" : formatDuration(s.durationS)} />
      <Big label="TSS" value={w.plannedTss != null ? Math.round(w.plannedTss) : "—"} />
      <Big label="Ejercicios" value={t?.exercises ?? s.exerciseIds.length} />
      <Big label="Series" value={t?.sets ?? s.totalSets} />
      <Big label="Repeticiones" value={t?.reps ?? s.totalReps} />
      {hasLoad && done && t && <Big label="Volumen" value={kg(t.volumeKg)} unit="kg" />}
    </div>
  );
}

/** Lista de ejercicios planificados (con su miniatura); al tocar uno se abre su ficha. */
export function StrengthPlanList({ strength, showMap }: { strength: StrengthWorkout; showMap?: boolean }) {
  const ids = [...new Set(strength.blocks.flatMap((b) => b.exercises.map((e) => e.exerciseId)))];
  const videos = useQuery({ queryKey: ["exercise-videos", ids], queryFn: () => api.exercises.videos(ids), enabled: ids.length > 0 });
  const catalog = useExerciseCatalog(strength);
  const me = useQuery({ queryKey: ["me"], queryFn: api.me.get });
  const [open, setOpen] = useState<string | null>(null);
  const levels = showMap ? plannedMuscleLevels(strength, catalog) : {};
  return (
    <div className="stack st-plan">
      {showMap && Object.keys(levels).length > 0 && (
        <div className="card-inset">
          <h3 className="section-title" style={{ marginTop: 0 }}>Músculos que trabaja</h3>
          <BodyMap levels={levels} sex={sexOf(me.data)} height={200} />
        </div>
      )}
      <div className="stack st-blocks">
        {strength.blocks.map((b, i) => (
          <div key={i}>
            {(b.name || b.type !== "single") && (
              <strong>
                {String.fromCharCode(65 + i)} · {[b.name, b.type !== "single" && `${b.type === "superset" ? "Superserie" : "Circuito"} · ${strengthBlockRounds(b)} rondas`].filter(Boolean).join(" · ")}
              </strong>
            )}
            {b.exercises.map((e, j) => (
              <div key={j} className="ex-row" style={{ marginTop: 8 }}>
                <ExerciseThumb exercise={catalog.get(e.exerciseId)} name={e.name} size={52} onClick={() => setOpen(e.exerciseId)} />
                <div style={{ minWidth: 0 }}>
                  <div className="row" style={{ gap: 8 }}>
                    <button type="button" className="link" onClick={() => setOpen(e.exerciseId)}>{e.name ?? e.exerciseId}</button>
                    {e.perDumbbell && <span className="tag db">mancuernas ×2</span>}
                    {e.perSide && <span className="tag db">por lado</span>}
                    {videos.data?.[e.exerciseId] && <VideoButton url={videos.data[e.exerciseId]!} title={e.name ?? e.exerciseId} />}
                  </div>
                  {e.notes && <div className="muted small">{e.notes}</div>}
                  <ol className="steps small" style={{ marginTop: 2 }}>
                    {e.sets.map((s, k) => (
                      <li key={k}>{describePlannedSet(describeSet(s), e)}</li>
                    ))}
                  </ol>
                </div>
              </div>
            ))}
          </div>
        ))}
      </div>
      {open && <ExerciseSheet exerciseId={open} back="Entreno" onClose={() => setOpen(null)} />}
    </div>
  );
}

/**
 * Sesión de fuerza hecha, en dos zonas: (1) los ejercicios con sus series, volumen y récords;
 * (2) desglose con el mapa muscular, grupos musculares, rangos de repeticiones y cómo te sentiste.
 */
export function StrengthSessionAnalysis({ workout: w, feedback }: { workout: Workout; feedback?: ReactNode }) {
  const q = useQuery({ queryKey: ["strength-analysis", w.id, w.activityId, w.strengthResult?.finishedAt ?? null, w.rpe, JSON.stringify(w.strength)], queryFn: () => api.workouts.strength(w.id) });
  const me = useQuery({ queryKey: ["me"], queryFn: api.me.get });
  const [open, setOpen] = useState<string | null>(null);
  const catalog = useExerciseCatalog(w.strength);
  if (q.isLoading) return <Loading />;
  if (!q.data) return <ErrorText error={q.error} />;
  const a = q.data;
  const records = a.exercises.reduce((n, e) => n + e.records.length, 0);
  const maxKg = Math.max(1, ...a.muscles.map((m) => m.volumeKg));
  const maxSets = Math.max(1, ...a.muscles.map((m) => m.sets));
  const maxRange = Math.max(1, ...a.repRanges.map((r) => r.sets));
  const levels = Object.fromEntries(a.muscles.map((m) => [m.muscle, m.level]));
  const hasLoad = a.totals.volumeKg > 0;
  return (
    <div className="sa-grid">
      <div className="stack">
        <div className="card stack">
          <div className="kpis">
            <Kpi label="Duración" value={a.durationS ? formatDuration(a.durationS) : "—"} />
            <Kpi label="Volumen" value={hasLoad ? kg(a.totals.volumeKg) : "—"} unit={hasLoad ? "kg" : undefined} />
            <Kpi label="Récords" value={records ? <><Icon name="medal" /> {records}</> : "0"} />
          </div>
          {a.source === "planned" && <p className="muted small" style={{ margin: 0 }}>Sin series apuntadas en el modo entrenamiento: se muestra lo planificado.</p>}
          <div>
            {a.exercises.map((e) => (
              <div key={`${e.blockIdx}:${e.exIdx}`} className="sa-ex">
                <ExerciseThumb exercise={catalog.get(e.exerciseId)} name={e.name} size={40} onClick={() => setOpen(e.exerciseId)} />
                <div>
                  <div className="row" style={{ gap: 6 }}>
                    <button type="button" className="link" style={{ fontWeight: 600 }} onClick={() => setOpen(e.exerciseId)}>{e.name}</button>
                    {e.perDumbbell && <span className="tag db">mancuernas ×2</span>}
                    {e.perSide && <span className="tag db">por lado</span>}
                  </div>
                  <div className="muted small">
                    {e.sets.length} series{e.volumeKg ? ` · ${kg(e.volumeKg)} kg` : ""}
                    {e.notes ? ` · ${e.notes}` : ""}
                  </div>
                  <div className="sa-sets">
                    {e.sets.map((s, i) => (
                      <div key={i} style={{ display: "contents" }}>
                        <span className="n" title={s.setType === "warmup" ? "Calentamiento" : undefined}>
                          {s.setType === "warmup" ? "C" : e.sets.slice(0, i + 1).filter((x) => x.setType !== "warmup").length}
                        </span>
                        <span className={s.setType === "warmup" ? "warm" : ""}>{describeDoneSet(s, e)}{s.maxHr ? <span className="muted"> · máx. {s.maxHr} ppm</span> : null}</span>
                      </div>
                    ))}
                  </div>
                  {e.records.map((r) => (
                    <span key={r.kind} className="rec" title={`Antes: ${r.previousKg} kg`}>
                      <Icon name="medal" /> {RECORD_LABELS[r.kind]} {String(r.valueKg).replace(".", ",")} kg
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
        {feedback}
      </div>

      <div className="stack">
        <div className="card stack">
          <h2 style={{ margin: 0 }}>Desglose</h2>
          <div className="row" style={{ alignItems: "center", gap: 16 }}>
            <BodyMap levels={levels} sex={sexOf(me.data)} height={220} />
            <div className="stack" style={{ gap: 10 }}>
              <Kpi label="Ejercicios" value={a.totals.exercises} />
              <Kpi label="Series" value={a.totals.sets} />
              {hasLoad && <Kpi label="Volumen" value={kg(a.totals.volumeKg)} unit="kg" />}
            </div>
          </div>
        </div>

        {a.muscles.length > 0 && (
          <div className="card stack" style={{ gap: 4 }}>
            <h2 style={{ margin: 0 }}>Grupos musculares</h2>
            <span className="muted small">Volumen y series (los secundarios cuentan media serie)</span>
            {a.muscles.slice(0, 10).map((m) => (
              <div key={m.muscle} className="mbar">
                <strong className="small">{MUSCLE_LABELS[m.muscle] ?? m.muscle}</strong>
                <div className="bars">
                  {hasLoad && (
                    <span className="bar">
                      <i className="kg" style={{ width: `${(m.volumeKg / maxKg) * 80}%` }} />
                      {kg(m.volumeKg)} kg
                    </span>
                  )}
                  <span className="bar">
                    <i className="sets" style={{ width: `${(m.sets / maxSets) * 80}%` }} />
                    {String(m.sets).replace(".", ",")} series
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}

        {a.repRanges.some((r) => r.sets > 0) && (
          <div className="card stack" style={{ gap: 4 }}>
            <h2 style={{ margin: 0 }}>Series por repeticiones</h2>
            {a.repRanges.map((r) => (
              <div key={r.key} className="mbar">
                <strong className="small">{r.label}</strong>
                <span className="bar">
                  <i className="sets" style={{ width: `${(r.sets / maxRange) * 80}%` }} />
                  {r.sets} series
                </span>
              </div>
            ))}
          </div>
        )}

      </div>
      {open && <ExerciseSheet exerciseId={open} back="Sesión" onClose={() => setOpen(null)} />}
    </div>
  );
}

/** Enviar a Garmin una sesión completada en Trainiq sin el reloj (o decir que ya está allí). */
export function SendToGarmin({ workout: w }: { workout: Workout }) {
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
  if (q.data?.state === "uploaded") return <span className="muted small"><Icon name="check" /> Enviada a Garmin</span>;
  if (q.data?.state !== "pending") return null;
  return (
    <div className="row" style={{ gap: 10 }}>
      <button type="button" disabled={send.isPending} onClick={() => send.mutate()}>{send.isPending ? "Enviando…" : "Enviar a Garmin"}</button>
      <span className="muted small">Como actividad de Fuerza, sin pulso ni calorías.</span>
      <ErrorText error={send.error} />
    </div>
  );
}
