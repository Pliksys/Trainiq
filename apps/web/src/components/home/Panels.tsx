import type { CalendarDay, DailyMetrics, Dashboard, HomeDetail } from "@trainiq/client";
import { FORM_STATES, HRV_STATUS_LABELS, READINESS_LABELS, SLEEP_PHASE_LABELS, SPORT_LABELS, activityLabel, mainSportOf, sportGroup, type Consistency, type GarminHome, type Sport, type SportGroup } from "@trainiq/core";
import { useState, type CSSProperties, type ReactNode } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { FuelingModal } from "../Fueling";
import { Icon, sportIcon, type IconName } from "../Icon";
import { RaceWeather, useWeather } from "../Weather";
import { fmt } from "../ui";
import { Key } from "./Hero";

const n0 = (v: number) => Math.round(v).toLocaleString("es-ES", { useGrouping: "always" });
const n1 = (v: number) => v.toLocaleString("es-ES", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const signed = (v: number) => `${v < 0 ? "−" : ""}${Math.abs(Math.round(v))}`;
/** «5:40»: horas y minutos. */
const hm = (s: number) => `${Math.floor(Math.round(s / 60) / 60)}:${String(Math.round(s / 60) % 60).padStart(2, "0")}`;
const hours = (s: number) => {
  const m = Math.round(s / 60);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}`;
};

export const GROUP_COLORS: Record<SportGroup, string> = { run: "var(--run)", bike: "var(--bike)", swim: "var(--swim)", strength: "var(--strength)", other: "var(--other)" };
const colorOf = (s: Sport) => GROUP_COLORS[sportGroup(s)];

function Head({ title, note, to, state }: { title: string; note?: ReactNode; to?: string; state?: unknown }) {
  return (
    <div className="hp-head">
      <h2>{to ? <Link to={to} state={state}>{title}<Icon name="right" className="chev" /></Link> : title}</h2>
      {note != null && <span>{note}</span>}
    </div>
  );
}

/** Las métricas de la última noche con datos (de la semana en curso). */
export const lastMetrics = (d: Dashboard): DailyMetrics | null => [...d.week.days].reverse().find((x) => x.date <= d.today && x.metrics)?.metrics ?? null;

// ── Tira de cifras ──────────────────────────────────────────────────────────────

export function MetricStrip({ d }: { d: Dashboard }) {
  const m = lastMetrics(d);
  const load = d.garmin?.condition?.load?.acute;
  const ramp = Math.round(d.form.rampRate);
  const status = m?.hrvStatus ? HRV_STATUS_LABELS[m.hrvStatus] : null;
  const items: { label: string; value: string; unit?: string; hint?: string | null; color?: string; to: string }[] = [
    ...(m?.hrvLastNight ? [{ label: "VFC", value: String(m.hrvLastNight), unit: "ms", hint: [m.hrvWeeklyAvg && `media ${m.hrvWeeklyAvg}`, status].filter(Boolean).join(" · "), color: m.hrvStatus === "BALANCED" ? "var(--done-text)" : m.hrvStatus ? "var(--warn-text)" : undefined, to: `/metricas/${m.date}` }] : []),
    ...(m?.restingHr ? [{ label: "FC en reposo", value: String(m.restingHr), unit: "ppm", hint: m.date === d.today ? "anoche" : fmt.date(m.date), to: `/metricas/${m.date}` }] : []),
    { label: "Fitness (CTL)", value: String(Math.round(d.form.ctl)), hint: ramp ? `${ramp > 0 ? "+" : "−"}${Math.abs(ramp)} en una semana` : "igual que hace una semana", color: "var(--accent-text)", to: "/forma" },
    { label: "Fatiga (ATL)", value: String(Math.round(d.form.atl)), hint: load ? `carga 7 d: ${n0(load)}` : null, color: "var(--atl)", to: "/forma" },
    { label: "Forma (TSB)", value: signed(d.form.tsb), hint: FORM_STATES[d.form.status].label.toLowerCase(), color: "var(--tsb)", to: "/forma" },
    ...(d.weight ? [{ label: "Peso", value: n1(d.weight.latest.weightKg), unit: "kg", hint: `media ${n1(d.weight.latest.avg7.weightKg)}`, to: "/peso" }] : []),
  ];
  return (
    <div className="hp-strip card">
      {items.map((i) => (
        <Link key={i.label} to={i.to}>
          <span>{i.label}</span>
          <b style={{ color: i.color }}>{i.value}{i.unit && <small> {i.unit}</small>}</b>
          <span>{i.hint}</span>
        </Link>
      ))}
    </div>
  );
}

// ── Recuperación ────────────────────────────────────────────────────────────────

const RINGS = [
  { r: 57, color: "var(--accent)" },
  { r: 44, color: "var(--m-rem)" },
  { r: 31, color: "var(--ok)" },
];
const PHASE_COLORS = ["var(--m-deep)", "var(--m-light)", "var(--m-rem)", "var(--m-awake)"];
/** Filas del hipnograma, de arriba abajo: despierto, REM, ligero y profundo. */
const PHASE_ROW = [3, 2, 1, 0];

export function RecoveryPanel({ d, home }: { d: Dashboard; home?: HomeDetail }) {
  const location = useLocation();
  const m = lastMetrics(d);
  if (!m) return null;
  const g = d.garmin?.recovery?.date === m.date ? d.garmin.recovery : null;
  const values = [
    { label: "Disposición", value: g?.score ?? null },
    { label: "Sueño", value: m.sleepScore },
    { label: "Body Battery", value: g?.bodyBatteryNow ?? m.bodyBatteryHigh },
  ];
  const main = values.find((v) => v.value != null);
  const level = g?.level ? READINESS_LABELS[g.level] : null;
  const note = g?.recoveryTimeMin != null && g.recoveryTimeMin >= 60 ? `${Math.round(g.recoveryTimeMin / 60)} h para recuperarte` : m.date === d.today ? null : fmt.date(m.date);
  const night = home?.night?.date === m.date ? home.night : null;
  const battery = home?.bodyBattery?.date === m.date ? home.bodyBattery : null;
  return (
    <div className="card hp">
      <Head title="Recuperación" note={note} to={`/metricas/${m.date}`} state={{ background: location }} />
      <div className="hp-rings">
        <svg viewBox="0 0 128 128" width="132" height="132" aria-hidden>
          {RINGS.map(({ r, color }, i) => {
            const len = 2 * Math.PI * r;
            const v = values[i]!.value;
            return (
              <g key={r} fill="none" strokeWidth="9" transform="rotate(-90 64 64)">
                <circle cx="64" cy="64" r={r} stroke="var(--track)" />
                {!!v && <circle cx="64" cy="64" r={r} stroke={color} strokeLinecap="round" strokeDasharray={`${(len * Math.min(100, v)) / 100} ${len}`} />}
              </g>
            );
          })}
          {main && <text x="64" y="72" textAnchor="middle" fontSize="24" fontWeight="700" fill="var(--text)">{main.value}</text>}
        </svg>
        <dl>
          {values.map((v, i) => <div key={v.label}><dt><i style={{ background: RINGS[i]!.color }} />{v.label}{i === 0 && level && <small>{level.toLowerCase()}</small>}</dt><dd>{v.value ?? "—"}</dd></div>)}
        </dl>
      </div>
      {night ? <Hypnogram m={m} levels={night.levels} /> : m.sleepSeconds ? <div className="hp-line"><span>Sueño</span><b>{hours(m.sleepSeconds)}</b></div> : null}
      {battery && <Battery b={battery} />}
    </div>
  );
}

function Hypnogram({ m, levels }: { m: DailyMetrics; levels: NonNullable<HomeDetail["night"]>["levels"] }) {
  const total = Math.max(1, levels.at(-1)![1]);
  const W = 300;
  const x = (v: number) => (v / total) * W;
  const y = (phase: number) => PHASE_ROW.indexOf(phase) * 25 + 2;
  const by = [m.deepSleepSeconds, m.lightSleepSeconds, m.remSleepSeconds, m.awakeSleepSeconds];
  return (
    <div className="hp-sub">
      <div className="hp-head"><h3>Sueño</h3>{m.sleepSeconds && <span>{hours(m.sleepSeconds)}</span>}</div>
      <svg viewBox={`0 0 ${W} 100`} width="100%" role="img" aria-label="Fases del sueño de la noche">
        {levels.slice(1).map(([from, , phase], i) => {
          const a = y(levels[i]![2]);
          const b = y(phase);
          return <line key={from} x1={x(from)} x2={x(from)} y1={Math.min(a, b) + 10} y2={Math.max(a, b) + 10} stroke="var(--border-strong)" />;
        })}
        {levels.map(([from, to, phase]) => <rect key={from} x={x(from)} y={y(phase)} width={Math.max(2, x(to) - x(from))} height="20" rx="3.5" fill={PHASE_COLORS[phase]} />)}
      </svg>
      <div className="hero-ends"><span>{m.sleepStart}</span><span>{m.sleepEnd}</span></div>
      <div className="gh-keys">{by.map((s, i) => (s != null ? <Key key={i} color={PHASE_COLORS[i]!}>{SLEEP_PHASE_LABELS[i as 0 | 1 | 2 | 3]} {hm(s)}</Key> : null))}</div>
    </div>
  );
}

function Battery({ b }: { b: NonNullable<HomeDetail["bodyBattery"]> }) {
  const W = 300;
  const H = 76;
  const pts = b.values.flatMap((v, i) => (v == null ? [] : [[((i * b.stepMin) / 1440) * W, H - (v / 100) * H] as const]));
  if (pts.length < 2) return null;
  const line = pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  return (
    <div className="hp-sub">
      <div className="hp-head"><h3>Body Battery</h3>{b.wake != null && <span>al despertar {b.wake}</span>}</div>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="Body Battery a lo largo del día">
        <line x1="0" x2={W} y1={H - 0.5} y2={H - 0.5} stroke="var(--border-strong)" />
        <polygon points={`${pts[0]![0]},${H} ${line} ${pts.at(-1)![0]},${H}`} fill="var(--ok)" opacity="0.18" />
        <polyline points={line} fill="none" stroke="var(--ok)" strokeWidth="2.2" />
      </svg>
      <div className="hero-ends"><span>0 h</span><span>12 h</span><span>24 h</span></div>
    </div>
  );
}

// ── Semana ──────────────────────────────────────────────────────────────────────

/** Sesiones hechas de las que ya tocaban; si aún no toca ninguna, lo dice sin negar que hay plan. */
function weekStatus(d: Dashboard) {
  const c = d.week.compliance;
  const t = d.week.totals;
  const planned = d.week.days.reduce((s, x) => s + x.workouts.length, 0);
  const done = d.week.days.reduce((s, x) => s + x.workouts.filter((w) => w.activity).length, 0);
  // La semana sigue en curso: ir por debajo del total aún no dice nada; por encima, sí.
  const over = t.plannedTss > 0 ? Math.round(((t.completedTss - t.plannedTss) / t.plannedTss) * 100) : 0;
  const text = !planned ? "Nada planificado aún" : c.planned || done ? `${done} de ${planned} sesiones hechas` : "Lo planificado es para los próximos días";
  return `${text}${c.missed ? ` · ${c.missed} sin hacer` : ""}${over >= 10 ? ` · TSS un ${over} % por encima de lo planificado` : ""}`;
}

export function WeekPanel({ d }: { d: Dashboard }) {
  const t = d.week.totals;
  const pct = t.plannedTss > 0 ? Math.min(100, (t.completedTss / t.plannedTss) * 100) : t.completedTss > 0 ? 100 : 0;
  return (
    <div className="card hp">
      <Head title="Semana" to="/semana" note={`${fmt.date(d.week.from, { day: "numeric", month: "short" })} – ${fmt.date(d.week.to, { day: "numeric", month: "short" })}`} />
      <div className="hp-week-sum">
        <div><b>{hm(t.completedDurationS)}</b> <span>de {hm(t.plannedDurationS)} h</span></div>
        <div><b>{Math.round(t.completedTss)}</b> <span>de {Math.round(t.plannedTss)} TSS</span></div>
        <div className="hp-week-bar"><div className="gh-bar" style={{ margin: 0 }}><i className="gh-done" style={{ width: `${pct}%` }} /></div><span>{weekStatus(d)}</span></div>
        <div className="gh-keys">{d.week.bySport.filter((s) => s.completedDurationS > 0).map((s) => <Key key={s.sport} color={colorOf(s.sport)}>{SPORT_LABELS[s.sport]} {hm(s.completedDurationS)}</Key>)}</div>
      </div>
      <div className="hp-week">{d.week.days.map((day) => <WeekDay key={day.date} day={day} today={d.today} />)}</div>
    </div>
  );
}

function WeekDay({ day, today }: { day: CalendarDay; today: string }) {
  const navigate = useNavigate();
  const location = useLocation();
  const items = [
    ...day.workouts.map((w) => ({ id: w.id, to: `/entrenos/${w.id}`, sport: w.sport, title: w.title, seconds: w.activity?.durationS ?? w.plannedDurationS, state: w.activity ? "done" : w.status === "missed" ? "missed" : "plan" })),
    ...day.activities.map((a) => ({ id: a.id, to: `/actividades/${a.id}`, sport: a.sport, title: a.title ?? activityLabel(a), seconds: a.durationS as number | null, state: "done" })),
  ];
  const tss = day.workouts.reduce((s, w) => s + (w.activity ? (w.activity.tss ?? 0) : w.status === "missed" ? 0 : (w.plannedTss ?? 0)), 0) + day.activities.reduce((s, a) => s + (a.tss ?? 0), 0);
  return (
    <div className={day.date === today ? "today" : undefined}>
      <div className="hp-day"><b>{day.date === today ? "hoy" : fmt.date(day.date, { weekday: "long", day: "numeric" }).replace(",", "")}</b>{tss > 0 && <span>{Math.round(tss)} TSS</span>}</div>
      {day.events.map((e) => <div key={e.id} className="hp-ses event"><Icon name="flag" size={16} /><p>{e.name}</p></div>)}
      {items.map((i) => (
        <button type="button" key={i.id} className={`hp-ses ${i.state}`} style={{ "--c": colorOf(i.sport) } as CSSProperties} onClick={() => navigate(i.to, { state: { background: location } })}>
          <Icon name={sportIcon(i.sport === "mobility" ? "strength" : i.sport === "mtb" ? "bike" : i.sport)} size={16} />
          <p>{i.title}<span>{i.seconds ? hm(i.seconds) : ""}{i.state === "missed" ? " · no hecho" : ""}</span></p>
        </button>
      ))}
      {!items.length && !day.events.length && <span className="hp-rest">Descanso</span>}
    </div>
  );
}

// ── Tu día ──────────────────────────────────────────────────────────────────────

function Label({ icon, color, children }: { icon: IconName; color?: string; children: ReactNode }) {
  return <div className="gh-head" style={{ margin: 0 }}><Icon name={icon} size={18} style={{ color: color ?? "var(--accent-text)" }} />{children}</div>;
}

export function DayPanel({ d }: { d: Dashboard }) {
  const location = useLocation();
  const day = d.garmin?.day;
  const y = d.garmin?.yesterday;
  const time = day && (day.dataUntil ?? new Date(day.updatedAt).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" }));
  return (
    <div className="card hp">
      <Head
        title="Tu día"
        to={day || y ? `/metricas/${(day ?? y)!.date}` : undefined}
        state={{ background: location }}
        note={day ? `Garmin, hasta las ${time}` : y ? "Garmin, aún sin datos de hoy" : null}
      />
      {day?.behind && <p className="gh-warn small" style={{ margin: 0 }}>El reloj lleva rato sin enviar datos. Abre Garmin Connect para sincronizarlo.</p>}
      {y && <p className="muted" style={{ margin: 0 }}>Sincroniza el reloj con Garmin Connect para ver tus calorías y pasos de hoy.</p>}
      <div className="hp-day-cols">
        {day?.kcal && <Calories k={day.kcal} />}
        {y && (
          <div>
            <Label icon="clock">Ayer</Label>
            <div className="gh-nums">
              {y.totalKcal != null && <div><b>{n0(y.totalKcal)}</b><span>kcal</span></div>}
              {y.steps != null && <div><b>{n0(y.steps)}</b><span>pasos</span></div>}
            </div>
          </div>
        )}
        <Food n={d.nutrition} />
        {day?.steps && <Steps s={day.steps} today={day.date} />}
        {day && <Intensity day={day} />}
      </div>
    </div>
  );
}

type Day = NonNullable<GarminHome["day"]>;

function Calories({ k }: { k: NonNullable<Day["kcal"]> }) {
  const max = Math.max(1, k.forecast ?? k.total);
  const pct = (v: number) => `${Math.min(100, (v / max) * 100)}%`;
  const left = (k.restLeft ?? 0) + (k.movingLeft ?? 0);
  return (
    <div>
      <Label icon="flame" color="var(--run)">Calorías</Label>
      <div className="gh-nums">
        <div><b>{n0(k.total)}</b><span>gastadas</span></div>
        {k.forecast != null && <div><b style={{ color: "var(--accent-text)" }}>{n0(k.forecast)}</b><span>previstas al acabar el día</span></div>}
      </div>
      <div className="gh-bar" style={{ margin: 0 }}>
        <i className="gh-rest" style={{ width: pct(k.resting) }} />
        <i className="gh-active" style={{ width: pct(k.active) }} />
        {!!k.workoutsLeft && <i className="gh-plan" style={{ width: pct(k.workoutsLeft) }} />}
      </div>
      <div className="gh-keys">
        <span><i className="gh-rest" />Reposo {n0(k.resting)}</span>
        <span><i className="gh-active" />Activas {n0(k.active)}</span>
        {!!k.workoutsLeft && <span><i className="gh-plan" />Entrenos por hacer ~{n0(k.workoutsLeft)}</span>}
        {left > 0 && <span title="Reposo y movimiento que faltan"><i className="gh-left" />Faltan ~{n0(left)}</span>}
      </div>
    </div>
  );
}

const MACROS = [
  { key: "protein", label: "Proteína" },
  { key: "carbs", label: "Hidratos" },
  { key: "fat", label: "Grasa" },
] as const;

function Food({ n }: { n: Dashboard["nutrition"] }) {
  return (
    <Link to="/nutricion" className="hp-food">
      <Label icon="food">Comida</Label>
      <div className="gh-nums">
        <div><b>{n0(n.eaten.kcal)}</b><span>de {n0(n.goal.kcal)} kcal</span></div>
        <div><b style={{ color: n.left.kcal >= 0 ? "var(--accent-text)" : "var(--warn-text)" }}>{n0(Math.abs(n.left.kcal))}</b><span>{n.left.kcal >= 0 ? "te quedan" : "por encima"}</span></div>
      </div>
      <div className="hp-macros">
        {MACROS.map((m) => (
          <div key={m.key}>
            <span>{m.label}</span>
            <div className="nu-bar"><i className={`nu-${m.key}`} style={{ width: `${Math.min(100, (n.eaten[m.key] / Math.max(1, n.goal[m.key])) * 100)}%` }} /></div>
            <span>{n0(n.eaten[m.key])} / {n0(n.goal[m.key])} g</span>
          </div>
        ))}
      </div>
    </Link>
  );
}

function Steps({ s, today }: { s: NonNullable<Day["steps"]>; today: string }) {
  const max = Math.max(1, ...s.days.map((x) => x.steps ?? 0));
  return (
    <div>
      <Label icon="steps">Pasos</Label>
      <div className="gh-nums"><div><b>{n0(s.today)}</b><span>{[s.goal && `de ${n0(s.goal)}`, s.avg7 != null && `media ${n0(s.avg7)}`].filter(Boolean).join(" · ")}</span></div></div>
      <div className="gh-steps" style={{ margin: 0 }}>
        {s.days.map((x) => (
          <div key={x.date} className={x.date === today ? "today" : undefined} title={`${fmt.date(x.date)}: ${x.steps != null ? `${n0(x.steps)} pasos` : "sin datos"}`}>
            <u style={{ height: 46 }}><i style={{ height: `${((x.steps ?? 0) / max) * 100}%` }} /></u>
            <span>{fmt.date(x.date, { weekday: "narrow" })}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function Intensity({ day }: { day: Day }) {
  const i = day.intensity;
  return (
    <div>
      <Label icon="clock">Intensidad</Label>
      <div className="gh-nums"><div><b>{n0(i.week)}</b><span>{i.goal ? `de ${i.goal} min` : "min esta semana"} · hoy {i.today}</span></div></div>
      {!!i.goal && <div className="gh-bar" style={{ margin: 0 }}><i className="gh-done" style={{ width: `${Math.min(100, (i.week / i.goal) * 100)}%` }} /></div>}
      <div className="gh-keys">
        {day.floors != null && <span>{day.floors} pisos</span>}
        {day.stressAvg != null && <span>Estrés medio {day.stressAvg}</span>}
      </div>
    </div>
  );
}

// ── Forma, eventos, actividades y constancia ────────────────────────────────────

export function FormPanel({ d }: { d: Dashboard }) {
  const at = d.pmc.findIndex((p) => p.date === d.today);
  const rows = d.pmc.slice(Math.max(0, at - 60), at + 1);
  const W = 420;
  const H = 150;
  const top = Math.max(20, ...rows.map((r) => Math.max(r.ctl, r.atl))) * 1.05;
  const low = Math.min(-10, ...rows.map((r) => r.tsb)) * 1.05;
  const x = (i: number) => (i / Math.max(1, rows.length - 1)) * W;
  const y = (v: number) => H - ((v - low) / (top - low)) * H;
  const line = (k: "ctl" | "atl" | "tsb") => rows.map((r, i) => `${x(i).toFixed(1)},${y(r[k]).toFixed(1)}`).join(" ");
  const st = FORM_STATES[d.form.status];
  return (
    <div className="card hp">
      <Head title="Forma física" to="/forma" />
      <svg className="hp-form" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={`Fitness, fatiga y forma de los últimos ${rows.length - 1} días`}>
        <line x1="0" x2={W} y1={y(0)} y2={y(0)} stroke="var(--border-strong)" strokeDasharray="3 4" />
        <polygon points={`0,${y(0)} ${line("tsb")} ${W},${y(0)}`} fill="var(--tsb)" opacity="0.28" />
        <polyline points={line("atl")} fill="none" stroke="var(--atl)" strokeWidth="1.6" />
        <polyline points={line("ctl")} fill="none" stroke="var(--accent)" strokeWidth="2.4" />
      </svg>
      <div className="hero-ends"><span>{fmt.date(rows[0]!.date, { day: "numeric", month: "short" })}</span><span>hoy</span></div>
      <div className="gh-keys">
        <Key color="var(--accent)">Fitness {Math.round(d.form.ctl)}</Key>
        <Key color="var(--atl)">Fatiga {Math.round(d.form.atl)}</Key>
        <Key color="var(--tsb)">Forma {signed(d.form.tsb)}, {st.label.toLowerCase()}</Key>
      </div>
      <p className="muted small" style={{ margin: 0 }}>{st.hint}.</p>
    </div>
  );
}

export function EventsPanel({ d }: { d: Dashboard }) {
  const wx = useWeather();
  const [fuel, setFuel] = useState(false);
  const next = d.nextKeyEvent;
  const nextWx = next ? wx.data?.events.find((x) => x.eventId === next.id) : undefined;
  return (
    <div className="card hp">
      <Head title="Próximos eventos" to="/calendario" />
      {!d.upcomingEvents.length && <span className="muted">Sin eventos. Añádelos desde el calendario.</span>}
      <div className="hp-events">
        {d.upcomingEvents.slice(0, 4).map((e) => (
          <div key={e.id}>
            <b>{e.daysToGo}<small>{e.daysToGo === 1 ? "día" : "días"}</small></b>
            <p>
              {e.name} {e.priority && <span className={`tag prio-${e.priority}`}>{e.priority}</span>}
              <span>{[fmt.date(e.date), e.distanceM ? fmt.dist(e.distanceM).replace(".", ",") : null, e.goal].filter(Boolean).join(" · ")}</span>
              {e.id === next?.id && next.projectedForm && <span>Forma prevista {signed(next.projectedForm.tsb)} con lo planificado</span>}
            </p>
          </div>
        ))}
      </div>
      {nextWx && <RaceWeather day={nextWx.day} tips={nextWx.tips} />}
      {next?.type === "race" && <button type="button" className="ghost small" style={{ alignSelf: "flex-start" }} onClick={() => setFuel(true)}><Icon name="bottle" /> Avituallamiento para {next.name}</button>}
      {fuel && next && <FuelingModal eventId={next.id} title={next.name} onClose={() => setFuel(false)} />}
    </div>
  );
}

export function RecentPanel({ d }: { d: Dashboard }) {
  const yesterday = new Date(`${d.today}T12:00:00Z`);
  yesterday.setUTCDate(yesterday.getUTCDate() - 1);
  const when = (iso: string) => {
    const date = new Intl.DateTimeFormat("en-CA").format(new Date(iso));
    return date === d.today ? "hoy" : date === yesterday.toISOString().slice(0, 10) ? "ayer" : fmt.date(date);
  };
  return (
    <div className="card hp">
      <Head title="Últimas actividades" to="/actividades" />
      {!d.recentActivities.length && <span className="muted">Aún no hay actividades. <Link to="/actividades">Sube un .fit</Link>.</span>}
      <div className="hp-acts">
        {d.recentActivities.slice(0, 6).map((a) => (
          <Link key={a.id} to={`/actividades/${a.id}`}>
            <Icon name={sportIcon(sportGroup(a.sport))} size={18} style={{ color: colorOf(a.sport) }} />
            <p>{a.title ?? activityLabel(a)}<span>{when(a.startTime)}</span></p>
            <span>{fmt.dur(a.durationS)}</span>
            <span>{a.distanceM ? fmt.dist(a.distanceM).replace(".", ",") : ""}</span>
            <b>{fmt.tss(a.tss)}<small> TSS</small></b>
          </Link>
        ))}
      </div>
    </div>
  );
}

const DAYS = ["L", "M", "X", "J", "V", "S", "D"];

/** Un cuadro por día de las últimas 13 semanas: el color, del deporte al que más tiempo se dedicó. */
export function ConsistencyPanel({ c, today }: { c: Consistency; today: string }) {
  const weeks = c.days.length / 7;
  return (
    <div className="card hp">
      <Head title="Constancia" note={`${c.sessions} sesiones en ${weeks} semanas`} />
      <div className="hp-heat" style={{ "--n": weeks } as CSSProperties}>
        {DAYS.map((name, r) => [
          <span key={name}>{name}</span>,
          ...Array.from({ length: weeks }, (_, w) => {
            const day = c.days[w * 7 + r]!;
            const m = mainSportOf(day.seconds);
            const future = day.date > today;
            return (
              <i
                key={day.date}
                className={future ? "future" : day.date === today ? "today" : undefined}
                title={future ? undefined : `${fmt.date(day.date)}: ${m ? hours(m.total) : "descanso"}`}
                style={m ? { background: `color-mix(in srgb, ${GROUP_COLORS[m.sport]} ${Math.min(100, 45 + (m.total / 3600) * 28)}%, var(--panel-2))` } : undefined}
              />
            );
          }),
        ])}
      </div>
      <div className="gh-keys">
        <Key color="var(--run)">Carrera</Key><Key color="var(--bike)">Ciclismo</Key><Key color="var(--swim)">Natación</Key><Key color="var(--strength)">Fuerza</Key>
      </div>
    </div>
  );
}
