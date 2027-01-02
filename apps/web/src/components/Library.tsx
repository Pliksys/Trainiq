import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { SPORTS, SPORT_LABELS, estimateStructure, isEndurance, workoutContentLines, type Sport, type Step, type StrengthWorkout, type WorkoutStructure } from "@trainiq/core";
import type { TemplateFolder, Workout, WorkoutTemplate } from "@trainiq/client";
import { api } from "../api";
import { DurationInput, NumberInput } from "./inputs";
import { StrengthBuilder } from "./StrengthBuilder";
import { StructureBuilder, defaultStructure } from "./StructureBuilder";
import { ErrorText, Field, Loading, Modal, SportDot, fmt } from "./ui";
import { Icon, sportIcon } from "./Icon";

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

function useFolders() {
  return useQuery({ queryKey: ["templates", "folders"], queryFn: api.templates.folders });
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
function useFiltered(list: WorkoutTemplate[] | undefined, text: string, sport: Sport | null, folders: TemplateFolder[] = []) {
  return useMemo(() => {
    const q = text.trim().toLocaleLowerCase("es");
    const items = (list ?? []).filter((t) => (!sport || t.sport === sport) && (!q || `${t.title} ${t.description ?? ""} ${t.folder ?? ""}`.toLocaleLowerCase("es").includes(q)));
    // Sin filtro salen también las carpetas vacías.
    const groups = new Map<string, WorkoutTemplate[]>(!q && !sport ? folders.map((f) => [f.name, []]) : []);
    for (const t of items) {
      const k = t.folder ?? NO_FOLDER;
      groups.set(k, [...(groups.get(k) ?? []), t]);
    }
    return [...groups].sort(([a], [b]) => (a === NO_FOLDER ? 1 : b === NO_FOLDER ? -1 : a.localeCompare(b, "es")));
  }, [list, text, sport, folders]);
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
  const qc = useQueryClient();
  const list = useTemplates();
  const folders = useFolders();
  const [text, setText] = useState("");
  const [sport, setSport] = useState<Sport | null>(null);
  const [closed, setClosed] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState<WorkoutTemplate | null>(null);
  /** Editor de plantilla: nueva (con carpeta opcional) o una existente. */
  const [editing, setEditing] = useState<{ template?: WorkoutTemplate; folder?: string } | null>(null);
  const [menu, setMenu] = useState<string | null>(null);
  /** Diálogo de carpeta: crear (from = null) o cambiar de nombre. */
  const [naming, setNaming] = useState<{ from: string | null } | null>(null);
  const [removing, setRemoving] = useState<TemplateFolder | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const groups = useFiltered(list.data, text, sport, folders.data);
  const countOf = (name: string) => folders.data?.find((f) => f.name === name)?.count ?? 0;
  const move = useMutation({
    mutationFn: ({ id, folder }: { id: string; folder: string | null }) => api.templates.update(id, { folder }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["templates"] }),
  });
  const empty = list.data?.length === 0;
  return (
    <aside className={`library stack${sheet ? " library-sheet" : ""}`} aria-label="Biblioteca de entrenos">
      <div className="row">
        <h2 style={{ margin: 0 }}><Icon name="library" /> Biblioteca</h2>
        <div className="spacer" />
        <button className="ghost" onClick={onClose} aria-label="Cerrar la biblioteca"><Icon name="x" /></button>
      </div>
      {list.isLoading && <Loading />}
      <ErrorText error={list.error ?? folders.error ?? move.error} />
      {list.data && (
        <>
          <Filters list={list.data} text={text} setText={setText} sport={sport} setSport={setSport} />
          <div className="row" style={{ gap: 8 }}>
            <button className="primary" onClick={() => setEditing({})}><Icon name="plus" /> Nueva plantilla</button>
            <button onClick={() => setNaming({ from: null })}><Icon name="plus" /> Nueva carpeta</button>
          </div>
          {empty && (
            <p className="muted small" style={{ margin: 0 }}>
              Aún no tienes plantillas: crea una desde cero o guarda un entreno del calendario (clic derecho o «Guardar en la biblioteca»).
            </p>
          )}
          <div className="library-list stack">
            {groups.map(([folder, items]) => (
              <div
                key={folder}
                className={`stack tpl-group${over === folder ? " over" : ""}`}
                style={{ gap: 6 }}
                onDragOver={(e) => {
                  if (!e.dataTransfer.types.includes(TEMPLATE_DRAG)) return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = "move";
                  setOver(folder);
                }}
                onDragLeave={() => setOver((o) => (o === folder ? null : o))}
                onDrop={(e) => {
                  const id = e.dataTransfer.getData(TEMPLATE_DRAG);
                  setOver(null);
                  if (!id) return;
                  e.preventDefault();
                  const target = folder === NO_FOLDER ? null : folder;
                  if (list.data?.find((t) => t.id === id)?.folder !== target) move.mutate({ id, folder: target });
                }}
              >
                <div className="row" style={{ gap: 4, position: "relative" }}>
                  <button
                    className="ghost tpl-folder"
                    onClick={() => setClosed((s) => (s.has(folder) ? new Set([...s].filter((x) => x !== folder)) : new Set([...s, folder])))}
                    aria-expanded={!closed.has(folder)}
                  >
                    <Icon name={closed.has(folder) ? "right" : "down"} /> {folder === NO_FOLDER ? folder : <><Icon name="folder" /> {folder}</>} <span className="muted small">{items.length}</span>
                  </button>
                  <div className="spacer" />
                  {folder !== NO_FOLDER && (
                    <button className="ghost tpl-more" aria-label={`Opciones de la carpeta ${folder}`} onClick={() => setMenu(menu === folder ? null : folder)}>⋯</button>
                  )}
                  {menu === folder && (
                    <div className="tpl-menu" onMouseLeave={() => setMenu(null)}>
                      <button className="ghost" onClick={() => (setMenu(null), setEditing({ folder }))}><Icon name="plus" /> Nueva plantilla aquí</button>
                      <button className="ghost" onClick={() => (setMenu(null), setNaming({ from: folder }))}>Cambiar nombre</button>
                      <button className="ghost danger-text" onClick={() => (setMenu(null), setRemoving({ name: folder, count: countOf(folder) }))}>Borrar carpeta</button>
                    </div>
                  )}
                </div>
                {!closed.has(folder) && !items.length && (
                  <span className="muted small" style={{ fontStyle: "italic", paddingLeft: 18 }}>
                    Carpeta vacía: {sheet ? "crea una plantilla aquí desde «⋯»." : "arrastra aquí una plantilla o crea una nueva."}
                  </span>
                )}
                {!closed.has(folder) &&
                  items.map((t) => (
                    <div
                      key={t.id}
                      className={`tpl sport-${t.sport}`}
                      draggable={!sheet}
                      onDragStart={(e) => {
                        e.dataTransfer.setData(TEMPLATE_DRAG, t.id);
                        e.dataTransfer.effectAllowed = "copyMove";
                      }}
                      onClick={() => setOpen(t)}
                      title={sheet ? undefined : "Arrastra a un día del calendario o a otra carpeta"}
                    >
                      <strong className="row" style={{ gap: 6 }}><Icon name={sportIcon(t.sport)} className="cc-sport" />{t.title}</strong>
                      <span className="muted small">{summary(t)}{t.uses ? ` · usada ${t.uses} ${t.uses === 1 ? "vez" : "veces"}` : ""}</span>
                      <MiniBars t={t} />
                    </div>
                  ))}
              </div>
            ))}
            {!empty && !groups.length && <span className="muted small">Nada con ese filtro.</span>}
          </div>
          {!empty && (
            <span className="muted small">{sheet ? "Toca una plantilla para verla" : "Arrastra una plantilla a un día (o a otra carpeta). Clic para verla"}, ponerla en una fecha, editarla o borrarla.</span>
          )}
        </>
      )}
      {/* Fuera del panel (sticky): si no, la barra del calendario taparía la ventana. */}
      {open &&
        createPortal(
          <TemplateModal key={open.id} t={open} onClose={() => setOpen(null)} onEdit={(t) => (setOpen(null), setEditing({ template: t }))} />,
          document.body,
        )}
      {editing &&
        createPortal(
          <TemplateEditor
            template={editing.template}
            folder={editing.folder}
            onClose={() => setEditing(null)}
            onSaved={(t) => (setEditing(null), setOpen(t))}
          />,
          document.body,
        )}
      {naming && createPortal(<FolderNameDialog from={naming.from} onClose={() => setNaming(null)} />, document.body)}
      {removing && createPortal(<DeleteFolderDialog folder={removing} onClose={() => setRemoving(null)} />, document.body)}
    </aside>
  );
}

/** Crear una carpeta (from = null) o cambiarle el nombre. */
function FolderNameDialog({ from, onClose }: { from: string | null; onClose: () => void }) {
  const qc = useQueryClient();
  const [name, setName] = useState(from ?? "");
  const save = useMutation({
    mutationFn: () => (from ? api.templates.renameFolder(from, name.trim()) : api.templates.createFolder(name.trim())),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["templates"] });
      onClose();
    },
  });
  return (
    <Modal title={from ? "Cambiar nombre de la carpeta" : "Nueva carpeta"} onClose={onClose} narrow>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim() && name.trim() !== from) save.mutate();
        }}
      >
        <label className="field">Nombre<input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoFocus /></label>
        {from && <span className="muted small">Se cambia en todas sus plantillas. Si ya tienes una carpeta con ese nombre, se juntan.</span>}
        <ErrorText error={save.error} />
        <div className="row">
          <div className="spacer" />
          <button type="button" onClick={onClose}>Cancelar</button>
          <button className="primary" type="submit" disabled={!name.trim() || name.trim() === from || save.isPending}>{from ? "Guardar" : "Crear"}</button>
        </div>
      </form>
    </Modal>
  );
}

/** Borrar una carpeta: si tiene plantillas, se elige dejarlas sin carpeta o borrarlas. */
function DeleteFolderDialog({ folder, onClose }: { folder: TemplateFolder; onClose: () => void }) {
  const qc = useQueryClient();
  const remove = useMutation({
    mutationFn: (templates: "move" | "delete") => api.templates.deleteFolder(folder.name, templates),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["templates"] });
      onClose();
    },
  });
  const n = folder.count;
  return (
    <Modal title={`Borrar «${folder.name}»`} onClose={onClose} narrow>
      <div className="stack">
        <span>{n ? `Tiene ${n} ${n === 1 ? "plantilla" : "plantillas"}. ¿Qué hago con ${n === 1 ? "ella" : "ellas"}?` : "La carpeta está vacía."}</span>
        <ErrorText error={remove.error} />
        <div className="row" style={{ flexWrap: "wrap" }}>
          <button type="button" onClick={onClose}>Cancelar</button>
          <div className="spacer" />
          {n > 0 && <button disabled={remove.isPending} onClick={() => remove.mutate("move")}>Dejarlas sin carpeta</button>}
          <button className="danger" disabled={remove.isPending} onClick={() => remove.mutate(n ? "delete" : "move")}>{n ? "Borrarlas también" : "Borrar"}</button>
        </div>
      </div>
    </Modal>
  );
}

/** Crear una plantilla desde cero o editar sus pasos o ejercicios (los constructores de los entrenos, sin fecha). */
function TemplateEditor({ template, folder: initialFolder, onClose, onSaved }: { template?: WorkoutTemplate; folder?: string; onClose: () => void; onSaved: (t: WorkoutTemplate) => void }) {
  const qc = useQueryClient();
  const me = useQuery({ queryKey: ["me"], queryFn: api.me.get });
  const [sport, setSport] = useState<Sport>(template?.sport ?? "run");
  const [title, setTitle] = useState(template?.title ?? "");
  const [folder, setFolder] = useState(template?.folder ?? initialFolder ?? "");
  const [description, setDescription] = useState(template?.description ?? "");
  const [structure, setStructure] = useState<WorkoutStructure>(template?.structure ?? defaultStructure(sport));
  const [strength, setStrength] = useState<StrengthWorkout>(template?.strength ?? { blocks: [] });
  const hasPlan = !!template?.structure?.items.length || !!template?.strength?.blocks.length;
  const [manualDuration, setManualDuration] = useState<number | null>(hasPlan ? null : (template?.plannedDurationS ?? null));
  const [manualTss, setManualTss] = useState<number | null>(hasPlan ? null : (template?.plannedTss ?? null));
  const thresholds = me.data ?? {};
  const isStrength = sport === "strength";
  const endurance = isEndurance(sport);
  const steps = endurance && structure.items.length > 0;
  const estimate = steps ? estimateStructure(structure, sport, thresholds) : null;
  const save = useMutation({
    mutationFn: () => {
      const blocks = isStrength && strength.blocks.length > 0;
      const body = {
        sport,
        title: title.trim() || SPORT_LABELS[sport],
        folder: folder.trim() || null,
        description: description.trim(),
        structure: steps ? structure : null,
        strength: blocks ? strength : null,
        plannedDurationS: steps || blocks ? null : manualDuration,
        plannedTss: steps || blocks ? null : manualTss,
      };
      return template ? api.templates.update(template.id, body) : api.templates.create(body);
    },
    onSuccess: (t) => {
      void qc.invalidateQueries({ queryKey: ["templates"] });
      onSaved(t);
    },
  });
  return (
    <Modal title={template ? "Editar plantilla" : "Nueva plantilla"} onClose={onClose} wide={isStrength}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <div className="pill-row">
          {SPORTS.map((s) => (
            <button
              type="button"
              key={s}
              className={`pill sport-${s}${s === sport ? " on" : ""}`}
              onClick={() => {
                setSport(s);
                if (!structure.items.length) setStructure(defaultStructure(s));
              }}
            >
              <SportDot sport={s} /> {SPORT_LABELS[s]}
            </button>
          ))}
        </div>
        <div className="row" style={{ alignItems: "flex-start", flexWrap: "wrap" }}>
          <Field label="Título">
            <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={SPORT_LABELS[sport]} maxLength={200} style={{ width: 320, maxWidth: "100%" }} />
          </Field>
          <label className="field" style={{ flex: 1, minWidth: 240 }}>Carpeta<FolderInput value={folder} onChange={setFolder} /></label>
        </div>
        <Field label="Descripción">
          <textarea value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Objetivo, indicaciones…" />
        </Field>
        {endurance && (
          <div className="card">
            <h3>Estructura</h3>
            <StructureBuilder sport={sport} value={structure} onChange={setStructure} thresholds={thresholds} />
            {estimate && (
              <p className="muted small" style={{ marginBottom: 0 }}>
                Con tus umbrales de ahora: {fmt.dur(estimate.durationS)}{estimate.distanceM > 0 ? ` · ${fmt.dist(estimate.distanceM)}` : ""} · {fmt.tss(estimate.tss)} TSS. Usa % de FTP, ritmo o FC umbral para que siga valiendo si cambian.
              </p>
            )}
          </div>
        )}
        {isStrength && (
          <div className="card">
            <h3>Constructor de fuerza</h3>
            <StrengthBuilder value={strength} onChange={setStrength} />
          </div>
        )}
        {!steps && !(isStrength && strength.blocks.length) && (
          <div className="row" style={{ alignItems: "flex-end" }}>
            <Field label="Duración (manual)"><DurationInput value={manualDuration} onChange={setManualDuration} /></Field>
            <Field label="TSS (manual)"><NumberInput value={manualTss} onChange={setManualTss} /></Field>
          </div>
        )}
        <ErrorText error={save.error} />
        <div className="row">
          <button className="primary" disabled={save.isPending}>{template ? "Guardar cambios" : "Guardar en la biblioteca"}</button>
          <button type="button" onClick={onClose}>Cancelar</button>
        </div>
      </form>
    </Modal>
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
function FolderInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const folders = (useFolders().data ?? []).map((f) => f.name);
  const input = useRef<HTMLInputElement>(null);
  const [creating, setCreating] = useState(false);
  return (
    <div className="stack" style={{ gap: 8 }}>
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
          <Icon name="plus" /> Nueva carpeta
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
            <Icon name="folder" /> {f}
          </button>
        ))}
      </div>
    </div>
  );
}

function TemplateModal({ t, onClose, onEdit }: { t: WorkoutTemplate; onClose: () => void; onEdit: (t: WorkoutTemplate) => void }) {
  const qc = useQueryClient();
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
        {placed && <span className="small" style={{ color: "var(--ok)" }}><Icon name="check" /> Añadido el {fmt.date(placed, { day: "numeric", month: "long" })}.</span>}
        <label className="field">Nombre<input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} /></label>
        <label className="field">Carpeta<FolderInput value={folder} onChange={setFolder} /></label>
        <div className="row">
          <button className="danger" onClick={() => confirm(`¿Borrar la plantilla «${t.title}»? Los entrenos ya puestos no cambian.`) && remove.mutate()}>Borrar</button>
          <div className="spacer" />
          <button disabled={!dirty || !title.trim() || save.isPending} onClick={() => save.mutate()}>{save.isSuccess && !dirty ? "Guardado" : "Guardar cambios"}</button>
        </div>
        <button onClick={() => onEdit(t)}>{t.strength?.blocks.length ? "Editar ejercicios" : "Editar pasos"}</button>
        <ErrorText error={schedule.error ?? save.error ?? remove.error} />
      </div>
    </Modal>
  );
}

/** «Guardar en la biblioteca» de un entreno del calendario. */
export function SaveTemplateDialog({ workout, onClose }: { workout: Pick<Workout, "id" | "title" | "sport">; onClose: () => void }) {
  const qc = useQueryClient();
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
    <Modal title="Guardar en la biblioteca" onClose={onClose} narrow sheet>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          if (title.trim()) save.mutate();
        }}
      >
        <label className="field">Nombre<input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} autoFocus /></label>
        <label className="field">Carpeta<FolderInput value={folder} onChange={setFolder} /></label>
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
