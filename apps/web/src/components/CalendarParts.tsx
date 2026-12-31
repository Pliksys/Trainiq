import { weekGoal, type ActivitySummary, type CalendarWorkout, type DailyMetrics, type WeekTotals } from "@trainiq/client";
import { SPORT_LABELS, activityLabel, estimateStep, flattenStructure, strengthDone, summarizeStrength, type Sport, type StrengthWorkout, type WorkoutStructure } from "@trainiq/core";
import { useEffect, useRef, type CSSProperties, type ReactNode } from "react";
import { fmt } from "./ui";
import { Icon, sportIcon } from "./Icon";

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
          {w.feel != null && <span>{["", "😫 Muy débil", "🙁 Débil", "😐 Normal", "🙂 Fuerte", "😄 Muy fuerte"][w.feel] ?? ""}</span>}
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

const HRV_STATUS: Record<string, string> = { BALANCED: "equilibrada", UNBALANCED: "desequilibrada", LOW: "baja", POOR: "muy baja" };
const hours = (s: number) => `${Math.floor(s / 3600)}:${String(Math.round((s % 3600) / 60)).padStart(2, "0")} h`;

/** Tarjeta «Métricas» del día (Garmin): sueño, Body Battery, VFC y FC en reposo. Se abre con todo. */
export function MetricsCard({ m, onOpen }: { m: DailyMetrics; onOpen?: () => void }) {
  const sleepTitle =
    m.sleepSeconds != null
      ? [
          m.sleepStart && m.sleepEnd && `${m.sleepStart}–${m.sleepEnd}`,
          m.deepSleepSeconds != null && `profundo ${hours(m.deepSleepSeconds)}`,
          m.lightSleepSeconds != null && `ligero ${hours(m.lightSleepSeconds)}`,
          m.remSleepSeconds != null && `REM ${hours(m.remSleepSeconds)}`,
          m.awakeSleepSeconds != null && `despierto ${Math.round(m.awakeSleepSeconds / 60)} min`,
        ]
          .filter(Boolean)
          .join(" · ")
      : undefined;
  return (
    <div
      className={`cc metrics${onOpen ? " open" : ""}`}
      role={onOpen ? "button" : undefined}
      tabIndex={onOpen ? 0 : undefined}
      onClick={onOpen}
      onKeyDown={(e) => {
        if (onOpen && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          onOpen();
        }
      }}
      title={onOpen ? "Abrir las métricas del día" : undefined}
    >
      <div className="cc-head">
        <Icon name="heart" />
        <span className="muted small">Métricas</span>
        {onOpen && <span className="cc-open">Abrir <Icon name="right" /></span>}
      </div>
      {m.sleepSeconds != null && (
        <div title={sleepTitle}>
          Sueño <strong>{hours(m.sleepSeconds)}</strong>
          {m.sleepScore != null && <span className="muted"> · {m.sleepScore}</span>}
        </div>
      )}
      {m.bodyBatteryLow != null && m.bodyBatteryHigh != null && (
        <div>
          Body Battery <strong style={{ color: "var(--ok)" }}>{m.bodyBatteryLow}–{m.bodyBatteryHigh}</strong>
        </div>
      )}
      {m.hrvLastNight != null && (
        <div title={m.hrvWeeklyAvg != null ? `Media de 7 días: ${Math.round(m.hrvWeeklyAvg)} ms` : undefined}>
          VFC <strong>{Math.round(m.hrvLastNight)} ms</strong>
          {m.hrvStatus && <span className="muted"> · {HRV_STATUS[m.hrvStatus] ?? m.hrvStatus.toLowerCase()}</span>}
        </div>
      )}
      {m.restingHr != null && (
        <div>
          FC reposo <strong>{m.restingHr}</strong> <span className="muted">ppm</span>
        </div>
      )}
    </div>
  );
}

/** Resumen de la semana (columna derecha), como el de TrainingPeaks. */
export function WeekSummary({ wk }: { wk: WeekTotals | undefined }) {
  if (!wk) return <div className="cal-week" />;
  const sports = (Object.entries(wk.bySport) as [Sport, NonNullable<WeekTotals["bySport"][Sport]>][]).filter(
    ([, s]) => s.plannedDurationS > 0 || s.completedDurationS > 0,
  );
  const bar = (done: number, plan: number, color: string) => (
    <span className="ws-bar">
      <span style={{ width: `${plan > 0 ? Math.min(100, (done / plan) * 100) : done > 0 ? 100 : 0}%`, background: color }} />
    </span>
  );
  const f = wk.fitness;
  return (
    <div className="cal-week">
      {f?.projected && <div className="ws-when muted">Previsión para el domingo</div>}
      {f && (
        <div className="ws-fit">
          <div><span className="ws-l" style={{ color: "var(--accent-text)" }}>Estado físico</span><strong style={{ color: "var(--accent-text)" }}>{f.ctl}</strong> <span className="muted">CTL</span></div>
          <div><span className="ws-l" style={{ color: "var(--atl)" }}>Fatiga</span><strong style={{ color: "var(--atl)" }}>{f.atl}</strong> <span className="muted">ATL</span></div>
          <div><span className="ws-l" style={{ color: "#f97316" }}>Forma</span><strong style={{ color: "#f97316" }}>{f.tsb}</strong> <span className="muted">TSB</span></div>
        </div>
      )}
      <Row label="Duración" value={`${fmt.dur(wk.completedDurationS)} / ${fmt.dur(weekGoal(wk).durationS)}`}>{bar(wk.completedDurationS, weekGoal(wk).durationS, "var(--accent-strong)")}</Row>
      <Row label="TSS" value={`${Math.round(wk.completedTss)} / ${Math.round(weekGoal(wk).tss)}`}>{bar(wk.completedTss, weekGoal(wk).tss, "var(--accent-strong)")}</Row>
      {sports.map(([sp, s]) => (
        <Row key={sp} label={SPORT_LABELS[sp]} value={`${fmt.dur(s.completedDurationS)} / ${fmt.dur(weekGoal(s).durationS)}`}>
          {bar(s.completedDurationS, weekGoal(s).durationS, sportColor(sp))}
        </Row>
      ))}
      <div className="ws-tot">
        {sports
          .filter(([, s]) => s.completedDistanceM > 0 || s.plannedDistanceM > 0)
          .map(([sp, s]) => (
            <span key={sp}>
              {SPORT_LABELS[sp]} <strong>{s.completedDistanceM > 0 ? fmt.dist(s.completedDistanceM) : "—"}</strong>
              {s.plannedDistanceM > 0 && <span className="muted"> / {fmt.dist(weekGoal(s).distanceM)}</span>}
            </span>
          ))}
        {wk.elevationGainM > 0 && <span>Desnivel <strong>{Math.round(wk.elevationGainM)} m</strong></span>}
        {wk.workKj > 0 && <span>Trabajo <strong>{Math.round(wk.workKj)} kJ</strong></span>}
      </div>
    </div>
  );
}

function Row({ label, value, children }: { label: string; value: string; children: ReactNode }) {
  return (
    <div className="ws-row">
      <div className="ws-rl">
        <span>{label}</span>
        <strong>{value}</strong>
      </div>
      {children}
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
