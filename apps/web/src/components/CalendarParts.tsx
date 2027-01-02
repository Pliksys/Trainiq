import { weekGoal, type ActivitySummary, type CalendarWorkout, type DailyMetrics, type WeekTotals } from "@trainiq/client";
import { SPORT_LABELS, activityLabel, estimateStep, flattenStructure, strengthDone, summarizeStrength, type Sport, type StrengthWorkout, type WorkoutStructure } from "@trainiq/core";
import { useEffect, useRef, type CSSProperties, type ReactNode } from "react";
import { fmt } from "./ui";
import { Icon, sportIcon } from "./Icon";
import { FEEL_ICONS, FEEL_LABELS } from "../labels";

/** Color del tinte de la tarjeta: cumplimiento si está hecho, rojo si no se hizo. */
const COMPLIANCE: Record<string, string> = { green: "#22c55e", yellow: "#eab308", orange: "#f97316" };
export const SPORT_COLORS: Partial<Record<Sport, string>> = {
  run: "#f97316",
  bike: "#22c55e",
  mtb: "#22c55e",
  swim: "#0ea5e9",
  strength: "#a855f7",
  mobility: "#a855f7",
};
const sportColor = (s: Sport) => SPORT_COLORS[s] ?? "#64748b";

function cardColor(w: CalendarWorkout): string | undefined {
  if (w.status === "missed") return "var(--missed)";
  if (w.compliance) return COMPLIANCE[w.compliance.color] ?? "#22c55e";
  if (w.activity) return "#22c55e";
  return undefined;
}

/** Cabecera de la tarjeta: icono del deporte en su color y el nombre. */
function CardHead({ sport, label }: { sport: Sport; label: string }) {
  return (
    <div className="cc-head">
      <Icon name={sportIcon(sport)} className="cc-sport" />
      <span className="muted small">{label}</span>
    </div>
  );
}

/** Mini perfil de pasos del plan (como en la app). */
export function StepStrip({ structure, sport, className }: { structure: WorkoutStructure; sport: Sport; className?: string }) {
  const steps = flattenStructure(structure).map((s) => estimateStep(s, sport, {}));
  if (!steps.length) return null;
  const max = Math.max(1.15, ...steps.map((e) => e.intensity));
  return (
    <div className={`cc-strip${className ? ` ${className}` : ""}`}>
      {steps.map((e, i) => (
        <span key={i} style={{ flex: Math.max(e.durationS, 1), height: `${Math.max(12, (e.intensity / max) * 100)}%`, background: sportColor(sport) }} />
      ))}
    </div>
  );
}

/** Ejercicios de fuerza/movilidad con letra (A, B, C…), como TrainingPeaks. */
function StrengthList({ strength }: { strength: StrengthWorkout }) {
  const names = strength.blocks.flatMap((b) => b.exercises.map((e) => e.name ?? e.exerciseId));
  if (!names.length) return null;
  return (
    <div className="cc-ex">
      {names.slice(0, 4).map((n, i) => (
        <div key={i}>
          <span className="cc-letter">{String.fromCharCode(65 + i)}</span>
          {n}
        </div>
      ))}
      {names.length > 4 && <span className="muted small">{names.length - 4} más</span>}
    </div>
  );
}

/** Fuerza en el calendario: sin distancia; duración, TSS, ejercicios, series, repeticiones y, hecho, volumen. */
function StrengthMain({ w, strength }: { w: CalendarWorkout; strength: StrengthWorkout }) {
  const a = w.activity;
  const plan = summarizeStrength(strength);
  const d = a ? strengthDone(strength, w.strengthResult) : null;
  const durationS = a ? a.durationS : (w.plannedDurationS ?? plan.durationS);
  const tss = a?.tss ?? w.plannedTss;
  return (
    <>
      {durationS ? <strong>{fmt.dur(durationS)}</strong> : null}
      {a && <> <Icon name="check" title="Hecho" /></>}
      {tss != null && <span>{fmt.tss(tss)} TSS</span>}
      <span>{d?.totals.exercises ?? plan.exerciseIds.length} ej.</span>
      <span>{d?.totals.sets ?? plan.totalSets} series</span>
      {(d?.totals.reps ?? plan.totalReps) > 0 && <span>{d?.totals.reps ?? plan.totalReps} reps</span>}
      {d && d.totals.volumeKg > 0 && <span>{Math.round(d.totals.volumeKg).toLocaleString("es-ES")} kg</span>}
    </>
  );
}

/** Tarjeta de un entreno en el calendario: lo planificado y lo hecho, con su cumplimiento. */
export function WorkoutCard(props: {
  w: CalendarWorkout;
  cut?: boolean;
  onOpen: () => void;
  onMenu: (x: number, y: number) => void;
}) {
  const { w } = props;
  const a = w.activity;
  const done = !!a;
  const strength = w.strength?.blocks?.length ? w.strength : null;
  return (
    <div
      className={`cc${props.cut ? " cut" : ""}${w.status === "missed" ? " missed" : ""}${done ? " done" : ""}${!done && w.status !== "missed" ? " planned" : ""}`}
      style={{ "--c": sportColor(w.sport), "--cc": cardColor(w) } as CSSProperties}
      draggable
      onDragStart={(e) => e.dataTransfer.setData("text/workout", w.id)}
      onClick={props.onOpen}
      onContextMenu={(e) => {
        e.preventDefault();
        props.onMenu(e.clientX, e.clientY);
      }}
    >
      <CardHead sport={w.sport} label={a ? activityLabel({ sport: w.sport, virtual: a.virtual }) : SPORT_LABELS[w.sport]} />
      <div className="cc-title">{w.title}</div>
      <div className="cc-main">
        {strength ? (
          <StrengthMain w={w} strength={strength} />
        ) : done ? (
          <>
            <strong>{fmt.dur(a.durationS)}</strong>
            {w.compliance && <> <Icon name="check" title="Cumplimiento" /></>}
            {a.distanceM ? <span>{fmt.dist(a.distanceM)}</span> : null}
            {a.tss != null && <span>{fmt.tss(a.tss)} TSS</span>}
            {(w.parts?.length ?? 0) > 1 && <span className="muted small" title="Hecho en varias actividades">· {w.parts!.length} partes</span>}
          </>
        ) : (
          <>
            {w.plannedDurationS ? <strong>{fmt.dur(w.plannedDurationS)}</strong> : null}
            {w.plannedDistanceM ? <span>{fmt.dist(w.plannedDistanceM)}</span> : null}
            {w.plannedTss != null && <span>{fmt.tss(w.plannedTss)} TSS</span>}
          </>
        )}
      </div>
      {w.description && <div className="cc-desc">{w.description}</div>}
      {done && (w.plannedDurationS || w.plannedTss) ? (
        <div className="cc-plan muted small">
          {w.plannedDurationS ? <span>P: {fmt.dur(w.plannedDurationS)}</span> : null}
          {w.plannedTss != null ? <span>P: {fmt.tss(w.plannedTss)} TSS</span> : null}
        </div>
      ) : null}
      {strength && <StrengthList strength={strength} />}
      {w.structure?.items?.length ? <StepStrip structure={w.structure} sport={w.sport} /> : null}
      {(w.rpe != null || w.feel != null) && (
        <div className="cc-foot muted small">
          {w.rpe != null && <span>RPE {w.rpe}</span>}
          {w.feel != null && <span><Icon name={FEEL_ICONS[w.feel - 1] ?? "feel3"} /> {FEEL_LABELS[w.feel - 1]}</span>}
        </div>
      )}
    </div>
  );
}

/** Actividad suelta (sin entreno planificado). */
export function ActivityCard(props: { a: ActivitySummary; onOpen: () => void; onMenu: (x: number, y: number) => void }) {
  const { a } = props;
  return (
    <div
      className="cc done loose"
      style={{ "--c": sportColor(a.sport), "--cc": sportColor(a.sport) } as CSSProperties}
      onClick={props.onOpen}
      onContextMenu={(e) => {
        e.preventDefault();
        props.onMenu(e.clientX, e.clientY);
      }}
    >
      <CardHead sport={a.sport} label={`${activityLabel(a)} · sin plan`} />
      <div className="cc-title">{a.title ?? activityLabel(a)}</div>
      <div className="cc-main">
        <strong>{fmt.dur(a.durationS)}</strong>
        {a.distanceM ? <span>{fmt.dist(a.distanceM)}</span> : null}
        {a.tss != null && <span>{fmt.tss(a.tss)} TSS</span>}
      </div>
      {(a.avgPower || a.avgHr) && (
        <div className="cc-plan muted small">
          {a.avgPower ? <span>{Math.round(a.avgPower)} W</span> : null}
          {a.avgHr ? <span>{Math.round(a.avgHr)} ppm</span> : null}
          {a.elevationGainM ? <span>{Math.round(a.elevationGainM)} m+</span> : null}
        </div>
      )}
    </div>
  );
}

export interface MenuItem {
  label: string;
  onClick: () => void;
  danger?: boolean;
  disabled?: boolean;
}

/** Menú contextual (clic derecho) en la posición del ratón. */
export function ContextMenu({ x, y, items, onClose }: { x: number; y: number; items: MenuItem[]; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent && e.key !== "Escape") return;
      if (e instanceof MouseEvent && ref.current?.contains(e.target as Node)) return;
      onClose();
    };
    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", close);
    window.addEventListener("scroll", onClose, true);
    return () => {
      window.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", close);
      window.removeEventListener("scroll", onClose, true);
    };
  }, [onClose]);
  // Que no se salga de la ventana.
  const left = Math.min(x, window.innerWidth - 200);
  const top = Math.min(y, window.innerHeight - items.length * 36 - 12);
  return (
    <div ref={ref} className="ctx-menu" style={{ left, top }} role="menu">
      {items.map((it) => (
        <button
          key={it.label}
          role="menuitem"
          className={it.danger ? "danger" : ""}
          disabled={it.disabled}
          onClick={() => {
            onClose();
            it.onClick();
          }}
        >
          {it.label}
        </button>
      ))}
    </div>
  );
}
