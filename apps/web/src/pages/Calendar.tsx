import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SPORT_LABELS, SPORTS, addDays, startOfWeek, type EventInput, type Sport } from "@trainiq/core";
import type { CalendarDay, CalendarWorkout, TrainingEvent, Workout } from "@trainiq/client";
import { useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { api } from "../api";
import { MobileCalendar } from "../components/MobileCalendar";
import { WorkoutEditor } from "../components/WorkoutEditor";
import { MOBILE, useMediaQuery } from "../useMediaQuery";
import { ErrorText, Field, Loading, Modal, SportDot, fmt, statusClass } from "../components/ui";

const WEEKDAYS = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];

function monthStart(d: string) {
  return `${d.slice(0, 7)}-01`;
}
function addMonths(d: string, n: number) {
  const date = new Date(`${d}T12:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + n, 1);
  return date.toISOString().slice(0, 10);
}

type Editing =
  | { kind: "workout"; workout?: Workout; date: string; sport?: Sport }
  | { kind: "event"; event?: TrainingEvent; date: string }
  | { kind: "choose"; date: string };

export function CalendarPage() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [month, setMonth] = useState(() => monthStart(params.get("d") ?? new Date().toISOString().slice(0, 10)));
  const [editing, setEditing] = useState<Editing | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const mobile = useMediaQuery(MOBILE);

  const from = startOfWeek(month);
  const to = addDays(startOfWeek(addDays(addMonths(month, 1), -1)), 6);
  const cal = useQuery({ queryKey: ["calendar", from, to], queryFn: () => api.calendar(from, to) });

  // Abrir un entreno desde un enlace (?w=id), p. ej. desde la portada.
  const linkedId = params.get("w");
  const linkedWorkout = useQuery({ queryKey: ["workout", linkedId], queryFn: () => api.workouts.get(linkedId!), enabled: !!linkedId });
  const editingFromLink: Editing | null = linkedId && linkedWorkout.data ? { kind: "workout", workout: linkedWorkout.data, date: linkedWorkout.data.date } : null;

  const move = useMutation({
    mutationFn: ({ id, date }: { id: string; date: string }) => api.workouts.update(id, { date }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["calendar"] });
      void qc.invalidateQueries({ queryKey: ["dashboard"] });
    },
  });

  const close = () => {
    setEditing(null);
    if (linkedId) setParams({});
  };
  const current = editing ?? editingFromLink;

  const thisMonth = () => setMonth(monthStart(new Date().toISOString().slice(0, 10)));

  return (
    <div className="stack">
      {mobile && (
        <>
          <ErrorText error={cal.error ?? move.error} />
          {cal.isLoading && <Loading />}
          {cal.data && (
            <MobileCalendar
              data={cal.data}
              month={month}
              title={monthTitle(month)}
              onPrev={() => setMonth(addMonths(month, -1))}
              onNext={() => setMonth(addMonths(month, 1))}
              onToday={thisMonth}
              onAdd={(date) => setEditing({ kind: "choose", date })}
              onOpenWorkout={(w) => setEditing({ kind: "workout", workout: w, date: w.date })}
              onOpenEvent={(e) => setEditing({ kind: "event", event: e, date: e.date })}
              onOpenActivity={(id) => navigate(`/actividades/${id}`)}
            />
          )}
        </>
      )}
      {!mobile && (
      <>
      <div className="row">
        <h1 style={{ margin: 0 }}>{monthTitle(month)}</h1>
        <div className="spacer" />
        <button onClick={() => setMonth(addMonths(month, -1))}>‹</button>
        <button onClick={thisMonth}>Hoy</button>
        <button onClick={() => setMonth(addMonths(month, 1))}>›</button>
        <button className="primary" onClick={() => setEditing({ kind: "choose", date: cal.data?.today ?? month })}>+ Añadir</button>
      </div>
      <ErrorText error={cal.error ?? move.error} />
      {cal.isLoading && <Loading />}
      {cal.data && (
        <div className="cal">
          {WEEKDAYS.map((d) => <div key={d} className="cal-head">{d}</div>)}
          <div className="cal-head">Semana</div>
          {chunk(cal.data.days, 7).map((week) => {
            const wk = cal.data.weeks[week[0]!.date];
            return [
              ...week.map((day) => (
                <DayCell
                  key={day.date}
                  day={day}
                  today={cal.data.today}
                  inMonth={day.date.slice(0, 7) === month.slice(0, 7)}
                  isDrop={dropTarget === day.date}
                  onDragOver={() => setDropTarget(day.date)}
                  onDragLeave={() => setDropTarget((t) => (t === day.date ? null : t))}
                  onDrop={(id) => {
                    setDropTarget(null);
                    move.mutate({ id, date: day.date });
                  }}
                  onAdd={() => setEditing({ kind: "choose", date: day.date })}
                  onOpenWorkout={(w) => setEditing({ kind: "workout", workout: w, date: w.date })}
                  onOpenEvent={(e) => setEditing({ kind: "event", event: e, date: e.date })}
                  onOpenActivity={(id) => navigate(`/actividades/${id}`)}
                />
              )),
              <div key={`w-${week[0]!.date}`} className="cal-week">
                {wk && (
                  <>
                    <strong>TSS {Math.round(wk.completedTss)}</strong>
                    <span className="muted">plan {Math.round(wk.plannedTss)}</span>
                    <strong>{fmt.dur(wk.completedDurationS)}</strong>
                    <span className="muted">plan {fmt.dur(wk.plannedDurationS)}</span>
                    {wk.completedDistanceM > 0 && <span>{fmt.dist(wk.completedDistanceM)}</span>}
                  </>
                )}
              </div>,
            ];
          })}
        </div>
      )}
      </>
      )}

      {current?.kind === "choose" && (
        <Modal title={`Añadir · ${fmt.date(current.date)}`} onClose={close} narrow>
          <div className="stack">
            <div className="pill-row">
              {SPORTS.map((s) => (
                <button key={s} className={`pill sport-${s}`} onClick={() => setEditing({ kind: "workout", date: current.date, sport: s })}>
                  <SportDot sport={s} /> {SPORT_LABELS[s]}
                </button>
              ))}
            </div>
            <button onClick={() => setEditing({ kind: "event", date: current.date })}>🏁 Evento / competición</button>
          </div>
        </Modal>
      )}
      {current?.kind === "workout" && (
        <WorkoutEditor key={current.workout?.id ?? "new"} workout={current.workout} date={current.date} sport={current.sport} onClose={close} />
      )}
      {current?.kind === "event" && <EventEditor event={current.event} date={current.date} onClose={close} />}
    </div>
  );
}

function monthTitle(month: string) {
  const name = new Date(`${month}T12:00:00`).toLocaleDateString("es-ES", { month: "long" });
  return `${name[0]!.toUpperCase()}${name.slice(1)} ${month.slice(0, 4)}`;
}

function chunk<T>(arr: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
}

function DayCell(props: {
  day: CalendarDay;
  today: string;
  inMonth: boolean;
  isDrop: boolean;
  onDragOver: () => void;
  onDragLeave: () => void;
  onDrop: (workoutId: string) => void;
  onAdd: () => void;
  onOpenWorkout: (w: CalendarWorkout) => void;
  onOpenEvent: (e: TrainingEvent) => void;
  onOpenActivity: (id: string) => void;
}) {
  const { day } = props;
  return (
    <div
      className={`cal-day${props.inMonth ? "" : " other-month"}${day.date === props.today ? " today" : ""}${props.isDrop ? " drop" : ""}`}
      onDragOver={(e) => {
        e.preventDefault();
        props.onDragOver();
      }}
      onDragLeave={props.onDragLeave}
      onDrop={(e) => {
        e.preventDefault();
        const id = e.dataTransfer.getData("text/workout");
        if (id) props.onDrop(id);
      }}
      onDoubleClick={(e) => e.target === e.currentTarget && props.onAdd()}
    >
      <div className="daynum">
        <span>{Number(day.date.slice(8))}</span>
        <button className="add-btn" onClick={props.onAdd} title="Añadir">+</button>
      </div>
      {day.events.map((e) => (
        <div key={e.id} className={`ev prio-${e.priority ?? "C"}`} onClick={() => props.onOpenEvent(e)}>
          🏁 {e.name} {e.priority && `(${e.priority})`}
        </div>
      ))}
      {day.workouts.map((w) => (
        <div
          key={w.id}
          className={`wk sport-${w.sport} ${statusClass(w)}`}
          draggable
          onDragStart={(e) => e.dataTransfer.setData("text/workout", w.id)}
          onClick={() => props.onOpenWorkout(w)}
        >
          <span className="t">{w.title}</span>
          <span className="m">
            {w.activity
              ? `${fmt.dur(w.activity.durationS)} · ${fmt.tss(w.activity.tss)} TSS`
              : `${fmt.dur(w.plannedDurationS)}${w.plannedDistanceM ? ` · ${fmt.dist(w.plannedDistanceM)}` : ""} · ${fmt.tss(w.plannedTss)} TSS`}
          </span>
        </div>
      ))}
      {day.activities.map((a) => (
        <div key={a.id} className={`wk activity completed sport-${a.sport}`} onClick={() => props.onOpenActivity(a.id)}>
          <span className="t">{a.title ?? SPORT_LABELS[a.sport]}</span>
          <span className="m">{fmt.dur(a.durationS)} · {fmt.tss(a.tss)} TSS</span>
        </div>
      ))}
    </div>
  );
}

function EventEditor({ event, date, onClose }: { event?: TrainingEvent; date: string; onClose: () => void }) {
  const qc = useQueryClient();
  const [form, setForm] = useState<EventInput>({
    date: event?.date ?? date,
    name: event?.name ?? "",
    type: event?.type ?? "race",
    priority: event?.priority ?? "A",
    sport: event?.sport ?? "run",
    distanceM: event?.distanceM ?? null,
    location: event?.location ?? "",
    goal: event?.goal ?? "",
    notes: event?.notes ?? "",
  });
  const set = (p: Partial<EventInput>) => setForm((f) => ({ ...f, ...p }));
  const done = () => {
    void qc.invalidateQueries({ queryKey: ["calendar"] });
    void qc.invalidateQueries({ queryKey: ["dashboard"] });
    onClose();
  };
  const save = useMutation({ mutationFn: () => (event ? api.events.update(event.id, form) : api.events.create(form)), onSuccess: done });
  const remove = useMutation({ mutationFn: () => api.events.remove(event!.id), onSuccess: done });

  return (
    <Modal title={event ? "Editar evento" : "Nuevo evento"} onClose={onClose} narrow>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <Field label="Nombre"><input value={form.name} onChange={(e) => set({ name: e.target.value })} required /></Field>
        <div className="row">
          <Field label="Fecha"><input type="date" value={form.date} onChange={(e) => set({ date: e.target.value })} required /></Field>
          <Field label="Tipo">
            <select value={form.type} onChange={(e) => set({ type: e.target.value as EventInput["type"] })}>
              <option value="race">Competición</option>
              <option value="test">Test</option>
              <option value="camp">Concentración</option>
              <option value="other">Otro</option>
            </select>
          </Field>
          <Field label="Prioridad">
            <select value={form.priority ?? ""} onChange={(e) => set({ priority: (e.target.value || null) as EventInput["priority"] })}>
              <option value="A">A (objetivo)</option>
              <option value="B">B</option>
              <option value="C">C</option>
              <option value="">—</option>
            </select>
          </Field>
        </div>
        <div className="row">
          <Field label="Deporte">
            <select value={form.sport ?? ""} onChange={(e) => set({ sport: (e.target.value || null) as Sport | null })}>
              {SPORTS.map((s) => <option key={s} value={s}>{SPORT_LABELS[s]}</option>)}
            </select>
          </Field>
          <Field label="Distancia (km)">
            <input type="number" step="0.1" value={form.distanceM != null ? form.distanceM / 1000 : ""} onChange={(e) => set({ distanceM: e.target.value ? Number(e.target.value) * 1000 : null })} />
          </Field>
          <Field label="Lugar"><input value={form.location ?? ""} onChange={(e) => set({ location: e.target.value })} /></Field>
        </div>
        <Field label="Objetivo"><input value={form.goal ?? ""} onChange={(e) => set({ goal: e.target.value })} placeholder="p. ej. bajar de 3h" /></Field>
        <Field label="Notas"><textarea value={form.notes ?? ""} onChange={(e) => set({ notes: e.target.value })} /></Field>
        <ErrorText error={save.error ?? remove.error} />
        <div className="row">
          <button className="primary" disabled={save.isPending}>Guardar</button>
          <button type="button" onClick={onClose}>Cancelar</button>
          <div className="spacer" />
          {event && <button type="button" className="danger" onClick={() => confirm("¿Borrar el evento?") && remove.mutate()}>Borrar</button>}
        </div>
      </form>
    </Modal>
  );
}
