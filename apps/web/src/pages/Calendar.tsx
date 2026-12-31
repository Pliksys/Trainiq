import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { EVENT_KINDS, SPORT_LABELS, activityLabel, SPORTS, addDays, eventKind, startOfWeek, type EventInput, type Sport } from "@trainiq/core";
import type { ActivitySummary, CalendarDay, CalendarNote, CalendarResponse, CalendarWorkout, TrainingEvent, Workout } from "@trainiq/client";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router";
import { createPortal } from "react-dom";
import { api } from "../api";
import { ActivityCard, ContextMenu, MetricsCard, WeekSummary, WorkoutCard, type MenuItem } from "../components/CalendarParts";
import { EventCard } from "../components/EventCard";
import { FuelingModal } from "../components/Fueling";
import { NoteCard } from "../components/NoteCard";
import { MobileCalendar } from "../components/MobileCalendar";
import { LibraryPanel, LibraryPicker, SaveTemplateDialog, TEMPLATE_DRAG } from "../components/Library";
import { WorkoutEditor } from "../components/WorkoutEditor";
import { MOBILE, useMediaQuery } from "../useMediaQuery";
import { ErrorText, Field, Loading, Modal, SportDot, fmt } from "../components/ui";
import { Icon } from "../components/Icon";
import { TerrainBackground, TerrainCredit, useTerrain } from "../components/home/Terrain";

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
  | { kind: "note"; note?: CalendarNote; date: string }
  | { kind: "choose"; date: string };

export function CalendarPage() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  // Entrenos y actividades se abren en una ventana flotante sobre el calendario (la URL cambia igual).
  const openFloating = (path: string) => navigate(path, { state: { background: location } });
  const [params, setParams] = useSearchParams();
  const [month, setMonth] = useState(() => monthStart(params.get("d") ?? new Date().toISOString().slice(0, 10)));
  const [editing, setEditing] = useState<Editing | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  // Portapapeles del calendario (clic derecho → Cortar/Copiar, y Pegar en un día).
  const [clip, setClip] = useState<{ mode: "cut" | "copy"; workout: CalendarWorkout } | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null);
  const [searching, setSearching] = useState(false);
  const [library, setLibrary] = useState(false);
  const [saving, setSaving] = useState<CalendarWorkout | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const mobile = useMediaQuery(MOBILE);
  const { relief } = useTerrain();
  const root = useRef<HTMLDivElement>(null);

  const from = startOfWeek(month);
  const to = addDays(startOfWeek(addDays(addMonths(month, 1), -1)), 6);
  const cal = useQuery({ queryKey: ["calendar", from, to], queryFn: () => api.calendar(from, to), enabled: mobile });

  // Escritorio: semanas sin fin (como TrainingPeaks web). Se cargan bloques de 4 semanas
  // alrededor de la semana inicial y se añaden más al acercarse arriba o abajo.
  const [anchor] = useState(() => startOfWeek(params.get("d") ?? new Date().toISOString().slice(0, 10)));
  const [span, setSpan] = useState({ before: 2, after: 3 });
  const starts = useMemo(() => {
    const out: string[] = [];
    for (let i = -span.before; i < span.after; i++) out.push(addDays(anchor, i * CHUNK));
    return out;
  }, [anchor, span]);
  const chunks = useQueries({
    queries: mobile ? [] : starts.map((f) => ({ queryKey: ["calendar", f, addDays(f, CHUNK - 1)], queryFn: () => api.calendar(f, addDays(f, CHUNK - 1)) })),
  });
  const loadingMore = chunks.some((c) => c.isPending);
  const desk = useMemo(
    () => mergeCalendars(chunks.filter((c) => c.data).map((c) => c.data!), anchor),
    [chunks.map((c) => c.dataUpdatedAt).join()], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const [visibleMonth, setVisibleMonth] = useState(month);
  const [pendingWeek, setPendingWeek] = useState<string | null>(anchor);
  const keep = useRef<{ date: string; top: number } | null>(null);
  const cover = (date: string) => {
    const k = Math.floor((Date.parse(date) - Date.parse(anchor)) / 86_400_000 / CHUNK);
    setSpan((sp) => ({ before: Math.max(sp.before, -k + 1), after: Math.max(sp.after, k + 2) }));
  };
  const weekTop = (date: string) => document.getElementById(`wk-${date}`)?.getBoundingClientRect().top;
  const STICKY = window.innerWidth > 960 ? 164 : 104; // menú, barra y cabecera fijas
  // Ir a la semana pendiente (al abrir, «Hoy», «Ir a fecha», flechas) cuando esté pintada.
  useLayoutEffect(() => {
    if (mobile || !pendingWeek || !desk) return;
    const top = weekTop(pendingWeek);
    if (top == null) return;
    window.scrollTo({ top: Math.max(0, window.scrollY + top - STICKY) });
    // Referencia para que, al cargar semanas por arriba, se quede en esta.
    keep.current = { date: pendingWeek, top: STICKY };
    setVisibleMonth(monthStart(addDays(pendingWeek, 3)));
    // Si aún no hay página suficiente para llegar, se reintenta al cargar más semanas.
    if (Math.abs((weekTop(pendingWeek) ?? STICKY) - STICKY) < 2 || !loadingMore) setPendingWeek(null);
  }, [desk, pendingWeek, mobile, loadingMore]);
  // El navegador no debe recolocar la vista por su cuenta al añadir semanas (lo hacemos aquí).
  useEffect(() => {
    if (mobile) return;
    const root = document.documentElement;
    root.style.overflowAnchor = "none";
    return () => {
      root.style.overflowAnchor = "";
    };
  }, [mobile]);
  // Al añadir semanas por arriba o abrir la biblioteca (cambia el alto de las semanas), la vista se queda donde estaba.
  useLayoutEffect(() => {
    if (mobile || !keep.current || pendingWeek) return;
    const top = weekTop(keep.current.date);
    if (top != null && Math.abs(top - keep.current.top) > 1) window.scrollBy(0, top - keep.current.top);
  }, [desk?.from, library]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (mobile) return;
    const onScroll = () => {
      if (!desk) return;
      // Semana de arriba: marca el mes del título y sirve de referencia al cargar más.
      for (const d of desk.days) {
        if (new Date(`${d.date}T12:00:00Z`).getUTCDay() !== 1) continue;
        const el = document.getElementById(`wk-${d.date}`);
        const r = el?.getBoundingClientRect();
        if (r && r.bottom > STICKY + 60) {
          keep.current = { date: d.date, top: r.top };
          const m = monthStart(addDays(d.date, 3));
          setVisibleMonth((v) => (v === m ? v : m));
          break;
        }
      }
      if (loadingMore || pendingWeek) return;
      if (window.scrollY < 500) setSpan((sp) => ({ ...sp, before: sp.before + 1 }));
      else if (window.innerHeight + window.scrollY > document.documentElement.scrollHeight - 900) setSpan((sp) => ({ ...sp, after: sp.after + 1 }));
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [desk, loadingMore, pendingWeek, mobile]);
  // Cada semana (en el móvil, cada día) entra animada la primera vez que se ve.
  const painted = mobile ? cal.data : desk;
  useLayoutEffect(() => {
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        (e.target as HTMLElement).dataset.seen = "";
        io.unobserve(e.target);
      }
    });
    root.current?.querySelectorAll<HTMLElement>(".cal-day:not([data-seen]), .cal-week:not([data-seen]), .agenda-day:not([data-seen])").forEach((el) => {
      // Lo que ya está en pantalla, sin esperar al observador: con el equipo ocupado tarda en avisar.
      const r = el.getBoundingClientRect();
      if (r.bottom > 0 && r.top < window.innerHeight) el.dataset.seen = "";
      else io.observe(el);
    });
    return () => io.disconnect();
  }, [painted]);
  const goWeek = (date: string) => {
    cover(date);
    setPendingWeek(startOfWeek(date));
  };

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

  const thisMonth = () => {
    setFocus(null);
    setMonth(monthStart(new Date().toISOString().slice(0, 10)));
  };
  const [focus, setFocus] = useState<string | null>(null);
  const goTo = (date: string) => {
    setFocus(date);
    setMonth(monthStart(date));
  };

  return (
    <div className="stack cal-page" ref={root}>
      {relief && <TerrainBackground relief={relief} />}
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
              onOpenWorkout={(w) => openFloating(`/entrenos/${w.id}`)}
              onOpenEvent={(e) => setEditing({ kind: "event", event: e, date: e.date })}
              onOpenNote={(n) => setEditing({ kind: "note", note: n, date: n.date })}
              onOpenActivity={(id) => openFloating(`/actividades/${id}`)}
              focus={focus}
              onGoTo={goTo}
              onSync={() => sync.mutate()}
              syncing={sync.isPending}
              onSearch={() => setSearching(true)}
              onLibrary={() => setLibrary(true)}
            />
          )}
        </>
      )}
      {!mobile && (
      <>
      <div className="row cal-toolbar">
        <h1 key={visibleMonth} className="cal-month">{monthTitle(visibleMonth)}</h1>
        <button onClick={() => goWeek(new Date().toISOString().slice(0, 10))}>Hoy</button>
        <button className="ghost" onClick={() => goWeek(addMonths(visibleMonth, -1))} aria-label="Mes anterior"><Icon name="left" /></button>
        <button className="ghost" onClick={() => goWeek(addMonths(visibleMonth, 1))} aria-label="Mes siguiente"><Icon name="right" /></button>
        <label className="icon-btn goto" title="Ir a fecha">
          <Icon name="calendar" /> <span>Ir a fecha</span>
          <input type="date" onChange={(e) => e.target.value && goWeek(e.target.value)} />
        </label>
        {clip && (
          <span className="muted small cal-clip">
            <span className="ellipsis">{clip.mode === "cut" ? "Cortado" : "Copiado"}: «{clip.workout.title}» · clic derecho en un día → Pegar</span>
            <button className="ghost small" onClick={() => setClip(null)} aria-label="Quitar"><Icon name="x" /></button>
          </span>
        )}
        <div className="spacer" />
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
        <button className="icon-btn" title="Importar .fit" onClick={() => fileInput.current?.click()} disabled={upload.isPending}>
          {upload.isPending ? "…" : <Icon name="upload" />} <span>Importar</span>
        </button>
        <button className="icon-btn" title="Sincronizar con Garmin" onClick={() => sync.mutate()} disabled={sync.isPending}>
          <Icon name="sync" className={sync.isPending ? "spin" : undefined} /> <span>Sincronizar</span>
        </button>
        <button className="icon-btn" title="Buscar entrenos y actividades" onClick={() => setSearching(true)}>
          <Icon name="search" /> <span>Buscar</span>
        </button>
        <button className={`icon-btn${library ? " on" : ""}`} title="Biblioteca de entrenos" aria-pressed={library} onClick={() => setLibrary((v) => !v)}>
          <Icon name="library" /> <span>Biblioteca</span>
        </button>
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
      <div className={library ? "cal-with-library" : undefined}>
      {!desk && <Loading />}
      {desk && (
        <div className="cal cal-continuous">
          {WEEKDAYS.map((d) => <div key={d} className="cal-head">{d}</div>)}
          <div className="cal-head">Resumen</div>
          {chunk(desk.days, 7).map((week) => [
            ...week.map((day, i) => (
              <DayCell
                key={day.date}
                weekAnchor={i === 0 ? `wk-${day.date}` : undefined}
                index={i}
                day={day}
                today={desk.today}
                inMonth={day.date.slice(0, 7) === visibleMonth.slice(0, 7)}
                isDrop={dropTarget === day.date}
                cutId={clip?.mode === "cut" ? clip.workout.id : null}
                canPaste={!!clip}
                onDragOver={() => setDropTarget(day.date)}
                onDragLeave={() => setDropTarget((t) => (t === day.date ? null : t))}
                onDrop={(id) => {
                  setDropTarget(null);
                  move.mutate({ id, date: day.date });
                }}
                onDropTemplate={(id) => {
                  setDropTarget(null);
                  placeTemplate.mutate({ id, date: day.date });
                }}
                onAdd={() => setEditing({ kind: "choose", date: day.date })}
                onPaste={() => act.mutate({ kind: "paste", date: day.date })}
                onDayMenu={(x, y) => dayMenu(day.date, x, y)}
                onOpenWorkout={(w) => openFloating(`/entrenos/${w.id}`)}
                onWorkoutMenu={workoutMenu}
                onOpenEvent={(e) => setEditing({ kind: "event", event: e, date: e.date })}
                onOpenNote={(n) => setEditing({ kind: "note", note: n, date: n.date })}
                onOpenActivity={(id) => openFloating(`/actividades/${id}`)}
                onActivityMenu={(a, x, y) => activityMenu(a, x, y, day.workouts)}
                onOpenMetrics={() => openFloating(`/metricas/${day.date}`)}
              />
            )),
            <WeekSummary key={`w-${week[0]!.date}`} wk={desk.weeks[week[0]!.date]} />,
          ])}
        </div>
      )}
      {!mobile && library && <LibraryPanel onClose={() => setLibrary(false)} />}
      </div>
      {desk && loadingMore && <div className="muted small" style={{ textAlign: "center" }}>Cargando…</div>}
      {relief && desk && <TerrainCredit />}
      {menu && <ContextMenu {...menu} onClose={() => setMenu(null)} />}
      </>
      )}
      {mobile && library && createPortal(<LibraryPanel sheet onClose={() => setLibrary(false)} />, document.body)}
      {searching && <SearchModal onClose={() => setSearching(false)} onOpenWorkout={(id) => openFloating(`/entrenos/${id}`)} onOpenActivity={(id) => openFloating(`/actividades/${id}`)} />}

      {current?.kind === "choose" && (
        <AddChooser
          date={current.date}
          days={cal.data?.days ?? []}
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

/** Bloques de días que se cargan a la vez en el calendario continuo. */
const CHUNK = 28;

/**
 * Une los bloques cargados en una sola respuesta ordenada. Solo el tramo continuo que
 * contiene `anchor` (un bloque lejano puede llegar antes que los de en medio).
 */
function mergeCalendars(parts: CalendarResponse[], anchor: string): CalendarResponse | null {
  if (!parts.length) return null;
  const days = new Map<string, CalendarDay>();
  const weeks: CalendarResponse["weeks"] = {};
  for (const p of parts) {
    for (const d of p.days) days.set(d.date, d);
    Object.assign(weeks, p.weeks);
  }
  if (!days.has(anchor)) return null;
  let from = anchor;
  while (days.has(addDays(from, -1))) from = addDays(from, -1);
  const out: CalendarDay[] = [];
  for (let d = from; days.has(d); d = addDays(d, 1)) out.push(days.get(d)!);
  return { from: out[0]!.date, to: out.at(-1)!.date, today: parts[0]!.today, days: out, weeks };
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
  /** id de la primera celda de cada semana (para desplazarse a ella). */
  weekAnchor?: string;
  /** Columna (0 a 6): la entrada va de lunes a domingo. */
  index: number;
  day: CalendarDay;
  today: string;
  inMonth: boolean;
  isDrop: boolean;
  cutId: string | null;
  canPaste: boolean;
  onDragOver: () => void;
  onDragLeave: () => void;
  onDrop: (workoutId: string) => void;
  onDropTemplate: (templateId: string) => void;
  onAdd: () => void;
  onPaste: () => void;
  onDayMenu: (x: number, y: number) => void;
  onOpenWorkout: (w: CalendarWorkout) => void;
  onWorkoutMenu: (w: CalendarWorkout, x: number, y: number) => void;
  onOpenEvent: (e: TrainingEvent) => void;
  onOpenNote: (n: CalendarNote) => void;
  onOpenActivity: (id: string) => void;
  onActivityMenu: (a: ActivitySummary, x: number, y: number) => void;
  onOpenMetrics: () => void;
}) {
  const { day } = props;
  const isToday = day.date === props.today;
  return (
    <div
      id={props.weekAnchor}
      style={{ "--i": props.index } as CSSProperties}
      className={`cal-day${props.inMonth ? "" : " other-month"}${isToday ? " today" : ""}${props.isDrop ? " drop" : ""}`}
      onDragOver={(e) => {
        e.preventDefault();
        props.onDragOver();
      }}
      onDragLeave={props.onDragLeave}
      onDrop={(e) => {
        e.preventDefault();
        const id = e.dataTransfer.getData("text/workout");
        if (id) props.onDrop(id);
        const tpl = e.dataTransfer.getData(TEMPLATE_DRAG);
        if (tpl) props.onDropTemplate(tpl);
      }}
      onContextMenu={(e) => {
        if ((e.target as HTMLElement).closest(".cc, .ev")) return;
        e.preventDefault();
        props.onDayMenu(e.clientX, e.clientY);
      }}
    >
      <div className={`daynum${isToday ? " is-today" : ""}`}>
        {isToday ? `Hoy ${Number(day.date.slice(8))}` : day.date.endsWith("-01") ? fmt.date(day.date, { day: "numeric", month: "short" }).replace(".", "") : Number(day.date.slice(8))}
      </div>
      {day.metrics && <MetricsCard m={day.metrics} onOpen={props.onOpenMetrics} />}
      {day.events.map((e) => (
        <EventCard key={e.id} e={e} today={props.today} onOpen={() => props.onOpenEvent(e)} />
      ))}
      {day.notes.map((n) => (
        <NoteCard key={n.id} n={n} onOpen={() => props.onOpenNote(n)} />
      ))}
      {day.workouts.map((w) => (
        <WorkoutCard key={w.id} w={w} cut={props.cutId === w.id} onOpen={() => props.onOpenWorkout(w)} onMenu={(x, y) => props.onWorkoutMenu(w, x, y)} />
      ))}
      {day.activities.map((a) => (
        <ActivityCard key={a.id} a={a} onOpen={() => props.onOpenActivity(a.id)} onMenu={(x, y) => props.onActivityMenu(a, x, y)} />
      ))}
      {/* «+» al pasar el ratón por el día (y «Pegar» si hay algo copiado), como en TrainingPeaks. */}
      <div className="add-box">
        <button onClick={props.onAdd} title="Añadir entreno o evento" aria-label="Añadir">+</button>
        {props.canPaste && (
          <button onClick={props.onPaste} title="Pegar aquí" className="small">
            Pegar
          </button>
        )}
      </div>
    </div>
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
