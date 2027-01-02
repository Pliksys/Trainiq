import { MUSCLE_LEVEL_COLORS, MUSCLE_LEVEL_LABELS, bodyPaths, type BodyPathFill, type MuscleGroup } from "@trainiq/core";
import type { User } from "@trainiq/client";

const fill = (level: BodyPathFill["level"]) =>
  level === "skin" ? "var(--panel-2, #f1f5f9)" : level === "hair" ? "var(--border-strong, #cbd5e1)" : level === 0 ? "var(--border, #e2e8f0)" : MUSCLE_LEVEL_COLORS[level];

export const sexOf = (u?: Pick<User, "gender"> | null): "male" | "female" => (u?.gender === "female" ? "female" : "male");

/** Mapa muscular de frente y espalda con los músculos coloreados por nivel (3 directo fuerte, 2 directo, 1 indirecto). */
export function BodyMap({ levels, sex = "male", height = 260 }: { levels: Partial<Record<MuscleGroup, number>>; sex?: "male" | "female"; height?: number }) {
  return (
    <div className="stack" style={{ gap: 8, alignItems: "center" }}>
      <div className="row" style={{ gap: 8, flexWrap: "nowrap", justifyContent: "center" }}>
        {(["front", "back"] as const).map((side) => {
          const b = bodyPaths(levels, side, sex);
          return (
            <figure key={side} style={{ margin: 0, textAlign: "center" }}>
              <svg viewBox={b.viewBox} height={height} role="img" aria-label={side === "front" ? "Frente" : "Espalda"} style={{ display: "block" }}>
                <path d={b.outline} fill="none" stroke="var(--muted, #94a3b8)" strokeWidth={3} opacity={0.6} />
                {b.paths.map((p, i) => (
                  <path key={i} d={p.d} fill={fill(p.level)} />
                ))}
              </svg>
              <figcaption className="muted small">{side === "front" ? "Frente" : "Espalda"}</figcaption>
            </figure>
          );
        })}
      </div>
      <MuscleLegend />
    </div>
  );
}

export function MuscleLegend() {
  return (
    <div className="row small muted" style={{ gap: 16, justifyContent: "center" }}>
      {([3, 2, 1] as const).map((l) => (
        <span key={l} style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
          <i style={{ width: 10, height: 10, borderRadius: 3, background: MUSCLE_LEVEL_COLORS[l], display: "inline-block" }} />
          {MUSCLE_LEVEL_LABELS[l]}
        </span>
      ))}
    </div>
  );
}
