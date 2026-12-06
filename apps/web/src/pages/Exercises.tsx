import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Exercise } from "@trainiq/client";
import { useState } from "react";
import { api } from "../api";
import { ErrorText, Field, Modal } from "../components/ui";
import { VideoEmbed } from "../components/Video";
import { CATEGORY_LABELS, EQUIPMENT_LABELS, MUSCLE_LABELS } from "../labels";

export function ExercisesPage() {
  const [q, setQ] = useState("");
  const [category, setCategory] = useState("");
  const [muscle, setMuscle] = useState("");
  const [creating, setCreating] = useState(false);
  const [open, setOpen] = useState<Exercise | null>(null);
  const list = useQuery({ queryKey: ["exercises", q, category, muscle], queryFn: () => api.exercises.search({ q, category, muscle, limit: 500 }) });

  return (
    <div className="stack">
      <div className="row">
        <h1 style={{ margin: 0 }}>Ejercicios</h1>
        <div className="spacer" />
        <button className="primary" onClick={() => setCreating(true)}>+ Ejercicio propio</button>
      </div>
      <div className="row">
        <input placeholder="Buscar" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: 260, maxWidth: "100%" }} />
        <select value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="">Todas las categorías</option>
          {Object.entries(CATEGORY_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
        <select value={muscle} onChange={(e) => setMuscle(e.target.value)}>
          <option value="">Todos los músculos</option>
          {Object.entries(MUSCLE_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
        <span className="muted small">{list.data?.length ?? 0} ejercicios</span>
      </div>
      <div className="card" style={{ padding: 0 }}>
        <table>
          <thead><tr><th>Nombre</th><th className="hide-sm">Categoría</th><th>Músculos</th><th className="hide-sm">Material</th><th className="hide-sm" /></tr></thead>
          <tbody>
            {list.data?.map((e) => (
              <tr key={e.id} className="clickable" onClick={() => setOpen(e)}>
                <td><strong>{e.name}</strong> {e.unilateral && <span className="tag">unilateral</span>}</td>
                <td className="hide-sm">{CATEGORY_LABELS[e.category] ?? e.category}</td>
                <td className="small">{e.primaryMuscles.map((m) => MUSCLE_LABELS[m] ?? m).join(", ")}</td>
                <td className="small muted hide-sm">{e.equipment.map((m) => EQUIPMENT_LABELS[m] ?? m).join(", ")}</td>
                <td className="hide-sm">{e.ownerId && <span className="tag">propio</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {creating && <ExerciseForm onClose={() => setCreating(false)} />}
      {open && <ExerciseDetail exercise={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

function ExerciseDetail({ exercise: e, onClose }: { exercise: Exercise; onClose: () => void }) {
  const qc = useQueryClient();
  const remove = useMutation({
    mutationFn: () => api.exercises.remove(e.id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["exercises"] });
      onClose();
    },
  });
  return (
    <Modal title={e.name} onClose={onClose} narrow>
      <div className="stack">
        <div><strong>Categoría:</strong> {CATEGORY_LABELS[e.category]}</div>
        <div><strong>Principales:</strong> {e.primaryMuscles.map((m) => MUSCLE_LABELS[m]).join(", ")}</div>
        {e.secondaryMuscles.length > 0 && <div><strong>Secundarios:</strong> {e.secondaryMuscles.map((m) => MUSCLE_LABELS[m]).join(", ")}</div>}
        <div><strong>Material:</strong> {e.equipment.map((m) => EQUIPMENT_LABELS[m]).join(", ")}</div>
        {e.instructions && <p>{e.instructions}</p>}
        <ExerciseVideo exercise={e} />
        <div className="muted small">Id: {e.id}</div>
        <ErrorText error={remove.error} />
        {e.ownerId && <div><button className="danger" onClick={() => remove.mutate()}>Borrar ejercicio propio</button></div>}
      </div>
    </Modal>
  );
}

/** Vídeo del ejercicio: se ve aquí y en los entrenos; vale también en los del catálogo. */
function ExerciseVideo({ exercise: e }: { exercise: Exercise }) {
  const qc = useQueryClient();
  const [url, setUrl] = useState(e.videoUrl ?? "");
  const [editing, setEditing] = useState(false);
  const save = useMutation({
    mutationFn: (v: string | null) => api.exercises.setVideo(e.id, v),
    onSuccess: (x) => {
      setUrl(x.videoUrl ?? "");
      setEditing(false);
      void qc.invalidateQueries({ queryKey: ["exercises"] });
      void qc.invalidateQueries({ queryKey: ["exercise-videos"] });
    },
  });
  const current = save.data ? save.data.videoUrl : e.videoUrl;
  return (
    <div className="stack" style={{ gap: 6 }}>
      {current && !editing && <VideoEmbed url={current} />}
      {editing ? (
        <form className="row" onSubmit={(ev) => { ev.preventDefault(); save.mutate(url.trim() || null); }}>
          <input type="url" value={url} onChange={(ev) => setUrl(ev.target.value)} placeholder="https://youtu.be/…, TikTok o Instagram" style={{ flex: 1 }} autoFocus />
          <button className="primary" disabled={save.isPending}>Guardar</button>
          <button type="button" onClick={() => setEditing(false)}>Cancelar</button>
        </form>
      ) : (
        <div className="row">
          <button onClick={() => setEditing(true)}>{current ? "Cambiar vídeo" : "+ Añadir vídeo"}</button>
          {current && <button className="ghost danger" onClick={() => save.mutate(null)} disabled={save.isPending}>Quitar vídeo</button>}
        </div>
      )}
      <ErrorText error={save.error} />
    </div>
  );
}

function MultiSelect({ options, value, onChange }: { options: Record<string, string>; value: string[]; onChange: (v: string[]) => void }) {
  return (
    <div className="pill-row">
      {Object.entries(options).map(([k, l]) => (
        <button type="button" key={k} className={`pill${value.includes(k) ? " on" : ""}`} onClick={() => onChange(value.includes(k) ? value.filter((x) => x !== k) : [...value, k])}>
          {l}
        </button>
      ))}
    </div>
  );
}

function ExerciseForm({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const [form, setForm] = useState<Omit<Exercise, "id" | "ownerId">>({
    name: "",
    category: "isolation",
    primaryMuscles: [],
    secondaryMuscles: [],
    equipment: ["bodyweight"],
    unilateral: false,
    defaultMeasure: "reps",
    instructions: "",
    videoUrl: null,
  });
  const set = (p: Partial<typeof form>) => setForm((f) => ({ ...f, ...p }));
  const save = useMutation({
    mutationFn: () => api.exercises.create({ ...form, instructions: form.instructions || null, videoUrl: form.videoUrl || null }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["exercises"] });
      onClose();
    },
  });
  return (
    <Modal title="Nuevo ejercicio" onClose={onClose}>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <div className="row">
          <Field label="Nombre"><input value={form.name} onChange={(e) => set({ name: e.target.value })} required style={{ width: 300, maxWidth: "100%" }} /></Field>
          <Field label="Categoría">
            <select value={form.category} onChange={(e) => set({ category: e.target.value })}>
              {Object.entries(CATEGORY_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </Field>
          <Field label="Se mide en">
            <select value={form.defaultMeasure} onChange={(e) => set({ defaultMeasure: e.target.value as Exercise["defaultMeasure"] })}>
              <option value="reps">Repeticiones</option>
              <option value="time">Tiempo</option>
              <option value="distance">Distancia</option>
            </select>
          </Field>
          <label className="row small"><input type="checkbox" checked={form.unilateral} onChange={(e) => set({ unilateral: e.target.checked })} /> Unilateral</label>
        </div>
        <Field label="Músculos principales"><MultiSelect options={MUSCLE_LABELS} value={form.primaryMuscles} onChange={(v) => set({ primaryMuscles: v })} /></Field>
        <Field label="Material"><MultiSelect options={EQUIPMENT_LABELS} value={form.equipment} onChange={(v) => set({ equipment: v })} /></Field>
        <Field label="Instrucciones"><textarea value={form.instructions ?? ""} onChange={(e) => set({ instructions: e.target.value })} /></Field>
        <Field label="Vídeo (URL)"><input value={form.videoUrl ?? ""} onChange={(e) => set({ videoUrl: e.target.value })} /></Field>
        <ErrorText error={save.error} />
        <div className="row">
          <button className="primary" disabled={save.isPending || form.primaryMuscles.length === 0}>Guardar</button>
          <button type="button" onClick={onClose}>Cancelar</button>
        </div>
      </form>
    </Modal>
  );
}
