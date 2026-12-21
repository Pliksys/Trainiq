import type { Activity, Streams } from "@trainiq/client";
import { STEP_KIND_LABELS, stepCompliance, type AthleteThresholds, type StepColor, type WorkoutStructure } from "@trainiq/core";
import { useMemo } from "react";
import { View } from "react-native";
import { fmt } from "../lib/format";
import { useCompliance } from "../lib/theme";
import { Card, T } from "./ui";

function Badge({ color, children }: { color: StepColor; children: string }) {
  const C = useCompliance();
  return (
    <View style={{ backgroundColor: C[color].bg, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 }}>
      <T small style={{ color: C[color].fg, fontWeight: "700" }}>{children}</T>
    </View>
  );
}

/** Pestaña «Pasos»: cada paso planificado frente a lo hecho (cálculo de `@trainiq/core`). */
export function StepsTab({ structure, activity, streams, me }: { structure: WorkoutStructure; activity: Activity; streams?: Streams | null; me?: AthleteThresholds }) {
  const r = useMemo(() => stepCompliance(structure, activity.sport, me ?? {}, activity, streams ?? null), [structure, activity, streams, me]);
  if (!r) return <T muted>Esta actividad no tiene vueltas ni datos por segundo con los que comparar los pasos.</T>;
  const scoreColor: StepColor = r.score == null || r.score >= 80 ? "green" : r.score >= 50 ? "yellow" : "orange";
  return (
    <Card title="Cumplimiento por pasos">
      {r.score != null && (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <T muted small>Nota</T>
          <Badge color={scoreColor}>{`${r.score} %`}</Badge>
        </View>
      )}
      {r.steps.map((s) => (
        <View key={s.index} style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          <View style={{ flex: 1 }}>
            <T bold>
              {s.name ?? STEP_KIND_LABELS[s.kind]}
              {s.rep ? <T muted small>{`  ${s.rep}`}</T> : null}
            </T>
            <T muted small>
              {[s.planned.durationS ? fmt.dur(s.planned.durationS) : s.planned.distanceM ? `${s.planned.distanceM} m` : "Hasta vuelta", s.planned.targetLabel].filter(Boolean).join(" · ")}
              {" → "}
              {[fmt.dur(s.done.durationS), s.done.avgLabel].filter(Boolean).join(" · ")}
            </T>
          </View>
          <Badge color={s.color}>{s.inTargetPct != null ? `${s.inTargetPct} %` : s.amountPct != null ? `${s.amountPct} %` : "—"}</Badge>
        </View>
      ))}
      {r.missing > 0 && <T muted small>{r.missing === 1 ? "Falta 1 paso" : `Faltan ${r.missing} pasos`}: la actividad terminó antes.</T>}
      <T muted small>
        {r.method === "laps" ? "Cada paso con su vuelta del reloj." : "Las vueltas no cuadran con los pasos: se comparan por tiempo desde el inicio."} El % es el tiempo dentro del objetivo (±3 %).
      </T>
    </Card>
  );
}
