import { keepPreviousData, useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { EVENT_KINDS, SPORT_LABELS, activityLabel, SPORTS, addDays, diffDays, eventKind, isoWeek, startOfWeek, type EventInput, type Sport } from "@trainiq/core";
import type { ActivitySummary, CalendarDay, CalendarNote, CalendarWorkout, TrainingEvent, Workout } from "@trainiq/client";
import { useRef, useState } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router";
import { createPortal } from "react-dom";
import { api } from "../api";
import { ContextMenu, type MenuItem } from "../components/CalendarParts";
import { FuelingModal } from "../components/Fueling";
import { DayColumn, SeasonStrip, WeekRidge, WeekRow, WeekTotalsBar, weekRange, type CalendarActions } from "../components/WeekView";
import { LibraryPanel, LibraryPicker, SaveTemplateDialog } from "../components/Library";
import { WorkoutEditor } from "../components/WorkoutEditor";
import { MOBILE, useMediaQuery } from "../useMediaQuery";
import { ErrorText, Field, Loading, Modal, SportDot, fmt } from "../components/ui";
import { Icon } from "../components/Icon";
import { TerrainBackground, TerrainCredit, useTerrain } from "../components/home/Terrain";

/** Semanas que se ven debajo de la abierta: las siguientes y las anteriores. */
const AFTER = [1, 2, 3];
const BEFORE = [1, 2];
/** Días que se piden de una vez, en bloques fijos desde un lunes. */
const CHUNK = 28;
const FIRST_MONDAY = "2024-01-01";
const chunkStart = (date: string) => addDays(FIRST_MONDAY, Math.floor(diffDays(date, FIRST_MONDAY) / CHUNK) * CHUNK);
const localToday = () => new Date().toLocaleDateString("en-CA");

type Editing =
  | { kind: "workout"; workout?: Workout; date: string; sport?: Sport }
  | { kind: "event"; event?: TrainingEvent; date: string }
  | { kind: "note"; note?: CalendarNote; date: string }
  | { kind: "choose"; date: string };

export function CalendarPage() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  // Entrenos y actividades se abren en una ventana flotante sobre el calendario (la URL cambia igual).
  const openFloating = (path: string) => navigate(path, { state: { background: location } });
  const [params, setParams] = useSearchParams();
  const [editing, setEditing] = useState<Editing | null>(null);
  // Portapapeles del calendario (clic derecho → Cortar/Copiar, y Pegar en un día).
  const [clip, setClip] = useState<{ mode: "cut" | "copy"; workout: CalendarWorkout } | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null);
  const [searching, setSearching] = useState(false);
  const [library, setLibrary] = useState(false);
  const [saving, setSaving] = useState<CalendarWorkout | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const mobile = useMediaQuery(MOBILE);
  const { relief } = useTerrain();

  // Una semana abierta y, debajo, las de alrededor. La de la dirección (?d=) o la de hoy.
  const now = startOfWeek(localToday());
  const week = startOfWeek(params.get("d") ?? now);
  const needed = [...BEFORE.map((n) => addDays(week, -7 * n)), week, ...AFTER.map((n) => addDays(week, 7 * n))];
  // Se piden bloques fijos de 4 semanas: al pasar de una semana a otra, casi siempre ya están.
  const starts = [...new Set(needed.map(chunkStart))].sort();
  const chunks = useQueries({
    queries: starts.map((f) => ({ queryKey: ["calendar", f, addDays(f, CHUNK - 1)], queryFn: () => api.calendar(f, addDays(f, CHUNK - 1)) })),
  });
  const loaded = chunks.flatMap((c) => c.data ?? []);
  const today = loaded[0]?.today ?? localToday();
  const allDays = loaded.flatMap((c) => c.days);
  const daysOf = (w: string) => loaded.find((c) => w >= c.from && w <= c.to)?.days.filter((d) => startOfWeek(d.date) === w);
  const totalsOf = (w: string) => loaded.find((c) => w >= c.from && w <= c.to)?.weeks[w];
  const days = daysOf(week);

  // La temporada: la de hoy y, si se va lejos, la de alrededor de esa semana.
  const near = useQuery({ queryKey: ["calendar", "season"], queryFn: () => api.season() });
  const inside = near.data?.weeks.some((w) => w.week === week);
  const far = useQuery({ queryKey: ["calendar", "season", week], queryFn: () => api.season(week), enabled: !!near.data && !inside, placeholderData: keepPreviousData });
  const season = inside ? near.data : (far.data ?? near.data);

  // Móvil: la lista empieza en el día elegido (hoy, o el lunes en otra semana).
  const [picked, setPicked] = useState<string | null>(params.get("d"));
  const selected = picked && startOfWeek(picked) === week ? picked : startOfWeek(today) === week ? today : week;
  const goTo = (date: string) => {
    const w = startOfWeek(date);
    setPicked(date);
    setParams(w === now ? {} : { d: w }, { replace: true });
  };
  const openWeek = (w: string) => {
    goTo(w);
    setPicked(null);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const touch = useRef<number | null>(null);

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

  const placeTemplate = useMutation({
    mutationFn: ({ id, date }: { id: string; date: string }) => api.templates.schedule(id, date),
    onSuccess: () => {
      for (const k of ["calendar", "dashboard", "templates"]) void qc.invalidateQueries({ queryKey: [k] });
    },
  });

  const refresh = () => {
    for (const k of ["calendar", "dashboard", "activities", "workout", "activity", "performance"]) void qc.invalidateQueries({ queryKey: [k] });
  };
  const sync = useMutation({ mutationFn: () => api.garmin.sync(), onSettled: refresh });
  const upload = useMutation({ mutationFn: (files: File[]) => api.activities.upload(files), onSettled: refresh });
  const act = useMutation({
    mutationFn: async (
      op: { kind: "paste"; date: string } | { kind: "unlink" | "delete"; w: CalendarWorkout } | { kind: "deleteActivity"; a: ActivitySummary } | { kind: "link"; w: CalendarWorkout; a: ActivitySummary },
    ) => {
      if (op.kind === "paste") {
        if (!clip) return;
        if (clip.mode === "copy") await api.workouts.copy(clip.workout.id, op.date);
        else await api.workouts.update(clip.workout.id, { date: op.date });
        if (clip.mode === "cut") setClip(null);
      } else if (op.kind === "unlink") await api.workouts.update(op.w.id, { activityId: null });
      else if (op.kind === "delete") await api.workouts.remove(op.w.id);
      else if (op.kind === "deleteActivity") await api.activities.remove(op.a.id);
      else if (op.kind === "link") await api.workouts.update(op.w.id, { addActivityId: op.a.id });
    },
    onSettled: refresh,
  });

  const workoutMenu = (w: CalendarWorkout, x: number, y: number) =>
    setMenu({
      x,
      y,
      items: [
        { label: "Editar", onClick: () => setEditing({ kind: "workout", workout: w, date: w.date }) },
        { label: "Cortar", onClick: () => setClip({ mode: "cut", workout: w }) },
        { label: "Copiar", onClick: () => setClip({ mode: "copy", workout: w }) },
        { label: "Guardar en la biblioteca…", onClick: () => setSaving(w) },
        { label: (w.parts?.length ?? 0) > 1 ? "Desvincular las actividades" : "Desvincular actividad", onClick: () => act.mutate({ kind: "unlink", w }), disabled: !w.activityId },
        { label: "Eliminar", danger: true, onClick: () => confirm(`¿Eliminar «${w.title}»?`) && act.mutate({ kind: "delete", w }) },
      ],
    });
  const activityMenu = (a: ActivitySummary, x: number, y: number, dayWorkouts: CalendarWorkout[] = []) =>
    setMenu({
      x,
      y,
      items: [
        { label: "Abrir", onClick: () => openFloating(`/actividades/${a.id}`) },
        // Vincular a un entreno del día (si ya tiene actividad, como otra parte).
        ...dayWorkouts.map((w) => ({
          label: `${w.activity ? "Añadir como parte de" : "Vincular a"} «${w.title}»`,
          onClick: () => act.mutate({ kind: "link", w, a }),
        })),
        { label: "Eliminar", danger: true, onClick: () => confirm("¿Eliminar la actividad? Si vino de Garmin, no se volverá a importar.") && act.mutate({ kind: "deleteActivity", a }) },
      ],
    });
  const dayMenu = (date: string, x: number, y: number) =>
    setMenu({
      x,
      y,
      items: [
        { label: clip ? `Pegar «${clip.workout.title}»` : "Pegar", onClick: () => act.mutate({ kind: "paste", date }), disabled: !clip },
        { label: "Añadir…", onClick: () => setEditing({ kind: "choose", date }) },
      ],
    });

  const close = () => {
    setEditing(null);
    if (linkedId) setParams({});
  };
  const current = editing ?? editingFromLink;

  const actions: CalendarActions = {
    cutId: clip?.mode === "cut" ? clip.workout.id : null,
    canPaste: !!clip,
    onWeek: openWeek,
    onMove: (id, date) => move.mutate({ id, date }),
    onTemplate: (id, date) => placeTemplate.mutate({ id, date }),
    onAdd: (date) => setEditing({ kind: "choose", date }),
    onPaste: (date) => act.mutate({ kind: "paste", date }),
    onDayMenu: dayMenu,
    onOpenWorkout: (w) => openFloating(`/entrenos/${w.id}`),
    onWorkoutMenu: workoutMenu,
    onOpenActivity: (id) => openFloating(`/actividades/${id}`),
    onActivityMenu: activityMenu,
    onOpenEvent: (e) => setEditing({ kind: "event", event: e, date: e.date }),
    onOpenNote: (n) => setEditing({ kind: "note", note: n, date: n.date }),
    onOpenMetrics: (date) => openFloating(`/metricas/${date}`),
  };
  const rows = (offsets: number[], past: boolean) =>
    offsets.flatMap((n) => {
      const w = addDays(week, 7 * (past ? -n : n));
      const d = daysOf(w);
      return d ? [<WeekRow key={w} week={w} days={d} wk={totalsOf(w)} past={addDays(w, 6) < today} act={actions} />] : [];
    });

  return (
    <div className="stack cal-page">
      {relief && <TerrainBackground relief={relief} />}
      <div className="row cal-toolbar">
        <h1>
          <small>{week === startOfWeek(today) ? "Esta semana" : `Semana ${isoWeek(week)}`}</small>
          {weekRange(week, mobile ? "short" : "long")}
        </h1>
        <div className="row wk-nav">
          <button className="icon-btn" onClick={() => openWeek(addDays(week, -7))} aria-label="Semana anterior"><Icon name="left" /></button>
          <button className="icon-btn" onClick={() => openWeek(now)}>Hoy</button>
          <button className="icon-btn" onClick={() => openWeek(addDays(week, 7))} aria-label="Semana siguiente"><Icon name="right" /></button>
        </div>
        {clip && (
          <span className="muted small cal-clip">
            <span className="ellipsis">{clip.mode === "cut" ? "Cortado" : "Copiado"}: «{clip.workout.title}» · «Pegar» en un día</span>
            <button className="ghost small" onClick={() => setClip(null)} aria-label="Quitar"><Icon name="x" /></button>
          </span>
        )}
        <div className="spacer" />
        <div className="row wk-tools">
          <label className="icon-btn goto" title="Ir a fecha">
            <Icon name="calendar" /> <span>Ir a fecha</span>
            <input type="date" aria-label="Ir a fecha" onChange={(e) => e.target.value && goTo(e.target.value)} />
          </label>
          <input
            ref={fileInput}
            type="file"
            accept=".fit"
            multiple
            hidden
            onChange={(e) => {
              const files = [...(e.target.files ?? [])];
              if (files.length) upload.mutate(files);
              e.target.value = "";
            }}
          />
          <button className="icon-btn" title="Importar .fit" aria-label="Importar" onClick={() => fileInput.current?.click()} disabled={upload.isPending}>
            {upload.isPending ? "…" : <Icon name="upload" />} <span>Importar</span>
          </button>
          <button className="icon-btn" title="Sincronizar con Garmin" aria-label="Sincronizar" onClick={() => sync.mutate()} disabled={sync.isPending}>
            <Icon name="sync" className={sync.isPending ? "spin" : undefined} /> <span>Sincronizar</span>
          </button>
          <button className="icon-btn" title="Buscar entrenos y actividades" aria-label="Buscar" onClick={() => setSearching(true)}>
            <Icon name="search" /> <span>Buscar</span>
          </button>
          <button className={`icon-btn${library ? " on" : ""}`} title="Biblioteca de entrenos" aria-label="Biblioteca" aria-pressed={library} onClick={() => setLibrary((v) => !v)}>
            <Icon name="library" /> <span>Biblioteca</span>
          </button>
        </div>
      </div>
      {sync.data && (
        <span className="small muted">Garmin: {sync.data.imported} nuevas{sync.data.failed ? `, ${sync.data.failed} con error` : ""}.</span>
      )}
      {upload.data && (
        <span className="small muted">
          Importados: {upload.data.results.filter((r) => r.activityId && !r.duplicate).length} · ya estaban: {upload.data.results.filter((r) => r.duplicate).length}
          {upload.data.results.some((r) => r.error) && ` · con error: ${upload.data.results.filter((r) => r.error).map((r) => r.file).join(", ")}`}
        </span>
      )}
      <ErrorText error={chunks.find((c) => c.error)?.error ?? move.error ?? sync.error ?? upload.error ?? act.error ?? placeTemplate.error} />
      <div className={library && !mobile ? "cal-with-library" : undefined}>
        <div className="wk-main">
          {season && <SeasonStrip season={season} week={week} onWeek={openWeek} />}
          {!days && <Loading />}
          {days && (
            <>
              <WeekTotalsBar wk={totalsOf(week)} />
              <div
                onTouchStart={(e) => (touch.current = e.touches[0]?.clientX ?? null)}
                onTouchEnd={(e) => {
                  const dx = (e.changedTouches[0]?.clientX ?? 0) - (touch.current ?? 0);
                  if (touch.current != null && Math.abs(dx) > 60) openWeek(addDays(week, dx < 0 ? 7 : -7));
                  touch.current = null;
                }}
              >
                <WeekRidge week={week} days={days} today={today} selected={selected} onPick={setPicked} />
              </div>
              <div className="wk-days" key={week}>
                {days.map((d, i) => <DayColumn key={d.date} day={d} index={i} today={today} hidden={d.date < selected} act={actions} />)}
              </div>
              <h2>Después</h2>
              {rows(AFTER, false)}
              <h2>Antes</h2>
              {rows(BEFORE, true)}
              {relief && <TerrainCredit />}
            </>
          )}
        </div>
        {!mobile && library && <LibraryPanel onClose={() => setLibrary(false)} />}
      </div>
      {menu && <ContextMenu {...menu} onClose={() => setMenu(null)} />}
      {mobile && <button className="fab primary" onClick={() => setEditing({ kind: "choose", date: selected })} aria-label="Añadir entreno o evento">+</button>}
      {mobile && library && createPortal(<LibraryPanel sheet onClose={() => setLibrary(false)} />, document.body)}
      {searching && <SearchModal onClose={() => setSearching(false)} onOpenWorkout={(id) => openFloating(`/entrenos/${id}`)} onOpenActivity={(id) => openFloating(`/actividades/${id}`)} />}

      {current?.kind === "choose" && (
        <AddChooser
          date={current.date}
          days={allDays}
          onClose={close}
          onWorkout={(sport) => setEditing({ kind: "workout", date: current.date, sport })}
          onEvent={() => setEditing({ kind: "event", date: current.date })}
          onNote={() => setEditing({ kind: "note", date: current.date })}
        />
      )}
      {saving && <SaveTemplateDialog workout={saving} onClose={() => setSaving(null)} />}
      {current?.kind === "workout" && (
        <WorkoutEditor key={current.workout?.id ?? "new"} workout={current.workout} date={current.date} sport={current.sport} onClose={close} />
      )}
      {current?.kind === "event" && <EventEditor event={current.event} date={current.date} onClose={close} />}
      {current?.kind === "note" && <NoteEditor note={current.note} date={current.date} onClose={close} />}
    </div>
  );
}

/** «Añadir» como TrainingPeaks: entrenamientos (recientes y de la A a la Z) u otros (evento). */
function AddChooser(props: { date: string; days: CalendarDay[]; onClose: () => void; onWorkout: (s: Sport) => void; onEvent: () => void; onNote: () => void }) {
  const [tab, setTab] = useState<"workouts" | "library" | "other">("workouts");
  const recent = [
    ...new Set(
      props.days
        .flatMap((d) => d.workouts)
        .sort((a, b) => b.date.localeCompare(a.date))
        .map((w) => w.sport),
    ),
  ].slice(0, 5);
  const az = [...SPORTS].sort((a, b) => SPORT_LABELS[a].localeCompare(SPORT_LABELS[b], "es"));
  const row = (s: Sport) => (
    <button key={s} className="add-row" onClick={() => props.onWorkout(s)}>
      <SportDot sport={s} /> {SPORT_LABELS[s]}
    </button>
  );
  return (
    <Modal title="Añadir" onClose={props.onClose} narrow>
      <div className="stack">
        <div className="tabs" style={{ alignSelf: "center" }}>
          <button className={tab === "workouts" ? "active" : ""} onClick={() => setTab("workouts")}>Entrenamientos</button>
          <button className={tab === "library" ? "active" : ""} onClick={() => setTab("library")}>Biblioteca</button>
          <button className={tab === "other" ? "active" : ""} onClick={() => setTab("other")}>Otros</button>
        </div>
        <div className="muted" style={{ textAlign: "center" }}>{fmt.date(props.date, { day: "numeric", month: "long", year: "numeric" })}</div>
        {tab === "library" ? (
          <LibraryPicker date={props.date} onDone={props.onClose} />
        ) : tab === "workouts" ? (
          <div className="add-list">
            {recent.length > 0 && (
              <>
                <div className="add-head">Más recientes</div>
                {recent.map(row)}
                <div className="add-head">Todo A-Z</div>
              </>
            )}
            {az.map(row)}
          </div>
        ) : (
          <div className="add-list">
            <button className="add-row" onClick={props.onEvent}><Icon name="trophy" /> Evento</button>
            <button className="add-row" onClick={props.onNote}><Icon name="note" /> Nota</button>
          </div>
        )}
      </div>
    </Modal>
  );
}

/** Nota del día: para la entrenadora o la IA que lee el calendario. */
function NoteEditor({ note, date, onClose }: { note?: CalendarNote; date: string; onClose: () => void }) {
  const qc = useQueryClient();
  const [form, setForm] = useState({ date: note?.date ?? date, title: note?.title ?? "", body: note?.body ?? "" });
  const done = () => {
    void qc.invalidateQueries({ queryKey: ["calendar"] });
    onClose();
  };
  const save = useMutation({ mutationFn: () => (note ? api.notes.update(note.id, form) : api.notes.create(form)), onSuccess: done });
  const remove = useMutation({ mutationFn: () => api.notes.remove(note!.id), onSuccess: done });
  return (
    <Modal title={note ? "Editar nota" : "Añadir nota"} onClose={onClose} narrow>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <div className="row">
          <Field label="Título"><input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} required autoFocus placeholder="p. ej. Para la entrenadora" /></Field>
          <Field label="Fecha"><input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} required /></Field>
        </div>
        <Field label="Nota">
          <textarea value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} style={{ minHeight: 120 }} placeholder="Sensaciones, molestias, disponibilidad, cambios… La leen la entrenadora y la IA en el calendario." />
        </Field>
        <ErrorText error={save.error ?? remove.error} />
        <div className="row">
          <button className="primary" disabled={save.isPending || !form.title.trim()}>{note ? "Guardar" : "Añadir"}</button>
          <button type="button" onClick={onClose}>Cancelar</button>
          <div className="spacer" />
          {note && <button type="button" className="danger" onClick={() => confirm("¿Borrar la nota?") && remove.mutate()}>Borrar</button>}
        </div>
      </form>
    </Modal>
  );
}

/** Buscador de entrenos y actividades por título, descripción o notas. */
function SearchModal(props: { onClose: () => void; onOpenWorkout: (id: string) => void; onOpenActivity: (id: string) => void }) {
  const [q, setQ] = useState("");
  const text = q.trim();
  const res = useQuery({ queryKey: ["search", text], queryFn: () => api.search(text), enabled: text.length >= 2 });
  const open = (fn: () => void) => {
    props.onClose();
    fn();
  };
  return (
    <Modal title="Buscar" onClose={props.onClose} narrow>
      <div className="stack">
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Título, descripción o notas (mín. 2 letras)" />
        <ErrorText error={res.error} />
        {res.data && res.data.workouts.length + res.data.activities.length === 0 && <span className="muted small">Nada con «{text}».</span>}
        {res.data && (
          <div className="search-results">
            {res.data.workouts.map((w) => (
              <button key={w.id} className="search-row" onClick={() => open(() => props.onOpenWorkout(w.id))}>
                <SportDot sport={w.sport} />
                <span className="grow">
                  <strong>{w.title}</strong>
                  {w.description && <span className="muted small"> · {w.description.slice(0, 80)}</span>}
                </span>
                <span className="muted small">{fmt.date(w.date, { day: "numeric", month: "short", year: "numeric" })}</span>
              </button>
            ))}
            {res.data.activities.map((a) => (
              <button key={a.id} className="search-row" onClick={() => open(() => props.onOpenActivity(a.id))}>
                <SportDot sport={a.sport} />
                <span className="grow">
                  <strong>{a.title ?? activityLabel(a)}</strong> <span className="muted small">· actividad {fmt.dur(a.durationS)}</span>
                </span>
                <span className="muted small">{fmt.date(a.date, { day: "numeric", month: "short", year: "numeric" })}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </Modal>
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
    subtype: event?.subtype ?? null,
    distanceM: event?.distanceM ?? null,
    location: event?.location ?? "",
    goal: event?.goal ?? "",
    notes: event?.notes ?? "",
  });
  const set = (p: Partial<EventInput>) => setForm((f) => ({ ...f, ...p }));
  const kind = eventKind(form.sport);
  const done = () => {
    void qc.invalidateQueries({ queryKey: ["calendar"] });
    void qc.invalidateQueries({ queryKey: ["dashboard"] });
    onClose();
  };
  const save = useMutation({ mutationFn: () => (event ? api.events.update(event.id, form) : api.events.create(form)), onSuccess: done });
  const remove = useMutation({ mutationFn: () => api.events.remove(event!.id), onSuccess: done });
  const [fuel, setFuel] = useState(false);

  return (
    <Modal title={event ? "Editar evento" : "Añadir evento"} onClose={onClose} narrow>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <Field label="Título"><input value={form.name} onChange={(e) => set({ name: e.target.value })} required autoFocus /></Field>
        <div className="row">
          <Field label="Fecha del evento"><input type="date" value={form.date} onChange={(e) => set({ date: e.target.value })} required /></Field>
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
          <Field label="Tipo">
            <select value={form.sport ?? "other"} onChange={(e) => set({ sport: e.target.value as Sport, subtype: null })}>
              {EVENT_KINDS.map((k) => <option key={k.sport} value={k.sport}>{k.label}</option>)}
            </select>
          </Field>
          {kind && kind.subtypes.length > 0 && (
            <Field label="Subtipo">
              <select
                value={form.subtype ?? ""}
                onChange={(e) => {
                  const st = kind.subtypes.find((x) => x.id === e.target.value);
                  set({ subtype: st?.id ?? null, ...(st?.distanceM ? { distanceM: st.distanceM } : {}) });
                }}
              >
                <option value="">—</option>
                {kind.subtypes.map((st) => <option key={st.id} value={st.id}>{st.label}</option>)}
              </select>
            </Field>
          )}
          <Field label="Distancia (km)">
            <input type="number" step="0.1" value={form.distanceM != null ? +(form.distanceM / 1000).toFixed(3) : ""} onChange={(e) => set({ distanceM: e.target.value ? Number(e.target.value) * 1000 : null })} />
          </Field>
        </div>
        <Field label="Lugar"><input value={form.location ?? ""} onChange={(e) => set({ location: e.target.value })} /></Field>
        <Field label="Descripción"><textarea value={form.notes ?? ""} onChange={(e) => set({ notes: e.target.value })} /></Field>
        <Field label="Objetivos"><textarea value={form.goal ?? ""} onChange={(e) => set({ goal: e.target.value })} placeholder="p. ej. bajar de 1h30; ritmo 4:15/km" /></Field>
        <ErrorText error={save.error ?? remove.error} />
        <div className="row">
          <button className="primary" disabled={save.isPending || !form.name.trim()}>{event ? "Guardar" : "Añadir"}</button>
          <button type="button" onClick={onClose}>Cancelar</button>
          <div className="spacer" />
          {event && <button type="button" className="danger" onClick={() => confirm("¿Borrar el evento?") && remove.mutate()}>Borrar</button>}
        </div>
        {event && event.type === "race" && (
          <div className="row" style={{ borderTop: "1px solid var(--border)", paddingTop: 12 }}>
            <span className="muted small">Hidratos, líquido y sodio por hora y el plan minuto a minuto con tus productos.</span>
            <div className="spacer" />
            <button type="button" className="ghost" onClick={() => setFuel(true)}>Avituallamiento</button>
          </div>
        )}
      </form>
      {fuel && event && <FuelingModal eventId={event.id} title={event.name} onClose={() => setFuel(false)} />}
    </Modal>
  );
}
