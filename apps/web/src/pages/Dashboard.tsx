import { useQuery } from "@tanstack/react-query";
import { FORM_STATES, SPORT_LABELS, formatDuration } from "@trainiq/core";
import type { Dashboard, DailyMetrics } from "@trainiq/client";
import { Link } from "react-router";
import { Line, LineChart, ResponsiveContainer, YAxis } from "recharts";
import { api } from "../api";
import { ErrorText, Loading, SportDot, fmt } from "../components/ui";

export function DashboardPage() {
  const q = useQuery({ queryKey: ["dashboard"], queryFn: api.dashboard });
  if (q.isLoading) return <Loading />;
  if (q.error || !q.data) return <ErrorText error={q.error} />;
  const d = q.data;

  return (
    <div className="stack" style={{ gap: 18 }}>
      <div className="row">
        <h1 style={{ margin: 0 }}>Hola, {d.athlete.name}</h1>
        <span className="muted">{fmt.date(d.today, { weekday: "long", day: "numeric", month: "long" })}</span>
      </div>

      <div className="grid grid-2">
        <FormCard d={d} />
        <WeekSummaryCard d={d} />
      </div>

      <div className="grid grid-2">
        <div className="stack">
          <RecoveryCard d={d} />
          <EventsCard d={d} />
        </div>
        <RecentCard d={d} />
      </div>
    </div>
  );
}

/** Tarjeta «Forma»: CTL, ATL y TSB de hoy, mini gráfica y estado. Lleva a la pantalla Forma. */
function FormCard({ d }: { d: Dashboard }) {
  const st = FORM_STATES[d.form.status];
  const rows = d.pmc.filter((p) => p.date >= d.pmc[Math.max(0, d.pmc.length - 63)]!.date);
  const next = d.upcomingEvents[0];
  return (
    <Link to="/forma" className="card card-link stack" style={{ gap: 10 }}>
      <h2 className="row" style={{ margin: 0 }}>Forma<span className="chev">›</span></h2>
      <div className="kpis">
        <div><b style={{ color: "var(--accent-text)" }}>{Math.round(d.form.ctl)}</b><span>Fitness (CTL)</span></div>
        <div><b style={{ color: "#db2777" }}>{Math.round(d.form.atl)}</b><span>Fatiga (ATL)</span></div>
        <div><b style={{ color: st.color }}>{Math.round(d.form.tsb)}</b><span>Forma (TSB)</span></div>
      </div>
      <ResponsiveContainer width="100%" height={56}>
        <LineChart data={rows} margin={{ top: 4, right: 2, left: 2, bottom: 0 }}>
          <YAxis hide domain={["dataMin - 5", "dataMax + 5"]} />
          <Line isAnimationActive={false} dataKey="ctl" stroke="var(--accent-strong)" strokeWidth={2} dot={false} />
          <Line isAnimationActive={false} dataKey="atl" stroke="#db2777" strokeWidth={1.5} dot={false} />
        </LineChart>
      </ResponsiveContainer>
      <div className="row" style={{ gap: 8 }}>
        <span className="pill" style={{ background: `${st.color}1f`, color: st.color }}>{st.label}</span>
        <span className="muted small">{next ? `${next.name} en ${next.daysToGo} días` : st.hint}</span>
      </div>
    </Link>
  );
}

function pct(done: number, planned: number) {
  return planned > 0 ? Math.min(100, Math.round((done / planned) * 100)) : done > 0 ? 100 : 0;
}

/** Sesiones hechas de las que ya tocaban; si aún no toca ninguna, lo dice sin negar que hay plan. */
function weekStatus(c: Dashboard["week"]["compliance"], hasPlan: boolean) {
  if (c.planned) return `${c.completed} de ${c.planned} sesiones hechas`;
  return hasPlan ? "Lo planificado es para los próximos días" : "Nada planificado aún";
}

/** Tarjeta «Esta semana»: hecho frente a planificado. Lleva a la pantalla Esta semana. */
function WeekSummaryCard({ d }: { d: Dashboard }) {
  const t = d.week.totals;
  const c = d.week.compliance;
  const over = t.plannedTss > 0 ? Math.round(((t.completedTss - t.plannedTss) / t.plannedTss) * 100) : null;
  return (
    <Link to="/semana" className="card card-link stack" style={{ gap: 10 }}>
      <h2 className="row" style={{ margin: 0 }}>Esta semana<span className="chev">›</span></h2>
      <div className="row" style={{ justifyContent: "space-between" }}>
        <span>Tiempo <strong>{fmt.dur(t.completedDurationS)}</strong> <span className="muted">/ {fmt.dur(t.plannedDurationS)}</span></span>
        <span>TSS <strong>{Math.round(t.completedTss)}</strong> <span className="muted">/ {Math.round(t.plannedTss)}</span></span>
      </div>
      <div className="bar"><div style={{ width: `${pct(t.completedTss, t.plannedTss)}%` }} /></div>
      <span className="muted small">
        {weekStatus(c, t.plannedDurationS + t.plannedTss > 0)}
        {/* La semana sigue en curso: ir por debajo del total aún no dice nada; por encima, sí. */}
        {over != null && over >= 10 ? ` · TSS un ${over} % por encima de lo planificado` : ""}
      </span>
      <div className="row" style={{ gap: 12, flexWrap: "wrap" }}>
        {d.week.bySport.map((s) => (
          <span key={s.sport} className="row small" style={{ gap: 5 }}><SportDot sport={s.sport} />{SPORT_LABELS[s.sport]} {fmt.dur(s.completedDurationS)}</span>
        ))}
      </div>
    </Link>
  );
}

/** Recuperación de Garmin: la última noche con datos. */
export function RecoveryCard({ d }: { d: Dashboard }) {
  const m: DailyMetrics | null | undefined = [...d.week.days].reverse().find((x) => x.date <= d.today && x.metrics)?.metrics;
  if (!m) return null;
  return (
    <div className="card stack" style={{ gap: 8 }}>
      <h2 style={{ margin: 0 }}>Recuperación <span className="muted small" style={{ fontWeight: 400 }}>· {fmt.date(m.date)}</span></h2>
      <div className="kpis">
        <div><b style={{ fontSize: 20 }}>{m.sleepSeconds ? formatDuration(m.sleepSeconds).replace(/:\d\d$/, "") : "—"}</b><span>Sueño{m.sleepScore ? ` · ${m.sleepScore}` : ""}</span></div>
        <div><b style={{ fontSize: 20 }}>{m.hrvLastNight ?? "—"}{m.hrvLastNight ? " ms" : ""}</b><span>VFC{m.hrvWeeklyAvg ? ` · media ${m.hrvWeeklyAvg}` : ""}</span></div>
        <div><b style={{ fontSize: 20 }}>{m.restingHr ?? "—"}</b><span>FC reposo</span></div>
        <div><b style={{ fontSize: 20 }}>{m.bodyBatteryHigh ?? "—"}</b><span>Body Battery</span></div>
      </div>
    </div>
  );
}

function EventsCard({ d }: { d: Dashboard }) {
  const next = d.nextKeyEvent;
  return (
    <div className="card stack">
      <h2 style={{ margin: 0 }}>Próximos eventos</h2>
      {next && (
        <div className="row" style={{ background: "var(--missed-bg)", padding: 12, borderRadius: 8 }}>
          <div style={{ fontSize: 30, fontWeight: 800, color: "var(--missed-text)" }}>{next.daysToGo}</div>
          <div>
            <div><strong>{next.name}</strong> {next.priority && <span className="tag">{next.priority}</span>}</div>
            <div className="muted small">
              días · {fmt.date(next.date, { day: "numeric", month: "long", year: "numeric" })}
              {next.projectedForm && ` · TSB previsto ${next.projectedForm.tsb.toFixed(0)} con lo planificado`}
            </div>
          </div>
        </div>
      )}
      {d.upcomingEvents.filter((e) => e.id !== next?.id).map((e) => (
        <div key={e.id} className="row">
          <span className="tag">{e.priority ?? "–"}</span>
          <span>{e.name}</span>
          <div className="spacer" />
          <span className="muted small">{fmt.date(e.date)} · {e.daysToGo} d</span>
        </div>
      ))}
      {d.upcomingEvents.length === 0 && <span className="muted">Sin eventos. Añádelos desde el calendario.</span>}
    </div>
  );
}

function RecentCard({ d }: { d: Dashboard }) {
  return (
    <div className="card">
      <h2>Últimas actividades</h2>
      <table>
        <tbody>
          {d.recentActivities.map((a) => (
            <tr key={a.id}>
              <td><SportDot sport={a.sport} /></td>
              <td><Link to={`/actividades/${a.id}`}>{a.title ?? SPORT_LABELS[a.sport]}</Link></td>
              <td className="muted">{fmt.date(a.startTime.slice(0, 10))}</td>
              <td>{fmt.dur(a.durationS)}</td>
              <td>{fmt.tss(a.tss)} TSS</td>
            </tr>
          ))}
          {d.recentActivities.length === 0 && (
            <tr><td className="muted">Aún no hay actividades. <Link to="/actividades">Sube un .fit</Link>.</td></tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
