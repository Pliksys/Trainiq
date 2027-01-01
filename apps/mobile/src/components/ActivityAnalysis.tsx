import type { Activity, Lap, Streams } from "@trainiq/client";
import { decimal, cadenceFactor, cadenceUnit, formatDuration, formatPace, type Sport } from "@trainiq/core";
import { useMemo, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import Svg, { Line, Path, Polygon } from "react-native-svg";
import { fmt, speedLabel } from "../lib/format";
import { BRAND, useColors, useScheme } from "../lib/theme";
import { ActivityMap, trackOf } from "./ActivityMap";
import { Card, Row, T } from "./ui";

/**
 * Análisis de una actividad al estilo de TrainingPeaks: métricas del resumen, mapa, gráfico
 * combinado (elevación de fondo y pulso, potencia, ritmo, cadencia y temperatura encima) y
 * vueltas con una gráfica de barras por métrica.
 */

export const isPace = (s: Sport) => s === "run" || s === "swim" || s === "walk" || s === "hike";
const n0 = (v: number | null | undefined) => (v == null ? "—" : String(Math.round(v)));

// ── Resumen ────────────────────────────────────────────────────────────────────────

export function AnalysisCard({ activity: a }: { activity: Activity }) {
  const c = useColors();
  const an = a.analysis;
  if (!an) return null;
  const pace = isPace(a.sport);
  const sp = (v: number | null) => (pace ? speedLabel(a.sport, v).replace(/ \/.*$/, "") : v ? (v * 3.6).toFixed(1) : "—");
  const rows: [string, string, [string, string, string] | null][] = [
    ["Potencia", "W", an.power && [n0(an.power.min), n0(an.power.avg), n0(an.power.max)]],
    ["Pulso", "ppm", an.hr && [n0(an.hr.min), n0(an.hr.avg), n0(an.hr.max)]],
    ["Cadencia", cadenceUnit(a.sport), an.cadence && [n0(an.cadence.min), n0(an.cadence.avg), n0(an.cadence.max)]],
    [pace ? "Ritmo" : "Velocidad", pace ? (a.sport === "swim" ? "/100m" : "/km") : "km/h", an.speed && [pace ? "" : sp(an.speed.min), sp(an.speed.avg), sp(an.speed.max)]],
    ["Elevación", "m", an.altitude && [n0(an.altitude.min), n0(an.altitude.avg), n0(an.altitude.max)]],
    ["Temperatura", "°C", an.temperature && [n0(an.temperature.min), n0(an.temperature.avg), n0(an.temperature.max)]],
  ];
  const shown = rows.filter((r): r is [string, string, [string, string, string]] => !!r[2]);
  const totals: [string, string, string][] = [
    ["Trabajo", an.workKj != null ? String(an.workKj) : "—", "kJ"],
    ["PN", n0(an.normalizedPower), "W"],
    ["IV", an.variabilityIndex != null ? decimal(an.variabilityIndex, 2) : "—", ""],
    ["EF", an.efficiencyFactor != null ? decimal(an.efficiencyFactor, 2) : "—", ""],
    [an.decouplingBasis === "power" ? "Pw:Hr" : "Pa:Hr", an.decouplingPct != null ? decimal(an.decouplingPct, 2) : "—", "%"],
    ["W/kg", an.wattsPerKg != null ? decimal(an.wattsPerKg, 2) : "—", ""],
    ["Subida", n0(an.elevationGainM), "m"],
    ["Bajada", n0(an.elevationLossM), "m"],
    ["VAM", n0(an.vam), "m/h"],
    ["Calorías", n0(a.calories), "kcal"],
  ];
  return (
    <Card title="Métricas del entrenamiento">
      <View style={{ flexDirection: "row", flexWrap: "wrap", rowGap: 10 }}>
        {totals
          .filter(([, v]) => v !== "—")
          .map(([k, v, u]) => (
            <View key={k} style={{ width: "33.33%" }}>
              <T muted small>{k}</T>
              <T bold>
                {v}
                {u ? <T muted small> {u}</T> : null}
              </T>
            </View>
          ))}
      </View>
      {shown.length > 0 && (
        <View style={{ marginTop: 8, gap: 6 }}>
          <Row>
            <T small muted style={{ flex: 1.7 }}> </T>
            <T small muted style={styles.cell}>Mín</T>
            <T small muted style={styles.cell}>Media</T>
            <T small muted style={styles.cell}>Máx</T>
          </Row>
          {shown.map(([label, unit, [mn, avg, mx]]) => (
            <Row key={label} style={{ borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border, paddingTop: 6 }}>
              <T small style={{ flex: 1.7 }}>
                {label} <T small muted>{unit}</T>
              </T>
              <T small style={styles.cell}>{mn}</T>
              <T small bold style={styles.cell}>{avg}</T>
              <T small style={styles.cell}>{mx}</T>
            </Row>
          ))}
        </View>
      )}
    </Card>
  );
}

export function MapCard({ streams }: { streams: Streams }) {
  const track = useMemo(() => trackOf(streams.lat, streams.lng), [streams]);
  if (track.length < 2) return null;
  return (
    <Card title="Mapa">
      <ActivityMap track={track} />
    </Card>
  );
}

// ── Gráfico ────────────────────────────────────────────────────────────────────────

type Key = "hr" | "power" | "pace" | "cadence" | "temperature";
const SERIES: { key: Key; label: string; color: string }[] = [
  { key: "hr", label: "Pulso", color: "#db2777" },
  { key: "power", label: "Potencia", color: "#a855f7" },
  { key: "pace", label: "Ritmo", color: BRAND.cyan },
  { key: "cadence", label: "Cadencia", color: "#f59e0b" },
  { key: "temperature", label: "Temp.", color: "#0d9488" },
];
const H = 220;

/** Gráfico único: elevación de fondo y las series encima; arrastrando el dedo se leen los valores. */
export function StreamChart({ streams, sport, avgCadence }: { streams: Streams; sport: Sport; avgCadence?: number | null }) {
  const c = useColors();
  const pace = isPace(sport);
  const cf = cadenceFactor(sport, avgCadence);
  const [width, setWidth] = useState(0);
  const [hidden, setHidden] = useState<Set<Key>>(new Set(["temperature"]));
  const [cursor, setCursor] = useState<number | null>(null);
  const n = streams.t.length;

  const data = useMemo(() => {
    const per = sport === "swim" ? 100 : 1000;
    const col = (k: Key): (number | null)[] => {
      if (k === "pace") return (streams.speed ?? []).map((v) => (v == null || v < 0.5 ? null : pace ? per / v : v * 3.6));
      if (k === "cadence") return (streams.cadence ?? []).map((v) => (v ? v * cf : null));
      if (k === "hr") return (streams.hr ?? []).map((v) => (v ? v : null));
      return streams[k] ?? [];
    };
    return Object.fromEntries(SERIES.map((s) => [s.key, col(s.key)])) as Record<Key, (number | null)[]>;
  }, [streams, sport, pace, cf]);
  const present = SERIES.filter((s) => data[s.key].some((v) => v != null)).map((s) => (s.key === "pace" && !pace ? { ...s, label: "Velocidad" } : s));
  const alt = streams.altitude ?? [];
  const hasAlt = alt.some((v) => v != null);
  if (!present.length && !hasAlt) return <T muted>Sin datos para el gráfico.</T>;

  const xAt = (i: number) => (n > 1 ? (i / (n - 1)) * width : 0);
  // Escala por serie (ritmo recortado a percentiles e invertido: más rápido arriba).
  const scale = (vals: (number | null)[], opts: { invert?: boolean; trim?: boolean; pad?: number } = {}) => {
    const nums = vals.filter((v): v is number => v != null).sort((x, y) => x - y);
    if (!nums.length) return null;
    let lo = opts.trim ? nums[Math.floor(nums.length * 0.01)]! : nums[0]!;
    let hi = opts.trim ? nums[Math.floor(nums.length * 0.97)]! : nums[nums.length - 1]!;
    const pad = (hi - lo || 1) * (opts.pad ?? 0.08);
    lo -= pad;
    hi += pad;
    return (v: number) => {
      const f = Math.min(1, Math.max(0, (v - lo) / (hi - lo)));
      return opts.invert ? f * H : H - f * H;
    };
  };
  const path = (vals: (number | null)[], y: (v: number) => number) => {
    let d = "";
    let pen = false;
    vals.forEach((v, i) => {
      if (v == null) {
        pen = false;
        return;
      }
      d += `${pen ? "L" : "M"}${xAt(i).toFixed(1)},${y(v).toFixed(1)}`;
      pen = true;
    });
    return d;
  };
  const altY = scale(alt, { pad: 0.6 });
  const altPoly = hasAlt && altY && width ? `0,${H} ${alt.map((v, i) => `${xAt(i).toFixed(1)},${(v == null ? H : altY(v)).toFixed(1)}`).join(" ")} ${width},${H}` : "";

  const fmtVal = (k: Key, v: number | null | undefined) =>
    v == null ? "—" : k === "pace" ? (pace ? formatPace(v) : `${v.toFixed(1)}`) : k === "temperature" ? `${Math.round(v)}°` : String(Math.round(v));
  const touch = (x: number) => setCursor(Math.max(0, Math.min(n - 1, Math.round((x / (width || 1)) * (n - 1)))));
  const at = cursor ?? null;

  return (
    <Card>
      <Row style={{ gap: 12, flexWrap: "wrap" }}>
        {present.map((s) => {
          const off = hidden.has(s.key);
          return (
            <Pressable
              key={s.key}
              hitSlop={6}
              onPress={() =>
                setHidden((h) => {
                  const next = new Set(h);
                  if (next.has(s.key)) next.delete(s.key);
                  else next.add(s.key);
                  return next;
                })
              }
            >
              <T small style={{ fontWeight: "600", color: off ? c.muted : s.color, opacity: off ? 0.6 : 1 }}>
                {off ? "○" : "●"} {s.label}
                {at != null && !off ? ` ${fmtVal(s.key, data[s.key][at])}` : ""}
              </T>
            </Pressable>
          );
        })}
      </Row>
      <View
        style={{ height: H }}
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        onStartShouldSetResponder={() => true}
        onMoveShouldSetResponder={() => true}
        onResponderTerminationRequest={() => false}
        onResponderGrant={(e) => touch(e.nativeEvent.locationX)}
        onResponderMove={(e) => touch(e.nativeEvent.locationX)}
        onResponderRelease={() => setCursor(null)}
      >
        {width > 0 && (
          <Svg width={width} height={H}>
            {altPoly ? <Polygon points={altPoly} fill={c.faint} opacity={0.45} /> : null}
            {present
              .filter((s) => !hidden.has(s.key))
              .map((s) => {
                const y = scale(data[s.key], { invert: s.key === "pace" && pace, trim: s.key === "pace" });
                return y ? <Path key={s.key} d={path(data[s.key], y)} stroke={s.color} strokeWidth={1.4} fill="none" /> : null;
              })}
            {at != null && <Line x1={xAt(at)} x2={xAt(at)} y1={0} y2={H} stroke={c.text} strokeWidth={1} />}
          </Svg>
        )}
      </View>
      <Row style={{ justifyContent: "space-between" }}>
        <T muted small>0:00</T>
        <T muted small>
          {at != null
            ? `${formatDuration(streams.t[at] ?? 0)}${alt[at] != null ? ` · ${Math.round(alt[at]!)} m` : ""}`
            : hasAlt
              ? "Elevación de fondo · arrastra para ver valores"
              : "Arrastra para ver valores"}
        </T>
        <T muted small>{fmt.dur(streams.t[n - 1] ?? 0)}</T>
      </Row>
    </Card>
  );
}

// ── Vueltas ────────────────────────────────────────────────────────────────────────

interface LapMetric {
  key: string;
  label: string;
  color: string;
  value: (l: Lap) => number | null;
  format: (v: number) => string;
  zoom?: boolean;
}

export function LapsTab({ activity: a }: { activity: Activity }) {
  const c = useColors();
  const dark = useScheme() === "dark";
  const laps = a.laps ?? [];
  const [sel, setSel] = useState<number | null>(null);
  if (laps.length === 0) return <T muted>Esta actividad no tiene vueltas.</T>;
  const pace = isPace(a.sport);
  const all: LapMetric[] = [
    { key: "hr", label: "Frecuencia cardiaca", color: dark ? "#f472b6" : "#b91c1c", value: (l) => l.avgHr, format: (v) => `${Math.round(v)} ppm`, zoom: true },
    // Ritmo con la velocidad como altura: barra más alta = más rápido.
    { key: "speed", label: pace ? "Ritmo" : "Velocidad", color: dark ? "#38bdf8" : "#1e40af", value: (l) => l.avgSpeed, format: (v) => speedLabel(a.sport, v), zoom: true },
    { key: "power", label: "Potencia", color: dark ? "#a78bfa" : "#7c3aed", value: (l) => l.avgPower, format: (v) => `${Math.round(v)} W`, zoom: true },
    { key: "duration", label: "Duración", color: dark ? "#94a3b8" : "#334155", value: (l) => l.durationS, format: (v) => fmt.dur(v) },
    { key: "distance", label: "Distancia", color: dark ? "#2dd4bf" : "#0f766e", value: (l) => l.distanceM, format: (v) => fmt.dist(v) },
  ];
  const metrics = all.filter((m) => laps.some((l) => m.value(l)));
  const lap = sel != null ? laps[sel] : null;
  return (
    <>
      {lap && (
        <Card title={`Vuelta ${sel! + 1}`}>
          <View style={{ flexDirection: "row", flexWrap: "wrap", rowGap: 8 }}>
            {metrics.map((m) => {
              const v = m.value(lap);
              return (
                <View key={m.key} style={{ width: "33.33%" }}>
                  <T muted small>{m.label}</T>
                  <T bold>{v ? m.format(v) : "—"}</T>
                </View>
              );
            })}
          </View>
        </Card>
      )}
      {metrics.map((m) => (
        <LapBars key={m.key} laps={laps} metric={m} selected={sel} onSelect={(i) => setSel(i === sel ? null : i)} />
      ))}
      <Card title="Vueltas">
        <Row>
          <T small muted style={{ width: 22 }}>#</T>
          <T small muted style={{ flex: 1 }}>Tiempo</T>
          <T small muted style={{ flex: 1 }}>Dist.</T>
          <T small muted style={{ flex: 1.1 }}>{pace ? "Ritmo" : "Vel."}</T>
          <T small muted style={{ width: 44, textAlign: "right" }}>W</T>
          <T small muted style={{ width: 36, textAlign: "right" }}>FC</T>
        </Row>
        {laps.map((l, i) => (
          <Pressable key={i} onPress={() => setSel(i === sel ? null : i)}>
            <Row style={{ borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border, paddingTop: 5, backgroundColor: i === sel ? c.accentSoft : "transparent" }}>
              <T muted small style={{ width: 22 }}>{i + 1}</T>
              <T small style={{ flex: 1 }}>{fmt.dur(l.durationS)}</T>
              <T small style={{ flex: 1 }}>{l.distanceM ? fmt.dist(l.distanceM) : ""}</T>
              <T small style={{ flex: 1.1 }}>{speedLabel(a.sport, l.avgSpeed).replace(/ \/.*$/, "")}</T>
              <T small style={{ width: 44, textAlign: "right" }}>{l.avgPower ? Math.round(l.avgPower) : ""}</T>
              <T small style={{ width: 36, textAlign: "right" }}>{l.avgHr ? Math.round(l.avgHr) : ""}</T>
            </Row>
          </Pressable>
        ))}
      </Card>
    </>
  );
}

function LapBars({ laps, metric: m, selected, onSelect }: { laps: Lap[]; metric: LapMetric; selected: number | null; onSelect: (i: number) => void }) {
  const vals = laps.map((l) => m.value(l) ?? 0);
  const pos = vals.filter((v) => v > 0);
  const max = Math.max(...vals) || 1;
  const min = m.zoom && pos.length ? Math.min(...pos) * 0.9 : 0;
  const tick = (v: number) => (m.key === "speed" ? m.format(v).replace(/ .*$/, "") : m.format(v));
  return (
    <Card title={m.label}>
      <Row style={{ justifyContent: "space-between" }}>
        <T muted small>máx {tick(max)}</T>
        {m.zoom && pos.length ? <T muted small>mín {tick(Math.min(...pos))}</T> : null}
      </Row>
      <View style={{ height: 110, flexDirection: "row", alignItems: "flex-end", gap: 2 }}>
        {vals.map((v, i) => (
          <Pressable key={i} onPress={() => onSelect(i)} style={{ flex: 1, height: "100%", justifyContent: "flex-end" }}>
            <View
              style={{
                height: `${Math.max(3, ((v - min) / (max - min || 1)) * 100)}%`,
                backgroundColor: m.color,
                opacity: selected == null || selected === i ? 0.9 : 0.35,
                borderTopLeftRadius: 2,
                borderTopRightRadius: 2,
              }}
            />
          </Pressable>
        ))}
      </View>
      <Row style={{ justifyContent: "space-between" }}>
        <T muted small>1</T>
        <T muted small>{laps.length}</T>
      </Row>
    </Card>
  );
}

const styles = StyleSheet.create({
  cell: { flex: 1, textAlign: "right", fontVariant: ["tabular-nums"] },
});
