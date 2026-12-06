import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  SPORT_LABELS,
  STEP_KIND_LABELS,
  absoluteTarget,
  actualTimeInZones,
  compliance as computeCompliance,
  describeDuration,
  describeSet,
  describeTarget,
  estimateStep,
  formatAbsoluteTarget,
  formatDuration,
  formatDurationWords,
  formatPace,
  pctDiff,
  plannedTimeInZones,
  seriesStats,
  strengthBlockRounds,
  targetZoneNames,
  type Compliance,
  type ComplianceValues,
  type Sport,
  type Step,
  type StepTarget,
  type StrengthWorkout,
  type TimeInZone,
  type WorkoutStructure,
  type ZoneKind,
} from "@trainiq/core";
import type { Activity, ActivityPeaks, Streams, User, Workout } from "@trainiq/client";
import { useEffect, useState, type ReactNode } from "react";
import { Navigate, useNavigate, useParams } from "react-router";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { api } from "../api";
import { NumberInput } from "../components/inputs";
import { WorkoutProfile } from "../components/StructureBuilder";
import { ErrorText, Field, Loading, SportLabel, fmt, speedLabel } from "../components/ui";
import { VideoButton, VideoEmbed } from "../components/Video";
import { WorkoutEditor } from "../components/WorkoutEditor";

/**
 * Sesión al estilo de TrainingPeaks: el entreno planificado y la actividad que lo
 * completa en una sola vista con pestañas (Resumen con cumplimiento, Gráfico, Vueltas,
 * Zonas y Máximos). Solo planificado: Resumen (descripción y pasos) y Zonas.
 */

/** `/entrenos/:id`: entreno y, si está hecho, su actividad. */
export function WorkoutSessionPage() {
  const { id = "" } = useParams();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const w = useQuery({ queryKey: ["workout", id], queryFn: () => api.workouts.get(id) });
  const activityId = w.data?.activityId;
  const a = useQuery({ queryKey: ["activity", activityId], queryFn: () => api.activities.get(activityId!), enabled: !!activityId });
  const [editing, setEditing] = useState(false);

  if (w.isLoading || (activityId && a.isLoading)) return <Loading />;
  if (!w.data) return <ErrorText error={w.error} />;
  return (
    <>
      <SessionView
        workout={w.data}
        activity={a.data}
        actions={
          <>
            {w.data.strength?.blocks?.length && !w.data.activityId ? (
              <button className="primary" onClick={() => navigate(`/entrenos/${id}/entrenar`)}>▶ Iniciar entrenamiento</button>
            ) : null}
            <button className={w.data.strength?.blocks?.length && !w.data.activityId ? "" : "primary"} onClick={() => setEditing(true)}>Editar</button>
          </>
        }
      />
      {editing && (
        <WorkoutEditor
          workout={w.data}
          date={w.data.date}
          onDeleted={() => navigate(`/calendario?d=${w.data!.date}`)}
          onClose={() => {
            setEditing(false);
            void qc.invalidateQueries({ queryKey: ["workout", id] });
            void qc.invalidateQueries({ queryKey: ["activity"] });
          }}
        />
      )}
    </>
  );
}

/** `/actividades/:id`: si completa un entreno, se abre la sesión del entreno. */
export function ActivitySessionPage() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const a = useQuery({ queryKey: ["activity", id], queryFn: () => api.activities.get(id) });
  const date = a.data?.date;
  const day = useQuery({ queryKey: ["calendar", date, date], queryFn: () => api.calendar(date!, date!), enabled: !!date });
  const remove = useMutation({
    mutationFn: () => api.activities.remove(id),
    onSuccess: () => {
      for (const k of ["activities", "calendar", "dashboard"]) void qc.invalidateQueries({ queryKey: [k] });
      navigate("/actividades");
    },
  });

  if (a.isLoading || (date && day.isLoading)) return <Loading />;
  if (!a.data) return <ErrorText error={a.error} />;
  const linked = day.data?.days.flatMap((d) => d.workouts).find((w) => w.activityId === id);
  if (linked) return <Navigate to={`/entrenos/${linked.id}`} replace />;
  return (
    <SessionView
      activity={a.data}
      actions={
        <>
          <ErrorText error={remove.error} />
          <button className="danger" onClick={() => confirm("¿Borrar la actividad?") && remove.mutate()}>Borrar</button>
        </>
      }
    />
  );
}

type Tab = "resumen" | "grafico" | "vueltas" | "zonas" | "maximos";
const ACTIVITY_TABS: [Tab, string][] = [
  ["resumen", "Resumen"],
  ["grafico", "Gráfico"],
  ["vueltas", "Vueltas"],
  ["zonas", "Zonas"],
  ["maximos", "Máximos"],
];
const PLAN_TABS: [Tab, string][] = [
  ["resumen", "Resumen"],
  ["zonas", "Zonas"],
];

const COLORS = { green: "#16a34a", yellow: "#ca8a04", orange: "#ea580c", missed: "#dc2626" } as const;
const SOFT = { green: "#dcfce7", yellow: "#fef9c3", orange: "#ffedd5" } as const;
const planned = (w: Workout) => ({ durationS: w.plannedDurationS, distanceM: w.plannedDistanceM, tss: w.plannedTss });
const done = (a: Activity) => ({ durationS: a.movingTimeS ?? a.durationS, distanceM: a.distanceM, tss: a.tss });
/** Velocidad media (m/s): la del archivo o distancia / tiempo en movimiento. */
const avgSpeed = (a: Activity) => a.avgSpeed ?? (a.distanceM && (a.movingTimeS ?? a.durationS) ? a.distanceM / (a.movingTimeS ?? a.durationS) : null);
const isPace = (s: Sport) => s === "run" || s === "swim" || s === "walk" || s === "hike";
const localToday = () => {
  const t = new Date();
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`;
};

function SessionView({ workout: w, activity: a, actions }: { workout?: Workout; activity?: Activity; actions?: ReactNode }) {
  const me = useQuery({ queryKey: ["me"], queryFn: api.me.get });
  const streams = useQuery({ queryKey: ["streams", a?.id, 1200], queryFn: () => api.activities.streams(a!.id, 1200), enabled: !!a });
  const [tab, setTab] = useState<Tab>("resumen");
  const sport = (a?.sport ?? w?.sport)!;
  const date = w?.date ?? a!.date;
  const comp = w && a ? computeCompliance(planned(w), done(a)) : null;
  const missed = w && !a && w.date < localToday();
  const tabs = a ? ACTIVITY_TABS : w?.structure?.items.length ? PLAN_TABS : null;

  return (
    <div className="stack session" style={{ gap: 16, maxWidth: 980 }}>
      <div className="row" style={{ alignItems: "flex-start" }}>
        <div className="stack" style={{ gap: 4 }}>
          <SportLabel sport={sport} />
          <h1 style={{ margin: 0 }}>{w?.title ?? a?.title ?? SPORT_LABELS[sport]}</h1>
          <span className="muted">
            {fmt.date(date, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
            {a ? ` · ${new Date(a.startTime).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" })}` : ""}
          </span>
        </div>
        <div className="spacer" />
        {actions}
      </div>

      <div className={`card stack sport-${sport}`}>
        <Headline workout={w} activity={a} compliance={comp} />
        {!a && w?.structure?.items.length ? <WorkoutProfile structure={w.structure} sport={sport} thresholds={me.data ?? {}} /> : null}
      </div>

      {missed && <div className="banner missed">No se hizo. Si lo hiciste, sincroniza Garmin o sube el .fit y vincúlalo desde «Editar».</div>}

      {tabs && (
        <div className="tabs big" role="tablist">
          {tabs.map(([k, label]) => (
            <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? "active" : ""} onClick={() => setTab(k)}>
              {label}
            </button>
          ))}
        </div>
      )}

      {tab === "resumen" && (
        <div className="session-grid">
          <div className="stack">
            {w && a && comp && <ComplianceCard workout={w} activity={a} compliance={comp} />}
            {a && !w && <ActivityTotals activity={a} />}
            {a && <MetricsCard streams={streams.data} sport={sport} />}
            {w && <PlanCard workout={w} me={me.data} />}
          </div>
          <div className="stack">
            {w && (a || w.date <= localToday()) && <WorkoutFeedback w={w} />}
            {a && <ActivityNotes act={a} withTitle={!w} />}
          </div>
        </div>
      )}
      {tab === "grafico" && a && (streams.data ? <StreamCharts streams={streams.data} sport={sport} /> : <p className="muted">Esta actividad no tiene datos por segundo.</p>)}
      {tab === "vueltas" && a && <LapsTable activity={a} />}
      {tab === "zonas" && <ZonesCard workout={w} activity={a} streams={streams.data} me={me.data} />}
      {tab === "maximos" && a && <PeaksCards activity={a} />}
    </div>
  );
}

// ── Cabecera ───────────────────────────────────────────────────────────────────────

function Headline({ workout: w, activity: a, compliance: comp }: { workout?: Workout; activity?: Activity; compliance: Compliance | null }) {
  const v: ComplianceValues = a ? done(a) : w ? planned(w) : {};
  const box = (basis: string, label: string, value: ReactNode, plan?: string) => {
    const tone = comp && comp.basis === basis ? comp.color : null;
    return (
      <div className="head-box" style={tone ? { borderColor: COLORS[tone], background: SOFT[tone] } : undefined}>
        <span className="label">{label}</span>
        <span className="value">{value}</span>
        {plan && <span className="hint">Plan {plan}</span>}
      </div>
    );
  };
  return (
    <div className="head-boxes">
      {box("duration", "Duración", fmt.dur(v.durationS), a && w?.plannedDurationS ? fmt.dur(w.plannedDurationS) : undefined)}
      {box("distance", "Distancia", v.distanceM ? fmt.dist(v.distanceM) : "—", a && w?.plannedDistanceM ? fmt.dist(w.plannedDistanceM) : undefined)}
      {box("tss", "TSS", fmt.tss(v.tss), a && w?.plannedTss ? fmt.tss(w.plannedTss) : undefined)}
      {a && box("if", "IF", a.intensityFactor ? a.intensityFactor.toFixed(2) : "—", w?.plannedIf ? w.plannedIf.toFixed(2) : undefined)}
      {a && box("speed", isPace(a.sport) ? "Ritmo" : "Velocidad", speedLabel(a.sport, avgSpeed(a)))}
      {a?.avgHr ? box("hr", "FC media", `${Math.round(a.avgHr)} ppm`) : null}
      {a?.normalizedPower || a?.avgPower ? box("power", "Potencia (NP)", `${Math.round(a.normalizedPower ?? a.avgPower ?? 0)} W`) : null}
    </div>
  );
}

// ── Resumen ────────────────────────────────────────────────────────────────────────

const BASIS_LABEL = { duration: "según la duración", distance: "según la distancia", tss: "según el TSS" } as const;
const SEGMENTS: [number, keyof typeof COLORS][] = [
  [50, "orange"],
  [30, "yellow"],
  [40, "green"],
  [30, "yellow"],
  [50, "orange"],
];

function ComplianceCard({ workout: w, activity: a, compliance: comp }: { workout: Workout; activity: Activity; compliance: Compliance }) {
  const pd = planned(w);
  const dn = done(a);
  const plannedSpeed = w.plannedDistanceM && w.plannedDurationS ? w.plannedDistanceM / w.plannedDurationS : null;
  const doneSpeed = avgSpeed(a);
  const rows: [string, string, string, number | null][] = [
    ["Duración", fmt.dur(pd.durationS), fmt.dur(dn.durationS), pctDiff(pd.durationS, dn.durationS)],
    ["Distancia", pd.distanceM ? fmt.dist(pd.distanceM) : "—", a.distanceM ? fmt.dist(a.distanceM) : "—", pctDiff(pd.distanceM, a.distanceM)],
    [isPace(w.sport) ? "Ritmo medio" : "Velocidad media", speedLabel(w.sport, plannedSpeed), speedLabel(a.sport, doneSpeed), pctDiff(plannedSpeed, doneSpeed)],
    ["Calorías", "—", a.calories ? `${Math.round(a.calories)} kcal` : "—", null],
    ["TSS", fmt.tss(w.plannedTss), fmt.tss(a.tss), pctDiff(w.plannedTss, a.tss)],
    ["IF", w.plannedIf ? w.plannedIf.toFixed(2) : "—", a.intensityFactor ? a.intensityFactor.toFixed(2) : "—", pctDiff(w.plannedIf, a.intensityFactor)],
  ];
  const marker = Math.min(200, Math.max(0, comp.pct ?? 100)) / 2;
  return (
    <div className="card stack">
      <h2 style={{ margin: 0 }}>Cumplimiento</h2>
      {comp.pct != null && (
        <div className="stack" style={{ gap: 6 }}>
          <div className="compliance-bar">
            {SEGMENTS.map(([flex, key], i) => (
              <span key={i} style={{ flexGrow: flex, background: COLORS[key] }} />
            ))}
            <i style={{ left: `${marker}%` }} />
          </div>
          <div style={{ textAlign: "center" }}>
            <strong style={{ fontSize: 26, color: COLORS[comp.color] }}>{comp.pct} %</strong>{" "}
            <span className="muted small">{comp.basis ? BASIS_LABEL[comp.basis] : ""}</span>
          </div>
        </div>
      )}
      <table>
        <thead>
          <tr><th /><th className="num">Planificado</th><th className="num">Completado</th><th className="num">%</th></tr>
        </thead>
        <tbody>
          {rows.map(([label, p, d, diff]) => (
            <tr key={label}>
              <td><strong>{label}</strong></td>
              <td className="num muted">{p}</td>
              <td className="num"><strong>{d}</strong></td>
              <td className="num">{diff == null ? "" : `${diff > 0 ? "+" : ""}${diff} %`}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ActivityTotals({ activity: a }: { activity: Activity }) {
  const items: [string, string][] = [
    ["Tiempo total", fmt.dur(a.durationS)],
    ["Potencia media / NP", a.avgPower ? `${Math.round(a.avgPower)} / ${a.normalizedPower ? Math.round(a.normalizedPower) : "—"} W` : "—"],
    ["Desnivel", a.elevationGainM ? `+${Math.round(a.elevationGainM)} m` : "—"],
    ["Calorías", a.calories ? `${Math.round(a.calories)} kcal` : "—"],
  ];
  return (
    <div className="card">
      <h2>Resumen</h2>
      <table>
        <tbody>
          {items.map(([k, v]) => (
            <tr key={k}><td className="muted">{k}</td><td className="num">{v}</td></tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function MetricsCard({ streams, sport }: { streams?: Streams | null; sport: Sport }) {
  if (!streams) return null;
  const rows: [string, ReturnType<typeof seriesStats>, (n: number) => string, string][] = [
    ["Frecuencia cardiaca", seriesStats(streams.hr?.map((v) => (v ? v : null))), (n) => String(Math.round(n)), "ppm"],
    ["Potencia", seriesStats(streams.power), (n) => String(Math.round(n)), "W"],
    ["Cadencia", seriesStats(streams.cadence?.map((v) => (v ? v : null))), (n) => String(Math.round(n)), sport === "run" ? "ppm" : "rpm"],
    ["Velocidad", seriesStats(streams.speed), (n) => (n * 3.6).toFixed(1), "km/h"],
  ];
  const shown = rows.filter((r) => r[1]);
  if (!shown.length) return null;
  return (
    <div className="card">
      <h2>Métricas del entrenamiento</h2>
      <table>
        <thead><tr><th /><th className="num">Mín</th><th className="num">Media</th><th className="num">Máx</th></tr></thead>
        <tbody>
          {shown.map(([label, s, f, unit]) => (
            <tr key={label}>
              <td>{label} <span className="muted small">{unit}</span></td>
              <td className="num">{f(s!.min)}</td>
              <td className="num"><strong>{f(s!.avg)}</strong></td>
              <td className="num">{f(s!.max)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ── Plan: descripción y pasos ──────────────────────────────────────────────────────

function PlanCard({ workout: w, me }: { workout: Workout; me?: User }) {
  const hasSteps = !!w.structure?.items.length;
  const hasStrength = !!w.strength?.blocks.length;
  if (!w.description && !w.coachNotes && !hasSteps && !hasStrength && !w.videoUrl) return null;
  return (
    <div className="card stack">
      <h2 style={{ margin: 0 }}>Información sobre el entrenamiento</h2>
      {w.plannedIf ? <span className="muted small">IF previsto {w.plannedIf.toFixed(2)}</span> : null}
      {w.description && <Section title="Descripción"><p className="pre">{w.description}</p></Section>}
      {w.coachNotes && <Section title="Notas del entrenador"><p className="pre">{w.coachNotes}</p></Section>}
      {hasSteps && <Section title="Pasos"><StepList structure={w.structure!} sport={w.sport} me={me} /></Section>}
      {w.videoUrl && <Section title="Vídeo"><VideoEmbed url={w.videoUrl} /></Section>}
      {hasStrength && <Section title="Ejercicios"><StrengthList strength={w.strength!} /></Section>}
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="stack" style={{ gap: 6 }}>
      <h3 className="section-title">{title}</h3>
      {children}
    </div>
  );
}

function StepList({ structure, sport, me }: { structure: WorkoutStructure; sport: Sport; me?: User }) {
  return (
    <ol className="steps">
      {structure.items.map((item, i) =>
        item.type === "step" ? (
          <StepLine key={i} step={item} sport={sport} me={me} />
        ) : (
          <li key={i}>
            <strong>Repetir {item.count} veces</strong>
            <ol className="steps" type="a">
              {item.steps.map((s, j) => <StepLine key={j} step={s} sport={sport} me={me} />)}
            </ol>
          </li>
        ),
      )}
    </ol>
  );
}

function StepLine({ step, sport, me }: { step: Step; sport: Sport; me?: User }) {
  const show = (t: StepTarget) => {
    const abs = me ? absoluteTarget(t, sport, me) : null;
    return { text: abs ? formatAbsoluteTarget(abs) : describeTarget(t, sport), rel: abs ? describeTarget(t, sport) : null, zones: abs && me ? targetZoneNames(abs, sport, me) : null };
  };
  const main = step.target ? show(step.target) : null;
  const second = step.secondaryTarget ? show(step.secondaryTarget) : null;
  const d = step.duration;
  const est = d.type === "distance" && me ? estimateStep(step, sport, me) : null;
  return (
    <li>
      <strong>{step.name || STEP_KIND_LABELS[step.kind]}</strong>
      <div>
        {d.type === "time" ? formatDurationWords(d.seconds) : describeDuration(d)}
        {est ? ` (~${formatDuration(est.durationS)})` : ""}
        {main ? ` @ ${main.text}` : ""}
        {second ? ` · ${second.text}` : ""}
        {main?.rel && main.rel !== main.text ? <span className="muted small"> ({main.rel})</span> : null}
      </div>
      {main?.zones && <div className="muted">{main.zones}</div>}
      {step.notes && <div className="muted small">{step.notes}</div>}
    </li>
  );
}

function StrengthList({ strength }: { strength: StrengthWorkout }) {
  const ids = [...new Set(strength.blocks.flatMap((b) => b.exercises.map((e) => e.exerciseId)))];
  const videos = useQuery({ queryKey: ["exercise-videos", ids], queryFn: () => api.exercises.videos(ids), enabled: ids.length > 0 });
  return (
    <div className="stack">
      {strength.blocks.map((b, i) => (
        <div key={i}>
          {(b.name || b.type !== "single") && (
            <strong>{[b.name, b.type !== "single" && `${b.type === "superset" ? "Superserie" : "Circuito"} · ${strengthBlockRounds(b)} rondas`].filter(Boolean).join(" · ")}</strong>
          )}
          {b.exercises.map((e, j) => (
            <div key={j} style={{ marginTop: 4 }}>
              <div className="row" style={{ gap: 8 }}>
                <span>{e.name ?? e.exerciseId}</span>
                {videos.data?.[e.exerciseId] && <VideoButton url={videos.data[e.exerciseId]!} title={e.name ?? e.exerciseId} />}
              </div>
              <ol className="steps small">{e.sets.map((s, k) => <li key={k}>{describeSet(s)}</li>)}</ol>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

// ── Comentarios ────────────────────────────────────────────────────────────────────

const FEEL = ["😫 Muy débil", "🙁 Débil", "😐 Normal", "🙂 Fuerte", "😄 Muy fuerte"];

function WorkoutFeedback({ w }: { w: Workout }) {
  const qc = useQueryClient();
  const [rpe, setRpe] = useState(w.rpe);
  const [feel, setFeel] = useState(w.feel);
  const [notes, setNotes] = useState(w.athleteNotes ?? "");
  useEffect(() => {
    setRpe(w.rpe);
    setFeel(w.feel);
    setNotes(w.athleteNotes ?? "");
  }, [w.id, w.rpe, w.feel, w.athleteNotes]);
  const dirty = rpe !== w.rpe || feel !== w.feel || notes !== (w.athleteNotes ?? "");
  const save = useMutation({
    mutationFn: () => api.workouts.update(w.id, { rpe, feel, athleteNotes: notes.trim() || null }),
    onSuccess: (updated) => {
      qc.setQueryData(["workout", w.id], updated);
      for (const k of ["calendar", "dashboard"]) void qc.invalidateQueries({ queryKey: [k] });
    },
  });
  return (
    <div className="card stack">
      <h2 style={{ margin: 0 }}>Comentarios</h2>
      <Field label="Esfuerzo percibido (RPE)">
        <div className="pill-row">
          {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
            <button key={n} type="button" className={`pill${rpe === n ? " on" : ""}`} onClick={() => setRpe(rpe === n ? null : n)}>{n}</button>
          ))}
        </div>
      </Field>
      <Field label="Sensaciones">
        <div className="pill-row">
          {FEEL.map((f, i) => (
            <button key={f} type="button" className={`pill${feel === i + 1 ? " on" : ""}`} onClick={() => setFeel(feel === i + 1 ? null : i + 1)}>{f}</button>
          ))}
        </div>
      </Field>
      <Field label="Notas"><textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="¿Cómo fue?" /></Field>
      <ErrorText error={save.error} />
      <div><button className="primary" onClick={() => save.mutate()} disabled={!dirty || save.isPending}>{save.isSuccess && !dirty ? "Guardado" : "Guardar"}</button></div>
    </div>
  );
}

function ActivityNotes({ act, withTitle }: { act: Activity; withTitle: boolean }) {
  const qc = useQueryClient();
  const [title, setTitle] = useState(act.title ?? "");
  const [rpe, setRpe] = useState<number | null>(act.rpe);
  const [notes, setNotes] = useState(act.notes ?? "");
  const save = useMutation({
    mutationFn: () => api.activities.update(act.id, { title: title || null, rpe, notes: notes || null }),
    onSuccess: (a) => {
      qc.setQueryData(["activity", act.id], a);
      for (const k of ["activities", "calendar", "dashboard"]) void qc.invalidateQueries({ queryKey: [k] });
    },
  });
  return (
    <div className="card stack">
      <h2 style={{ margin: 0 }}>{withTitle ? "Comentarios" : "Actividad"}</h2>
      <div className="row">
        <Field label="Título de la actividad"><input value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
        {withTitle && <Field label="RPE (1-10)"><NumberInput value={rpe} min={1} onChange={setRpe} /></Field>}
      </div>
      <Field label="Notas de la actividad"><textarea value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
      <ErrorText error={save.error} />
      <div><button onClick={() => save.mutate()} disabled={save.isPending}>Guardar</button></div>
    </div>
  );
}

// ── Gráfico y vueltas ──────────────────────────────────────────────────────────────

const SERIES: { key: keyof Streams; label: string; color: string; unit: string }[] = [
  { key: "hr", label: "Frecuencia cardiaca", color: "#ef4444", unit: "ppm" },
  { key: "power", label: "Potencia", color: "#7c3aed", unit: "W" },
  { key: "speed", label: "Velocidad", color: "#0ea5e9", unit: "km/h" },
  { key: "cadence", label: "Cadencia", color: "#f59e0b", unit: "rpm" },
  { key: "altitude", label: "Altitud", color: "#64748b", unit: "m" },
];

function StreamCharts({ streams, sport }: { streams: Streams; sport: Sport }) {
  const rows = streams.t.map((t, i) => {
    const r: Record<string, number | null> = { t };
    for (const s of SERIES) {
      const v = (streams[s.key] as (number | null)[] | undefined)?.[i] ?? null;
      r[s.key] = s.key === "speed" && v != null ? Math.round(v * 36) / 10 : v;
    }
    return r;
  });
  const present = SERIES.filter((s) => (streams[s.key] as unknown[] | undefined)?.some((v) => v != null));
  if (!present.length) return <p className="muted">Sin datos para el gráfico.</p>;
  return (
    <div className="card stack">
      {present.map((s) => (
        <div key={s.key}>
          <div className="small muted">{s.label} ({s.key === "cadence" && sport === "run" ? "ppm" : s.unit})</div>
          <ResponsiveContainer width="100%" height={140}>
            <LineChart data={rows} syncId="activity" margin={{ top: 4, right: 10, left: -10, bottom: 0 }}>
              <CartesianGrid stroke="#eef2f7" vertical={false} />
              <XAxis dataKey="t" tickFormatter={(t: number) => formatDuration(t)} tick={{ fontSize: 10 }} minTickGap={60} />
              <YAxis tick={{ fontSize: 10 }} domain={["auto", "auto"]} />
              <Tooltip labelFormatter={(t) => formatDuration(Number(t))} formatter={(v) => (typeof v === "number" ? Math.round(v * 10) / 10 : v)} />
              <Line dataKey={s.key} stroke={s.color} dot={false} strokeWidth={1.3} isAnimationActive={false} connectNulls name={s.label} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      ))}
    </div>
  );
}

function LapsTable({ activity: a }: { activity: Activity }) {
  const laps = a.laps ?? [];
  if (laps.length < 2) return <p className="muted">Esta actividad no tiene vueltas.</p>;
  const metric = laps.some((l) => l.avgPower) ? "avgPower" : "avgSpeed";
  const max = Math.max(...laps.map((l) => l[metric] ?? 0)) || 1;
  return (
    <div className="card stack">
      <div className={`lap-bars sport-${a.sport}`}>
        {laps.map((l, i) => (
          <span key={i} title={`Vuelta ${i + 1}`} style={{ flexGrow: Math.max(l.durationS, 1), height: `${Math.max(6, ((l[metric] ?? 0) / max) * 100)}%` }} />
        ))}
      </div>
      <div className="table-scroll">
        <table>
          <thead><tr><th>#</th><th>Tiempo</th><th>Distancia</th><th>{isPace(a.sport) ? "Ritmo" : "Velocidad"}</th><th>FC</th><th>Potencia</th><th>Cadencia</th></tr></thead>
          <tbody>
            {laps.map((l, i) => (
              <tr key={i}>
                <td>{i + 1}</td>
                <td>{fmt.dur(l.durationS)}</td>
                <td>{fmt.dist(l.distanceM)}</td>
                <td>{speedLabel(a.sport, l.avgSpeed)}</td>
                <td>{l.avgHr ? Math.round(l.avgHr) : "—"}</td>
                <td>{l.avgPower ? Math.round(l.avgPower) : "—"}</td>
                <td>{l.avgCadence ? Math.round(l.avgCadence) : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ── Zonas ──────────────────────────────────────────────────────────────────────────

const ZONE_KINDS_UI: { kind: ZoneKind; label: string; stream: "power" | "hr" | "speed" }[] = [
  { kind: "power", label: "Potencia", stream: "power" },
  { kind: "hr", label: "Frecuencia cardiaca", stream: "hr" },
  { kind: "pace", label: "Ritmo", stream: "speed" },
];

function ZonesCard({ workout: w, activity: a, streams, me }: { workout?: Workout; activity?: Activity; streams?: Streams | null; me?: User }) {
  const sport = (a?.sport ?? w?.sport)!;
  const plan = w?.structure && me ? plannedTimeInZones(w.structure, sport, me) : null;
  const options = ZONE_KINDS_UI.map((k) => ({
    ...k,
    planned: plan?.kind === k.kind ? plan : null,
    actual: a && streams && me ? actualTimeInZones(k.kind, streams.t, streams[k.stream], sport, me) : null,
  })).filter((k) => k.planned || k.actual);
  const [kind, setKind] = useState<ZoneKind | undefined>(plan?.kind);
  const sel = options.find((o) => o.kind === kind) ?? options[0];
  if (!me) return <Loading />;
  if (!sel) return <p className="muted">Sin zonas: define tus umbrales (FTP, pulso o ritmo umbral) en Ajustes → Zonas.</p>;
  const base = (sel.actual ?? sel.planned)!;
  const max = Math.max(1, ...base.zones.map((_, i) => Math.max(sel.planned?.zones[i]!.seconds ?? 0, sel.actual?.zones[i]!.seconds ?? 0)));
  return (
    <div className={`card stack sport-${sport}`}>
      <div className="row">
        {options.length > 1 && (
          <div className="tabs">
            {options.map((o) => (
              <button key={o.kind} className={o.kind === sel.kind ? "active" : ""} onClick={() => setKind(o.kind)}>{o.label}</button>
            ))}
          </div>
        )}
        <div className="spacer" />
        {sel.planned && sel.actual && (
          <span className="small muted">
            <i className="zone-swatch faded" /> Planificado <i className="zone-swatch" /> Hecho
          </span>
        )}
      </div>
      <table className="zones-time">
        <tbody>
          {base.zones.map((z, i) => (
            <tr key={z.name}>
              <td style={{ width: 200 }}><strong>{z.name}</strong><div className="muted small">{zoneRange(z, base.unit)}</div></td>
              <td>
                {sel.planned && <ZoneBar seconds={sel.planned.zones[i]!.seconds} max={max} faded={!!sel.actual} />}
                {sel.actual && <ZoneBar seconds={sel.actual.zones[i]!.seconds} max={max} />}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function zoneRange(z: TimeInZone, unit: string) {
  const pace = unit === "s/km" || unit === "s/100m";
  const f = (v: number) => (pace ? formatPace(v) : String(Math.round(v)));
  const u = pace ? (unit === "s/km" ? " /km" : " /100m") : unit === "bpm" ? " ppm" : ` ${unit}`;
  if (z.min == null) return `< ${f(z.max!)}${u}`;
  if (z.max == null) return `> ${f(z.min)}${u}`;
  return pace ? `${f(z.max)}–${f(z.min)}${u}` : `${f(z.min)}–${f(z.max)}${u}`;
}

function ZoneBar({ seconds, max, faded }: { seconds: number; max: number; faded?: boolean }) {
  return (
    <div className="zone-bar">
      <div className="track"><div className={faded ? "fill faded" : "fill"} style={{ width: `${(seconds / max) * 100}%` }} /></div>
      <span>{seconds >= 1 ? formatDuration(Math.round(seconds)) : "—"}</span>
    </div>
  );
}

// ── Máximos ────────────────────────────────────────────────────────────────────────

const durLabel = (s: number) => (s < 60 ? `${s} s` : s < 3600 ? `${s / 60} min` : `${formatDuration(s).replace(/:00$/, "")} h`);
const distLabel = (m: number) => ({ 1609: "1 milla", 21097: "Media maratón", 42195: "Maratón" })[m] ?? fmt.dist(m);

function PeaksCards({ activity: a }: { activity: Activity }) {
  const q = useQuery({ queryKey: ["peaks", a.id], queryFn: () => api.activities.peaks(a.id) });
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorText error={q.error} />;
  const p: ActivityPeaks | null | undefined = q.data;
  if (!p) return <p className="muted">Esta actividad no tiene datos por segundo.</p>;
  const pace = isPace(a.sport);
  const lists: [string, [string, string][]][] = [
    ["Potencia", p.power.map((x) => [durLabel(x.durationS), `${Math.round(x.value)} W`])],
    ...(pace ? ([["Mejores tiempos", p.distance.map((x) => [distLabel(x.distanceM), `${formatDuration(x.timeS)} · ${speedLabel(a.sport, x.distanceM / x.timeS)}`])]] as [string, [string, string][]][]) : []),
    [pace ? "Ritmo" : "Velocidad", p.speed.map((x) => [durLabel(x.durationS), speedLabel(a.sport, x.value)])],
    ["Frecuencia cardiaca", p.heartRate.map((x) => [durLabel(x.durationS), `${Math.round(x.value)} ppm`])],
  ];
  return (
    <div className="grid grid-2">
      {lists.filter(([, rows]) => rows.length).map(([title, rows]) => (
        <div key={title} className="card">
          <h2>{title}</h2>
          <table>
            <tbody>
              {rows.map(([k, v]) => (
                <tr key={k}><td className="muted">{k}</td><td className="num"><strong>{v}</strong></td></tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
    </div>
  );
}
