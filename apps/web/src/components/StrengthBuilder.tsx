import { useQuery } from "@tanstack/react-query";
import {
  entryDefaults,
  formatDuration,
  summarizeStrength,
  type StrengthBlock,
  type StrengthExerciseEntry,
  type StrengthLoad,
  type StrengthSet,
  type StrengthWorkout,
} from "@trainiq/core";
import type { Exercise } from "@trainiq/client";
import { useState } from "react";
import { api } from "../api";
import { MUSCLE_LABELS } from "../labels";
import { DurationInput, NumberInput } from "./inputs";
import { BodyMap, sexOf } from "./BodyMap";
import { ExerciseSheet } from "./ExerciseSheet";
import { ExerciseThumb } from "./ExerciseThumb";
import { Modal } from "./ui";
import { plannedMuscleLevels, useExerciseCatalog } from "./useExerciseCatalog";
import { Icon } from "./Icon";

const BLOCK_LABEL: Record<StrengthBlock["type"], string> = {
  single: "Ejercicio",
  superset: "Superserie",
  circuit: "Circuito",
};

function defaultSet(ex: Pick<Exercise, "defaultMeasure">): StrengthSet {
  if (ex.defaultMeasure === "time") return { setType: "working", durationS: 30, restS: 60 };
  if (ex.defaultMeasure === "distance") return { setType: "working", distanceM: 20, restS: 60 };
  return { setType: "working", reps: 10, restS: 90 };
}

/** Buscador de ejercicios de la base de datos. */
export function ExercisePicker({ onPick, onClose }: { onPick: (e: Exercise) => void; onClose: () => void }) {
  const [q, setQ] = useState("");
  const [muscle, setMuscle] = useState("");
  const res = useQuery({
    queryKey: ["exercises", q, muscle],
    queryFn: () => api.exercises.search({ q, muscle, limit: 60 }),
  });
  return (
    <Modal title="Añadir ejercicio" onClose={onClose} narrow>
      <div className="stack">
        <div className="row">
          <input autoFocus placeholder="Buscar (p. ej. sentadilla, remo, plancha)" value={q} onChange={(e) => setQ(e.target.value)} style={{ flex: 1 }} />
          <select value={muscle} onChange={(e) => setMuscle(e.target.value)}>
            <option value="">Todos los músculos</option>
            {Object.entries(MUSCLE_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </div>
        <div style={{ maxHeight: 420, overflowY: "auto" }}>
          <table>
            <tbody>
              {res.data?.map((e) => (
                <tr key={e.id} className="clickable" onClick={() => onPick(e)}>
                  <td style={{ width: 52 }}><ExerciseThumb exercise={e} size={40} /></td>
                  <td>
                    <strong>{e.name}</strong>
                    <div className="muted small">{e.primaryMuscles.map((m) => MUSCLE_LABELS[m] ?? m).join(", ")}</div>
                  </td>
                  <td className="muted small">{e.ownerId ? "Propio" : ""}</td>
                </tr>
              ))}
              {res.data?.length === 0 && <tr><td className="muted">Sin resultados. Puedes crearlo en Ejercicios.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </Modal>
  );
}

function LoadEditor({ load, onChange }: { load: StrengthLoad | undefined; onChange: (l: StrengthLoad | undefined) => void }) {
  return (
    <span className="row" style={{ gap: 4, flexWrap: "nowrap" }}>
      <select
        value={load?.type ?? ""}
        onChange={(e) => {
          const t = e.target.value;
          onChange(
            t === "kg" ? { type: "kg", value: 20 } : t === "pct_1rm" ? { type: "pct_1rm", value: 0.7 } : t === "rir" ? { type: "rir", value: 2 } : t === "bodyweight" ? { type: "bodyweight" } : undefined,
          );
        }}
      >
        <option value="">—</option>
        <option value="kg">kg</option>
        <option value="pct_1rm">% 1RM</option>
        <option value="rir">RIR</option>
        <option value="bodyweight">Peso corporal</option>
      </select>
      {load?.type === "kg" && <NumberInput width={64} step={0.5} value={load.value} onChange={(v) => onChange({ type: "kg", value: v ?? 0 })} />}
      {load?.type === "pct_1rm" && <NumberInput width={64} value={Math.round(load.value * 100)} onChange={(v) => onChange({ type: "pct_1rm", value: (v ?? 0) / 100 })} />}
      {load?.type === "rir" && <NumberInput width={64} value={load.value} onChange={(v) => onChange({ type: "rir", value: v ?? 0 })} />}
    </span>
  );
}

function SetsTable({ entry, onChange }: { entry: StrengthExerciseEntry; onChange: (e: StrengthExerciseEntry) => void }) {
  const setAt = (i: number, patch: Partial<StrengthSet>) => onChange({ ...entry, sets: entry.sets.map((s, j) => (j === i ? { ...s, ...patch } : s)) });
  const usesTime = entry.sets.some((s) => s.durationS != null);
  const usesDistance = entry.sets.some((s) => s.distanceM != null);
  return (
    <table className="set-table">
      <thead>
        <tr>
          <th style={{ width: 30 }}>#</th>
          <th>Tipo</th>
          <th>{usesTime ? "Tiempo" : usesDistance ? "Metros" : "Reps"}{entry.perSide ? " / lado" : ""}</th>
          <th>Carga{entry.perDumbbell ? " (cada mancuerna)" : ""}</th>
          <th>RPE</th>
          <th>Tempo</th>
          <th>Descanso</th>
          <th />
        </tr>
      </thead>
      <tbody>
        {entry.sets.map((s, i) => (
          <tr key={i}>
            <td className="muted">{i + 1}</td>
            <td>
              <select value={s.setType} onChange={(e) => setAt(i, { setType: e.target.value as StrengthSet["setType"] })}>
                <option value="warmup">Calentamiento</option>
                <option value="working">Efectiva</option>
                <option value="dropset">Drop set</option>
                <option value="amrap">AMRAP</option>
                <option value="failure">Al fallo</option>
              </select>
            </td>
            <td>
              {usesTime ? (
                <DurationInput width={64} value={s.durationS} onChange={(v) => setAt(i, { durationS: v ?? undefined })} />
              ) : usesDistance ? (
                <NumberInput width={64} value={s.distanceM} onChange={(v) => setAt(i, { distanceM: v ?? undefined })} />
              ) : (
                <NumberInput width={56} value={s.reps} onChange={(v) => setAt(i, { reps: v ?? undefined })} />
              )}
            </td>
            <td><LoadEditor load={s.load} onChange={(load) => setAt(i, { load })} /></td>
            <td><NumberInput width={52} step={0.5} value={s.rpe} onChange={(v) => setAt(i, { rpe: v ?? undefined })} /></td>
            <td><input style={{ width: 70 }} placeholder="3-1-1-0" value={s.tempo ?? ""} onChange={(e) => setAt(i, { tempo: e.target.value || undefined })} /></td>
            <td><DurationInput width={60} value={s.restS} onChange={(v) => setAt(i, { restS: v ?? undefined })} /></td>
            <td>
              <button type="button" className="ghost danger" disabled={entry.sets.length === 1} onClick={() => onChange({ ...entry, sets: entry.sets.filter((_, j) => j !== i) })}><Icon name="x" /></button>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Cómo se apunta el ejercicio: kg totales o de cada mancuerna (×2), repeticiones totales o por lado. */
function EntryModes({ entry, onChange }: { entry: StrengthExerciseEntry; onChange: (e: StrengthExerciseEntry) => void }) {
  const set = (k: "perDumbbell" | "perSide", v: boolean) => {
    const next = { ...entry };
    if (v) next[k] = true;
    else delete next[k];
    onChange(next);
  };
  return (
    <div className="row small" style={{ gap: 8 }}>
      <span className="muted">Carga</span>
      <span className="seg">
        <button type="button" className={entry.perDumbbell ? "" : "on"} onClick={() => set("perDumbbell", false)}>Barra / total</button>
        <button type="button" className={entry.perDumbbell ? "on" : ""} onClick={() => set("perDumbbell", true)}>Por mancuerna ×2</button>
      </span>
      <span className="muted">Repeticiones</span>
      <span className="seg">
        <button type="button" className={entry.perSide ? "" : "on"} onClick={() => set("perSide", false)}>Totales</button>
        <button type="button" className={entry.perSide ? "on" : ""} onClick={() => set("perSide", true)}>Por lado</button>
      </span>
    </div>
  );
}

export function StrengthBuilder({ value, onChange }: { value: StrengthWorkout; onChange: (w: StrengthWorkout) => void }) {
  const [picker, setPicker] = useState<{ block: number | null } | null>(null);
  const blocks = value.blocks;
  const setBlocks = (b: StrengthBlock[]) => onChange({ blocks: b });
  const updateBlock = (i: number, b: StrengthBlock) => setBlocks(blocks.map((x, j) => (j === i ? b : x)));
  const summary = summarizeStrength(value);
  const catalog = useExerciseCatalog(value);
  const me = useQuery({ queryKey: ["me"], queryFn: api.me.get });
  const levels = plannedMuscleLevels(value, catalog);
  const [sheet, setSheet] = useState<string | null>(null);

  const pick = (e: Exercise) => {
    const entry: StrengthExerciseEntry = { exerciseId: e.id, name: e.name, ...entryDefaults(e), sets: [defaultSet(e), defaultSet(e), defaultSet(e)] };
    if (picker?.block == null) setBlocks([...blocks, { type: "single", exercises: [entry] }]);
    else {
      const b = blocks[picker.block]!;
      // Al añadir un segundo ejercicio, el bloque pasa a superserie.
      const type = b.type === "single" ? "superset" : b.type;
      updateBlock(picker.block, { ...b, type, rounds: b.rounds ?? 3, exercises: [...b.exercises, { ...entry, sets: [{ ...defaultSet(e), restS: 0 }] }] });
    }
    setPicker(null);
  };

  return (
    <div className="stack">
      <div className="row small muted">
        <span>{blocks.length} bloques</span>·<span>{summary.totalSets} series</span>·<span>{summary.totalReps} reps</span>·
        <span>{summary.volumeKg} kg de volumen</span>·<span>~{formatDuration(summary.durationS)}</span>
      </div>
      {Object.keys(levels).length > 0 && (
        <div className="card-inset">
          <h3 className="section-title" style={{ marginTop: 0 }}>Músculos que trabaja la sesión</h3>
          <BodyMap levels={levels} sex={sexOf(me.data)} height={170} />
        </div>
      )}
      {blocks.map((b, i) => (
        <div key={i} className={`builder-item${b.type !== "single" ? " repeat" : ""}`}>
          <div className="row" style={{ marginBottom: 8 }}>
            <strong>{String.fromCharCode(65 + i)}</strong>
            <select value={b.type} onChange={(e) => updateBlock(i, { ...b, type: e.target.value as StrengthBlock["type"] })}>
              {Object.entries(BLOCK_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
            {b.type !== "single" && (
              <>
                <span className="muted small">Rondas</span>
                <NumberInput width={56} min={1} value={b.rounds ?? 3} onChange={(v) => updateBlock(i, { ...b, rounds: v ?? undefined })} />
                <span className="muted small">Descanso entre rondas</span>
                <DurationInput width={60} value={b.restBetweenRoundsS ?? 90} onChange={(v) => updateBlock(i, { ...b, restBetweenRoundsS: v ?? undefined })} />
              </>
            )}
            <div className="spacer" />
            <button type="button" className="ghost" disabled={i === 0} onClick={() => { const n = [...blocks]; [n[i - 1], n[i]] = [n[i]!, n[i - 1]!]; setBlocks(n); }}><Icon name="up" /></button>
            <button type="button" className="ghost" disabled={i === blocks.length - 1} onClick={() => { const n = [...blocks]; [n[i + 1], n[i]] = [n[i]!, n[i + 1]!]; setBlocks(n); }}><Icon name="down" /></button>
            <button type="button" className="ghost danger" onClick={() => setBlocks(blocks.filter((_, j) => j !== i))}>Quitar</button>
          </div>
          {b.exercises.map((ex, k) => (
            <div key={k} className="stack" style={{ gap: 6, marginBottom: 10 }}>
              <div className="row">
                <ExerciseThumb exercise={catalog.get(ex.exerciseId)} name={ex.name} size={40} onClick={() => setSheet(ex.exerciseId)} />
                <strong>
                  {String.fromCharCode(65 + i)}
                  {b.exercises.length > 1 ? k + 1 : ""} · {ex.name ?? ex.exerciseId}
                </strong>
                <input
                  placeholder="Notas"
                  value={ex.notes ?? ""}
                  onChange={(e) => updateBlock(i, { ...b, exercises: b.exercises.map((x, m) => (m === k ? { ...x, notes: e.target.value || undefined } : x)) })}
                  style={{ flex: 1 }}
                />
                <button type="button" onClick={() => updateBlock(i, { ...b, exercises: b.exercises.map((x, m) => (m === k ? { ...x, sets: [...x.sets, { ...x.sets.at(-1)! }] } : x)) })}>
                  + Serie
                </button>
                {b.exercises.length > 1 && (
                  <button type="button" className="ghost danger" onClick={() => updateBlock(i, { ...b, exercises: b.exercises.filter((_, m) => m !== k) })}><Icon name="x" /></button>
                )}
              </div>
              <EntryModes entry={ex} onChange={(e) => updateBlock(i, { ...b, exercises: b.exercises.map((x, m) => (m === k ? e : x)) })} />
              <SetsTable entry={ex} onChange={(e) => updateBlock(i, { ...b, exercises: b.exercises.map((x, m) => (m === k ? e : x)) })} />
            </div>
          ))}
          <button type="button" onClick={() => setPicker({ block: i })}>+ Ejercicio en este bloque</button>
        </div>
      ))}
      <div>
        <button type="button" className="primary" onClick={() => setPicker({ block: null })}>+ Añadir ejercicio</button>
      </div>
      {picker && <ExercisePicker onPick={pick} onClose={() => setPicker(null)} />}
      {sheet && <ExerciseSheet exerciseId={sheet} back="Constructor" onClose={() => setSheet(null)} />}
    </div>
  );
}
