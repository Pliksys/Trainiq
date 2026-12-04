import {
  estimateStep,
  flattenStructure,
  thresholdFamily,
  type AthleteThresholds,
  type Sport,
  type Step,
  type StepKind,
  type StepTarget,
  type StructureItem,
  type TargetUnit,
  type WorkoutStructure,
} from "@trainiq/core";
import { DurationInput, NumberInput, PaceInput } from "./inputs";

const KIND_LABEL: Record<StepKind, string> = {
  warmup: "Calentamiento",
  active: "Activo",
  recovery: "Recuperación",
  rest: "Descanso",
  cooldown: "Vuelta a la calma",
  other: "Otro",
};

const UNIT_INFO: Record<TargetUnit, { label: string; metric: StepTarget["metric"]; pct?: boolean; pace?: boolean }> = {
  pct_ftp: { label: "% FTP / CP", metric: "power", pct: true },
  watts: { label: "Vatios", metric: "power" },
  pct_lthr: { label: "% FC umbral", metric: "heart_rate", pct: true },
  pct_max_hr: { label: "% FC máx", metric: "heart_rate", pct: true },
  bpm: { label: "Pulsaciones", metric: "heart_rate" },
  pct_threshold_pace: { label: "% ritmo umbral", metric: "pace", pct: true },
  pct_css: { label: "% CSS", metric: "pace", pct: true },
  pace: { label: "Ritmo", metric: "pace", pace: true },
  rpm: { label: "Cadencia", metric: "cadence" },
  rpe: { label: "RPE", metric: "rpe" },
  zone: { label: "Zona", metric: "heart_rate" },
};

/** Opciones de objetivo: una unidad o «zona:<métrica>» (zonas de Ajustes → Zonas). */
type TargetOption = TargetUnit | `zone:${"heart_rate" | "power" | "pace"}`;

const ZONE_OPTION_LABEL = { heart_rate: "Zona FC", power: "Zona potencia", pace: "Zona ritmo" } as const;

function optionsFor(sport: Sport): TargetOption[] {
  switch (thresholdFamily(sport)) {
    case "bike":
      return ["pct_ftp", "watts", "zone:power", "pct_lthr", "bpm", "zone:heart_rate", "rpe"];
    case "run":
      // Potencia de carrera (Stryd): usa la CP de la disciplina «Carrera» en Zonas.
      return ["pct_threshold_pace", "pace", "zone:pace", "pct_ftp", "watts", "zone:power", "pct_lthr", "bpm", "zone:heart_rate", "rpe"];
    case "swim":
      return ["pct_css", "pace", "zone:pace", "rpe"];
    default:
      return ["pct_lthr", "pct_max_hr", "bpm", "zone:heart_rate", "pct_ftp", "watts", "zone:power", "rpe"];
  }
}

function unitsFor(sport: Sport): TargetUnit[] {
  return optionsFor(sport).filter((o): o is TargetUnit => !o.startsWith("zone:"));
}

function optionOf(target: StepTarget | undefined): TargetOption | "" {
  if (!target) return "";
  if (target.unit !== "zone") return target.unit;
  const m = target.metric === "power" || target.metric === "pace" ? target.metric : "heart_rate";
  return `zone:${m}`;
}

export function defaultStructure(sport: Sport): WorkoutStructure {
  const unit = unitsFor(sport)[0]!;
  const metric = UNIT_INFO[unit].metric;
  const primaryMetric = metric === "cadence" ? "heart_rate" : metric;
  return { primaryMetric, items: [] };
}

function newStep(sport: Sport, kind: StepKind, seconds: number, low: number, high: number): Step {
  const unit = unitsFor(sport)[0]!;
  return {
    type: "step",
    kind,
    duration: { type: "time", seconds },
    target: { metric: UNIT_INFO[unit].metric, unit, low, high },
  };
}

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
          if (!opt) return onChange(undefined);
          if (opt.startsWith("zone:")) {
            return onChange({ metric: opt.slice(5) as StepTarget["metric"], unit: "zone", low: 2, high: 2 });
          }
          const unit = opt as TargetUnit;
          const i = UNIT_INFO[unit];
          const defaults: Record<string, [number, number]> = { pct: [0.7, 0.8], pace: [300, 280], rpe: [5, 6], zone: [2, 2], watts: [180, 200], bpm: [140, 150], rpm: [85, 95] };
          const [low, high] = i.pct ? defaults.pct! : i.pace ? defaults.pace! : (defaults[unit] ?? [0, 0]);
          onChange({ metric: i.metric, unit, low, high });
        }}
      >
        <option value="">Sin objetivo</option>
        {options.map((o) => (
          <option key={o} value={o}>{o.startsWith("zone:") ? ZONE_OPTION_LABEL[o.slice(5) as keyof typeof ZONE_OPTION_LABEL] : UNIT_INFO[o as TargetUnit].label}</option>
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
      <button type="button" className="ghost danger" onClick={onRemove} title="Quitar paso">✕</button>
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
        <button type="button" onClick={() => setItems([...items, newStep(sport, "warmup", 600, 0.55, 0.65)])}>+ Calentamiento</button>
        <button type="button" onClick={() => setItems([...items, newStep(sport, "active", 300, 0.85, 0.9)])}>+ Paso</button>
        <button
          type="button"
          onClick={() =>
            setItems([...items, { type: "repeat", count: 4, steps: [newStep(sport, "active", 240, 1.0, 1.05), newStep(sport, "recovery", 120, 0.5, 0.6)] }])
          }
        >
          + Repetición
        </button>
        <button type="button" onClick={() => setItems([...items, newStep(sport, "cooldown", 600, 0.5, 0.6)])}>+ Vuelta a la calma</button>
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
            <button type="button" className="ghost" onClick={() => move(i, -1)} title="Subir">↑</button>
            <button type="button" className="ghost" onClick={() => move(i, 1)} title="Bajar">↓</button>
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
