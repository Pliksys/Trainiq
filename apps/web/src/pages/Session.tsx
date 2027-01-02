import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  SPORT_LABELS,
  STEP_KIND_LABELS,
  absoluteTarget,
  activityLabel,
  cadenceFactor,
  combineParts,
  cadenceUnit,
  actualTimeInZones,
  compliance as computeCompliance,
  describeDuration,
  describeTarget,
  estimateStep,
  formatAbsoluteTarget,
  formatDuration,
  formatDurationWords,
  formatPace,
  homeTrack,
  pctDiff,
  plannedTimeInZones,
  lapBars,
  targetZoneNames,
  thresholdFamily,
  type Compliance,
  type ComplianceValues,
  type Sport,
  type Step,
  type StepTarget,
  type TimeInZone,
  type WorkoutStructure,
  type ZoneKind,
  decimal,
} from "@trainiq/core";
import { trackPoint, type Activity, type ActivityPeaks, type Lap, type Streams, type User, type Workout } from "@trainiq/client";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Navigate, useLocation, useNavigate, useParams } from "react-router";
import { Area, Bar, BarChart, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { api } from "../api";
import { SaveTemplateDialog } from "../components/Library";
import { ActivityMap, trackOf } from "../components/ActivityMap";
import { ActivityGearCard } from "../components/GearSettings";
import { AiCard } from "../components/AiCard";
import { TrackProfile } from "../components/home/Hero";
import { RouteSpace } from "../components/home/RouteMap";
import { PageCredit, PageTerrain, TerrainBackground, TerrainCredit } from "../components/home/Terrain";
import { EditCompletedData, LinkedActivities } from "../components/CompletedData";
import { NumberInput } from "../components/inputs";
import { WorkoutProfile } from "../components/StructureBuilder";
import { BackButton, ErrorText, Field, Loading, Modal, fmt, speedLabel, useBackLabel } from "../components/ui";
import { VideoEmbed } from "../components/Video";
import { WorkoutEditor } from "../components/WorkoutEditor";
import { SendToGarmin, StrengthHeadline, StrengthPlanList, StrengthSessionAnalysis } from "../components/StrengthSession";
import { FuelingModal } from "../components/Fueling";
import { Icon, sportIcon } from "../components/Icon";
import { FEEL_ICONS, FEEL_LABELS } from "../labels";
import { StepsTab } from "../components/StepCompliance";

/**
 * Sesión: la ruta sobre su terreno con las cifras y el perfil; el entreno planificado y la actividad
 * que lo completa, en una sola vista con pestañas (Resumen con cumplimiento, Gráfico, Vueltas,
 * Zonas y Máximos). Solo planificado: Resumen (descripción y pasos) y Zonas.
 */

/**
 * Entreno o actividad en ventana flotante sobre el calendario (misma URL; se cierra con
 * «← Calendario», ✕ o Esc). Ancha si hay actividad que analizar.
 */
export function SessionModal({ kind }: { kind: "workout" | "activity" }) {
  const navigate = useNavigate();
  const { id = "" } = useParams();
  const w = useQuery({ queryKey: ["workout", id], queryFn: () => api.workouts.get(id), enabled: kind === "workout" });
  const back = useBackLabel();
  const wide = kind === "activity" || !!w.data?.activityId;
  return (
    <Modal title={null} back={back} onClose={() => navigate(-1)} wide={wide} sheet>
      {kind === "workout" ? <WorkoutSessionPage inModal /> : <ActivitySessionPage inModal />}
    </Modal>
  );
}

/** «← Calendario» en la página de la sesión (fuera de la ventana flotante). */
function BackToCalendar({ date }: { date: string }) {
  const navigate = useNavigate();
  return (
    <div className="back-row">
      <BackButton label="Calendario" onClick={() => navigate(`/calendario?d=${date}`)} />
    </div>
  );
}

/** `/entrenos/:id`: entreno y, si está hecho, su actividad. */
export function WorkoutSessionPage({ inModal }: { inModal?: boolean } = {}) {
  const { id = "" } = useParams();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const w = useQuery({ queryKey: ["workout", id], queryFn: () => api.workouts.get(id) });
  // Una o varias actividades (entreno hecho en varias partes).
  const ids = w.data?.activityIds ?? (w.data?.activityId ? [w.data.activityId] : []);
  const partsQ = useQueries({ queries: ids.map((aid) => ({ queryKey: ["activity", aid], queryFn: () => api.activities.get(aid) })) });
  const parts = partsQ.map((q) => q.data).filter((x): x is Activity => !!x);
  const [editing, setEditing] = useState(false);
  const [savingTpl, setSavingTpl] = useState(false);
  const [fueling, setFueling] = useState(false);

  if (w.isLoading || partsQ.some((q) => q.isLoading)) return <Loading />;
  if (!w.data) return <ErrorText error={w.error} />;
  return (
    <>
      {!inModal && <BackToCalendar date={w.data.date} />}
      <SessionView
        inModal={inModal}
        workout={w.data}
        parts={parts}
        actions={
          <>
            {thresholdFamily(w.data.sport) === "bike" && w.data.structure?.items.length && !w.data.activityId ? (
              <a className="btn primary" href={`/mapride/${w.data.id}`} target="_blank" rel="noreferrer" title="Abre el entreno en la app MapRide (en el ordenador, con un QR)">
                <Icon name="play" /> Abrir en MapRide
              </a>
            ) : null}
            {!w.data.activityId && (w.data.plannedDurationS ?? 0) >= 90 * 60 && !["strength", "mobility", "swim"].includes(w.data.sport) && (
              <button onClick={() => setFueling(true)} title="Hidratos, líquido y sodio para este entreno largo"><Icon name="bottle" /> Avituallamiento</button>
            )}
            <button onClick={() => setSavingTpl(true)} title="Guardar una copia en la biblioteca de entrenos"><Icon name="library" /> Guardar en la biblioteca</button>
            <button
              className={(w.data.strength?.blocks?.length || (thresholdFamily(w.data.sport) === "bike" && w.data.structure?.items.length)) && !w.data.activityId ? "" : "primary"}
              onClick={() => setEditing(true)}
            >
              Editar
            </button>
          </>
        }
      />
      {savingTpl && <SaveTemplateDialog workout={w.data} onClose={() => setSavingTpl(false)} />}
      {fueling && <FuelingModal workoutId={w.data.id} title={w.data.title} onClose={() => setFueling(false)} />}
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
export function ActivitySessionPage({ inModal }: { inModal?: boolean } = {}) {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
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
  const linked = day.data?.days.flatMap((d) => d.workouts).find((w) => w.activityId === id || w.parts?.some((p) => p.id === id));
  if (linked) return <Navigate to={`/entrenos/${linked.id}`} replace state={location.state} />;
  return (
    <>
    {!inModal && <BackToCalendar date={a.data.date} />}
    <SessionView
      inModal={inModal}
      parts={[a.data]}
      actions={
        <>
          <ErrorText error={remove.error} />
          <EditDataButton activity={a.data} />
          <button className="danger" onClick={() => confirm("¿Borrar la actividad? Si vino de Garmin, no se volverá a importar.") && remove.mutate()}>Borrar</button>
        </>
      }
    />
    </>
  );
}

type Tab = "resumen" | "pasos" | "grafico" | "vueltas" | "zonas" | "maximos";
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
const planned = (w: Workout) => ({ durationS: w.plannedDurationS, distanceM: w.plannedDistanceM, tss: w.plannedTss });
const done = (a: Activity) => ({ durationS: a.movingTimeS ?? a.durationS, distanceM: a.distanceM, tss: a.tss });
/** Velocidad media (m/s): la del archivo o distancia / tiempo en movimiento. */
const avgSpeed = (a: Activity) => a.avgSpeed ?? (a.distanceM && (a.movingTimeS ?? a.durationS) ? a.distanceM / (a.movingTimeS ?? a.durationS) : null);
const isPace = (s: Sport) => s === "run" || s === "swim" || s === "walk" || s === "hike";
const localToday = () => {
  const t = new Date();
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`;
};

function EditDataButton({ activity }: { activity: Activity }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>Editar datos</button>
      {open && <EditCompletedData activity={activity} onClose={() => setOpen(false)} />}
    </>
  );
}

function SessionView({ workout: w, parts, actions, inModal }: { workout?: Workout; parts: Activity[]; actions?: ReactNode; inModal?: boolean }) {
  const me = useQuery({ queryKey: ["me"], queryFn: api.me.get });
  // Cabecera y cumplimiento con lo hecho en total; el análisis, de la parte elegida.
  const [partIdx, setPartIdx] = useState(0);
  const total = parts.length ? combineParts(parts) : undefined;
  const a = parts[Math.min(partIdx, parts.length - 1)];
  const streams = useQuery({ queryKey: ["streams", a?.id, 1200], queryFn: () => api.activities.streams(a!.id, 1200), enabled: !!a });
  const [tab, setTab] = useState<Tab>("resumen");
  const sport = (a?.sport ?? w?.sport)!;
  // La ruta sobre el terreno donde se hizo, y su perfil.
  const anchor = useRef<HTMLDivElement>(null);
  const hover = useRef<number | null>(null);
  const cursor = useRef<SVGLineElement>(null);
  const track = useMemo(() => (a && streams.data && !["strength", "mobility"].includes(a.sport) ? homeTrack(streams.data, a.laps ?? [], a.sport) : null), [a, streams.data]);
  const relief = useQuery({ queryKey: ["relief", a?.id], queryFn: () => api.activities.relief(a!.id), enabled: !!track?.lat, staleTime: (q) => (q.state.data ? Infinity : 0), retry: false });
  const route = track?.lat && relief.data ? track : null;
  const tip = useCallback((i: number) => (route ? trackPoint(route, i) : ""), [route]);
  const date = w?.date ?? a!.date;
  const comp = w && total ? computeCompliance(planned(w), done(total)) : null;
  const missed = w && !a && w.date < localToday();
  const hasSteps = !!w?.structure?.items.length;
  const tabs = a ? (hasSteps ? [ACTIVITY_TABS[0]!, ["pasos", "Pasos"] as [Tab, string], ...ACTIVITY_TABS.slice(1)] : ACTIVITY_TABS) : hasSteps ? PLAN_TABS : null;
  // Fuerza: cabecera con ejercicios/series/volumen y, hecha, el análisis de la sesión en dos zonas.
  const isStrength = !!w?.strength?.blocks?.length;
  const strengthDone = isStrength && !!w?.activityId;
  const analysis = useQuery({
    queryKey: ["strength-analysis", w?.id, w?.activityId, w?.strengthResult?.finishedAt ?? null, w?.rpe, JSON.stringify(w?.strength)],
    queryFn: () => api.workouts.strength(w!.id),
    enabled: strengthDone,
  });

  return (
    <div className={`scene-page session sheet${inModal ? " in-modal" : ""}`}>
      {route ? <TerrainBackground relief={relief.data!} track={route} anchor={anchor} hover={hover} cursor={cursor} tip={tip} inside={inModal} /> : !inModal && <PageTerrain />}
      <div className="row ses-top" style={{ alignItems: "flex-start" }}>
        <div className="stack" style={{ gap: 4 }}>
          <span className={`ses-sport sport-${sport}`}><Icon name={sportIcon(sport)} /> {activityLabel({ sport, virtual: a?.virtual })}</span>
          <h1 style={{ margin: 0 }}>{w?.title ?? a?.title ?? SPORT_LABELS[sport]}</h1>
          <span className="scene-sub">
            {fmt.date(date, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
            {a ? ` · ${new Date(a.startTime).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" })}` : ""}
          </span>
        </div>
        <div className="spacer" />
        {actions}
      </div>

      <div className={a ? "ses-first" : undefined}>
        <div className={`ses-hero sport-${sport}`}>
          {isStrength ? <StrengthHeadline workout={w!} analysis={analysis.data} /> : <Headline workout={w} activity={total} compliance={comp} />}
          {route && a && <RouteSpace ref={anchor} className="ses-space" relief={relief.data!} track={route} title={w?.title ?? a.title ?? SPORT_LABELS[sport]} elevationGain={a.elevationGainM} />}
          {track && a && <div className="ses-profile"><TrackProfile key={a.id} track={track} elevationGain={a.elevationGainM} hover={hover} cursor={cursor} /></div>}
          {!a && w?.structure?.items.length ? <div className="card"><WorkoutProfile structure={w.structure} sport={sport} thresholds={me.data ?? {}} /></div> : null}
        </div>
        {a && (
          <div className="stack ses-side">
            <AiCard key={a.id} kind="activity" refId={a.id} title="Atleta IA" />
            {w && !strengthDone && <WorkoutFeedback w={w} title="Cómo te sentiste" />}
          </div>
        )}
      </div>

      {missed && <div className="banner missed">No se hizo. Si lo hiciste, sincroniza Garmin o sube el .fit y vincúlalo abajo, en «Actividad».</div>}

      {parts.length > 1 && (
        <div className="row" style={{ gap: 8 }}>
          <span className="muted small">Análisis de</span>
          <div className="tabs">
            {parts.map((p, i) => (
              <button key={p.id} className={p.id === a?.id ? "active" : ""} onClick={() => setPartIdx(i)}>
                Parte {i + 1} · {new Date(p.startTime).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" })} · {fmt.dur(p.movingTimeS ?? p.durationS)}
              </button>
            ))}
          </div>
        </div>
      )}

      {tabs && (
        <div className="tabs big" role="tablist">
          {tabs.map(([k, label]) => (
            <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? "active" : ""} onClick={() => setTab(k)}>
              {label}
            </button>
          ))}
        </div>
      )}

      {tab === "resumen" && strengthDone && w && <SendToGarmin workout={w} />}
      {tab === "resumen" && strengthDone && w && <StrengthSessionAnalysis workout={w} feedback={<WorkoutFeedback w={w} title="Cómo te sentiste" />} />}
      {tab === "resumen" && (
        <div className="session-grid">
          <div className="stack">
            {w && total && comp && !isStrength && <ComplianceCard workout={w} activity={total} compliance={comp} />}
            {a && !isStrength && <LapRidge activity={a} />}
            {a && !isStrength && <AnalysisCard activity={a} />}
            {w && <PlanCard workout={w} me={me.data} hideStrength={strengthDone} />}
            {a && !w && <ActivityNotes act={a} withTitle />}
          </div>
          <div className="stack">
            {w && (parts.length > 0 || w.date <= localToday()) && <LinkedActivities workout={w} parts={parts} />}
            {a && streams.data && <MapCard streams={streams.data} />}
            {a && !isStrength && <ActivityGearCard activity={a} />}
            {w && !a && w.date <= localToday() && <WorkoutFeedback w={w} />}
            {a && w && <ActivityNotes act={a} withTitle={false} />}
          </div>
        </div>
      )}
      {tab === "grafico" && a && (streams.data ? <StreamChart streams={streams.data} sport={sport} avgCadence={a.avgCadence} /> : <p className="muted">Esta actividad no tiene datos por segundo.</p>)}
      {tab === "pasos" && a && w?.structure && <StepsTab structure={w.structure} activity={a} streams={streams.data} me={me.data} />}
      {tab === "vueltas" && a && <LapsTable activity={a} />}
      {tab === "zonas" && <ZonesCard workout={w} activity={a} streams={streams.data} me={me.data} />}
      {tab === "maximos" && a && <PeaksCards activity={a} />}
      {route ? <TerrainCredit /> : !inModal && <PageCredit />}
    </div>
  );
}

// ── Cabecera ───────────────────────────────────────────────────────────────────────

function Headline({ workout: w, activity: a, compliance: comp }: { workout?: Workout; activity?: Activity; compliance: Compliance | null }) {
  const v: ComplianceValues = a ? done(a) : w ? planned(w) : {};
  const box = (basis: string, label: string, value: ReactNode, plan?: string) => {
    const tone = comp && comp.basis === basis ? comp.color : null;
    return (
      <div>
        <b>{value}</b>
        <span>{label}</span>
        {plan && <span className="plan">{tone && <i style={{ background: COLORS[tone] }} />}Plan {plan}</span>}
      </div>
    );
  };
  return (
    <div className="hero-kpis">
      {box("duration", "Duración", fmt.dur(v.durationS), a && w?.plannedDurationS ? fmt.dur(w.plannedDurationS) : undefined)}
      {(a || v.distanceM) && box("distance", "Distancia", v.distanceM ? fmt.dist(v.distanceM) : "—", a && w?.plannedDistanceM ? fmt.dist(w.plannedDistanceM) : undefined)}
      {box("tss", "TSS", fmt.tss(v.tss), a && w?.plannedTss ? fmt.tss(w.plannedTss) : undefined)}
      {a && box("if", "IF", a.intensityFactor ? decimal(a.intensityFactor, 2) : "—", w?.plannedIf ? decimal(w.plannedIf, 2) : undefined)}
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
    ["IF", w.plannedIf ? decimal(w.plannedIf, 2) : "—", a.intensityFactor ? decimal(a.intensityFactor, 2) : "—", pctDiff(w.plannedIf, a.intensityFactor)],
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

/** Vuelta a vuelta: lo ancho es lo que dura y lo alto, la intensidad; las series, en color pleno. */
function LapRidge({ activity: a }: { activity: Activity }) {
  const r = lapBars(a.laps ?? [], a.sport);
  if (!r) return null;
  const text = (l: Lap) => (r.byPower ? `${Math.round(l.avgPower ?? 0)} W` : speedLabel(a.sport, l.avgSpeed));
  return (
    <div className="card stack" style={{ gap: 10 }}>
      <h2 style={{ margin: 0 }}>Vuelta a vuelta <span className="muted small" style={{ fontWeight: 400 }}>· {r.byPower ? "alto, más potencia" : "alto, más rápido"}; ancho, más largo</span></h2>
      <div className={`lap-bars sport-${a.sport}`} role="img" aria-label={r.bars.map((b, i) => `Vuelta ${i + 1}: ${text(b.lap)}`).join("; ")}>
        {r.bars.map(({ lap: l, height, easy }, i) => <i key={i} className={easy ? "easy" : undefined} title={`Vuelta ${i + 1} · ${fmt.dur(l.durationS)}${l.distanceM ? ` · ${fmt.dist(l.distanceM)}` : ""} · ${text(l)}`} style={{ flex: Math.max(1, l.durationS), height: `${height * 100}%` }} />)}
      </div>
    </div>
  );
}

const n0 = (v: number | null | undefined) => (v == null ? "—" : String(Math.round(v)));

/** Mín/media/máx de cada serie e indicadores, como el resumen de TrainingPeaks. */
function AnalysisCard({ activity: a }: { activity: Activity }) {
  const an = a.analysis;
  if (!an) return null;
  const pace = isPace(a.sport);
  // Ritmo: el mínimo sería el más lento (sin sentido con paradas); el máximo, el más rápido.
  const sp = (v: number | null) => (pace ? speedLabel(a.sport, v).replace(/ \/.*$/, "") : v ? decimal(v * 3.6, 1) : "—");
  const rows: [string, string, [string, string, string] | null][] = [
    ["Potencia", "W", an.power && [n0(an.power.min), n0(an.power.avg), n0(an.power.max)]],
    ["Frecuencia cardiaca", "ppm", an.hr && [n0(an.hr.min), n0(an.hr.avg), n0(an.hr.max)]],
    ["Cadencia", cadenceUnit(a.sport), an.cadence && [n0(an.cadence.min), n0(an.cadence.avg), n0(an.cadence.max)]],
    [pace ? "Ritmo" : "Velocidad", pace ? (a.sport === "swim" ? "/100m" : "/km") : "km/h", an.speed && [pace ? "" : sp(an.speed.min), sp(an.speed.avg), sp(an.speed.max)]],
    ["Elevación", "m", an.altitude && [n0(an.altitude.min), n0(an.altitude.avg), n0(an.altitude.max)]],
    ["Temperatura", "°C", an.temperature && [n0(an.temperature.min), n0(an.temperature.avg), n0(an.temperature.max)]],
  ];
  const shown = rows.filter((r): r is [string, string, [string, string, string]] => !!r[2]);
  const dec = an.decouplingBasis === "power" ? "Pw:Hr" : "Pa:Hr";
  const totals: [string, string, string][] = [
    ["Tiempo total", fmt.dur(a.durationS), ""],
    ...(a.movingTimeS && Math.abs(a.movingTimeS - a.durationS) > 30 ? ([["En movimiento", fmt.dur(a.movingTimeS), ""]] as [string, string, string][]) : []),
    ["Trabajo", an.workKj != null ? String(an.workKj) : "—", "kJ"],
    ["PN", n0(an.normalizedPower), "W"],
    ["IV", an.variabilityIndex != null ? decimal(an.variabilityIndex, 2) : "—", ""],
    ["EF", an.efficiencyFactor != null ? decimal(an.efficiencyFactor, 2) : "—", ""],
    [dec, an.decouplingPct != null ? decimal(an.decouplingPct, 2) : "—", "%"],
    ["W/kg", an.wattsPerKg != null ? decimal(an.wattsPerKg, 2) : "—", ""],
    ["Subida", n0(an.elevationGainM), "m"],
    ["Bajada", n0(an.elevationLossM), "m"],
    ["VAM", n0(an.vam), "m/h"],
    ["Calorías", n0(a.calories), "kcal"],
  ];
  return (
    <div className="card stack">
      <h2 style={{ margin: 0 }}>Métricas del entrenamiento</h2>
      <div className="totals-grid">
        {totals
          .filter(([, v]) => v !== "—")
          .map(([k, v, u]) => (
            <div key={k}>
              <span className="muted small">{k}</span>
              <strong>
                {v}
                {u && <span className="muted small"> {u}</span>}
              </strong>
            </div>
          ))}
      </div>
      {shown.length > 0 && (
        <table>
          <thead><tr><th /><th className="num">Mín</th><th className="num">Media</th><th className="num">Máx</th></tr></thead>
          <tbody>
            {shown.map(([label, unit, [mn, avg, mx]]) => (
              <tr key={label}>
                <td>{label} <span className="muted small">{unit}</span></td>
                <td className="num">{mn}</td>
                <td className="num"><strong>{avg}</strong></td>
                <td className="num">{mx}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function MapCard({ streams }: { streams: Streams }) {
  const track = useMemo(() => trackOf(streams.lat, streams.lng), [streams]);
  if (track.length < 2) return null;
  return (
    <div className="card stack">
      <h2 style={{ margin: 0 }}>Mapa</h2>
      <ActivityMap track={track} />
    </div>
  );
}

// ── Plan: descripción y pasos ──────────────────────────────────────────────────────

function PlanCard({ workout: w, me, hideStrength }: { workout: Workout; me?: User; hideStrength?: boolean }) {
  const hasSteps = !!w.structure?.items.length;
  const hasStrength = !!w.strength?.blocks.length && !hideStrength;
  if (!w.description && !w.coachNotes && !hasSteps && !hasStrength && !w.videoUrl) return null;
  return (
    <div className="card stack">
      <h2 style={{ margin: 0 }}>Información sobre el entrenamiento</h2>
      {w.plannedIf ? <span className="muted small">IF previsto {decimal(w.plannedIf, 2)}</span> : null}
      {w.description && <Section title="Descripción"><p className="pre">{w.description}</p></Section>}
      {w.coachNotes && <Section title="Notas del entrenador"><p className="pre">{w.coachNotes}</p></Section>}
      {hasSteps && <Section title="Pasos"><StepList structure={w.structure!} sport={w.sport} me={me} /></Section>}
      {w.videoUrl && <Section title="Vídeo"><VideoEmbed url={w.videoUrl} /></Section>}
      {hasStrength && <Section title="Ejercicios"><StrengthPlanList strength={w.strength!} showMap /></Section>}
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

// ── Comentarios ────────────────────────────────────────────────────────────────────

function WorkoutFeedback({ w, title = "Comentarios" }: { w: Workout; title?: string }) {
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
      <h2 style={{ margin: 0 }}>{title}</h2>
      <Field label="Esfuerzo percibido (RPE)">
        <div className="pill-row">
          {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
            <button key={n} type="button" className={`pill${rpe === n ? " on" : ""}`} onClick={() => setRpe(rpe === n ? null : n)}>{n}</button>
          ))}
        </div>
      </Field>
      <Field label="Sensaciones">
        <div className="pill-row">
          {FEEL_LABELS.map((f, i) => (
            <button key={f} type="button" className={`pill${feel === i + 1 ? " on" : ""}`} onClick={() => setFeel(feel === i + 1 ? null : i + 1)}><Icon name={FEEL_ICONS[i]!} /> {f}</button>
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

type SeriesKey = "hr" | "power" | "pace" | "cadence" | "temperature";
const SERIES: { key: SeriesKey; label: string; color: string }[] = [
  { key: "hr", label: "Frecuencia cardiaca", color: "#db2777" },
  { key: "power", label: "Potencia", color: "#a855f7" },
  { key: "pace", label: "Ritmo", color: "var(--accent-strong)" },
  { key: "cadence", label: "Cadencia", color: "#f59e0b" },
  { key: "temperature", label: "Temperatura", color: "#0d9488" },
];

/** Velocidad (m/s) → ritmo en s/km o s/100m; parado o casi, sin ritmo. */
const paceOf = (sport: Sport, v: number | null | undefined) => (v == null || v < 0.5 ? null : (sport === "swim" ? 100 : 1000) / v);

/**
 * Gráfico único como TrainingPeaks: la elevación de fondo y encima pulso, potencia, ritmo
 * (eje invertido: más rápido arriba), cadencia y temperatura, cada una con su escala.
 */
function StreamChart({ streams, sport, avgCadence }: { streams: Streams; sport: Sport; avgCadence?: number | null }) {
  const pace = isPace(sport);
  const cf = cadenceFactor(sport, avgCadence);
  const rows = useMemo(
    () =>
      streams.t.map((t, i) => {
        const sp = streams.speed?.[i] ?? null;
        return {
          t,
          alt: streams.altitude?.[i] ?? null,
          hr: streams.hr?.[i] || null,
          power: streams.power?.[i] ?? null,
          pace: pace ? paceOf(sport, sp) : sp != null ? Math.round(sp * 36) / 10 : null,
          cadence: streams.cadence?.[i] ? streams.cadence[i]! * cf : null,
          temperature: streams.temperature?.[i] ?? null,
        };
      }),
    [streams, sport, pace, cf],
  );
  const present = SERIES.filter((s) => rows.some((r) => r[s.key] != null)).map((s) => (s.key === "pace" && !pace ? { ...s, label: "Velocidad" } : s));
  const [hidden, setHidden] = useState<Set<SeriesKey>>(new Set(["temperature"]));
  const hasAlt = rows.some((r) => r.alt != null);
  if (!present.length && !hasAlt) return <p className="muted">Sin datos para el gráfico.</p>;
  // Ritmo: escala recortada a los percentiles para que una parada no aplaste la línea.
  const paces = rows.map((r) => r.pace).filter((v): v is number => v != null).sort((x, y) => x - y);
  const paceDomain: [number, number] | undefined = pace && paces.length ? [Math.floor(paces[Math.floor(paces.length * 0.01)]! - 10), Math.ceil(paces[Math.floor(paces.length * 0.97)]! + 10)] : undefined;
  const fmtVal = (key: string, v: number) =>
    key === "pace" && pace ? `${formatPace(v)} ${sport === "swim" ? "/100m" : "/km"}` : key === "pace" ? `${v} km/h` : key === "alt" ? `${Math.round(v)} m` : key === "temperature" ? `${Math.round(v)} °C` : key === "power" ? `${Math.round(v)} W` : key === "hr" ? `${Math.round(v)} ppm` : String(Math.round(v));
  const toggle = (k: SeriesKey) =>
    setHidden((h) => {
      const n = new Set(h);
      if (n.has(k)) n.delete(k);
      else n.add(k);
      return n;
    });
  return (
    <div className="card stack">
      <div className="chart-toggles">
        {present.map((s) => (
          <button key={s.key} type="button" className={hidden.has(s.key) ? "off" : ""} style={{ ["--c" as string]: s.color }} onClick={() => toggle(s.key)}>
            <i /> {s.label}
          </button>
        ))}
        {hasAlt && <span className="muted small"><i className="alt-swatch" /> Elevación</span>}
      </div>
      <ResponsiveContainer width="100%" height={380}>
        <ComposedChart data={rows} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid stroke="var(--border)" vertical={false} />
          <XAxis dataKey="t" type="number" domain={["dataMin", "dataMax"]} tickFormatter={(t: number) => formatDuration(t)} tick={{ fontSize: 11 }} minTickGap={50} />
          <YAxis yAxisId="alt" hide domain={["dataMin - 5", "dataMax + 30"]} />
          {present.map((s) => (
            <YAxis
              key={s.key}
              yAxisId={s.key}
              // Escala visible solo del pulso (izquierda) y del ritmo (derecha); el resto, en la ayuda.
              hide={hidden.has(s.key) || (s.key !== "hr" && s.key !== "pace")}
              orientation={s.key === "hr" ? "left" : "right"}
              width={42}
              tick={{ fontSize: 10, fill: s.color }}
              reversed={s.key === "pace" && pace}
              domain={s.key === "pace" && paceDomain ? paceDomain : ["auto", "auto"]}
              allowDataOverflow={s.key === "pace"}
              tickFormatter={(v: number) => (s.key === "pace" && pace ? formatPace(v) : String(Math.round(v)))}
            />
          ))}
          <Tooltip labelFormatter={(t) => formatDuration(Number(t))} formatter={(v, name, item) => [typeof v === "number" ? fmtVal(String(item.dataKey), v) : v, name]} />
          {hasAlt && <Area yAxisId="alt" dataKey="alt" name="Elevación" stroke="none" fill="var(--border-strong)" fillOpacity={0.7} isAnimationActive={false} connectNulls />}
          {present
            .filter((s) => !hidden.has(s.key))
            .map((s) => (
              <Line key={s.key} yAxisId={s.key} dataKey={s.key} name={s.label} stroke={s.color} dot={false} strokeWidth={1.4} isAnimationActive={false} connectNulls={s.key !== "pace"} />
            ))}
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

type LapMetric = { key: string; label: string; color: string; value: (l: Lap) => number | null; format: (v: number) => string; invert?: boolean };

/** Vueltas como TrainingPeaks: una gráfica de barras por métrica y la tabla completa. */
function LapsTable({ activity: a }: { activity: Activity }) {
  const laps = a.laps ?? [];
  if (laps.length < 2) return <p className="muted">Esta actividad no tiene vueltas.</p>;
  const pace = isPace(a.sport);
  const cf = cadenceFactor(a.sport, a.avgCadence);
  const all: LapMetric[] = [
    { key: "hr", label: "Frecuencia cardiaca", color: "#b91c1c", value: (l) => l.avgHr, format: (v) => `${Math.round(v)} ppm` },
    // Ritmo con la velocidad como altura: barra más alta = más rápido.
    { key: "speed", label: pace ? "Ritmo" : "Velocidad", color: "var(--accent)", value: (l) => l.avgSpeed, format: (v) => speedLabel(a.sport, v) },
    { key: "power", label: "Potencia", color: "#7c3aed", value: (l) => l.avgPower, format: (v) => `${Math.round(v)} W` },
    { key: "cadence", label: "Cadencia", color: "#d97706", value: (l) => (l.avgCadence ? l.avgCadence * cf : null), format: (v) => `${Math.round(v)} ${cadenceUnit(a.sport)}` },
    { key: "duration", label: "Duración", color: "var(--text-2)", value: (l) => l.durationS, format: (v) => fmt.dur(v) },
    { key: "distance", label: "Distancia", color: "#0f766e", value: (l) => l.distanceM, format: (v) => fmt.dist(v) },
  ];
  const metrics = all.filter((m) => laps.some((l) => m.value(l)));
  return (
    <div className="stack">
      <div className="grid grid-2">
        {metrics.map((m) => (
          <LapBars key={m.key} laps={laps} metric={m} />
        ))}
      </div>
      <div className="card table-scroll">
        <table>
          <thead><tr><th>#</th><th>Tiempo</th><th>Distancia</th><th>{pace ? "Ritmo" : "Velocidad"}</th><th>FC media</th><th>FC máx</th><th>Potencia</th><th>Cadencia</th></tr></thead>
          <tbody>
            {laps.map((l, i) => (
              <tr key={i}>
                <td>{i + 1}</td>
                <td>{fmt.dur(l.durationS)}</td>
                <td>{fmt.dist(l.distanceM)}</td>
                <td>{speedLabel(a.sport, l.avgSpeed)}</td>
                <td>{l.avgHr ? Math.round(l.avgHr) : "—"}</td>
                <td>{l.maxHr ? Math.round(l.maxHr) : "—"}</td>
                <td>{l.avgPower ? `${Math.round(l.avgPower)} W` : "—"}</td>
                <td>{l.avgCadence ? Math.round(l.avgCadence * cf) : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function LapBars({ laps, metric: m }: { laps: Lap[]; metric: LapMetric }) {
  const data = laps.map((l, i) => ({ n: i + 1, v: m.value(l) }));
  const vals = data.map((d) => d.v).filter((v): v is number => v != null && v > 0);
  // Pulso y ritmo: escala que empieza cerca del mínimo para que se vean las diferencias.
  const zoom = m.key === "hr" || m.key === "speed" || m.key === "power" || m.key === "cadence";
  const lo = zoom && vals.length ? Math.min(...vals) * 0.9 : 0;
  return (
    <div className="card">
      <div className="small" style={{ fontWeight: 600, textAlign: "center" }}>{m.label}</div>
      <ResponsiveContainer width="100%" height={170}>
        <BarChart data={data} margin={{ top: 6, right: 4, left: 0, bottom: 0 }} barCategoryGap={2}>
          <CartesianGrid stroke="var(--border)" vertical={false} />
          <XAxis dataKey="n" tick={{ fontSize: 10 }} interval="preserveStartEnd" />
          <YAxis width={52} tick={{ fontSize: 10 }} domain={[lo, "auto"]} allowDataOverflow tickFormatter={(v: number) => (m.key === "speed" ? m.format(v).replace(/ .*$/, "") : m.key === "duration" ? fmt.dur(v) : m.key === "distance" ? decimal(v / 1000, 1) : String(Math.round(v)))} />
          <Tooltip labelFormatter={(n) => `Vuelta ${n}`} formatter={(v) => [typeof v === "number" ? m.format(v) : "—", m.label]} />
          <Bar dataKey="v" fill={m.color} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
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
  if (!sel) return <p className="muted">Sin zonas: define tus umbrales (FTP, pulso o ritmo umbral) en Configuración → Zonas.</p>;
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
