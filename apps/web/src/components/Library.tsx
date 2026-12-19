import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { SPORT_LABELS, workoutContentLines, type Sport, type Step } from "@trainiq/core";
import type { Workout, WorkoutTemplate } from "@trainiq/client";
import { api } from "../api";
import { ErrorText, Loading, Modal, SportDot, fmt } from "./ui";

/**
 * Biblioteca de entrenos: plantillas en carpetas que se arrastran a un día del calendario
 * (o se ponen con «Añadir» → «Biblioteca»), y «Guardar en la biblioteca» desde un entreno.
 */

const NO_FOLDER = "Sin carpeta";

/** Lo que se arrastra desde el panel: el día lo pone en el calendario. */
export const TEMPLATE_DRAG = "text/template";

const summary = (t: WorkoutTemplate) =>
  [
    t.estimate.durationS ? fmt.dur(t.estimate.durationS) : null,
    t.estimate.distanceM ? fmt.dist(t.estimate.distanceM) : null,
    t.estimate.tss ? `${Math.round(t.estimate.tss)} TSS` : null,
    t.strength?.blocks.length ? `${t.strength.blocks.reduce((n, b) => n + b.exercises.length, 0)} ejercicios` : null,
  ]
    .filter(Boolean)
    .join(" · ");

/** Perfil de intensidad en barras (como en la tarjeta del calendario), si hay pasos. */
function MiniBars({ t }: { t: WorkoutTemplate }) {
  if (!t.structure?.items.length) return null;
  const steps: Step[] = t.structure.items.flatMap((it) => (it.type === "step" ? [it] : Array.from({ length: it.count }, () => it.steps).flat()));
  const len = (s: Step) => (s.duration.type === "time" ? s.duration.seconds : s.duration.type === "distance" ? s.duration.meters / 3 : 120);
  const total = steps.reduce((n, s) => n + len(s), 0) || 1;
  const hi = (s: Step) => (s.target ? (s.target.low + s.target.high) / 2 : 0.6);
  const max = Math.max(...steps.map(hi), 1);
  return (
    <div className="tpl-bars">
      {steps.map((s, i) => (
        <i key={i} style={{ width: `${(len(s) / total) * 100}%`, height: `${Math.max(25, (hi(s) / max) * 100)}%`, opacity: s.kind === "active" ? 1 : 0.5 }} />
      ))}
    </div>
  );
}

function useTemplates() {
  return useQuery({ queryKey: ["templates"], queryFn: api.templates.list });
}

function useSchedule(onDone?: (w: Workout) => void) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, date }: { id: string; date: string }) => api.templates.schedule(id, date),
    onSuccess: (w) => {
      for (const k of ["calendar", "dashboard", "templates", "week"]) void qc.invalidateQueries({ queryKey: [k] });
      onDone?.(w);
    },
  });
}

/** Filtro por texto y deporte, agrupado por carpeta (sin carpeta, al final). */
function useFiltered(list: WorkoutTemplate[] | undefined, text: string, sport: Sport | null) {
  return useMemo(() => {
    const q = text.trim().toLocaleLowerCase("es");
    const items = (list ?? []).filter((t) => (!sport || t.sport === sport) && (!q || `${t.title} ${t.description ?? ""} ${t.folder ?? ""}`.toLocaleLowerCase("es").includes(q)));
    const groups = new Map<string, WorkoutTemplate[]>();
    for (const t of items) {
      const k = t.folder ?? NO_FOLDER;
      groups.set(k, [...(groups.get(k) ?? []), t]);
    }
    return [...groups].sort(([a], [b]) => (a === NO_FOLDER ? 1 : b === NO_FOLDER ? -1 : a.localeCompare(b, "es")));
  }, [list, text, sport]);
}

function Filters(props: { list: WorkoutTemplate[]; text: string; setText: (s: string) => void; sport: Sport | null; setSport: (s: Sport | null) => void }) {
  const sports = [...new Set(props.list.map((t) => t.sport))];
  return (
    <>
      <input type="search" placeholder="Buscar plantilla…" value={props.text} onChange={(e) => props.setText(e.target.value)} aria-label="Buscar plantilla" />
      {sports.length > 1 && (
        <div className="row" style={{ gap: 4, flexWrap: "wrap" }}>
          <button className={`pill zw-chip ${!props.sport ? "on" : ""}`} onClick={() => props.setSport(null)}>Todos</button>
          {sports.map((s) => (
            <button key={s} className={`pill zw-chip ${props.sport === s ? "on" : ""}`} onClick={() => props.setSport(s)}>
              <SportDot sport={s} />
              {SPORT_LABELS[s]}
            </button>
          ))}
        </div>
      )}
    </>
  );
}

/** Panel lateral del calendario (o, en el móvil, una hoja a pantalla completa: `sheet`). */
export function LibraryPanel({ onClose, sheet = false }: { onClose: () => void; sheet?: boolean }) {
  const list = useTemplates();
  const [text, setText] = useState("");
  const [sport, setSport] = useState<Sport | null>(null);
  const [closed, setClosed] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState<WorkoutTemplate | null>(null);
  const groups = useFiltered(list.data, text, sport);
  return (
    <aside className={`library stack${sheet ? " library-sheet" : ""}`} aria-label="Biblioteca de entrenos">
      <div className="row">
        <h2 style={{ margin: 0 }}>📚 Biblioteca</h2>
        <div className="spacer" />
        <button className="ghost" onClick={onClose} aria-label="Cerrar la biblioteca">✕</button>
      </div>
      {list.isLoading && <Loading />}
      <ErrorText error={list.error} />
      {list.data && list.data.length === 0 && (
        <p className="muted small" style={{ margin: 0 }}>
          Aún no tienes plantillas. Clic derecho en un entreno del calendario (o «Guardar en la biblioteca» en el entreno) para guardar el primero.
        </p>
      )}
      {list.data && list.data.length > 0 && (
        <>
          <Filters list={list.data} text={text} setText={setText} sport={sport} setSport={setSport} />
          <div className="library-list stack">
            {groups.map(([folder, items]) => (
              <div key={folder} className="stack" style={{ gap: 6 }}>
                <button
                  className="ghost tpl-folder"
                  onClick={() => setClosed((s) => (s.has(folder) ? new Set([...s].filter((x) => x !== folder)) : new Set([...s, folder])))}
                  aria-expanded={!closed.has(folder)}
                >
                  {closed.has(folder) ? "▸" : "▾"} {folder === NO_FOLDER ? folder : `📁 ${folder}`} <span className="muted small">{items.length}</span>
                </button>
                {!closed.has(folder) &&
                  items.map((t) => (
                    <div
                      key={t.id}
                      className={`tpl sport-${t.sport}`}
                      draggable={!sheet}
                      onDragStart={(e) => {
                        e.dataTransfer.setData(TEMPLATE_DRAG, t.id);
                        e.dataTransfer.effectAllowed = "copy";
                      }}
                      onClick={() => setOpen(t)}
                      title={sheet ? undefined : "Arrastra a un día del calendario"}
                    >
                      <strong>{t.title}</strong>
                      <span className="muted small">{summary(t)}{t.uses ? ` · usada ${t.uses} ${t.uses === 1 ? "vez" : "veces"}` : ""}</span>
                      <MiniBars t={t} />
                    </div>
                  ))}
              </div>
            ))}
            {!groups.length && <span className="muted small">Nada con ese filtro.</span>}
          </div>
          <span className="muted small">{sheet ? "Toca una plantilla para verla" : "Arrastra una plantilla a un día. Clic para verla"}, ponerla en una fecha, cambiarle el nombre o la carpeta, o borrarla.</span>
        </>
      )}
      {/* Fuera del panel (sticky): si no, la barra del calendario taparía la ventana. */}
      {open && createPortal(<TemplateModal key={open.id} t={open} onClose={() => setOpen(null)} />, document.body)}
    </aside>
  );
}

/** Pasos o ejercicios de la plantilla, en texto. */
function TemplateContent({ t }: { t: WorkoutTemplate }) {
  const lines = workoutContentLines(t);
  if (!lines.length) return null;
  return (
    <ol className="small" style={{ margin: 0, paddingLeft: 20 }}>
      {lines.map((l, i) => <li key={i}>{l}</li>)}
    </ol>
  );
}

/** Folders existentes (para el desplegable al guardar o mover). */
function FolderInput({ value, onChange, list }: { value: string; onChange: (v: string) => void; list: WorkoutTemplate[] | undefined }) {
  const folders = [...new Set((list ?? []).map((t) => t.folder).filter((f): f is string => !!f))].sort((a, b) => a.localeCompare(b, "es"));
  const input = useRef<HTMLInputElement>(null);
  const [creating, setCreating] = useState(false);
  return (
    <div className="stack" style={{ gap: 6 }}>
      <input
        ref={input}
        list={creating ? undefined : "tpl-folders"}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={creating ? "Nombre de la carpeta nueva" : "Sin carpeta (escribe una para crearla)"}
        maxLength={80}
      />
      <datalist id="tpl-folders">{folders.map((f) => <option key={f} value={f} />)}</datalist>
      {/* Las carpetas no existen aparte: se crean al dar a una plantilla un nombre de carpeta nuevo. */}
      <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
        <button
          type="button"
          className="pill tpl-folder-chip new"
          onClick={() => {
            setCreating(true);
            onChange("");
            input.current?.focus();
          }}
        >
          ＋ Nueva carpeta
        </button>
        {folders.map((f) => (
          <button
            key={f}
            type="button"
            className={`pill tpl-folder-chip${value.trim() === f ? " on" : ""}`}
            onClick={() => {
              setCreating(false);
              onChange(value.trim() === f ? "" : f);
            }}
          >
            📁 {f}
          </button>
        ))}
      </div>
    </div>
  );
}

function TemplateModal({ t, onClose }: { t: WorkoutTemplate; onClose: () => void }) {
  const qc = useQueryClient();
  const list = useTemplates();
  const [title, setTitle] = useState(t.title);
  const [folder, setFolder] = useState(t.folder ?? "");
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [placed, setPlaced] = useState<string | null>(null);
  const schedule = useSchedule((w) => setPlaced(w.date));
  const save = useMutation({
    mutationFn: () => api.templates.update(t.id, { title: title.trim(), folder: folder.trim() || null }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["templates"] }),
  });
  const remove = useMutation({
    mutationFn: () => api.templates.remove(t.id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["templates"] });
      onClose();
    },
  });
  const dirty = title.trim() !== t.title || (folder.trim() || null) !== t.folder;
  return (
    <Modal title={<span className={`row sport-${t.sport}`} style={{ gap: 8 }}><SportDot sport={t.sport} />{t.title}</span>} onClose={onClose} narrow>
      <div className="stack">
        <span className="muted">{SPORT_LABELS[t.sport]} · {summary(t) || "sin duración"}</span>
        <TemplateContent t={t} />
        {t.description && <p className="small" style={{ margin: 0, whiteSpace: "pre-wrap" }}>{t.description}</p>}
        <div className="row" style={{ gap: 8, alignItems: "flex-end" }}>
          <label className="field" style={{ flex: 1 }}>Poner en el calendario<input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
          <button className="primary" disabled={!date || schedule.isPending} onClick={() => schedule.mutate({ id: t.id, date })}>Añadir</button>
        </div>
        {placed && <span className="small" style={{ color: "var(--ok)" }}>✓ Añadido el {fmt.date(placed, { day: "numeric", month: "long" })}.</span>}
        <label className="field">Nombre<input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} /></label>
        <label className="field">Carpeta<FolderInput value={folder} onChange={setFolder} list={list.data} /></label>
        <div className="row">
          <button className="danger" onClick={() => confirm(`¿Borrar la plantilla «${t.title}»? Los entrenos ya puestos no cambian.`) && remove.mutate()}>Borrar</button>
          <div className="spacer" />
          <button disabled={!dirty || !title.trim() || save.isPending} onClick={() => save.mutate()}>{save.isSuccess && !dirty ? "Guardado" : "Guardar cambios"}</button>
        </div>
        <span className="muted small">Para cambiar los pasos: ponla en un día, edita el entreno y vuelve a guardarlo en la biblioteca.</span>
        <ErrorText error={schedule.error ?? save.error ?? remove.error} />
      </div>
    </Modal>
  );
}

/** «Guardar en la biblioteca» de un entreno del calendario. */
export function SaveTemplateDialog({ workout, onClose }: { workout: Pick<Workout, "id" | "title" | "sport">; onClose: () => void }) {
  const qc = useQueryClient();
  const list = useTemplates();
  const [title, setTitle] = useState(workout.title);
  const [folder, setFolder] = useState("");
  const save = useMutation({
    mutationFn: () => api.templates.fromWorkout(workout.id, { title: title.trim(), folder: folder.trim() || null }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["templates"] });
      onClose();
    },
  });
  return (
    <Modal title="Guardar en la biblioteca" onClose={onClose} narrow>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          if (title.trim()) save.mutate();
        }}
      >
        <label className="field">Nombre<input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} autoFocus /></label>
        <label className="field">Carpeta<FolderInput value={folder} onChange={setFolder} list={list.data} /></label>
        <span className="muted small">
          Se guardan los pasos (o los ejercicios), la descripción y las notas. Las intensidades van relativas a tu umbral: la duración y el TSS se recalculan
          al ponerla en un día. Si luego cambias este entreno, la plantilla no cambia.
        </span>
        <ErrorText error={save.error} />
        <div className="row">
          <div className="spacer" />
          <button type="button" onClick={onClose}>Cancelar</button>
          <button className="primary" type="submit" disabled={!title.trim() || save.isPending}>Guardar</button>
        </div>
      </form>
    </Modal>
  );
}

/** Pestaña «Biblioteca» de «Añadir»: elegir una plantilla para ese día. */
export function LibraryPicker({ date, onDone }: { date: string; onDone: () => void }) {
  const list = useTemplates();
  const [text, setText] = useState("");
  const [sport, setSport] = useState<Sport | null>(null);
  const groups = useFiltered(list.data, text, sport);
  const schedule = useSchedule(onDone);
  if (list.isLoading) return <Loading />;
  if (!list.data?.length) return <p className="muted small" style={{ textAlign: "center" }}>Aún no tienes plantillas. Guarda un entreno con clic derecho → «Guardar en la biblioteca».</p>;
  return (
    <div className="stack">
      <Filters list={list.data} text={text} setText={setText} sport={sport} setSport={setSport} />
      <div className="add-list">
        {groups.map(([folder, items]) => [
          <div key={`h-${folder}`} className="add-head">{folder}</div>,
          ...items.map((t) => (
            <button key={t.id} className="add-row" disabled={schedule.isPending} onClick={() => schedule.mutate({ id: t.id, date })}>
              <SportDot sport={t.sport} />
              <span className="stack" style={{ gap: 0 }}>
                <span>{t.title}</span>
                <span className="muted small">{summary(t)}</span>
              </span>
            </button>
          )),
        ])}
      </div>
      <ErrorText error={schedule.error} />
    </div>
  );
}
