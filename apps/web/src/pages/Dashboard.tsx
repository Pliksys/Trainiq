import { useQuery, useQueryClient } from "@tanstack/react-query";
import { FORM_STATES, READINESS_LABELS, SPORT_LABELS, activityLabel, formatDuration, thresholdFamily } from "@trainiq/core";
import type { Dashboard, DailyMetrics } from "@trainiq/client";
import { Link, useLocation, useNavigate } from "react-router";
import { Line, LineChart, ResponsiveContainer, YAxis } from "recharts";
import { api } from "../api";
import { ErrorText, Loading, SportDot, fmt } from "../components/ui";
import { Icon, sportIcon } from "../components/Icon";
import { SPORT_COLORS, StepStrip } from "../components/CalendarParts";
import { AlertCards } from "../components/Alerts";
import { FuelingModal } from "../components/Fueling";
import { RaceWeather, WeatherStrip, useWeather } from "../components/Weather";
import { useEffect, useState } from "react";
import { runGarminAutoSync } from "../autoSync";
import { ConditionCard, GarminDayCard, GarminWaitingCard } from "../components/GarminHome";
import { NutritionCard } from "../components/Nutrition";
import { WeightCard } from "../components/Weight";

export function DashboardPage() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["dashboard"], queryFn: api.dashboard });
  // Al entrar en Inicio, kcal y pasos al día.
  useEffect(() => runGarminAutoSync(qc), [qc]);
  if (q.isLoading) return <Loading />;
  if (q.error || !q.data) return <ErrorText error={q.error} />;
  const d = q.data;

  return (
    <div className="stack" style={{ gap: 18 }}>
      <div className="row">
        <h1 style={{ margin: 0 }}>Hola, {d.athlete.name}</h1>
        <span className="muted">{fmt.date(d.today, { weekday: "long", day: "numeric", month: "long" })}</span>
      </div>

      <AlertCards />

      {/* Primero lo de hoy (lo que más se consulta) y la forma; luego la semana y el resto. */}
      <div className="home-grid">
        <TodayCard d={d} />
        <FormCard d={d} />
        {d.garmin?.day && <div className="full"><GarminDayCard day={d.garmin.day} /></div>}
        {d.garmin?.yesterday && <div className="full"><GarminWaitingCard y={d.garmin.yesterday} /></div>}
        <div className="full"><WeekSummaryCard d={d} /></div>
        <div className="stack">
          {d.garmin?.condition && <ConditionCard c={d.garmin.condition} />}
          <RecentCard d={d} />
        </div>
        <div className="stack">
          <NutritionCard n={d.nutrition} />
          <RecoveryCard d={d} />
          {d.weight && <WeightCard w={d.weight} today={d.today} />}
          <EventsCard d={d} />
        </div>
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
      <h2 className="row" style={{ margin: 0 }}>Forma<Icon name="right" className="chev" /></h2>
      <div className="kpis">
        <div><b style={{ color: "var(--accent-text)" }}>{Math.round(d.form.ctl)}</b><span>Fitness (CTL)</span></div>
        <div><b style={{ color: "#db2777" }}>{Math.round(d.form.atl)}</b><span>Fatiga (ATL)</span></div>
        <div><b style={{ color: "var(--tsb)" }}>{Math.round(d.form.tsb)}</b><span>Forma (TSB)</span></div>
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
    <Link to="/semana" className="card card-link stack" style={{ gap: 12 }}>
      <div className="row" style={{ gap: 16, flexWrap: "wrap" }}>
        <h2 style={{ margin: 0 }}>Esta semana</h2>
        <span className="muted small">{fmt.date(d.week.from, { day: "numeric", month: "short" })} – {fmt.date(d.week.to, { day: "numeric", month: "short" })}</span>
        <div className="spacer" />
        <span>Tiempo <strong>{fmt.dur(t.completedDurationS)}</strong> <span className="muted">/ {fmt.dur(t.plannedDurationS)}</span></span>
        <span>TSS <strong>{Math.round(t.completedTss)}</strong> <span className="muted">/ {Math.round(t.plannedTss)}</span></span>
        <Icon name="right" className="chev" />
      </div>
      <WeekDays d={d} />
      <div className="row" style={{ gap: 12, flexWrap: "wrap" }}>
        <span className="muted small">
          {weekStatus(c, t.plannedDurationS + t.plannedTss > 0)}
          {/* La semana sigue en curso: ir por debajo del total aún no dice nada; por encima, sí. */}
          {over != null && over >= 10 ? ` · TSS un ${over} % por encima de lo planificado` : ""}
        </span>
        <div className="spacer" />
        {d.week.bySport.map((s) => (
          <span key={s.sport} className="row small" style={{ gap: 5 }}><SportDot sport={s.sport} />{SPORT_LABELS[s.sport]} {fmt.dur(s.completedDurationS)}</span>
        ))}
      </div>
    </Link>
  );
}

/** La semana día a día: TSS planificado (discontinuo) y hecho (con el degradado de marca). */
function WeekDays({ d }: { d: Dashboard }) {
  const days = d.week.days.map((day) => {
    const planned = day.workouts.reduce((s, w) => s + (w.plannedTss ?? 0), 0);
    const done = day.workouts.reduce((s, w) => s + (w.activity?.tss ?? 0), 0) + day.activities.reduce((s, a) => s + (a.tss ?? 0), 0);
    return { date: day.date, planned, done };
  });
  const max = Math.max(1, ...days.map((x) => Math.max(x.planned, x.done)));
  return (
    <div className="week7">
      {days.map((x) => {
        const tss = Math.round(x.done || x.planned);
        return (
          <div key={x.date} className={`w7-day${x.date === d.today ? " today" : ""}`} title={`${fmt.date(x.date)}: ${Math.round(x.done)} TSS hecho · ${Math.round(x.planned)} planificado`}>
            <div className="w7-col">
              {x.planned > 0 && <div className="w7-plan" style={{ height: `${(x.planned / max) * 100}%` }} />}
              {x.done > 0 && <div className="w7-done" style={{ height: `${(x.done / max) * 100}%` }} />}
            </div>
            <span>{fmt.date(x.date, { weekday: "short" })}</span>
            <span className="w7-tss">{tss ? `${tss} TSS` : " "}</span>
          </div>
        );
      })}
    </div>
  );
}

/** El entreno de hoy, con su estructura y los botones para abrirlo. Sin entreno: descanso y el siguiente. */
function TodayCard({ d }: { d: Dashboard }) {
  const navigate = useNavigate();
  const location = useLocation();
  const today = d.week.days.find((x) => x.date === d.today);
  const workouts = today?.workouts ?? [];
  const open = (id: string) => navigate(`/entrenos/${id}`, { state: { background: location } });
  const wx = useWeather();
  const [fuel, setFuel] = useState(false);
  // Entreno largo (> 90') de resistencia aún por hacer: plan de avituallamiento propuesto.
  const fuelFor = workouts.find((w) => !w.activityId && (w.plannedDurationS ?? 0) >= 90 * 60 && !["strength", "mobility", "swim"].includes(w.sport));
  if (!workouts.length) {
    const next = d.week.days.filter((x) => x.date > d.today).flatMap((x) => x.workouts)[0];
    return (
      <div className="card stack" style={{ gap: 8 }}>
        <h2 style={{ margin: 0 }}>Hoy: día de descanso</h2>
        {next ? (
          <button className="ghost today-next" onClick={() => open(next.id)}>
            <Icon name={sportIcon(next.sport)} className="cc-sport" style={{ "--c": SPORT_COLORS[next.sport] }} />
            Siguiente: <strong>{next.title}</strong> <span className="muted">{fmt.date(next.date, { weekday: "long" })}</span>
          </button>
        ) : (
          <span className="muted">Nada más planificado esta semana.</span>
        )}
      </div>
    );
  }
  return (
    <div className="card stack today-card" style={{ gap: 14 }}>
      {workouts.slice(0, 2).map((w) => {
        const a = w.activity;
        const durationS = a?.durationS ?? w.plannedDurationS;
        const tss = a?.tss ?? w.plannedTss;
        const meta = [SPORT_LABELS[w.sport], durationS ? fmt.dur(durationS) : null, tss != null ? `${fmt.tss(tss)} TSS` : null].filter(Boolean).join(" · ");
        const mapride = thresholdFamily(w.sport) === "bike" && !!w.structure?.items.length && !w.activityId;
        return (
          <div key={w.id} className="stack" style={{ gap: 8 }}>
            <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
              <Icon name={sportIcon(w.sport)} size={20} className="cc-sport" style={{ "--c": SPORT_COLORS[w.sport] }} />
              <h2 style={{ margin: 0 }}>Hoy: {w.title}</h2>
              <span className="muted">{meta}</span>
              {a && <span className="row small" style={{ gap: 4, color: "var(--ok)", fontWeight: 600 }}><Icon name="check" /> Hecho</span>}
            </div>
            {w.structure?.items.length ? <StepStrip structure={w.structure} sport={w.sport} className="today-strip" /> : null}
            {w.description && <div className="muted small today-desc">{w.description}</div>}
            <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
              {mapride && (
                <a className="btn primary" href={`/mapride/${w.id}`} target="_blank" rel="noreferrer" title="Abre el entreno en la app MapRide (en el ordenador, con un QR)">
                  <Icon name="play" /> Abrir en MapRide
                </a>
              )}
              <button className={mapride ? undefined : "primary"} onClick={() => open(w.id)}>Ver entreno</button>
            </div>
          </div>
        );
      })}
      {workouts.length > 2 && <Link to="/calendario" className="small">{workouts.length - 2} más en el calendario</Link>}
      {wx.data?.day && <WeatherStrip wx={wx.data.day} />}
      {fuelFor && <button className="ghost small" style={{ alignSelf: "flex-start" }} onClick={() => setFuel(true)}><Icon name="bottle" /> Avituallamiento para {fuelFor.title}</button>}
      {fuel && fuelFor && <FuelingModal workoutId={fuelFor.id} title={fuelFor.title} onClose={() => setFuel(false)} />}
    </div>
  );
}

/** Recuperación de Garmin: la última noche con datos. */
export function RecoveryCard({ d }: { d: Dashboard }) {
  const m: DailyMetrics | null | undefined = [...d.week.days].reverse().find((x) => x.date <= d.today && x.metrics)?.metrics;
  if (!m) return null;
  const g = d.garmin?.recovery?.date === m.date ? d.garmin.recovery : null;
  return (
    <div className="card stack" style={{ gap: 10 }}>
      <h2 style={{ margin: 0 }}>Recuperación <span className="muted small" style={{ fontWeight: 400 }}>· {fmt.date(m.date)}</span></h2>
      {g?.score != null && (
        <div className="gh-line">
          <span>
            <strong style={{ fontSize: 20, color: g.score < 25 ? "var(--danger)" : g.score < 50 ? "var(--warn)" : "var(--ok)" }}>{g.score}</strong>{" "}
            Disposición para entrenar{g.level && READINESS_LABELS[g.level] ? <>: <strong>{READINESS_LABELS[g.level]!.toLowerCase()}</strong></> : null}
          </span>
          {g.recoveryTimeMin != null && g.recoveryTimeMin >= 60 && <span className="muted">Recuperación {Math.round(g.recoveryTimeMin / 60)} h</span>}
        </div>
      )}
      <div className="kpis">
        <div><b style={{ fontSize: 20 }}>{m.sleepSeconds ? formatDuration(m.sleepSeconds).replace(/:\d\d$/, "") : "—"}</b><span>Sueño{m.sleepScore ? ` · ${m.sleepScore}` : ""}</span></div>
        <div><b style={{ fontSize: 20 }}>{m.hrvLastNight ?? "—"}{m.hrvLastNight ? " ms" : ""}</b><span>VFC{m.hrvWeeklyAvg ? ` · media ${m.hrvWeeklyAvg}` : ""}</span></div>
        <div><b style={{ fontSize: 20 }}>{m.restingHr ?? "—"}</b><span>FC reposo</span></div>
        <div><b style={{ fontSize: 20 }}>{g?.bodyBatteryNow ?? m.bodyBatteryHigh ?? "—"}</b><span>Body Battery{g?.bodyBatteryNow != null ? " ahora" : ""}</span></div>
      </div>
    </div>
  );
}

function EventsCard({ d }: { d: Dashboard }) {
  const next = d.nextKeyEvent;
  const wx = useWeather();
  const [fuel, setFuel] = useState(false);
  const nextWx = next ? wx.data?.events.find((x) => x.eventId === next.id) : undefined;
  return (
    <div className="card stack">
      <h2 style={{ margin: 0 }}>Próximos eventos</h2>
      {next && (
        <div className="ev-next">
          <div className="cd"><strong>{next.daysToGo}</strong><span className="muted small">días</span></div>
          <div>
            <div><strong>{next.name}</strong> {next.priority && <span className={`tag prio-${next.priority}`}>{next.priority}</span>}</div>
            <div className="muted small">
              {fmt.date(next.date, { weekday: "short", day: "numeric", month: "short", year: "numeric" })}
              {next.projectedForm && ` · TSB previsto ${next.projectedForm.tsb.toFixed(0)} con lo planificado`}
            </div>
          </div>
        </div>
      )}
      {next && nextWx && <RaceWeather day={nextWx.day} tips={nextWx.tips} />}
      {next && next.type === "race" && (
        <button className="ghost small" style={{ alignSelf: "flex-start" }} onClick={() => setFuel(true)}><Icon name="bottle" /> Plan de avituallamiento</button>
      )}
      {fuel && next && <FuelingModal eventId={next.id} title={next.name} onClose={() => setFuel(false)} />}
      {d.upcomingEvents.filter((e) => e.id !== next?.id).map((e) => (
        <div key={e.id} className="row">
          <span className={`tag prio-${e.priority}`}>{e.priority ?? "–"}</span>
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
              <td><Link to={`/actividades/${a.id}`}>{a.title ?? activityLabel(a)}</Link></td>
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
