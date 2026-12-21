import type { FuelingView } from "@trainiq/client";
import type { FuelSegment } from "@trainiq/core";
import { View } from "react-native";
import { useColors } from "../lib/theme";
import { Card, Row, Stat, T } from "./ui";

/** Plan de avituallamiento: pautas por hora, plan minuto a minuto y lo que hay que llevar. */

export const SEG_LABEL: Record<FuelSegment["sport"], string> = { swim: "Natación", bike: "Bici", run: "Carrera", other: "Prueba" };

/** «1:05», «−0:15». */
export function clock(s: number): string {
  const neg = s < 0;
  const m = Math.round(Math.abs(s) / 60);
  return `${neg ? "−" : ""}${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`;
}

const dec = (n: number) => n.toFixed(1).replace(".", ",");

export function FuelingPlanView({ v }: { v: FuelingView }) {
  const c = useColors();
  const s = v.settings;
  const multi = s.segments.length > 1;
  const carbs = multi
    ? s.segments
        .filter((x) => x.sport !== "swim")
        .map((x) => x.carbsPerHour ?? s.carbsPerHour)
        .join("/")
    : String(s.carbsPerHour);
  return (
    <>
      <Card>
        <Row style={{ alignItems: "flex-start" }}>
          <Stat label={multi ? "g/h hidratos (bici/carrera)" : "g/h hidratos"} value={carbs} />
          <Stat label="ml/h líquido" value={s.fluidMlPerHour} />
          <Stat label="mg/h sodio" value={s.sodiumMgPerHour} />
        </Row>
        <T muted small>
          {multi ? `${s.segments.map((x) => `${SEG_LABEL[x.sport]} ${clock(x.durationS)}`).join(" · ")}. ` : `Duración prevista ${clock(v.plan.totals.durationS)}. `}
          Total: {v.plan.totals.carbsG} g de hidratos · {dec(v.plan.totals.fluidMl / 1000)} l · {dec(v.plan.totals.sodiumMg / 1000)} g de sodio
          {v.tempC != null ? `. Máxima prevista ${v.tempC} °C.` : "."}
        </T>
      </Card>
      <View style={{ gap: 6 }}>
        <T bold>Plan</T>
        <View style={{ backgroundColor: c.panel, borderRadius: 12, overflow: "hidden" }}>
          {v.plan.items.length ? (
            v.plan.items.map((x, i) => (
              <View key={i} style={{ flexDirection: "row", gap: 12, paddingHorizontal: 14, paddingVertical: 10, borderTopWidth: i ? 1 : 0, borderTopColor: c.border }}>
                <T bold style={{ width: 52, color: c.muted, fontVariant: ["tabular-nums"] }}>{clock(x.atS)}</T>
                <T style={{ flex: 1 }}>
                  {x.text}
                  {multi ? <T muted small>{` · ${SEG_LABEL[x.segment].toLowerCase()}`}</T> : null}
                </T>
              </View>
            ))
          ) : (
            <T muted style={{ padding: 14 }}>Con esta duración no hace falta comer: bebe según la sed.</T>
          )}
        </View>
      </View>
      {v.plan.carry.length > 0 && (
        <T small>
          <T small bold>Lleva: </T>
          {v.plan.carry.map((x) => `${String(x.count).replace(".", ",")} × ${x.name}`).join(" · ")}
        </T>
      )}
      {s.notes ? <T muted small>{s.notes}</T> : null}
      <T muted small>Son pautas generales de deporte de resistencia, no consejo médico. Pruébalo antes en los entrenos largos.</T>
    </>
  );
}
