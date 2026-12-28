import type { WeighIn, WeightHome } from "@trainiq/client";
import { kg1, signed1 } from "@trainiq/core";
import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import Svg, { Circle, G, Line, Polyline, Text as SvgText } from "react-native-svg";
import { api } from "../lib/api";
import { fmt } from "../lib/format";
import { useColors } from "../lib/theme";
import { Icon } from "./Icon";
import { ListRow, ListSection } from "./list";
import { Card, Row, Stat, T } from "./ui";

export interface WeightPoint {
  date: string;
  value: number;
  avg: number;
}

const dayNumber = (d: string) => Date.parse(`${d}T12:00:00Z`) / 86_400_000;

/** «hoy, 7:12» o «26 dic, 7:30». */
export const weighedAt = (e: Pick<WeighIn, "date" | "measuredAt">, today: string) => `${e.date === today ? "hoy" : fmt.short(e.date)}, ${fmt.time(e.measuredAt)}`;

/** Evolución: cada pesaje en gris y la media de 7 días en línea. */
export function WeightChart({ points, height = 130 }: { points: WeightPoint[]; height?: number }) {
  const c = useColors();
  const [w, setW] = useState(0);
  if (!points.length) return null;
  const all = points.flatMap((p) => [p.value, p.avg]);
  const lo = Math.floor(Math.min(...all));
  const hi = Math.max(lo + 1, Math.ceil(Math.max(...all)));
  const step = Math.max(1, Math.ceil((hi - lo) / 4));
  const ticks = Array.from({ length: Math.floor((hi - lo) / step) + 1 }, (_, i) => lo + i * step);
  const d0 = dayNumber(points[0]!.date);
  const span = dayNumber(points.at(-1)!.date) - d0;
  const [left, right, top, bottom] = [30, 8, 8, 20];
  const x = (date: string) => (span ? left + ((dayNumber(date) - d0) / span) * (w - left - right) : (left + w - right) / 2);
  const y = (v: number) => top + ((hi - v) / (hi - lo)) * (height - top - bottom);
  const last = points.at(-1)!;
  return (
    <View onLayout={(e) => setW(e.nativeEvent.layout.width)} style={{ height }}>
      {w > 0 && (
        <Svg width={w} height={height}>
          {ticks.map((t) => (
            <G key={t}>
              <Line x1={left} x2={w - right} y1={y(t)} y2={y(t)} stroke={c.border} />
              <SvgText x={left - 7} y={y(t) + 4} fontSize={11} fill={c.muted} textAnchor="end">{String(t)}</SvgText>
            </G>
          ))}
          <SvgText x={span ? left : x(last.date)} y={height - 4} fontSize={11} fill={c.muted} textAnchor={span ? "start" : "middle"}>{fmt.short(points[0]!.date)}</SvgText>
          {span > 0 && <SvgText x={w - right} y={height - 4} fontSize={11} fill={c.muted} textAnchor="end">{fmt.short(last.date)}</SvgText>}
          {points.map((p, i) => <Circle key={i} cx={x(p.date)} cy={y(p.value)} r={2} fill={c.muted} opacity={0.5} />)}
          <Polyline points={points.map((p) => `${x(p.date)},${y(p.avg)}`).join(" ")} fill="none" stroke={c.accent} strokeWidth={2} strokeLinejoin="round" />
          <Circle cx={x(last.date)} cy={y(last.avg)} r={4.5} fill={c.accent} stroke={c.panel} strokeWidth={2} />
        </Svg>
      )}
    </View>
  );
}

export function WeightLegend() {
  const c = useColors();
  return (
    <Row style={{ gap: 14 }}>
      <Row style={{ gap: 6 }}><View style={{ width: 14, height: 2, backgroundColor: c.accent }} /><T muted small>Media de 7 días</T></Row>
      <Row style={{ gap: 6 }}><View style={{ width: 5, height: 5, borderRadius: 3, backgroundColor: c.muted, opacity: 0.6 }} /><T muted small>Cada pesaje</T></Row>
    </Row>
  );
}

/** Tarjeta de Hoy y de Rendimiento: último peso y tendencia de 90 días. */
export function WeightCard({ w, today }: { w: WeightHome; today: string }) {
  const c = useColors();
  const e = w.latest;
  return (
    <Card onPress={() => router.push("/peso")}>
      <Row>
        <Icon name="scalemass" glyph="◫" color={c.accent} size={18} />
        <T style={{ fontSize: 13, fontWeight: "600", color: c.muted, textTransform: "uppercase" }}>Peso</T>
        <T muted small style={{ flex: 1 }}>{weighedAt(e, today)}</T>
        <T style={{ color: c.faint, fontSize: 20 }}>›</T>
      </Row>
      <Row style={{ alignItems: "flex-start" }}>
        <Stat label="Peso" value={`${kg1(e.weightKg)} kg`} />
        {e.fatPct != null && <Stat label="Grasa (est.)" value={`${kg1(e.fatPct)} %`} />}
        {e.muscleKg != null && <Stat label="Músculo (est.)" value={`${kg1(e.muscleKg)} kg`} />}
      </Row>
      {w.trend.length > 1 && <WeightChart points={w.trend.map((p) => ({ date: p.date, value: p.weightKg, avg: p.avg }))} height={104} />}
      <T muted small>Media de 7 días {kg1(e.avg7.weightKg)} kg{w.change30 != null ? ` · ${signed1(w.change30)} kg en 30 días` : ""}</T>
    </Card>
  );
}

/** «Peso y composición» de Rendimiento; sin pesajes, cómo empezar. */
export function WeightSection() {
  const q = useQuery({ queryKey: ["dashboard"], queryFn: api.dashboard });
  if (!q.data) return null;
  return (
    <View style={{ gap: 6 }}>
      <T style={{ fontSize: 20, fontWeight: "600", paddingHorizontal: 16, paddingTop: 6 }}>Peso y composición</T>
      {q.data.weight ? (
        <WeightCard w={q.data.weight} today={q.data.today} />
      ) : (
        <ListSection footer="Con la báscula Xiaomi Mi Body Composition Scale, o apuntándolo a mano.">
          <ListRow label="Empezar a seguir tu peso" onPress={() => router.push("/peso")} />
        </ListSection>
      )}
    </View>
  );
}

/** Los datos de un pesaje. */
export function Composition({ e, ftp, title }: { e: WeighIn; ftp: number | null; title?: string }) {
  if (e.bmi == null && ftp == null) return null;
  return (
    <ListSection title={title} footer={e.fatPct != null ? "La báscula mide el peso y la impedancia. El resto se estima con tu altura, edad y sexo: sirve para ver la tendencia, no como medida exacta." : undefined}>
      {e.fatPct != null && <ListRow label="Grasa" value={`${kg1(e.fatPct)} %`} />}
      {e.muscleKg != null && <ListRow label="Músculo" value={`${kg1(e.muscleKg)} kg`} />}
      {e.waterPct != null && <ListRow label="Agua" value={`${kg1(e.waterPct)} %`} />}
      {e.boneKg != null && <ListRow label="Hueso" value={`${kg1(e.boneKg)} kg`} />}
      {e.bmi != null && <ListRow label="IMC" value={kg1(e.bmi)} />}
      {ftp != null && <ListRow label="FTP" value={`${(ftp / e.weightKg).toFixed(2).replace(".", ",")} W/kg`} />}
    </ListSection>
  );
}
