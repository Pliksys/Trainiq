import { useQuery } from "@tanstack/react-query";
import { weekGoal } from "@trainiq/client";
import { SPORT_LABELS, activityLabel, addDays, startOfWeek } from "@trainiq/core";
import { Link, useSearchParams } from "react-router";
import { api } from "../api";
import { AiCard } from "../components/AiCard";
import { ZoneWeekCard } from "../components/ZoneTime";
import { ErrorText, Loading, SportDot, fmt, statusClass } from "../components/ui";
import { Icon } from "../components/Icon";

const pct = (done: number, planned: number) => (planned > 0 ? Math.round((done / planned) * 100) : null);

/** Pantalla «Esta semana»: planificado frente a hecho por deporte y día, y el análisis de la IA. */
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
  return (
    <div className="stack" style={{ gap: 16 }}>
      <div className="row"><Link to="/" className="muted"><Icon name="left" /> Inicio</Link></div>
      <div className="row" style={{ gap: 10, flexWrap: "nowrap" }}>
        <h1 style={{ margin: 0, whiteSpace: "nowrap" }}>{current ? "Esta semana" : "Semana"}</h1>
        <span className="muted hide-sm">{fmt.date(w.from, { day: "numeric", month: "short" })} – {fmt.date(w.to, { day: "numeric", month: "short" })}</span>
        <div className="spacer" />
        <button className="ghost" onClick={() => go(-7)} aria-label="Semana anterior"><Icon name="left" /></button>
        {!current && <button className="ghost" onClick={() => setParams({})}>Hoy</button>}
        <button className="ghost" onClick={() => go(7)} aria-label="Semana siguiente"><Icon name="right" /></button>
      </div>
      <span className="muted show-sm" style={{ marginTop: -10 }}>{fmt.date(w.from, { day: "numeric", month: "short" })} – {fmt.date(w.to, { day: "numeric", month: "short" })}</span>

      <div className="grid grid-2" style={{ alignItems: "start" }}>
        <div className="card stack">
          <div className="row">
            <h2 style={{ margin: 0 }}>Planificado y hecho</h2>
            <div className="spacer" />
            {w.compliance.pct != null && <span className="tag">{w.compliance.pct} % cumplido</span>}
          </div>
          <table>
            <thead><tr><th>Deporte</th><th>Tiempo</th><th>Km</th><th>TSS</th></tr></thead>
            <tbody>
              {w.bySport.map((s) => (
                <tr key={s.sport}>
                  <td><span className="row" style={{ gap: 6 }}><SportDot sport={s.sport} />{SPORT_LABELS[s.sport]}</span></td>
                  <td>{fmt.dur(s.completedDurationS)} <span className="muted small">/ {fmt.dur(weekGoal(s).durationS)}</span></td>
                  <td>{s.completedDistanceM || s.plannedDistanceM ? <>{(s.completedDistanceM / 1000).toFixed(1)} <span className="muted small">/ {(weekGoal(s).distanceM / 1000).toFixed(1)}</span></> : "—"}</td>
                  <td>{Math.round(s.completedTss)} <span className="muted small">/ {Math.round(weekGoal(s).tss)}</span></td>
                </tr>
              ))}
              <tr>
                <td><strong>Total</strong></td>
                <td><strong>{fmt.dur(t.completedDurationS)}</strong> <span className="muted small">/ {fmt.dur(weekGoal(t).durationS)}</span></td>
                <td><strong>{(t.completedDistanceM / 1000).toFixed(1)}</strong> <span className="muted small">/ {(weekGoal(t).distanceM / 1000).toFixed(1)}</span></td>
                <td><strong>{Math.round(t.completedTss)}</strong> <span className="muted small">/ {Math.round(weekGoal(t).tss)}</span></td>
              </tr>
            </tbody>
          </table>
          <span className="muted small">
            {w.compliance.planned ? `${w.compliance.completed} de ${w.compliance.planned} sesiones hechas${w.compliance.missed ? ` · ${w.compliance.missed} sin hacer` : ""}` : t.plannedDurationS + t.plannedTss > 0 ? "Lo planificado es para los próximos días" : "Nada planificado"}
            {pct(t.completedTss, weekGoal(t).tss) != null ? ` · ${pct(t.completedTss, weekGoal(t).tss)} % del TSS` : ""}
          </span>
        </div>
        <AiCard kind="week" refId={w.from} title={current ? "Cómo va la semana" : "Cómo fue la semana"} />
      </div>

      {zones.data && <ZoneWeekCard key={w.from} entries={zones.data.weeks[0]?.entries ?? []} />}

      <div className="card stack" style={{ gap: 0 }}>
        <h2>Día a día</h2>
        {w.days.map((d) => (
          <div key={d.date} className="row" style={{ alignItems: "flex-start", padding: "8px 0", borderTop: "1px solid var(--border)" }}>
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
    </div>
  );
}
