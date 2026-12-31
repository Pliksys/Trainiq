import { activityLabel, addDays, startOfWeek } from "@trainiq/core";
import { weekGoal, type CalendarNote, type CalendarResponse, type CalendarWorkout, type TrainingEvent } from "@trainiq/client";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { EventCard } from "./EventCard";
import { NoteCard } from "./NoteCard";
import { fmt, statusClass } from "./ui";
import { Icon, sportIcon } from "./Icon";

const WEEKDAYS = ["L", "M", "X", "J", "V", "S", "D"];

/**
 * Calendario de móvil al estilo de TrainingPeaks: el mes arriba (fijo) con puntos en los
 * días con entrenos, actividades o eventos, y debajo la agenda día a día. Tocar un día
 * del mes lleva a él en la agenda; al desplazar la agenda se marca el día en el mes.
 */
export function MobileCalendar(props: {
  data: CalendarResponse;
  month: string;
  title: string;
  onPrev: () => void;
  onNext: () => void;
  onToday: () => void;
  onAdd: (date: string) => void;
  onOpenWorkout: (w: CalendarWorkout) => void;
  onOpenEvent: (e: TrainingEvent) => void;
  onOpenNote: (n: CalendarNote) => void;
  onOpenActivity: (id: string) => void;
  /** Día al que ir (con «Ir a fecha»). */
  focus?: string | null;
  onGoTo: (date: string) => void;
  onSync: () => void;
  syncing: boolean;
  onSearch: () => void;
  onLibrary: () => void;
}) {
  const { data, month } = props;
  const inMonth = (d: string) => d.slice(0, 7) === month.slice(0, 7);
  const initial = () => (props.focus && inMonth(props.focus) ? props.focus : inMonth(data.today) ? data.today : month);
  const dateInput = useRef<HTMLInputElement>(null);
  const [selected, setSelected] = useState(initial);
  const [collapsed, setCollapsed] = useState(false);
  const headRef = useRef<HTMLDivElement>(null);
  const lockUntil = useRef(0);
  const touchX = useRef<number | null>(null);

  const byDate = new Map(data.days.map((d) => [d.date, d]));
  const agendaDays = data.days.filter((d) => inMonth(d.date));
  const weeks: string[][] = [];
  for (let i = 0; i < data.days.length; i += 7) weeks.push(data.days.slice(i, i + 7).map((d) => d.date));
  const selWeek = startOfWeek(selected);
  const visibleWeeks = collapsed ? weeks.filter((w) => w[0] === selWeek) : weeks;

  const headHeight = () => headRef.current?.getBoundingClientRect().height ?? 0;

  const scrollToDay = (date: string, smooth = true) => {
    const el = document.getElementById(`day-${date}`);
    if (!el) return;
    lockUntil.current = Date.now() + 700;
    const top = el.getBoundingClientRect().top + window.scrollY - headHeight() - 6;
    window.scrollTo({ top: Math.max(0, top), behavior: smooth ? "smooth" : "auto" });
  };

  // Al cambiar de mes (o cargar), ir a hoy o al día 1.
  useLayoutEffect(() => {
    const d = initial();
    setSelected(d);
    if (d === data.today || d === props.focus) scrollToDay(d, false);
    else window.scrollTo({ top: 0 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [month, props.focus]);

  // Al plegar o desplegar el mes cambia el alto de la cabecera: se sigue en el mismo día.
  const folded = useRef(collapsed);
  useLayoutEffect(() => {
    if (folded.current === collapsed) return;
    folded.current = collapsed;
    scrollToDay(selected, false);
  }, [collapsed]); // eslint-disable-line react-hooks/exhaustive-deps

  // Al desplazar la agenda, marcar en el mes el primer día visible.
  useEffect(() => {
    let frame = 0;
    const onScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (Date.now() < lockUntil.current) return;
        const limit = headHeight() + 12;
        for (const d of agendaDays) {
          const el = document.getElementById(`day-${d.date}`);
          if (el && el.getBoundingClientRect().bottom > limit) {
            setSelected((s) => (s === d.date ? s : d.date));
            break;
          }
        }
      });
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      cancelAnimationFrame(frame);
    };
  });

  const pick = (date: string) => {
    if (!inMonth(date)) return props.onGoTo(date);
    setSelected(date);
    scrollToDay(date);
  };

  return (
    <div className="mcal">
      <div
        className="mcal-head"
        ref={headRef}
        onTouchStart={(e) => (touchX.current = e.touches[0]?.clientX ?? null)}
        onTouchEnd={(e) => {
          const start = touchX.current;
          const end = e.changedTouches[0]?.clientX;
          touchX.current = null;
          if (start == null || end == null || Math.abs(end - start) < 60) return;
          if (end < start) props.onNext();
          else props.onPrev();
        }}
      >
        <div className="mcal-top">
          <div className="mcal-pill">
            <button className="ghost" aria-label="Ir a fecha" title="Ir a fecha" onClick={() => dateInput.current?.showPicker?.() ?? dateInput.current?.click()}>
              <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><rect x="3.5" y="5" width="17" height="15" rx="2" /><path d="M3.5 10h17M8 3v4M16 3v4M8 14h.01M12 14h.01M16 14h.01" /></svg>
            </button>
            <button className="ghost" aria-label="Sincronizar con Garmin" title="Sincronizar con Garmin" onClick={props.onSync} disabled={props.syncing}>
              <svg className={props.syncing ? "spin" : ""} viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M20 12a8 8 0 1 1-2.3-5.7M20 4v4.5h-4.5" /></svg>
            </button>
            <input
              ref={dateInput}
              type="date"
              className="mcal-date"
              value={selected}
              onChange={(e) => {
                const d = e.target.value;
                if (!d) return;
                if (inMonth(d)) pick(d);
                else props.onGoTo(d);
              }}
            />
          </div>
          <strong className="mcal-heading">Calendario</strong>
          <div className="mcal-pill">
            <button className="ghost" aria-label="Biblioteca de entrenos" title="Biblioteca de entrenos" onClick={props.onLibrary}>
              <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="4" y="4" width="4" height="16" rx="1" /><rect x="10" y="4" width="4" height="16" rx="1" /><path d="m15.6 5.4 3.4-.9 3.6 14.4-3.4.9z" /></svg>
            </button>
            <button className="ghost" aria-label="Buscar" title="Buscar entrenos y actividades" onClick={props.onSearch}>
              <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><circle cx="11" cy="11" r="6.5" /><path d="m20 20-4.2-4.2" /></svg>
            </button>
          </div>
        </div>
        <div className="mcal-bar">
          <button className="ghost" onClick={props.onPrev} aria-label="Mes anterior"><Icon name="left" /></button>
          <button className="ghost mcal-title" onClick={props.onToday}>{props.title}</button>
          <button className="ghost" onClick={props.onNext} aria-label="Mes siguiente"><Icon name="right" /></button>
          <div className="spacer" />
          <button className="ghost small" onClick={() => setCollapsed((c) => !c)}>{collapsed ? "Ver mes" : "Ocultar"}</button>
        </div>
        <div className="mcal-grid">
          {WEEKDAYS.map((d) => <span key={d} className="mcal-wd">{d}</span>)}
          {visibleWeeks.flat().map((date) => {
            const day = byDate.get(date);
            return (
              <button
                key={date}
                className={`mcal-day${inMonth(date) ? "" : " out"}${date === data.today ? " today" : ""}${date === selected ? " sel" : ""}`}
                onClick={() => pick(date)}
              >
                <span className="n">{Number(date.slice(8))}</span>
                <span className="dots">{day && <Dots day={day} />}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="agenda">
        {agendaDays.map((day) => {
          const empty = !day.workouts.length && !day.activities.length && !day.events.length && !day.notes.length;
          const isSunday = new Date(`${day.date}T12:00:00Z`).getUTCDay() === 0;
          // Resumen de la semana: la semana en curso, arriba de hoy; las demás, al final del domingo.
          const thisWeek = startOfWeek(day.date) === startOfWeek(data.today);
          const wkTop = day.date === data.today ? data.weeks[startOfWeek(day.date)] : undefined;
          const wk = isSunday && !thisWeek ? data.weeks[addDays(day.date, -6)] : undefined;
          const weekLine = (w: NonNullable<typeof wk>) => (
            <div className="agenda-week small">
              <strong>Semana</strong> · {Math.round(w.completedTss)} / {Math.round(weekGoal(w).tss)} TSS · {fmt.dur(w.completedDurationS)} / {fmt.dur(weekGoal(w).durationS)}
              {w.completedDistanceM > 0 && ` · ${fmt.dist(w.completedDistanceM)}`}
            </div>
          );
          return (
            <section key={day.date} id={`day-${day.date}`} className={`agenda-day${empty ? " empty" : ""}${day.date === data.today ? " today" : ""}`}>
              <header>
                <span>{fmt.date(day.date, { weekday: "long", day: "numeric", month: "short", year: "numeric" }).replace(/ de /g, " ")}</span>
                <button className="ghost" onClick={() => props.onAdd(day.date)} aria-label="Añadir">+</button>
              </header>
              {wkTop && (wkTop.plannedTss > 0 || wkTop.completedTss > 0) && weekLine(wkTop)}
              {day.events.map((e) => (
                <EventCard key={e.id} e={e} today={data.today} wide onOpen={() => props.onOpenEvent(e)} />
              ))}
              {day.notes.map((n) => (
                <NoteCard key={n.id} n={n} onOpen={() => props.onOpenNote(n)} />
              ))}
              {day.workouts.map((w) => (
                <div key={w.id} className={`wk agenda-item sport-${w.sport} ${statusClass(w)}`} onClick={() => props.onOpenWorkout(w)}>
                  <span className="t"><Icon name={sportIcon(w.sport)} className="cc-sport" /> {w.title}</span>
                  <span className="m">
                    {w.activity
                      ? `${fmt.dur(w.activity.durationS)}${w.activity.distanceM ? ` · ${fmt.dist(w.activity.distanceM)}` : ""} · ${fmt.tss(w.activity.tss)} TSS`
                      : `Plan: ${fmt.dur(w.plannedDurationS)}${w.plannedDistanceM ? ` · ${fmt.dist(w.plannedDistanceM)}` : ""} · ${fmt.tss(w.plannedTss)} TSS`}
                  </span>
                </div>
              ))}
              {day.activities.map((a) => (
                <div key={a.id} className={`wk agenda-item activity completed sport-${a.sport}`} onClick={() => props.onOpenActivity(a.id)}>
                  <span className="t"><Icon name={sportIcon(a.sport)} className="cc-sport" /> {a.title ?? activityLabel(a)}</span>
                  <span className="m">{fmt.dur(a.durationS)}{a.distanceM ? ` · ${fmt.dist(a.distanceM)}` : ""} · {fmt.tss(a.tss)} TSS</span>
                </div>
              ))}
              {wk && (wk.plannedTss > 0 || wk.completedTss > 0) && weekLine(wk)}
            </section>
          );
        })}
      </div>

      <button className="fab primary" onClick={() => props.onAdd(selected)} aria-label="Añadir entreno o evento">+</button>
    </div>
  );
}

/** Hasta 4 puntos por día: eventos, entrenos (hueco si están pendientes) y actividades. */
function Dots({ day }: { day: CalendarResponse["days"][number] }) {
  const dots: { key: string; cls: string }[] = [
    ...day.events.map((e) => ({ key: e.id, cls: "dot-ev" })),
    ...day.notes.map((n) => ({ key: n.id, cls: "dot-note" })),
    ...day.workouts.map((w) => ({ key: w.id, cls: `sport-${w.sport}${w.activity ? "" : " planned"}` })),
    ...day.activities.map((a) => ({ key: a.id, cls: `sport-${a.sport}` })),
  ];
  return (
    <>
      {dots.slice(0, 4).map((d) => <i key={d.key} className={`dot ${d.cls}`} />)}
    </>
  );
}
