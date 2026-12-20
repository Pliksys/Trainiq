import {
  BUILDER_PRESETS,
  TARGET_UNIT_INFO as UNIT_INFO,
  defaultStructure,
  estimateStep,
  newStep,
  targetFromOption,
  targetOptionLabel,
  targetOptionOf as optionOf,
  targetOptionsFor as optionsFor,
  type TargetOption,
  flattenStructure,
  thresholdFamily,
  type AthleteThresholds,
  type Sport,
  type Step,
  type StepKind,
  type StepTarget,
  type StructureItem,
  type WorkoutStructure,
} from "@trainiq/core";
import { DurationInput, NumberInput, PaceInput } from "./inputs";
import { Icon } from "./Icon";

const KIND_LABEL: Record<StepKind, string> = {
  warmup: "Calentamiento",
  active: "Activo",
  recovery: "Recuperación",
  rest: "Descanso",
  cooldown: "Vuelta a la calma",
  other: "Otro",
};

/** Se re-exporta para el editor de entrenos. */
export { defaultStructure };

const ZONE_COLORS = ["#94a3b8", "#60a5fa", "#34d399", "#fbbf24", "#f97316", "#ef4444", "#7c3aed"];
function intensityColor(i: number) {
  const idx = i < 0.55 ? 0 : i < 0.75 ? 1 : i < 0.9 ? 2 : i < 1.05 ? 3 : i < 1.2 ? 4 : i < 1.5 ? 5 : 6;
  return ZONE_COLORS[idx];
}

/** Perfil del entreno: ancho = duración, alto = intensidad. */
export function WorkoutProfile({ structure, sport, thresholds }: { structure: WorkoutStructure; sport: Sport; thresholds: AthleteThresholds }) {
  const steps = flattenStructure(structure).map((s) => estimateStep(s, sport, thresholds));
  const total = steps.reduce((a, s) => a + s.durationS, 0);
  if (!total) return <div className="profile muted small">Añade pasos para ver el perfil</div>;
  return (
    <div className="profile">
      {steps.map((s, i) => (
        <div
          key={i}
          title={`${Math.round(s.intensity * 100)} %`}
          style={{ flexGrow: s.durationS, height: `${Math.min(100, (s.intensity / 1.5) * 100)}%`, background: intensityColor(s.intensity) }}
        />
      ))}
    </div>
  );
}

function TargetEditor({ sport, target, onChange }: { sport: Sport; target: StepTarget | undefined; onChange: (t: StepTarget | undefined) => void }) {
  const options = optionsFor(sport);
  const info = target ? UNIT_INFO[target.unit] : undefined;
  const set = (patch: Partial<StepTarget>) => target && onChange({ ...target, ...patch });
  return (
    <div className="row" style={{ gap: 6 }}>
      <select
        value={optionOf(target)}
        onChange={(e) => {
          const opt = e.target.value as TargetOption | "";
          onChange(opt ? targetFromOption(opt) : undefined);
        }}
      >
        <option value="">Sin objetivo</option>
        {options.map((o) => (
          <option key={o} value={o}>{targetOptionLabel(o)}</option>
        ))}
      </select>
      {target && info?.pct && (
        <>
          <NumberInput width={64} value={Math.round(target.low * 100)} onChange={(v) => set({ low: (v ?? 0) / 100 })} />
          –
          <NumberInput width={64} value={Math.round(target.high * 100)} onChange={(v) => set({ high: (v ?? 0) / 100 })} />
          <span className="muted small">%</span>
        </>
      )}
      {target && info?.pace && (
        <>
          <PaceInput width={64} value={target.low} onChange={(v) => set({ low: v ?? 0 })} />
          –
          <PaceInput width={64} value={target.high} onChange={(v) => set({ high: v ?? 0 })} />
          <span className="muted small">{thresholdFamily(sport) === "swim" ? "/100m" : "/km"}</span>
        </>
      )}
      {target && !info?.pct && !info?.pace && (
        <>
          <NumberInput width={64} value={target.low} onChange={(v) => set({ low: v ?? 0 })} />
          –
          <NumberInput width={64} value={target.high} onChange={(v) => set({ high: v ?? 0 })} />
        </>
      )}
    </div>
  );
}

function StepEditor({ step, sport, onChange, onRemove }: { step: Step; sport: Sport; onChange: (s: Step) => void; onRemove: () => void }) {
  const d = step.duration;
  return (
    <div className="step-row">
      <label className="field">
        Tipo
        <select value={step.kind} onChange={(e) => onChange({ ...step, kind: e.target.value as StepKind })}>
          {Object.entries(KIND_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
      </label>
      <label className="field">
        Duración
        <span className="row" style={{ gap: 4, flexWrap: "nowrap" }}>
          <select
            value={d.type}
            onChange={(e) => {
              const t = e.target.value;
              onChange({ ...step, duration: t === "time" ? { type: "time", seconds: 300 } : t === "distance" ? { type: "distance", meters: 1000 } : { type: "open" } });
            }}
          >
            <option value="time">Tiempo</option>
            <option value="distance">Distancia</option>
            <option value="open">Libre</option>
          </select>
          {d.type === "time" && <DurationInput width={70} value={d.seconds} onChange={(v) => v && onChange({ ...step, duration: { type: "time", seconds: v } })} />}
          {d.type === "distance" && (
            <>
              <NumberInput width={70} value={d.meters} step={thresholdFamily(sport) === "swim" ? 25 : 100} onChange={(v) => v && onChange({ ...step, duration: { type: "distance", meters: v } })} />
              <span className="muted small">m</span>
            </>
          )}
        </span>
      </label>
      <label className="field">
        Objetivo
        <TargetEditor sport={sport} target={step.target} onChange={(target) => onChange({ ...step, target })} />
      </label>
      <button type="button" className="ghost danger" onClick={onRemove} title="Quitar paso"><Icon name="x" /></button>
      <input
        style={{ gridColumn: "1 / -1" }}
        placeholder="Nota del paso (opcional)"
        value={step.notes ?? ""}
        onChange={(e) => onChange({ ...step, notes: e.target.value || undefined })}
      />
    </div>
  );
}

export function StructureBuilder({
  sport,
  value,
  onChange,
  thresholds,
}: {
  sport: Sport;
  value: WorkoutStructure;
  onChange: (s: WorkoutStructure) => void;
  thresholds: AthleteThresholds;
}) {
  const items = value.items;
  const setItems = (next: StructureItem[]) => onChange({ ...value, items: next });
  const update = (i: number, item: StructureItem) => setItems(items.map((it, j) => (j === i ? item : it)));
  const remove = (i: number) => setItems(items.filter((_, j) => j !== i));
  const move = (i: number, dir: -1 | 1) => {
    const j = i + dir;
    if (j < 0 || j >= items.length) return;
    const next = [...items];
    [next[i], next[j]] = [next[j]!, next[i]!];
    setItems(next);
  };

  return (
    <div className="stack">
      <WorkoutProfile structure={value} sport={sport} thresholds={thresholds} />
      <div className="row">
        {BUILDER_PRESETS.map((p) => (
          <button key={p.label} type="button" onClick={() => setItems([...items, p.make(sport)])}>+ {p.label}</button>
        ))}
      </div>
      {items.map((item, i) => (
        <div key={i} className={`builder-item${item.type === "repeat" ? " repeat" : ""}`}>
          <div className="row" style={{ marginBottom: 8 }}>
            {item.type === "repeat" ? (
              <span className="row" style={{ gap: 6 }}>
                <strong>Repetir</strong>
                <NumberInput width={60} min={1} value={item.count} onChange={(v) => update(i, { ...item, count: Math.max(1, v ?? 1) })} />
                <span className="muted">veces</span>
              </span>
            ) : (
              <strong>{KIND_LABEL[item.kind]}</strong>
            )}
            <div className="spacer" />
            <button type="button" className="ghost" onClick={() => move(i, -1)} title="Subir"><Icon name="up" /></button>
            <button type="button" className="ghost" onClick={() => move(i, 1)} title="Bajar"><Icon name="down" /></button>
            {item.type === "repeat" && <button type="button" className="ghost danger" onClick={() => remove(i)}>Quitar bloque</button>}
          </div>
          {item.type === "step" ? (
            <StepEditor step={item} sport={sport} onChange={(s) => update(i, s)} onRemove={() => remove(i)} />
          ) : (
            <div className="stack">
              {item.steps.map((s, k) => (
                <StepEditor
                  key={k}
                  step={s}
                  sport={sport}
                  onChange={(ns) => update(i, { ...item, steps: item.steps.map((x, m) => (m === k ? ns : x)) })}
                  onRemove={() => {
                    const steps = item.steps.filter((_, m) => m !== k);
                    if (steps.length === 0) remove(i);
                    else update(i, { ...item, steps });
                  }}
                />
              ))}
              <div>
                <button type="button" onClick={() => update(i, { ...item, steps: [...item.steps, newStep(sport, "active", 60, 0.7, 0.75)] })}>
                  + Paso en el bloque
                </button>
              </div>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
