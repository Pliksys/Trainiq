import { useQuery } from "@tanstack/react-query";
import { SPORT_LABELS } from "@trainiq/core";
import type { Dashboard, FormStatus } from "@trainiq/client";
import { Link } from "react-router";
import {
  Area,
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { api } from "../api";
import { ErrorText, Loading, SportDot, Stat, fmt, statusClass } from "../components/ui";

const FORM_LABEL: Record<FormStatus, { text: string; color: string; hint: string }> = {
  transition: { text: "Transición", color: "#64748b", hint: "Muy descansado: se pierde forma" },
  fresh: { text: "Fresco", color: "#16a34a", hint: "Listo para competir" },
  neutral: { text: "Neutral", color: "#0ea5e9", hint: "Carga equilibrada" },
  optimal: { text: "Zona óptima", color: "#d97706", hint: "Construyendo forma" },
  high_risk: { text: "Riesgo alto", color: "#dc2626", hint: "Fatiga elevada: vigila la recuperación" },
};

export function DashboardPage() {
  const q = useQuery({ queryKey: ["dashboard"], queryFn: api.dashboard });
  if (q.isLoading) return <Loading />;
  if (q.error || !q.data) return <ErrorText error={q.error} />;
  const d = q.data;
  const form = FORM_LABEL[d.form.status];

  return (
    <div className="stack" style={{ gap: 18 }}>
      <div className="row">
        <h1 style={{ margin: 0 }}>Hola, {d.athlete.name}</h1>
        <span className="muted">{fmt.date(d.today, { weekday: "long", day: "numeric", month: "long" })}</span>
      </div>

      <div className="grid grid-4">
        <Stat label="Fitness (CTL)" value={d.form.ctl.toFixed(0)} hint={`Ramp ${d.form.rampRate > 0 ? "+" : ""}${d.form.rampRate} / semana`} color="#2563eb" />
        <Stat label="Fatiga (ATL)" value={d.form.atl.toFixed(0)} hint="Carga de los últimos 7 días" color="#db2777" />
        <Stat label="Forma (TSB)" value={d.form.tsb.toFixed(0)} hint={form.hint} color={form.color} />
        <Stat label="Estado" value={<span style={{ fontSize: 20 }}>{form.text}</span>} hint={d.form.rampRate > 8 ? "⚠ Subida de carga muy rápida" : undefined} color={form.color} />
      </div>

      <div className="card">
        <h2>Gráfico de rendimiento</h2>
        <PmcChart data={d} />
      </div>

      <div className="grid grid-2">
        <WeekCard d={d} />
        <div className="stack">
          <EventsCard d={d} />
          <RecentCard d={d} />
        </div>
      </div>
    </div>
  );
}

function PmcChart({ data }: { data: Dashboard }) {
  const rows = data.pmc.map((p) => ({
    ...p,
    label: fmt.date(p.date, { day: "numeric", month: "short" }),
    ctlPast: p.projected ? null : p.ctl,
    ctlFuture: p.projected || p.date === data.today ? p.ctl : null,
    atlPast: p.projected ? null : p.atl,
    atlFuture: p.projected || p.date === data.today ? p.atl : null,
  }));
  const todayLabel = fmt.date(data.today, { day: "numeric", month: "short" });
  return (
    <ResponsiveContainer width="100%" height={300}>
      <ComposedChart data={rows} margin={{ top: 5, right: 10, left: -10, bottom: 0 }}>
        <CartesianGrid stroke="#eef2f7" vertical={false} />
        <XAxis dataKey="label" tick={{ fontSize: 11 }} interval="preserveStartEnd" minTickGap={36} />
        <YAxis yAxisId="load" tick={{ fontSize: 11 }} />
        <YAxis yAxisId="tsb" orientation="right" tick={{ fontSize: 11 }} />
        <Tooltip formatter={(v) => (typeof v === "number" ? v.toFixed(0) : v)} />
        <Legend />
        <Bar isAnimationActive={false} yAxisId="load" dataKey="tss" name="TSS" fill="#cbd5e1" barSize={3} />
        <Area isAnimationActive={false} yAxisId="tsb" dataKey="tsb" name="Forma (TSB)" stroke="#f59e0b" fill="#fde68a" fillOpacity={0.35} dot={false} />
        <Line isAnimationActive={false} yAxisId="load" dataKey="ctlPast" name="Fitness (CTL)" stroke="#2563eb" strokeWidth={2.5} dot={false} connectNulls={false} />
        <Line isAnimationActive={false} yAxisId="load" dataKey="ctlFuture" name="CTL previsto" stroke="#2563eb" strokeDasharray="5 4" dot={false} legendType="none" />
        <Line isAnimationActive={false} yAxisId="load" dataKey="atlPast" name="Fatiga (ATL)" stroke="#db2777" strokeWidth={1.5} dot={false} />
        <Line isAnimationActive={false} yAxisId="load" dataKey="atlFuture" name="ATL previsto" stroke="#db2777" strokeDasharray="5 4" dot={false} legendType="none" />
        <ReferenceLine yAxisId="load" x={todayLabel} stroke="#94a3b8" label={{ value: "Hoy", fontSize: 11, position: "top" }} />
      </ComposedChart>
    </ResponsiveContainer>
  );
}

function pct(done: number, planned: number) {
  return planned > 0 ? Math.min(100, Math.round((done / planned) * 100)) : done > 0 ? 100 : 0;
}

function WeekCard({ d }: { d: Dashboard }) {
  const w = d.week;
  return (
    <div className="card stack">
      <div className="row">
        <h2 style={{ margin: 0 }}>Esta semana</h2>
        <div className="spacer" />
        {w.compliance.pct != null && <span className="tag">Cumplimiento {w.compliance.pct}%</span>}
      </div>
      <div className="grid grid-4" style={{ gap: 10 }}>
        <div>
          <div className="muted small">Tiempo</div>
          <strong>{fmt.dur(w.totals.completedDurationS)}</strong> <span className="muted small">/ {fmt.dur(w.totals.plannedDurationS)}</span>
          <div className="bar"><div style={{ width: `${pct(w.totals.completedDurationS, w.totals.plannedDurationS)}%` }} /></div>
        </div>
        <div>
          <div className="muted small">TSS</div>
          <strong>{w.totals.completedTss}</strong> <span className="muted small">/ {w.totals.plannedTss}</span>
          <div className="bar"><div style={{ width: `${pct(w.totals.completedTss, w.totals.plannedTss)}%` }} /></div>
        </div>
        <div>
          <div className="muted small">Distancia</div>
          <strong>{fmt.dist(w.totals.completedDistanceM)}</strong>
        </div>
        <div>
          <div className="muted small">Semana anterior</div>
          <strong>{d.previousWeek.totals.completedTss}</strong> <span className="muted small">TSS</span>
        </div>
      </div>
      <table>
        <thead>
          <tr><th>Deporte</th><th>Tiempo</th><th>Distancia</th><th>TSS</th></tr>
        </thead>
        <tbody>
          {w.bySport.map((s) => (
            <tr key={s.sport}>
              <td><span className="row" style={{ gap: 6 }}><SportDot sport={s.sport} />{SPORT_LABELS[s.sport]}</span></td>
              <td>{fmt.dur(s.completedDurationS)} <span className="muted small">/ {fmt.dur(s.plannedDurationS)}</span></td>
              <td>{fmt.dist(s.completedDistanceM)}</td>
              <td>{s.completedTss} <span className="muted small">/ {s.plannedTss}</span></td>
            </tr>
          ))}
          {w.bySport.length === 0 && <tr><td colSpan={4} className="muted">Nada planificado esta semana.</td></tr>}
        </tbody>
      </table>
      <div className="stack" style={{ gap: 6 }}>
        {w.days.map((day) => (
          <div key={day.date} className="row" style={{ alignItems: "flex-start", opacity: day.date < d.today ? 0.85 : 1 }}>
            <div style={{ width: 70 }} className={day.date === d.today ? "" : "muted"}>
              <strong>{fmt.date(day.date, { weekday: "short", day: "numeric" })}</strong>
            </div>
            <div className="row" style={{ flex: 1, gap: 6 }}>
              {day.workouts.map((wk) => (
                <Link key={wk.id} to={`/calendario?w=${wk.id}&d=${day.date}`} className={`wk sport-${wk.sport} ${statusClass(wk)}`} style={{ minWidth: 140 }}>
                  <span className="t">{wk.title}</span>
                  <span className="m">{fmt.dur(wk.activity?.durationS ?? wk.plannedDurationS)} · {fmt.tss(wk.activity?.tss ?? wk.plannedTss)} TSS</span>
                </Link>
              ))}
              {day.activities.map((a) => (
                <Link key={a.id} to={`/actividades/${a.id}`} className={`wk activity completed sport-${a.sport}`} style={{ minWidth: 140 }}>
                  <span className="t">{a.title ?? SPORT_LABELS[a.sport]}</span>
                  <span className="m">{fmt.dur(a.durationS)} · {fmt.tss(a.tss)} TSS</span>
                </Link>
              ))}
              {day.workouts.length + day.activities.length === 0 && <span className="muted small">Descanso</span>}
            </div>
          </div>
        ))}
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
        <div className="row" style={{ background: "#fef2f2", padding: 12, borderRadius: 8 }}>
          <div style={{ fontSize: 30, fontWeight: 800, color: "#b91c1c" }}>{next.daysToGo}</div>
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
