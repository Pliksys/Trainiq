import type { ActivitySummary, CalendarWorkout, Dashboard, HomeDetail } from "@trainiq/client";
import { activityLabel, estimateStep, flattenStructure, mainSession, thresholdFamily, type HomeTrack, type Sport, type WorkoutStructure } from "@trainiq/core";
import { useState, type ReactNode, type RefObject } from "react";
import { useLocation, useNavigate } from "react-router";
import { SPORT_COLORS } from "../CalendarParts";
import { FuelingModal } from "../Fueling";
import { Icon, sportIcon } from "../Icon";
import { WeatherStrip, useWeather } from "../Weather";
import { fmt, speedLabel } from "../ui";

const n1 = (v: number) => v.toLocaleString("es-ES", { maximumFractionDigits: 1 });
const n2 = (v: number) => v.toLocaleString("es-ES", { minimumFractionDigits: v < 100 ? 2 : 1, maximumFractionDigits: v < 100 ? 2 : 1 });

/** Una sesión de hoy: un entreno del plan (hecho o no) o una actividad suelta. */
export interface TodaySession {
  id: string;
  title: string;
  sport: Sport;
  virtual?: boolean;
  workout: CalendarWorkout | null;
  activity: ActivitySummary | null;
  track: HomeTrack | null;
}

export function todaySessions(d: Dashboard, home?: HomeDetail): TodaySession[] {
  const day = d.week.days.find((x) => x.date === d.today);
  const tracks = home?.tracks ?? {};
  // Hecho en varias partes: el recorrido de la que tenga GPS.
  const pick = (ids: string[]) => {
    const list = ids.map((id) => tracks[id]).filter((t) => t != null);
    return list.find((t) => t.lat) ?? list[0] ?? null;
  };
  return [
    ...(day?.workouts ?? []).map((w): TodaySession => ({
      id: w.id,
      title: w.title,
      sport: w.sport,
      virtual: w.activity?.virtual,
      workout: w,
      activity: w.activity,
      track: pick([...(w.activityId ? [w.activityId] : []), ...(w.parts ?? []).map((p) => p.id)]),
    })),
    ...(day?.activities ?? []).map((a): TodaySession => ({ id: a.id, title: a.title ?? activityLabel(a), sport: a.sport, virtual: a.virtual, workout: null, activity: a, track: pick([a.id]) })),
  ];
}

export const defaultSession = (list: TodaySession[]) =>
  list[mainSession(list.map((s) => ({ done: !!s.activity, sport: s.sport, durationS: s.activity?.durationS ?? s.workout?.plannedDurationS ?? null, gps: !!s.track?.lat })))];

function kpis(s: TodaySession): [string, string][] {
  const a = s.activity;
  const out: [string, string][] = [];
  if (a) {
    if (a.distanceM) out.push(a.sport === "swim" ? [Math.round(a.distanceM).toLocaleString("es-ES"), "m"] : [n2(a.distanceM / 1000), "km"]);
    out.push([fmt.dur(a.durationS), "tiempo"]);
    if (a.avgSpeed && a.distanceM) {
      const [v, unit] = speedLabel(a.sport, a.avgSpeed).split(" ");
      out.push([v!.replace(".", ","), unit!]);
    }
    if (a.avgPower) out.push([String(Math.round(a.avgPower)), "W"]);
    if (a.avgHr) out.push([String(Math.round(a.avgHr)), "ppm"]);
    if (a.tss != null) out.push([fmt.tss(a.tss), "TSS"]);
    return out;
  }
  const w = s.workout!;
  if (w.plannedDurationS) out.push([fmt.dur(w.plannedDurationS), "previsto"]);
  if (w.plannedDistanceM) out.push([n2(w.plannedDistanceM / 1000), "km"]);
  if (w.plannedTss != null) out.push([fmt.tss(w.plannedTss), "TSS"]);
  return out;
}

/** Lo de hoy, en grande: la sesión con sus cifras y su perfil, sobre el terreno. */
export function Hero({ d, sessions, current, onPick, anchor, hover, cursor, onTerrain }: {
  d: Dashboard;
  sessions: TodaySession[];
  current: TodaySession | undefined;
  onPick: (id: string) => void;
  anchor: RefObject<HTMLElement | null>;
  hover: RefObject<number | null>;
  cursor: RefObject<SVGLineElement | null>;
  /** Su ruta se está pintando sobre el terreno: hay que dejarle sitio. */
  onTerrain: boolean;
}) {
  const navigate = useNavigate();
  const location = useLocation();
  const wx = useWeather();
  const [fuel, setFuel] = useState(false);
  const open = (s: { workout: { id: string } | null; id: string }) => navigate(s.workout ? `/entrenos/${s.workout.id}` : `/actividades/${s.id}`, { state: { background: location } });
  const next = d.week.days.filter((x) => x.date > d.today).flatMap((x) => x.workouts)[0];
  const w = current?.workout;
  const done = !!current?.activity;
  const gps = !!current?.track?.lat;
  const steps = w?.structure?.items.length ? w.structure : null;
  const mapride = !!current && !done && !!steps && thresholdFamily(current.sport) === "bike";
  // Entreno largo (> 90') de resistencia aún por hacer: plan de avituallamiento propuesto.
  const fuelFor = sessions.map((s) => s.workout).find((x) => x && !x.activityId && (x.plannedDurationS ?? 0) >= 90 * 60 && !["strength", "mobility", "swim"].includes(x.sport));
  const exercises = w?.strength?.blocks.flatMap((b) => b.exercises.map((e) => e.name ?? e.exerciseId)) ?? [];

  return (
    <section ref={onTerrain ? undefined : anchor} className={`hero${onTerrain ? " route" : ""}`} aria-label="Hoy">
      <div className="hero-top">
        <div className="hero-main">
          {current ? (
            <>
              <div className="hero-title">
                <Icon name={sportIcon(current.sport)} size={24} style={{ color: SPORT_COLORS[current.sport] ?? "var(--other)" }} />
                <h2><button type="button" onClick={() => open(current)} title={done ? "Ver el análisis" : "Ver el entreno"}>{current.title}</button></h2>
                {done ? <span className="hero-done"><Icon name="check" /> Hecho</span> : <span className="hero-pending">Por hacer</span>}
              </div>
              <div className="hero-kpis">
                {kpis(current).map(([v, label]) => <div key={label}><b>{v}</b><span>{label}</span></div>)}
              </div>
            </>
          ) : (
            <>
              <div className="hero-title"><h2>Día de descanso</h2></div>
              {next ? (
                <button type="button" className="ghost today-next" onClick={() => open({ workout: next, id: next.id })}>
                  <Icon name={sportIcon(next.sport)} style={{ color: SPORT_COLORS[next.sport] ?? "var(--other)" }} />
                  Siguiente: <strong>{next.title}</strong> <span className="muted">{fmt.date(next.date, { weekday: "long" })}</span>
                </button>
              ) : (
                <span className="muted">Nada más planificado esta semana.</span>
              )}
            </>
          )}
          {sessions.length > 1 && (
            <div className="hero-tabs" role="group" aria-label="Sesiones de hoy">
              {sessions.map((s) => (
                <button type="button" key={s.id} aria-pressed={s === current} onClick={() => onPick(s.id)}>
                  <Icon name={sportIcon(s.sport)} size={15} style={{ color: SPORT_COLORS[s.sport] ?? "var(--other)" }} />
                  <span>{s.title}</span>
                  {s.activity && <Icon name="check" size={13} title="Hecho" />}
                </button>
              ))}
            </div>
          )}
        </div>
        {d.nextKeyEvent && <Countdown e={d.nextKeyEvent} />}
      </div>
      {onTerrain && <div ref={anchor as RefObject<HTMLDivElement>} className="hero-space" />}
      {current && (
        <div className="hero-low">
          {done && current.track ? (
            <TrackProfile key={current.id} track={current.track} elevationGain={current.activity!.elevationGainM ?? null} hover={hover} cursor={cursor} />
          ) : (
            <>
              {steps && <PlanBlocks structure={steps} sport={current.sport} />}
              {!steps && exercises.length > 0 && <ul className="hero-ex">{exercises.slice(0, 8).map((n, i) => <li key={i}>{n}</li>)}{exercises.length > 8 && <li className="muted">{exercises.length - 8} más</li>}</ul>}
              {w?.description && <p className="today-desc">{w.description}</p>}
              {!done && wx.data?.day && <WeatherStrip wx={wx.data.day} />}
            </>
          )}
          {(!done || !gps) && (
            <div className="row" style={{ gap: 8 }}>
              {mapride && (
                <a className="btn primary" href={`/mapride/${w!.id}`} target="_blank" rel="noreferrer" title="Abre el entreno en la app MapRide (en el ordenador, con un QR)">
                  <Icon name="play" /> Abrir en MapRide
                </a>
              )}
              <button type="button" className={mapride || done ? undefined : "primary"} onClick={() => open(current)}>{done ? "Ver análisis" : "Ver entreno"}</button>
              {fuelFor && <button type="button" className="ghost" onClick={() => setFuel(true)}><Icon name="bottle" /> Avituallamiento para {fuelFor.title}</button>}
            </div>
          )}
          {fuel && fuelFor && <FuelingModal workoutId={fuelFor.id} title={fuelFor.title} onClose={() => setFuel(false)} />}
        </div>
      )}
    </section>
  );
}

function Countdown({ e }: { e: NonNullable<Dashboard["nextKeyEvent"]> }) {
  return (
    <div className="hero-count">
      <div>{e.daysToGo === 0 ? <b>Hoy</b> : <><b>{e.daysToGo}</b> {e.daysToGo === 1 ? "día" : "días"}</>}</div>
      <strong>{e.name}</strong>
      <span>{[e.distanceM ? fmt.dist(e.distanceM).replace(".", ",").replace(",0 km", " km") : null, fmt.date(e.date)].filter(Boolean).join(" · ")}</span>
    </div>
  );
}

const W = 1000;
const H = 110;
type Col = (number | null)[];

const range = (v: Col): [number, number] => {
  const ok = v.filter((x) => x != null);
  return [Math.min(...ok), Math.max(...ok)];
};

/** Texto de un punto de la sesión: «km 3,3 · 58 m · 264 W · 144 ppm». */
export function pointText(t: HomeTrack, i: number): string {
  const part = (c: Col | null, unit: string) => (c?.[i] != null ? `${Math.round(c[i]!)} ${unit}` : null);
  return [t.axis === "km" ? `km ${t.x[i]!.toLocaleString("es-ES", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}` : `min ${Math.round(t.x[i]!)}`, part(t.altitude, "m"), part(t.power, "W"), part(t.hr, "ppm")].filter(Boolean).join(" · ");
}

/** Perfil de lo hecho: la altitud (o la potencia si no hay desnivel) con las series y el pulso. */
function TrackProfile({ track: t, elevationGain, hover, cursor }: { track: HomeTrack; elevationGain: number | null; hover: RefObject<number | null>; cursor: RefObject<SVGLineElement | null> }) {
  const [at, setAt] = useState<number | null>(null);
  const end = t.x.length - 1;
  const area = t.lat && t.altitude ? { col: t.altitude, label: "Altitud", pad: 12 } : t.power ? { col: t.power, label: "Potencia", pad: 0 } : null;
  const x = (i: number) => (i / end) * W;
  const scale = (col: Col, pad: number, top: number) => {
    const [a, b] = range(col);
    const size = Math.max(1, b - a, pad * 2);
    return (v: number) => H - 8 - ((v - a) / size) * (H - top);
  };
  const line = (col: Col, y: (v: number) => number, from = 0, to = end) => {
    const pts: string[] = [];
    for (let i = from; i <= to; i++) if (col[i] != null) pts.push(`${x(i).toFixed(1)},${y(col[i]!).toFixed(1)}`);
    return pts.join(" ");
  };
  const ya = area && scale(area.col, area.pad, 34);
  const yh = t.hr && scale(t.hr, 10, 22);
  const bands: [number, number][] = [];
  for (let i = 0; i <= end; i++) {
    if (!t.fast[i]) continue;
    let j = i;
    while (j < end && t.fast[j + 1]) j++;
    bands.push([i, j]);
    i = j;
  }
  const last = t.x[end]!;
  const step = [0.5, 1, 2, 5, 10, 20, 50, 100].find((s) => last / s <= 7) ?? 200;
  const ticks = Array.from({ length: Math.floor((last * 0.97) / step) }, (_, i) => (i + 1) * step);
  const move = (clientX: number, el: Element) => {
    const r = el.getBoundingClientRect();
    const u = Math.max(0, Math.min(1, (clientX - r.left) / r.width));
    hover.current = u;
    cursor.current?.setAttribute("x1", String(u * W));
    cursor.current?.setAttribute("x2", String(u * W));
    setAt(Math.round(u * end));
  };
  const facts = [elevationGain ? `${Math.round(elevationGain)} m de subida` : null, t.lat && t.altitude ? `cima ${Math.round(range(t.altitude)[1])} m` : null].filter(Boolean).join(" · ");
  return (
    <div>
      <div className="hero-legend">
        {t.series && <Key color="var(--run)">Series: {t.series}</Key>}
        {area && <Key color="var(--accent)">{area.label}</Key>}
        {t.hr && <Key color="var(--m-hr)">Pulso</Key>}
        <span className="hero-facts">{at != null ? pointText(t, at) : facts}</span>
      </div>
      <svg className="hero-profile" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={`Perfil de la sesión${facts ? `: ${facts}` : ""}`} onPointerMove={(e) => move(e.clientX, e.currentTarget)} onPointerLeave={() => { hover.current = null; setAt(null); }}>
        {area && ya && <polygon points={`0,${H} ${line(area.col, ya)} ${W},${H}`} fill="var(--accent)" opacity="0.18" />}
        {bands.map(([a, b]) => (
          area && ya
            ? <polygon key={a} points={`${x(a)},${H} ${line(area.col, ya, a, b)} ${x(b)},${H}`} fill="var(--run)" opacity="0.6" />
            : <rect key={a} x={x(a)} width={x(b) - x(a)} y={H * 0.35} height={H * 0.65} fill="var(--run)" opacity="0.35" />
        ))}
        {area && ya && <polyline points={line(area.col, ya)} fill="none" stroke="var(--accent)" strokeWidth="2" vectorEffect="non-scaling-stroke" />}
        {t.hr && yh && <polyline points={line(t.hr, yh)} fill="none" stroke="var(--m-hr)" strokeWidth="1.6" vectorEffect="non-scaling-stroke" />}
        <line ref={cursor} x1="-9" x2="-9" y1="0" y2={H} stroke="var(--text)" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
      </svg>
      <div className="hero-axis">{ticks.map((k) => <span key={k} style={{ left: `${(k / last) * 100}%` }}>{n1(k)} {t.axis}</span>)}</div>
    </div>
  );
}

/** Los bloques del plan: ancho = duración, alto = intensidad; lo fuerte, en el color de las series. */
function PlanBlocks({ structure, sport }: { structure: WorkoutStructure; sport: Sport }) {
  const steps = flattenStructure(structure).map((s) => ({ s, e: estimateStep(s, sport, {}) }));
  const max = Math.max(1.1, ...steps.map((x) => x.e.intensity));
  const total = steps.reduce((a, x) => a + x.e.durationS, 0);
  const strong = (x: (typeof steps)[number]) => x.s.kind === "active" && x.e.intensity >= 0.85;
  return (
    <div>
      <div className="hero-blocks">
        {steps.map((x, i) => <i key={i} style={{ flex: Math.max(1, x.e.durationS), height: `${Math.max(12, (x.e.intensity / max) * 100)}%`, background: strong(x) ? "var(--run)" : "var(--accent)", opacity: strong(x) ? 1 : 0.55 }} />)}
      </div>
      <div className="hero-ends"><span>0 min</span><span>{Math.round(total / 120)} min</span><span>{Math.round(total / 60)} min</span></div>
    </div>
  );
}

export function Key({ color, children }: { color: string; children: ReactNode }) {
  return <span><i style={{ background: color }} />{children}</span>;
}

