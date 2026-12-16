import { useState } from "react";
import { View } from "react-native";
import Svg, { G, Line, Polyline, Text as SvgText } from "react-native-svg";
import { BRAND, useColors } from "../lib/theme";

interface Point {
  date: string;
  ctl: number;
  atl: number;
  tsb: number;
  projected: boolean;
}

/**
 * Fitness (azul) y fatiga (rosa), y con `tsb` la forma (naranja, en su propia escala).
 * Lo proyectado va en discontinua; `events` marca días con una línea verde.
 */
export function PmcChart({ data, today, height = 120, tsb, events = [] }: { data: Point[]; today: string; height?: number; tsb?: boolean; events?: { date: string; name: string }[] }) {
  const c = useColors();
  const [w, setW] = useState(0);
  if (!data.length) return null;
  const n = data.length;
  const max = Math.max(...data.flatMap((d) => [d.ctl, d.atl]), 10) * 1.08;
  const x = (i: number) => 4 + (i * (w - 8)) / Math.max(1, n - 1);
  const y = (v: number) => height - 6 - (v / max) * (height - 18);
  const tmax = Math.max(30, ...data.map((d) => Math.abs(d.tsb)));
  const ty = (v: number) => height / 2 - (v / tmax) * (height / 2 - 10);
  const idx = (date: string) => data.findIndex((d) => d.date >= date);
  const t = idx(today);
  const pts = (key: "ctl" | "atl" | "tsb", from: number, to: number, f: (v: number) => number) =>
    data
      .slice(Math.max(0, from), to + 1)
      .map((d, i) => `${x(i + Math.max(0, from))},${f(d[key])}`)
      .join(" ");
  const cut = t < 0 ? n - 1 : t;
  const line = (key: "ctl" | "atl" | "tsb", color: string, f: (v: number) => number, width: number) => (
    <>
      <Polyline points={pts(key, 0, cut, f)} fill="none" stroke={color} strokeWidth={width} />
      {cut < n - 1 && <Polyline points={pts(key, cut, n - 1, f)} fill="none" stroke={color} strokeWidth={width} strokeDasharray="4 3" />}
    </>
  );
  return (
    <View onLayout={(e) => setW(e.nativeEvent.layout.width)} style={{ height }}>
      {w > 0 && (
        <Svg width={w} height={height}>
          {tsb && <Line x1={0} x2={w} y1={ty(0)} y2={ty(0)} stroke={c.border} />}
          {t >= 0 && <Line x1={x(t)} x2={x(t)} y1={4} y2={height - 4} stroke={c.faint} />}
          {events.map((e) => {
            const i = idx(e.date);
            if (i < 0) return null;
            return (
              <G key={e.date + e.name}>
                <Line x1={x(i)} x2={x(i)} y1={4} y2={height - 4} stroke={c.ok} strokeDasharray="2 2" />
                <SvgText x={x(i) - 3} y={12} fontSize={10} fill={c.ok} textAnchor="end">{e.name.length > 22 ? `${e.name.slice(0, 21)}…` : e.name}</SvgText>
              </G>
            );
          })}
          {tsb && line("tsb", "#f59e0b", ty, 1.5)}
          {line("atl", "#db2777", y, 1.6)}
          {line("ctl", BRAND.cyan, y, 2.2)}
        </Svg>
      )}
    </View>
  );
}
