import { LOAD_BALANCE_LABELS, LOAD_STATUS_LABELS, TRAINING_STATUS_LABELS, vo2Trend, type GarminFitness } from "@trainiq/core";
import type { ReactNode } from "react";
import { View, type StyleProp, type ViewStyle } from "react-native";
import { sportColor, useColors } from "../lib/theme";
import { Card, KV, Row, Stat, T } from "./ui";

export const n0 = (v: number) => String(Math.round(v)).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
export const n1 = (v: number) => v.toFixed(1).replace(".", ",");

/** Barra de tramos de colores; lo que falta hasta `max` queda del color del fondo. */
export function Bar({ parts, max }: { parts: { value: number; color: string; faded?: boolean }[]; max: number }) {
  const c = useColors();
  return (
    <View style={{ height: 10, borderRadius: 5, backgroundColor: c.border, overflow: "hidden", flexDirection: "row" }}>
      {parts.map((p, i) => (
        <View key={i} style={{ width: `${Math.min(100, (p.value / Math.max(1, max)) * 100)}%`, backgroundColor: p.color, opacity: p.faded ? 0.45 : 1 }} />
      ))}
    </View>
  );
}

export function Key({ color, faded, children }: { color: string; faded?: boolean; children: ReactNode }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
      <View style={{ width: 9, height: 9, borderRadius: 3, backgroundColor: color, opacity: faded ? 0.45 : 1 }} />
      <T muted small>{children}</T>
    </View>
  );
}

export const Keys = ({ children }: { children: ReactNode }) => <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: 12, rowGap: 3 }}>{children}</View>;

/** Tarjeta «Condición»: VO₂máx, estado de entrenamiento y carga según Garmin. */
export function ConditionCard({ f, style }: { f: GarminFitness; style?: StyleProp<ViewStyle> }) {
  const c = useColors();
  const { vo2max: v, load, balance: b } = f;
  const parts = [
    { label: "Aeróbica baja", value: b?.aerobicLow ?? 0, color: sportColor("swim") },
    { label: "Aeróbica alta", value: b?.aerobicHigh ?? 0, color: sportColor("run") },
    { label: "Anaeróbica", value: b?.anaerobic ?? 0, color: sportColor("strength") },
  ];
  const total = parts.reduce((s, p) => s + p.value, 0);
  const status = f.status ? TRAINING_STATUS_LABELS[f.status] : undefined;
  const loadLabel = load?.status ? LOAD_STATUS_LABELS[load.status] : undefined;
  const balanceLabel = b?.feedback ? LOAD_BALANCE_LABELS[b.feedback] : undefined;
  return (
    <Card style={style}>
      <T style={{ fontSize: 17, fontWeight: "700", marginBottom: 2 }}>Condición</T>
      {(v?.run != null || v?.bike != null) && (
        <Row style={{ alignItems: "flex-start" }}>
          {v.run != null && <Stat label="VO₂máx carrera" value={n1(v.run)} hint={v.runPrev != null ? vo2Trend(v.run, v.runPrev) : undefined} />}
          {v.bike != null && <Stat label="VO₂máx bici" value={n1(v.bike)} hint={v.bikePrev != null ? vo2Trend(v.bike, v.bikePrev) : undefined} />}
        </Row>
      )}
      {status && <KV label="Estado" value={status} />}
      {load?.acute != null && load.chronic != null && (
        <KV
          label="Carga 7 d / 28 d"
          value={<>{n0(load.acute)} / {n0(load.chronic)}{loadLabel ? <T style={{ color: load.status === "OPTIMAL" ? c.ok : c.warn }}> {loadLabel}</T> : null}</>}
        />
      )}
      {total > 0 && (
        <>
          <KV label="Reparto (4 semanas)" value={<T style={{ color: b?.feedback === "BALANCED" ? c.ok : c.warn }}>{balanceLabel ?? ""}</T>} />
          <Bar parts={parts} max={total} />
          <Keys>{parts.map((p) => <Key key={p.label} color={p.color}>{p.label} {Math.round((p.value / total) * 100)} %</Key>)}</Keys>
        </>
      )}
    </Card>
  );
}
