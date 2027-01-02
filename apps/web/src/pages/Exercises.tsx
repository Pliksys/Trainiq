import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Exercise } from "@trainiq/client";
import { useState } from "react";
import { api } from "../api";
import { ExerciseSheet } from "../components/ExerciseSheet";
import { ExerciseThumb } from "../components/ExerciseThumb";
import { ErrorText, Field, Modal } from "../components/ui";
import { CATEGORY_LABELS, EQUIPMENT_LABELS, MUSCLE_LABELS } from "../labels";

export function ExercisesPage() {
  const [q, setQ] = useState("");
  const [category, setCategory] = useState("");
  const [muscle, setMuscle] = useState("");
  const [creating, setCreating] = useState(false);
  const [open, setOpen] = useState<Exercise | null>(null);
  const list = useQuery({ queryKey: ["exercises", q, category, muscle], queryFn: () => api.exercises.search({ q, category, muscle, limit: 1000 }) });
  // Al buscar, el orden de la API (primero los de Trainiq); sin buscar, alfabético.
  const rows = q ? (list.data ?? []) : [...(list.data ?? [])].sort((a, b) => a.name.localeCompare(b.name, "es"));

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
          <thead><tr><th style={{ width: 60 }} /><th>Nombre</th><th className="hide-sm">Categoría</th><th>Músculos</th><th className="hide-sm">Material</th><th className="hide-sm" /></tr></thead>
          <tbody>
            {rows.map((e) => (
              <tr key={e.id} className="clickable" onClick={() => setOpen(e)}>
                <td><ExerciseThumb exercise={e} size={44} /></td>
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
      <span className="muted small">
        Parte de los ejercicios son datos de <a href="https://movekit.com" target="_blank" rel="noreferrer">MoveKit</a>, adaptados (
        <a href="https://creativecommons.org/licenses/by/4.0/deed.es" target="_blank" rel="noreferrer">CC BY 4.0</a>)
      </span>
      {creating && <ExerciseForm onClose={() => setCreating(false)} />}
      {open && <ExerciseSheet exercise={open} onClose={() => setOpen(null)} />}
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
  const [form, setForm] = useState<Omit<Exercise, "id" | "ownerId" | "images">>({
    name: "",
    category: "isolation",
    primaryMuscles: [],
    secondaryMuscles: [],
    equipment: ["bodyweight"],
    unilateral: false,
    defaultMeasure: "reps",
    instructions: "",
    videoUrl: null,
    imageUrl: null,
  });
  const set = (p: Partial<typeof form>) => setForm((f) => ({ ...f, ...p }));
  const save = useMutation({
    mutationFn: () => api.exercises.create({ ...form, instructions: form.instructions || null, videoUrl: form.videoUrl || null, imageUrl: form.imageUrl || null }),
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
        <Field label="Músculos secundarios"><MultiSelect options={MUSCLE_LABELS} value={form.secondaryMuscles} onChange={(v) => set({ secondaryMuscles: v })} /></Field>
        <Field label="Material"><MultiSelect options={EQUIPMENT_LABELS} value={form.equipment} onChange={(v) => set({ equipment: v })} /></Field>
        <Field label="Instrucciones"><textarea value={form.instructions ?? ""} onChange={(e) => set({ instructions: e.target.value })} /></Field>
        <Field label="Imagen o GIF (URL)"><input value={form.imageUrl ?? ""} onChange={(e) => set({ imageUrl: e.target.value })} placeholder="https://…/ejercicio.gif" /></Field>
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
