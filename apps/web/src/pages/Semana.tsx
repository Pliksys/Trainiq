import { useQuery } from "@tanstack/react-query";
import { weekGoal } from "@trainiq/client";
import { SPORT_LABELS, activityLabel, addDays, formatDuration, startOfWeek } from "@trainiq/core";
import { Link, useSearchParams } from "react-router";
import { api } from "../api";
import { AiCard } from "../components/AiCard";
import { SPORT_COLORS } from "../components/CalendarParts";
import { WeekRidge, hm as hours, weekRange } from "../components/WeekView";
import { PageCredit, PageTerrain } from "../components/home/Terrain";
import { ZoneWeekCard } from "../components/ZoneTime";
import { ErrorText, Loading, SportDot, fmt, statusClass } from "../components/ui";
import { Icon } from "../components/Icon";

const km = (m: number) => (m / 1000).toLocaleString("es-ES", { maximumFractionDigits: 1 });
const hm = (s: number) => formatDuration(s).replace(/:\d\d$/, "");
const pct = (done: number, planned: number) => (planned > 0 ? Math.round((done / planned) * 100) : null);

/** Pantalla «Esta semana», sobre el relieve: la semana como cordillera, hecho y previsto, y la IA. */
export function SemanaPage() {
  const [params, setParams] = useSearchParams();
  const from = params.get("d") ?? undefined;
  const q = useQuery({ queryKey: ["week", from ?? null], queryFn: () => api.week(from) });
  const weekFrom = q.data?.from;
  const zones = useQuery({ queryKey: ["zone-time", weekFrom], queryFn: () => api.zoneTime(weekFrom!, weekFrom!), enabled: !!weekFrom });
  if (q.isLoading) return <Loading />;
  if (q.error || !q.data) return <ErrorText error={q.error} />;
  const w = q.data;
  const current = startOfWeek(w.today) === w.from;
  const go = (days: number) => setParams({ d: addDays(w.from, days) });
  const t = w.totals;
  const goal = weekGoal(t);
  const tssPct = pct(t.completedTss, goal.tss);
  return (
    <div className="scene-page">
      <PageTerrain />
      <Link to="/" className="scene-back"><Icon name="left" /> Inicio</Link>
      <div className="row" style={{ gap: 10 }}>
        <h1>{current ? "Esta semana" : "Semana"}</h1>
        <span className="scene-sub">{weekRange(w.from)}</span>
        <div className="row" style={{ gap: 6, flexWrap: "nowrap" }}>
          <button className="scene-btn" onClick={() => go(-7)} aria-label="Semana anterior"><Icon name="left" /></button>
          {!current && <button className="scene-btn" onClick={() => setParams({})}>Hoy</button>}
          <button className="scene-btn" onClick={() => go(7)} aria-label="Semana siguiente"><Icon name="right" /></button>
        </div>
      </div>

      <div className="hero-kpis">
        <div><b>{hm(t.completedDurationS)}</b><span>de {hm(goal.durationS)} h</span></div>
        <div><b>{Math.round(t.completedTss)}</b><span>de {Math.round(goal.tss)} TSS{tssPct != null ? ` · ${tssPct} %` : ""}</span></div>
        <div><b>{km(t.completedDistanceM)}</b><span>{goal.distanceM > t.completedDistanceM ? `de ${km(goal.distanceM)} km` : "km"}</span></div>
        {w.compliance.planned > 0 && <div><b>{w.compliance.completed} de {w.compliance.planned}</b><span>{w.compliance.missed ? `sesiones · ${w.compliance.missed} sin hacer` : "sesiones previstas"}</span></div>}
        {w.compliance.pct != null && <div><b>{w.compliance.pct} %</b><span>cumplido</span></div>}
      </div>

      <WeekRidge
        week={w.from}
        today={w.today}
        days={w.days.map((d) => ({ date: d.date, workouts: d.workouts, activities: d.unplanned }))}
        names={w.days.map((d) => [...d.events.map((e) => e.name), ...d.workouts.map((x) => x.title), ...d.unplanned.map((a) => a.title ?? activityLabel(a))].join(", ") || "Descanso")}
        onPick={(date) => document.getElementById(`dia-${date}`)?.scrollIntoView({ behavior: "smooth", block: "center" })}
      />

      <div className="scene-2">
        <AiCard key={w.from} kind="week" refId={w.from} title="Coach IA" />
        <div className="card stack" style={{ gap: 12 }}>
          <h2 style={{ margin: 0 }}>Hecho y previsto por deporte</h2>
          {w.bySport.length === 0 && <span className="muted">Nada planificado ni hecho esta semana.</span>}
          {w.bySport.map((s) => {
            const g = weekGoal(s);
            const share = g.durationS > 0 ? Math.min(100, (s.completedDurationS / g.durationS) * 100) : s.completedDurationS > 0 ? 100 : 0;
            return (
              <div key={s.sport} className="sm-sport">
                <span><SportDot sport={s.sport} /> {SPORT_LABELS[s.sport]}</span>
                <b>{hours(s.completedDurationS)} <small>/ {hours(g.durationS)}</small></b>
                <span className="muted">{s.completedDistanceM || g.distanceM ? <>{km(s.completedDistanceM)}{g.distanceM > s.completedDistanceM ? ` / ${km(g.distanceM)}` : ""} km · </> : null}{Math.round(s.completedTss)} / {Math.round(g.tss)} TSS</span>
                <span className="wk-bar"><i style={{ width: `${share}%`, background: SPORT_COLORS[s.sport] ?? "var(--other)" }} /></span>
              </div>
            );
          })}
        </div>
      </div>

      {zones.data && <ZoneWeekCard key={w.from} entries={zones.data.weeks[0]?.entries ?? []} />}

      <div className="card stack" style={{ gap: 0 }}>
        <h2>Día a día</h2>
        {w.days.map((d) => (
          <div key={d.date} id={`dia-${d.date}`} className="row" style={{ alignItems: "flex-start", padding: "8px 0", borderTop: "1px solid var(--border)" }}>
            <div style={{ width: 80 }} className={d.date === w.today ? "" : "muted"}>
              <strong>{fmt.date(d.date, { weekday: "short", day: "numeric" })}</strong>
            </div>
            <div className="row" style={{ flex: 1, minWidth: 0, gap: 6, flexWrap: "wrap" }}>
              {d.events.map((e) => <span key={e.id} className="tag"><Icon name="flag" /> {e.name}</span>)}
              {d.workouts.map((wk) => (
                <Link key={wk.id} to={`/entrenos/${wk.id}`} className={`wk sport-${wk.sport} ${statusClass(wk)}`} style={{ minWidth: 150 }}>
                  <span className="t">{wk.title}</span>
                  <span className="m">{fmt.dur(wk.activity?.durationS ?? wk.plannedDurationS)} · {fmt.tss(wk.activity?.tss ?? wk.plannedTss)} TSS{wk.status === "missed" ? " · sin hacer" : ""}</span>
                </Link>
              ))}
              {d.unplanned.map((a) => (
                <Link key={a.id} to={`/actividades/${a.id}`} className={`wk activity completed sport-${a.sport}`} style={{ minWidth: 150 }}>
                  <span className="t">{a.title ?? activityLabel(a)}</span>
                  <span className="m">{fmt.dur(a.durationS)} · {fmt.tss(a.tss)} TSS · <span style={{ color: "#ea580c" }}>no planificada</span></span>
                </Link>
              ))}
              {d.workouts.length + d.unplanned.length === 0 && <span className="muted small">Descanso</span>}
              {d.notes.map((n, i) => <span key={i} className="muted small"><Icon name="note" /> {n}</span>)}
            </div>
          </div>
        ))}
      </div>
      <PageCredit />
    </div>
  );
}
