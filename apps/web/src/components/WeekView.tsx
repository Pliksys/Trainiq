import { weekGoal, type ActivitySummary, type CalendarDay, type CalendarNote, type CalendarWorkout, type DailyMetrics, type Season, type TrainingEvent, type WeekTotals } from "@trainiq/client";
import { SPORT_LABELS, activityLabel, addDays, dayLoad, diffDays, ridge, ridgeArea, ridgeLine, type RidgeDay, type Sport } from "@trainiq/core";
import { useEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent } from "react";
import { Link } from "react-router";
import { ActivityCard, SPORT_COLORS, WorkoutCard } from "./CalendarParts";
import { EventCard } from "./EventCard";
import { TEMPLATE_DRAG } from "./Library";
import { NoteCard } from "./NoteCard";
import { fmt } from "./ui";

/** Lo que se puede hacer desde el calendario; lo comparten la semana abierta y las demás. */
export interface CalendarActions {
  cutId: string | null;
  canPaste: boolean;
  onWeek: (week: string) => void;
  onMove: (workoutId: string, date: string) => void;
  onTemplate: (templateId: string, date: string) => void;
  onAdd: (date: string) => void;
  onPaste: (date: string) => void;
  onDayMenu: (date: string, x: number, y: number) => void;
  onOpenWorkout: (w: CalendarWorkout) => void;
  onWorkoutMenu: (w: CalendarWorkout, x: number, y: number) => void;
  onOpenActivity: (id: string) => void;
  onActivityMenu: (a: ActivitySummary, x: number, y: number, dayWorkouts: CalendarWorkout[]) => void;
  onOpenEvent: (e: TrainingEvent) => void;
  onOpenNote: (n: CalendarNote) => void;
  onOpenMetrics: (date: string) => void;
}

const WEEKDAYS = ["L", "M", "X", "J", "V", "S", "D"];
const color = (s: Sport | null) => (s && SPORT_COLORS[s]) || "var(--other)";
/** «1:35». Los minutos se truncan, como en el resto de pantallas: así todas dan la misma cifra. */
export const hm = (s: number) => {
  const min = Math.floor(s / 60);
  return `${Math.floor(min / 60)}:${String(min % 60).padStart(2, "0")}`;
};
const signed = (n: number) => String(n).replace("-", "−");
const short = (d: string) => fmt.date(d, { day: "numeric", month: "short" });

/** «28 dic – 3 ene», «4 – 10 ene». */
export function weekRange(week: string, month: "short" | "long" = "short"): string {
  const end = addDays(week, 6);
  const from = week.slice(0, 7) === end.slice(0, 7) ? String(Number(week.slice(8))) : fmt.date(week, { day: "numeric", month });
  return `${from} – ${fmt.date(end, { day: "numeric", month })}`;
}

/** Recibe un entreno o una plantilla que se arrastra a un día. */
function useDrop(date: string, act: CalendarActions) {
  const [over, setOver] = useState(false);
  return {
    over,
    props: {
      onDragOver: (e: DragEvent) => {
        e.preventDefault();
        setOver(true);
      },
      onDragLeave: () => setOver(false),
      onDrop: (e: DragEvent) => {
        e.preventDefault();
        setOver(false);
        const id = e.dataTransfer.getData("text/workout");
        if (id) act.onMove(id, date);
        const tpl = e.dataTransfer.getData(TEMPLATE_DRAG);
        if (tpl) act.onTemplate(tpl, date);
      },
    },
  };
}

/** Franja de la temporada: la carga de cada semana, las carreras y la semana abierta. */
export function SeasonStrip({ season, week, onWeek }: { season: Season; week: string; onWeek: (week: string) => void }) {
  const { weeks } = season;
  const W = 1500;
  const H = 66;
  const step = W / weeks.length;
  const drawn = useMemo(() => {
    const max = Math.max(1, ...weeks.map((w) => w.completedTss + w.pendingTss));
    const scale = 54 / max;
    return {
      done: ridge(weeks.map((w) => w.completedTss * scale), W, H, 1.25, 420),
      next: ridge(weeks.map((w) => (w.pendingTss ? (w.completedTss + w.pendingTss) * scale : 0)), W, H, 1.25, 420),
    };
  }, [weeks]);
  const months = weeks.flatMap((w, i) => {
    const name = fmt.date(addDays(w.week, 3), { month: "long" });
    return i === 0 || fmt.date(addDays(weeks[i - 1]!.week, 3), { month: "long" }) !== name ? [{ i, name }] : [];
  });
  // Ancho real de la franja: con la Biblioteca abierta o en el móvil caben menos nombres.
  const box = useRef<HTMLElement>(null);
  const [px, setPx] = useState(1200);
  useEffect(() => {
    const o = new ResizeObserver(([e]) => setPx(e!.contentRect.width));
    o.observe(box.current!);
    return () => o.disconnect();
  }, []);
  const pct = (chars: number) => ((chars * 7 + 8) / px) * 100;
  const at = (date: string) => ((diffDays(date, season.from) + 0.5) / (weeks.length * 7)) * 100;
  // Los nombres de las carreras, en dos alturas; el que no cabe se queda solo con su línea.
  const ends = [0, 0];
  const events = season.events.map((e) => {
    const x = at(e.date);
    const width = pct(`${e.name} · ${short(e.date)}`.length);
    const lane = ends.findIndex((end) => x - width >= end);
    if (lane >= 0) ends[lane] = x + 0.5;
    return { ...e, x, lane };
  });
  const open = weeks.findIndex((w) => w.week === week);
  return (
    <section ref={box} className="wk-season" aria-label="Temporada">
      {events.map((e) => (
        <span key={e.id} className={`wk-race prio-${e.priority ?? "none"}`} style={{ left: `${e.x}%` }} title={`${e.name} · ${short(e.date)}`}>
          {e.lane >= 0 && <em style={{ top: e.lane * 18 }}>{e.name} · {short(e.date)}</em>}
        </span>
      ))}
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden>
        {open >= 0 && <rect className="wk-open" x={open * step} width={step} height={H} rx="8" />}
        <path className="wk-s-area" d={ridgeArea(drawn.done, H)} />
        <path className="wk-s-done" d={ridgeLine(drawn.done, H)} />
        <path className="wk-s-next" d={ridgeLine(drawn.next, H)} />
      </svg>
      <div className="wk-hits">
        {weeks.map((w) => (
          <button
            key={w.week}
            tabIndex={-1}
            aria-current={w.week === week ? "true" : undefined}
            aria-label={`Semana del ${weekRange(w.week)}`}
            title={`${weekRange(w.week)} · ${w.completedTss + w.pendingTss} TSS`}
            onClick={() => onWeek(w.week)}
          />
        ))}
      </div>
      <div className="wk-months" aria-hidden>
        {months.map((m, k) => {
          const next = months[k + 1]?.i ?? weeks.length;
          return ((next - m.i) / weeks.length) * 100 >= pct(m.name.length) && <span key={m.i} style={{ left: `${(m.i / weeks.length) * 100}%` }}>{m.name}</span>;
        })}
      </div>
    </section>
  );
}

function Bar({ done, goal, c }: { done: number; goal: number; c: string }) {
  return (
    <span className="wk-bar">
      <i style={{ width: `${goal > 0 ? Math.min(100, (done / goal) * 100) : done > 0 ? 100 : 0}%`, background: c }} />
    </span>
  );
}

/** Resumen de la semana en una línea: tiempo, TSS, por deporte y el estado de forma del domingo. */
export function WeekTotalsBar({ wk }: { wk: WeekTotals | undefined }) {
  if (!wk) return null;
  const goal = weekGoal(wk);
  const f = wk.fitness;
  const sports = (Object.entries(wk.bySport) as [Sport, NonNullable<WeekTotals["bySport"][Sport]>][]).filter(([, s]) => s.plannedDurationS > 0 || s.completedDurationS > 0);
  return (
    <section className="wk-sum" aria-label="Resumen de la semana">
      <div className="wk-k">
        <b>{hm(wk.completedDurationS)}</b> <span>de {hm(goal.durationS)} h</span>
        <Bar done={wk.completedDurationS} goal={goal.durationS} c="var(--accent-strong)" />
      </div>
      <div className="wk-k">
        <b>{Math.round(wk.completedTss)}</b> <span>de {Math.round(goal.tss)} TSS</span>
        <Bar done={wk.completedTss} goal={goal.tss} c="var(--accent-strong)" />
      </div>
      {sports.length > 0 && (
        <div className="wk-sports">
          {sports.map(([sp, s]) => (
            <div key={sp}>
              {SPORT_LABELS[sp]} <b>{hm(s.completedDurationS)}</b> <span>/ {hm(weekGoal(s).durationS)}</span>
              <Bar done={s.completedDurationS} goal={weekGoal(s).durationS} c={color(sp)} />
              {(s.completedDistanceM > 0 || s.plannedDistanceM > 0) && (
                <span>
                  {s.completedDistanceM > 0 ? fmt.dist(s.completedDistanceM) : "—"}
                  {s.plannedDistanceM > 0 && ` / ${fmt.dist(weekGoal(s).distanceM)}`}
                </span>
              )}
            </div>
          ))}
        </div>
      )}
      {(wk.elevationGainM > 0 || wk.workKj > 0) && (
        <div className="wk-extra">
          {wk.elevationGainM > 0 && <span>Desnivel <b>{Math.round(wk.elevationGainM)} m</b></span>}
          {wk.workKj > 0 && <span>Trabajo <b>{Math.round(wk.workKj)} kJ</b></span>}
        </div>
      )}
      {f && (
        <div className="wk-fit">
          <div className="wk-fits">
            <div title="CTL: carga de las últimas 6 semanas"><b style={{ color: "var(--accent-text)" }}>{f.ctl}</b>Estado físico</div>
            <div title="ATL: carga de los últimos 7 días"><b style={{ color: "var(--atl)" }}>{f.atl}</b>Fatiga</div>
            <div title="TSB: estado físico menos fatiga del día anterior"><b style={{ color: "var(--tsb)" }}>{signed(f.tsb)}</b>Forma</div>
          </div>
          {f.projected && <span className="wk-when">Previsión para el domingo</span>}
        </div>
      )}
    </section>
  );
}

/** Los siete días como una cordillera: la altura es la carga; lo relleno, hecho; lo discontinuo, por hacer. */
export function WeekRidge({ week, days, today, selected, onPick, names }: { week: string; days: (RidgeDay & { date: string })[]; today: string; selected?: string; onPick: (date: string) => void; /** Qué hay cada día, debajo de su cumbre (Esta semana). */ names?: string[] }) {
  const W = 1600;
  const H = 230;
  const loads = days.map(dayLoad);
  const max = Math.max(120, ...loads.map((l) => l.done + l.pending));
  const scale = 170 / max;
  const done = ridge(loads.map((l) => l.done * scale), W, H);
  const next = ridge(loads.map((l) => (l.pending ? (l.done + l.pending) * scale : 0)), W, H);
  const step = W / 7;
  const now = days.findIndex((d) => d.date === today);
  const label = days.map((d, i) => `${fmt.date(d.date, { weekday: "long" })}, ${Math.round(loads[i]!.done + loads[i]!.pending)}`).join("; ");
  return (
    <section key={week} className="wk-ridge">
      <div className="wk-scene">
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={`TSS de cada día: ${label}`}>
          <defs>
            <linearGradient id="wk-sport" gradientUnits="userSpaceOnUse" x1="0" x2={W}>
              {loads.flatMap((l, i) => [0.12, 0.88].map((o) => <stop key={`${i}${o}`} offset={(i + o) / 7} style={{ stopColor: color(l.sport) }} />))}
            </linearGradient>
            <linearGradient id="wk-fade" x2="0" y2="1"><stop stopColor="#fff" stopOpacity=".85" /><stop offset="1" stopColor="#fff" stopOpacity=".12" /></linearGradient>
            <linearGradient id="wk-beam" x2="0" y2="1"><stop style={{ stopColor: "var(--accent)" }} stopOpacity="0" /><stop offset="1" style={{ stopColor: "var(--accent)" }} stopOpacity=".28" /></linearGradient>
            <mask id="wk-mask"><rect width={W} height={H} fill="url(#wk-fade)" /></mask>
          </defs>
          {now >= 0 && <rect x={(now + 0.08) * step} width={step * 0.84} height={H} fill="url(#wk-beam)" />}
          <g className="wk-rise">
            <g mask="url(#wk-mask)" fill="url(#wk-sport)">
              <path d={ridgeArea(next, H)} opacity=".28" />
              <path d={ridgeArea(done, H)} opacity=".95" />
            </g>
            <g fill="none" stroke="url(#wk-sport)" strokeWidth="2">
              <path d={ridgeLine(next, H)} strokeDasharray="6 5" vectorEffect="non-scaling-stroke" />
              <path d={ridgeLine(done, H)} vectorEffect="non-scaling-stroke" />
            </g>
          </g>
        </svg>
        {loads.map((l, i) => {
          const tss = l.done + l.pending;
          return tss > 0 && (
            <div key={i} className="wk-peak" aria-hidden style={{ left: `${((i + 0.5) / 7) * 100}%`, bottom: `${((tss * scale) / H) * 100}%` }}>
              <b>{Math.round(tss)}</b> <span>TSS</span>
            </div>
          );
        })}
      </div>
      {/* Móvil: los días bajo su cumbre; al tocar uno, la lista empieza en él. */}
      <div className={`wk-pick${names ? " named" : ""}`}>
        {days.map((d, i) => (
          <button key={d.date} className={`${d.date === today ? "today" : ""}${d.date === selected ? " sel" : ""}`} aria-pressed={d.date === selected} aria-label={fmt.date(d.date, { weekday: "long", day: "numeric", month: "long" })} onClick={() => onPick(d.date)}>
            <b>{Number(d.date.slice(8))}</b>
            <span>{WEEKDAYS[i]}</span>
            {names && <em>{names[i]}</em>}
          </button>
        ))}
      </div>
    </section>
  );
}

/** La carga de varias semanas, una cumbre por semana; la última es la de ahora (Coach). Al tocar una se abre. */
export function LoadRidge({ weeks }: { weeks: Season["weeks"] }) {
  const W = 1600;
  const H = 180;
  const scale = 128 / Math.max(1, ...weeks.map((w) => w.completedTss + w.pendingTss));
  const done = ridge(weeks.map((w) => w.completedTss * scale), W, H, 1.8);
  const next = ridge(weeks.map((w) => (w.pendingTss ? (w.completedTss + w.pendingTss) * scale : 0)), W, H, 1.8);
  return (
    <section className="wk-ridge wk-load" aria-label={`Carga de las últimas ${weeks.length} semanas`}>
      <h2>Últimas {weeks.length} semanas</h2>
      <div className="wk-scene">
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden>
          <g className="wk-rise">
            <path d={ridgeArea(next, H)} fill="var(--accent)" opacity=".14" />
            <path d={ridgeArea(done, H)} fill="var(--accent)" opacity=".36" />
            <path d={ridgeLine(next, H)} fill="none" stroke="var(--accent)" strokeWidth="2" strokeDasharray="6 5" vectorEffect="non-scaling-stroke" />
            <path d={ridgeLine(done, H)} fill="none" stroke="var(--accent)" strokeWidth="2.4" vectorEffect="non-scaling-stroke" />
          </g>
        </svg>
        {weeks.map((w, i) => {
          const tss = w.completedTss + w.pendingTss;
          return tss > 0 && (
            <div key={w.week} className="wk-peak" aria-hidden style={{ left: `${((i + 0.5) / weeks.length) * 100}%`, bottom: `${((tss * scale) / H) * 100}%` }}>
              <b>{Math.round(tss)}</b> <span>TSS</span>
            </div>
          );
        })}
      </div>
      <div className="wk-load-names" style={{ gridTemplateColumns: `repeat(${weeks.length}, minmax(0, 1fr))` }}>
        {weeks.map((w, i) => (
          <Link key={w.week} to={`/semana?d=${w.week}`} title={`${Math.round(w.completedTss)} TSS hechos${w.pendingTss ? `, ${Math.round(w.pendingTss)} por hacer` : ""}`}>
            <b>{weekRange(w.week)}</b>
            {i === weeks.length - 1 && <span>esta semana</span>}
          </Link>
        ))}
      </div>
    </section>
  );
}

const HRV: Record<string, [string, string]> = {
  BALANCED: ["equilibrada", "var(--ok)"],
  UNBALANCED: ["desequilibrada", "var(--tsb)"],
  LOW: ["baja", "var(--danger)"],
  POOR: ["muy baja", "var(--danger)"],
};

/** Métricas del día (Garmin) en una línea: sueño, Body Battery, VFC y pulso en reposo. Se abren con todo. */
function DayMetrics({ m, onOpen }: { m: DailyMetrics; onOpen: () => void }) {
  const hrv = m.hrvStatus ? HRV[m.hrvStatus] : undefined;
  const items = [
    m.sleepSeconds != null && { v: hm(m.sleepSeconds), l: `sueño${m.sleepScore != null ? ` ${m.sleepScore}` : ""}`, t: `Sueño: ${hm(m.sleepSeconds)} h${m.sleepScore != null ? `, ${m.sleepScore} puntos` : ""}` },
    m.bodyBatteryLow != null && m.bodyBatteryHigh != null && { v: `${m.bodyBatteryLow}–${m.bodyBatteryHigh}`, l: "batería", t: `Body Battery: de ${m.bodyBatteryLow} a ${m.bodyBatteryHigh}` },
    m.hrvLastNight != null && { v: String(Math.round(m.hrvLastNight)), l: "VFC", c: hrv?.[1], t: `VFC: ${Math.round(m.hrvLastNight)} ms${hrv ? `, ${hrv[0]}` : ""}${m.hrvWeeklyAvg != null ? ` (media de 7 días, ${Math.round(m.hrvWeeklyAvg)})` : ""}` },
    m.restingHr != null && { v: String(m.restingHr), l: "reposo", t: `FC en reposo: ${m.restingHr} ppm` },
  ].filter((x) => !!x) as { v: string; l: string; t: string; c?: string }[];
  if (!items.length) return null;
  return (
    <button className="wk-met" onClick={onOpen} aria-label={`Métricas del día. ${items.map((x) => x.t).join(". ")}`} title={items.map((x) => x.t).join("\n")}>
      {items.map((x) => (
        <span key={x.l}><b style={{ color: x.c }}>{x.v}</b>{x.l}</span>
      ))}
    </button>
  );
}

/** Un día de la semana abierta, debajo de su cumbre. */
export function DayColumn({ day, index, today, hidden, act }: { day: CalendarDay; index: number; today: string; hidden: boolean; act: CalendarActions }) {
  const drop = useDrop(day.date, act);
  const isToday = day.date === today;
  return (
    <section
      id={`day-${day.date}`}
      className={`wk-day${isToday ? " today" : ""}${drop.over ? " drop" : ""}${hidden ? " before" : ""}`}
      style={{ "--i": index } as CSSProperties}
      aria-label={fmt.date(day.date, { weekday: "long", day: "numeric", month: "long" })}
      {...drop.props}
      onContextMenu={(e) => {
        if ((e.target as HTMLElement).closest(".cc, .ev-card, .note-card")) return;
        e.preventDefault();
        act.onDayMenu(day.date, e.clientX, e.clientY);
      }}
    >
      <header>
        <b>{Number(day.date.slice(8))}</b>
        <span>{fmt.date(day.date, { weekday: "long" })}{isToday ? " · hoy" : ""}</span>
      </header>
      {day.metrics && <DayMetrics m={day.metrics} onOpen={() => act.onOpenMetrics(day.date)} />}
      {day.events.map((e) => <EventCard key={e.id} e={e} today={today} onOpen={() => act.onOpenEvent(e)} />)}
      {day.notes.map((n) => <NoteCard key={n.id} n={n} onOpen={() => act.onOpenNote(n)} />)}
      {day.workouts.map((w) => <WorkoutCard key={w.id} w={w} cut={act.cutId === w.id} onOpen={() => act.onOpenWorkout(w)} onMenu={(x, y) => act.onWorkoutMenu(w, x, y)} />)}
      {day.activities.map((a) => <ActivityCard key={a.id} a={a} onOpen={() => act.onOpenActivity(a.id)} onMenu={(x, y) => act.onActivityMenu(a, x, y, day.workouts)} />)}
      <div className="wk-add">
        <button className="ghost" onClick={() => act.onAdd(day.date)} title="Añadir entreno, evento o nota" aria-label="Añadir">+</button>
        {act.canPaste && <button className="ghost small" onClick={() => act.onPaste(day.date)}>Pegar</button>}
      </div>
    </section>
  );
}

/** Otra semana, en una fila: al tocarla se abre arriba. También recibe lo que se arrastra. */
export function WeekRow({ week, days, wk, past, act }: { week: string; days: CalendarDay[]; wk: WeekTotals | undefined; past: boolean; act: CalendarActions }) {
  const goal = wk && weekGoal(wk);
  const f = wk?.fitness;
  return (
    <section className="wk-row" onClick={() => act.onWeek(week)}>
      <button className="ghost wk-row-name" aria-label={`Abrir la semana del ${weekRange(week)}`}>
        <b>{weekRange(week)}</b>
        {wk && goal && <span>{past ? `${hm(wk.completedDurationS)} de ${hm(goal.durationS)} h · ${Math.round(wk.completedTss)} TSS` : `${hm(goal.durationS)} h · ${Math.round(goal.tss)} TSS`}</span>}
      </button>
      <div className="wk-row-days">
        {days.map((d) => <RowDay key={d.date} day={d} act={act} />)}
      </div>
      {f && (
        <div className="wk-row-fit" title={`Estado físico ${f.ctl}, fatiga ${f.atl}, forma ${f.tsb}${f.projected ? " (previsión para el domingo)" : " el domingo"}`}>
          <b>{signed(f.tsb)}</b>
          <span>Forma · {f.ctl} / {f.atl}</span>
        </div>
      )}
    </section>
  );
}

function RowDay({ day, act }: { day: CalendarDay; act: CalendarActions }) {
  const drop = useDrop(day.date, act);
  const chip = (key: string, name: string, c: string, cls: string, durationS: number | null, open: () => void, drag?: string) => (
    <button
      key={key}
      className={`wk-chip ${cls}`}
      style={{ "--c": c } as CSSProperties}
      title={name}
      draggable={!!drag}
      onDragStart={drag ? (e) => e.dataTransfer.setData("text/workout", drag) : undefined}
      onClick={(e) => {
        e.stopPropagation();
        open();
      }}
    >
      <span>{name}</span>
      {durationS ? <small>{hm(durationS)}</small> : null}
    </button>
  );
  return (
    <div className={drop.over ? "drop" : undefined} {...drop.props}>
      <span className="wk-row-day"><span>{fmt.date(day.date, { weekday: "short" }).replace(".", "")} </span>{Number(day.date.slice(8))}</span>
      {day.events.map((e) => chip(e.id, e.name, "var(--accent)", "done", null, () => act.onOpenEvent(e)))}
      {day.notes.map((n) => chip(n.id, n.title, "#eab308", "done", null, () => act.onOpenNote(n)))}
      {day.workouts.map((w) => chip(w.id, w.title, color(w.sport), w.activity ? "done" : w.status === "missed" ? "missed" : "planned", w.activity?.durationS ?? w.plannedDurationS, () => act.onOpenWorkout(w), w.id))}
      {day.activities.map((a) => chip(a.id, a.title ?? activityLabel(a), color(a.sport), "done", a.durationS, () => act.onOpenActivity(a.id)))}
    </div>
  );
}
