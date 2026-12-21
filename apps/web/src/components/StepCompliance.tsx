import { STEP_KIND_LABELS, formatDuration, stepCompliance, type AthleteThresholds, type StepColor, type WorkoutStructure } from "@trainiq/core";
import type { Activity, Streams } from "@trainiq/client";
import { useMemo } from "react";

/** Etiqueta con el color de cumplimiento (verde, amarillo o naranja). */
export function StepBadge({ color, children }: { color: StepColor; children: React.ReactNode }) {
  return <span className={`tag step-${color}`}>{children}</span>;
}

/**
 * Pestaña «Pasos»: cada paso planificado frente a lo hecho, con la media de la métrica del
 * objetivo y el % del tiempo dentro de él (cálculo de `@trainiq/core`).
 */
export function StepsTab({ structure, activity, streams, me }: { structure: WorkoutStructure; activity: Activity; streams?: Streams | null; me?: AthleteThresholds }) {
  const r = useMemo(() => stepCompliance(structure, activity.sport, me ?? {}, activity, streams ?? null), [structure, activity, streams, me]);
  if (!r) return <p className="muted">Esta actividad no tiene vueltas ni datos por segundo con los que comparar los pasos.</p>;
  const scoreColor: StepColor = r.score == null ? "green" : r.score >= 80 ? "green" : r.score >= 50 ? "yellow" : "orange";
  return (
    <div className="card stack">
      <div className="row" style={{ gap: 8 }}>
        <h3 style={{ margin: 0 }}>Cumplimiento por pasos</h3>
        {r.score != null && <StepBadge color={scoreColor}>{r.score} %</StepBadge>}
      </div>
      <div style={{ overflowX: "auto" }}>
        <table className="steps-table">
          <thead>
            <tr>
              <th>Paso</th>
              <th>Planificado</th>
              <th>Hecho</th>
              <th>Media</th>
              <th>En objetivo</th>
            </tr>
          </thead>
          <tbody>
            {r.steps.map((s) => (
              <tr key={s.index}>
                <td>
                  {s.name ?? STEP_KIND_LABELS[s.kind]}
                  {s.rep && <span className="muted small"> {s.rep}</span>}
                </td>
                <td>
                  {s.planned.distanceM ? `${s.planned.distanceM} m` : s.planned.durationS ? formatDuration(s.planned.durationS) : "Hasta vuelta"}
                  {s.planned.targetLabel && <span className="muted"> · {s.planned.targetLabel}</span>}
                </td>
                <td>
                  {formatDuration(s.done.durationS)}
                  {s.amountPct != null && s.amountPct !== 100 && <span className="muted small"> ({s.amountPct} %)</span>}
                </td>
                <td>{s.done.avgLabel ?? "—"}</td>
                <td>{s.inTargetPct != null ? <StepBadge color={s.color}>{s.inTargetPct} %</StepBadge> : <StepBadge color={s.color}>{s.amountPct != null ? `${s.amountPct} %` : "—"}</StepBadge>}</td>
              </tr>
            ))}
            {r.missing > 0 && (
              <tr>
                <td colSpan={5} className="muted">
                  {r.missing === 1 ? "Falta 1 paso" : `Faltan ${r.missing} pasos`}: la actividad terminó antes.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <span className="muted small">
        {r.method === "laps"
          ? "Cada paso con su vuelta del reloj."
          : "Las vueltas no cuadran con los pasos: se comparan por tiempo desde el inicio, con la duración prevista de cada paso."}{" "}
        En objetivo: % del tiempo dentro del rango (±3 %). La nota pondera los pasos con objetivo por su duración.
      </span>
    </div>
  );
}
