import type { DailyMetricsDay, DailyMetricsTrendPoint } from "@trainiq/client";
import {
  HRV_STATUS_LABELS,
  READINESS_LABELS,
  SLEEP_PHASE_LABELS,
  SLEEP_QUALIFIER_LABELS,
  SLEEP_SUBSCORE_LABELS,
  addDays,
  meanOf,
  type DailyMetricsSeries,
  type SleepPhase,
} from "@trainiq/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Stack, router, useLocalSearchParams } from "expo-router";
import type { ReactNode } from "react";
import { Pressable, View, useWindowDimensions } from "react-native";
import Svg, { Line, Path, Polygon, Rect, Text as SvgText } from "react-native-svg";
import { Card, ErrorText, Loading, Screen, T } from "../../components/ui";
import { api } from "../../lib/api";
import { capitalize, fmt } from "../../lib/format";
import { useColors, useScheme, type Colors } from "../../lib/theme";

/**
 * Métricas diarias de Garmin de un día (se abre desde la fila «Métricas» del calendario):
 * resumen, sueño con hipnograma, la noche cada 5 min, el día y los últimos 28 días.
 */

const METRIC_COLORS = {
  light: { hr: "#e11d48", resp: "#7c3aed", spo2: "#0d9488", deep: "#1e3a8a", lightSleep: "#60a5fa", rem: "#a855f7", awake: "#f472b6", rest: "#0ea5e9", grid: "#eef2f6" },
  dark: { hr: "#fb7185", resp: "#c084fc", spo2: "#2dd4bf", deep: "#3b82f6", lightSleep: "#93c5fd", rem: "#d8b4fe", awake: "#f9a8d4", rest: "#38bdf8", grid: "#1b2a44" },
};
type MC = (typeof METRIC_COLORS)["light"];

const hm = (s: number) => `${Math.floor(s / 3600)}:${String(Math.round((s % 3600) / 60)).padStart(2, "0")} h`;
const n1 = (v: number) => v.toLocaleString("es-ES", { maximumFractionDigits: 1 });
const PHASE_ROW: Record<SleepPhase, number> = { 3: 0, 2: 1, 1: 2, 0: 3 };
const phaseColor = (m: MC, p: SleepPhase) => [m.deep, m.lightSleep, m.rem, m.awake][p]!;
const AXIS = 28;

export default function MetricsScreen() {
  const { date } = useLocalSearchParams<{ date: string }>();
  const c = useColors();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["metrics", date], queryFn: () => api.metrics.day(date) });
  const refresh = useMutation({
    mutationFn: () => api.metrics.refresh(date),
    onSuccess: (d) => {
      qc.setQueryData(["metrics", date], d);
      // Inicio y Nutrición enseñan las kcal y los pasos de este mismo día.
      for (const k of ["calendar", "dashboard", "nutrition"]) void qc.invalidateQueries({ queryKey: [k] });
    },
  });
  const go = (d: string) => router.setParams({ date: d });
  const header = (
    <Stack.Screen
      options={{
        title: capitalize(fmt.day(date)),
        headerRight: () => (
          <View style={{ flexDirection: "row", gap: 18 }}>
            <Pressable hitSlop={8} accessibilityLabel="Día anterior" onPress={() => go(addDays(date, -1))}>
              <T style={{ color: c.accent, fontSize: 22 }}>‹</T>
            </Pressable>
            <Pressable hitSlop={8} accessibilityLabel="Día siguiente" onPress={() => go(addDays(date, 1))}>
              <T style={{ color: c.accent, fontSize: 22 }}>›</T>
            </Pressable>
          </View>
        ),
      }}
    />
  );
  if (q.isPending) return <>{header}<Loading /></>;
  return (
    <>
      {header}
      <Screen onRefresh={() => refresh.mutate()} refreshing={refresh.isPending}>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
          <T muted small>
            {q.data ? `Garmin · consultado ${updatedLabel(q.data.metrics.updatedAt)}` : "Garmin"}
          </T>
          <Pressable hitSlop={8} onPress={() => refresh.mutate()} disabled={refresh.isPending}>
            <T small style={{ color: c.accent, fontWeight: "600" }}>{refresh.isPending ? "Actualizando…" : "↻ Actualizar"}</T>
          </Pressable>
        </View>
        <ErrorText error={refresh.error} />
        {q.data ? <Body d={q.data} /> : <T muted>{q.error instanceof Error ? q.error.message : "No hay métricas de este día."}</T>}
      </Screen>
    </>
  );
}

function updatedLabel(iso: string) {
  const d = new Date(iso);
  const time = d.toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });
  return new Date().toDateString() === d.toDateString() ? `a las ${time}` : `el ${d.toLocaleDateString("es-ES", { day: "numeric", month: "short" })} a las ${time}`;
}

function Body({ d }: { d: DailyMetricsDay }) {
  const c = useColors();
  const mc = METRIC_COLORS[useScheme()];
  const { width } = useWindowDimensions();
  const cw = width - 32 - 28; // pantalla − márgenes − relleno de la tarjeta
  const m = d.metrics;
  const det = m.details ?? {};
  const day = det.day ?? {};
  const sl = det.sleep ?? {};
  const hrv = det.hrv ?? {};
  const rd = det.readiness ?? {};
  const night = d.series?.night;
  const prev = d.trend.filter((t) => t.date < m.date);
  const avg = (k: keyof DailyMetricsTrendPoint) => meanOf(prev.map((t) => t[k] as number | null));
  const sleepAvg = avg("sleepScore");
  const rhrAvg = avg("restingHr");
  const band: [number, number] | undefined = hrv.baseline?.balancedLow != null && hrv.baseline.balancedUpper != null ? [hrv.baseline.balancedLow, hrv.baseline.balancedUpper] : undefined;

  const tiles: ReactNode[] = [];
  if (rd.score != null) tiles.push(<Tile key="rd" label="Disposición" value={String(rd.score)} color={rd.score < 25 ? c.danger : rd.score < 50 ? c.warn : c.ok} sub={[rd.level && (READINESS_LABELS[rd.level] ?? rd.level), rd.recoveryTimeMin ? `recup. ${Math.round(rd.recoveryTimeMin / 60)} h` : null]} />);
  if (m.sleepSeconds != null) tiles.push(<Tile key="sl" label="Sueño" value={hm(m.sleepSeconds)} sub={[m.sleepScore != null && `puntuación ${m.sleepScore}`, sleepAvg != null && `28 d: ${Math.round(sleepAvg)}`]} />);
  if (m.hrvLastNight != null) tiles.push(<Tile key="hrv" label="VFC nocturna" value={`${Math.round(m.hrvLastNight)} ms`} color={m.hrvStatus === "BALANCED" ? c.ok : m.hrvStatus ? c.warn : undefined} sub={[m.hrvStatus && (HRV_STATUS_LABELS[m.hrvStatus] ?? m.hrvStatus.toLowerCase()), m.hrvWeeklyAvg != null && `7 d: ${Math.round(m.hrvWeeklyAvg)}`]} />);
  if (m.restingHr != null) tiles.push(<Tile key="rhr" label="FC en reposo" value={`${m.restingHr} ppm`} sub={[rhrAvg != null && `28 d: ${Math.round(rhrAvg)}`, day.minHr != null && `mín. ${day.minHr}`]} />);
  if (m.bodyBatteryHigh != null) tiles.push(<Tile key="bb" label="Body Battery" value={String(day.bodyBatteryLatest ?? m.bodyBatteryHigh)} color={c.ok} sub={[m.bodyBatteryLow != null && `${m.bodyBatteryLow}–${m.bodyBatteryHigh}`, sl.bodyBatteryChange != null && `+${sl.bodyBatteryChange} de noche`]} />);
  if (day.stressAvg != null) tiles.push(<Tile key="st" label="Estrés medio" value={String(day.stressAvg)} sub={[sl.avgStress != null && `en sueño ${Math.round(sl.avgStress)}`, day.stressMax != null && `máx. ${day.stressMax}`]} />);

  const sleepStats: [string, ReactNode][] = [
    ["Despertares", sl.awakeCount],
    ["Momentos inquietos", sl.restlessMoments],
    ["Estrés en sueño", sl.avgStress != null ? Math.round(sl.avgStress) : null],
    ["FC media", sl.avgHr != null ? `${Math.round(sl.avgHr)} ppm` : null],
    ["Respiración", sl.respirationAvg != null ? `${n1(sl.respirationAvg)} rpm${sl.respirationLow != null && sl.respirationHigh != null ? ` (${sl.respirationLow}–${sl.respirationHigh})` : ""}` : null],
    ["SpO₂", sl.spo2Avg != null ? `${n1(sl.spo2Avg)} %${sl.spo2Low != null ? ` (mín. ${sl.spo2Low})` : ""}` : null],
    ["Alteraciones resp.", sl.breathingDisruption ? (sl.breathingDisruption === "NONE" ? "ninguna" : sl.breathingDisruption.toLowerCase()) : null],
    ["Siesta", sl.napS ? hm(sl.napS) : null],
  ];
  const dayStats: [string, ReactNode][] = [
    ["Pasos", day.steps != null ? `${day.steps.toLocaleString("es-ES")}${day.stepGoal ? ` / ${day.stepGoal.toLocaleString("es-ES")}` : ""}` : null],
    ["Distancia", day.distanceM != null ? fmt.dist(day.distanceM) : null],
    ["Calorías activas", day.activeKcal != null ? `${day.activeKcal} kcal` : null],
    ["Calorías totales", day.totalKcal != null ? `${day.totalKcal} kcal` : null],
    ["Min. de intensidad", day.moderateMin != null || day.vigorousMin != null ? `${(day.moderateMin ?? 0) + 2 * (day.vigorousMin ?? 0)}${day.intensityGoalMin ? ` / ${day.intensityGoalMin} sem.` : ""}` : null],
    ["Pisos", day.floorsUp != null ? Math.round(day.floorsUp) : null],
    ["FC mín.–máx.", day.minHr != null && day.maxHr != null ? `${day.minHr}–${day.maxHr} ppm` : null],
    ["FC reposo 7 d", day.restingHr7d != null ? `${day.restingHr7d} ppm` : null],
    ["Activo / sedentario", day.activeS != null || day.sedentaryS != null ? `${hm((day.activeS ?? 0) + (day.highlyActiveS ?? 0))} / ${hm(day.sedentaryS ?? 0)}` : null],
    ["Body Battery", day.bodyBatteryCharged != null ? `+${day.bodyBatteryCharged} / −${day.bodyBatteryDrained ?? 0}` : null],
    ["Respiración (despierto)", day.respirationAvg != null ? `${n1(day.respirationAvg)} rpm` : null],
    ["SpO₂ del día", day.spo2Avg != null ? `${n1(day.spo2Avg)} %` : null],
  ];
  const subs = SLEEP_SUBSCORE_LABELS.map(([k, label]) => [label, sl.scores?.[k]] as const).filter(([, v]) => v);
  const qualColor = (q?: string) => (q === "EXCELLENT" || q === "GOOD" ? c.ok : q === "FAIR" ? c.warn : q === "POOR" ? c.danger : c.border);

  return (
    <>
      {tiles.length > 0 && <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>{tiles}</View>}

      {m.sleepSeconds != null && (
        <Card title={`Sueño${m.sleepStart && m.sleepEnd ? ` · ${m.sleepStart} → ${m.sleepEnd}` : ""}`}>
          {!!night?.levels?.length && m.sleepStart && <Hypnogram levels={night.levels} start={m.sleepStart} w={cw} c={c} mc={mc} />}
          <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: 14, rowGap: 4 }}>
            {(
              [
                [0, m.deepSleepSeconds],
                [1, m.lightSleepSeconds],
                [2, m.remSleepSeconds],
                [3, m.awakeSleepSeconds],
              ] as [SleepPhase, number | null][]
            )
              .filter(([, s]) => s != null)
              .map(([p, s]) => (
                <View key={p} style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
                  <View style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: phaseColor(mc, p) }} />
                  <T small>
                    {SLEEP_PHASE_LABELS[p]} <T small bold>{hm(s!)}</T>
                    {p !== 3 && m.sleepSeconds ? <T small muted> {Math.round((s! / m.sleepSeconds) * 100)} %</T> : null}
                  </T>
                </View>
              ))}
          </View>
          <Stats items={sleepStats} />
          {subs.length > 0 && (
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 4 }}>
              {subs.map(([label, v]) => (
                <View key={label} style={{ borderWidth: 1, borderColor: qualColor(v!.qualifier), borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 }}>
                  <T small>
                    {label}
                    {v!.qualifier ? ` · ${SLEEP_QUALIFIER_LABELS[v!.qualifier] ?? v!.qualifier.toLowerCase()}` : v!.value != null ? ` · ${v!.value}` : ""}
                  </T>
                </View>
              ))}
            </View>
          )}
        </Card>
      )}

      {night && m.sleepStart && (night.hr || night.hrv || night.resp || night.spo2) && (
        <Card title={`La noche, cada ${night.stepMin} min`}>
          <T muted small>Sombreado: despierto · discontinua: media</T>
          <NightLine label="FC" unit="ppm" color={mc.hr} night={night} values={night.hr} w={cw} c={c} mc={mc} />
          <NightLine label="VFC" unit="ms" color={c.accent} night={night} values={night.hrv} w={cw} c={c} mc={mc} band={band} extra={hrv.max5Min != null ? `máx. 5 min ${Math.round(hrv.max5Min)}` : undefined} />
          <NightLine label="Respiración" unit="rpm" color={mc.resp} night={night} values={night.resp} w={cw} c={c} mc={mc} h={44} />
          <NightLine label="SpO₂" unit="%" color={mc.spo2} night={night} values={night.spo2} w={cw} c={c} mc={mc} h={44} />
          <NightLine label="Estrés" unit="" color={c.warn} night={night} values={night.stress} w={cw} c={c} mc={mc} h={44} />
        </Card>
      )}

      {(d.series?.day || dayStats.some(([, v]) => v != null)) && (
        <Card title="El día">
          {d.series?.day?.bodyBattery && <DayCurve label="Body Battery" values={d.series.day.bodyBattery} step={d.series.day.stepMin} kind="area" w={cw} c={c} mc={mc} />}
          {d.series?.day?.stress && <DayCurve label="Estrés · azul: reposo" values={d.series.day.stress} step={d.series.day.stepMin} kind="bars" w={cw} c={c} mc={mc} />}
          <Stats items={dayStats} />
        </Card>
      )}

      {d.trend.length > 1 && (
        <Card title={`Últimos ${d.trend.length} días`}>
          <TrendBars label="Sueño" trend={d.trend} k="sleepSeconds" color={mc.deep} format={hm} w={cw} c={c} />
          <TrendBars label="VFC" trend={d.trend} k="hrvLastNight" color={c.accent} format={(v) => `${Math.round(v)} ms`} band={band} min={20} w={cw} c={c} />
          <TrendBars label="FC en reposo" trend={d.trend} k="restingHr" color={mc.hr} format={(v) => `${Math.round(v)}`} min={30} w={cw} c={c} />
          <TrendBars label="Body Battery recargado" trend={d.trend} k="bodyBatteryChange" color={c.ok} format={(v) => `+${Math.round(v)}`} w={cw} c={c} />
          <TrendBars label="Puntuación de sueño" trend={d.trend} k="sleepScore" color={mc.lightSleep} format={(v) => `${Math.round(v)}`} w={cw} c={c} />
          <TrendBars label="Disposición para entrenar" trend={d.trend} k="readiness" color={c.warn} format={(v) => `${Math.round(v)}`} w={cw} c={c} />
        </Card>
      )}
    </>
  );
}

function Tile({ label, value, sub, color }: { label: string; value: string; sub: (string | false | null | undefined)[]; color?: string }) {
  const c = useColors();
  return (
    <View style={{ flexBasis: "47%", flexGrow: 1, backgroundColor: c.panel, borderRadius: 12, padding: 12, gap: 2 }}>
      <T muted style={{ fontSize: 11, textTransform: "uppercase", letterSpacing: 0.3 }}>{label}</T>
      <T style={{ fontSize: 22, fontWeight: "700", color }}>{value}</T>
      <T muted small>{sub.filter(Boolean).join(" · ")}</T>
    </View>
  );
}

function Stats({ items }: { items: [string, ReactNode][] }) {
  const shown = items.filter(([, v]) => v != null && v !== "");
  if (!shown.length) return null;
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", rowGap: 8, marginTop: 6 }}>
      {shown.map(([k, v]) => (
        <View key={k} style={{ width: "50%", paddingRight: 8 }}>
          <T muted small>{k}</T>
          <T bold>{v}</T>
        </View>
      ))}
    </View>
  );
}

function hourTicks(start: string, total: number, every = 1) {
  const [h, m] = start.split(":").map(Number);
  const first = (60 - m!) % 60;
  const out: { min: number; label: string }[] = [];
  for (let t = first, i = 0; t <= total; t += 60, i++) {
    const hour = (h! + Math.round((t + m!) / 60)) % 24;
    if (i % every === 0) out.push({ min: t, label: `${hour} h` });
  }
  return out;
}

function Hypnogram({ levels, start, w, c, mc }: { levels: [number, number, SleepPhase][]; start: string; w: number; c: Colors; mc: MC }) {
  const total = Math.max(...levels.map((l) => l[1]));
  const lane = 18;
  const h = lane * 4;
  const x = (min: number) => AXIS + (min / total) * (w - AXIS);
  return (
    <Svg width={w} height={h + 16} style={{ marginVertical: 6 }}>
      {([3, 2, 1, 0] as SleepPhase[]).map((p) => (
        <SvgText key={p} x={0} y={PHASE_ROW[p] * lane + lane * 0.68} fontSize={9} fill={c.muted}>
          {p === 3 ? "Desp" : p === 0 ? "Prof" : p === 1 ? "Lig" : "REM"}
        </SvgText>
      ))}
      {hourTicks(start, total, 2).map((t) => (
        <SvgText key={t.min} x={x(t.min)} y={h + 12} fontSize={9} fill={c.muted} textAnchor="middle">
          {t.label}
        </SvgText>
      ))}
      {hourTicks(start, total).map((t) => (
        <Line key={`l${t.min}`} x1={x(t.min)} x2={x(t.min)} y1={0} y2={h} stroke={mc.grid} strokeWidth={1} />
      ))}
      {levels.map(([a, b, p], i) => (
        <Rect key={i} x={x(a)} y={PHASE_ROW[p] * lane + 2} width={Math.max(1, x(b) - x(a))} height={lane - 4} rx={2} fill={phaseColor(mc, p)} />
      ))}
    </Svg>
  );
}

type Night = NonNullable<DailyMetricsSeries["night"]>;

function NightLine(props: { label: string; unit: string; color: string; night: Night; values?: (number | null)[]; w: number; c: Colors; mc: MC; h?: number; band?: [number, number]; extra?: string }) {
  const { values, night, color, w, c, mc } = props;
  const nums = (values ?? []).filter((v): v is number => v != null);
  if (nums.length < 2) return null;
  const h = props.h ?? 60;
  const total = (values!.length - 1) * night.stepMin;
  const lo = Math.floor(Math.min(...nums, props.band?.[0] ?? Infinity) - 2);
  const hi = Math.ceil(Math.max(...nums, props.band?.[1] ?? -Infinity) + 2);
  const xm = (min: number) => AXIS + (min / total) * (w - AXIS);
  const y = (v: number) => h - ((v - lo) / (hi - lo)) * h;
  const avg = meanOf(nums)!;
  let d = "";
  let pen = false;
  values!.forEach((v, i) => {
    if (v == null) pen = false;
    else {
      d += `${pen ? "L" : "M"}${xm(i * night.stepMin).toFixed(1)},${y(v).toFixed(1)}`;
      pen = true;
    }
  });
  return (
    <View style={{ marginTop: 8 }}>
      <T small>
        {props.label} <T small bold style={{ color }}>{n1(avg)} {props.unit}</T>{" "}
        <T small muted>
          {n1(Math.min(...nums))}–{n1(Math.max(...nums))}
          {props.extra ? ` · ${props.extra}` : ""}
        </T>
      </T>
      <Svg width={w} height={h + 8} style={{ marginTop: 4 }}>
        {(night.levels ?? [])
          .filter((l) => l[2] === 3)
          .map(([a, b], i) => (
            <Rect key={i} x={xm(a)} y={0} width={Math.max(1, xm(b) - xm(a))} height={h} fill={mc.awake} opacity={0.15} />
          ))}
        {props.band && <Rect x={AXIS} y={y(props.band[1])} width={w - AXIS} height={y(props.band[0]) - y(props.band[1])} fill={color} opacity={0.1} />}
        {[lo, hi].map((v) => (
          <SvgText key={v} x={0} y={y(v) + (v === hi ? 9 : -2)} fontSize={9} fill={c.muted}>
            {Math.round(v)}
          </SvgText>
        ))}
        <Line x1={AXIS} x2={w} y1={y(avg)} y2={y(avg)} stroke={color} strokeDasharray="3 3" opacity={0.7} />
        <Path d={d} fill="none" stroke={color} strokeWidth={1.6} strokeLinejoin="round" />
      </Svg>
    </View>
  );
}

function DayCurve({ label, values, step, kind, w, c, mc }: { label: string; values: (number | null)[]; step: number; kind: "area" | "bars"; w: number; c: Colors; mc: MC }) {
  const h = 50;
  const n = (24 * 60) / step;
  const x = (i: number) => 22 + (i / n) * (w - 22);
  const y = (v: number) => h - (v / 100) * h;
  const idx = values.map((v, i) => (v != null ? i : -1)).filter((i) => i >= 0);
  const pts = idx.map((i) => `${x(i).toFixed(1)},${y(values[i]!).toFixed(1)}`).join(" ");
  return (
    <View style={{ marginTop: 8 }}>
      <T small>{label}</T>
      <Svg width={w} height={h + 16} style={{ marginTop: 4 }}>
        {[0, 100].map((v) => (
          <SvgText key={v} x={0} y={y(v) + (v === 100 ? 9 : -2)} fontSize={9} fill={c.muted}>
            {v}
          </SvgText>
        ))}
        <Line x1={22} x2={w} y1={h} y2={h} stroke={mc.grid} />
        {kind === "area" && idx.length > 1 && (
          <>
            <Polygon points={`${x(idx[0]!)},${h} ${pts} ${x(idx.at(-1)!)},${h}`} fill={c.ok} opacity={0.18} />
            <Path d={`M${pts.replaceAll(" ", "L")}`} fill="none" stroke={c.ok} strokeWidth={2} />
          </>
        )}
        {kind === "bars" && idx.map((i) => <Rect key={i} x={x(i)} y={y(values[i]!)} width={Math.max(1, (w - 22) / n - 0.6)} height={h - y(values[i]!)} fill={values[i]! < 26 ? mc.rest : c.warn} />)}
        {[0, 6, 12, 18, 24].map((hh) => (
          <SvgText key={hh} x={x((hh * 60) / step)} y={h + 12} fontSize={9} fill={c.muted} textAnchor="middle">
            {`${hh} h`}
          </SvgText>
        ))}
      </Svg>
    </View>
  );
}

function TrendBars(props: { label: string; trend: DailyMetricsTrendPoint[]; k: keyof DailyMetricsTrendPoint; color: string; format: (v: number) => string; band?: [number, number]; min?: number; w: number; c: Colors }) {
  const { w, c } = props;
  const vals = props.trend.map((t) => t[props.k] as number | null);
  const nums = vals.filter((v): v is number => v != null);
  if (nums.length < 2) return null;
  const h = 40;
  const lo = Math.min(props.min ?? 0, ...nums);
  const hi = Math.max(...nums, props.band?.[1] ?? 0) * 1.06;
  const y = (v: number) => h - ((v - lo) / (hi - lo)) * h;
  const bw = w / vals.length;
  const avg = meanOf(vals.slice(0, -1));
  const last = vals.at(-1);
  return (
    <View style={{ marginTop: 8 }}>
      <T small>
        {props.label} <T small bold>{last != null ? props.format(last) : "—"}</T>
        {avg != null && <T small muted> · media {props.format(avg)}</T>}
      </T>
      <Svg width={w} height={h} style={{ marginTop: 4 }}>
        {props.band && <Rect x={0} y={y(props.band[1])} width={w} height={y(props.band[0]) - y(props.band[1])} fill={c.ok} opacity={0.1} />}
        {vals.map((v, i) => (v == null ? null : <Rect key={i} x={i * bw + 1} y={y(v)} width={Math.max(1, bw - 2)} height={h - y(v)} rx={2} fill={props.color} opacity={i === vals.length - 1 ? 1 : 0.38} />))}
        {avg != null && <Line x1={0} x2={w} y1={y(avg)} y2={y(avg)} stroke={c.text} strokeDasharray="3 3" opacity={0.45} />}
      </Svg>
    </View>
  );
}
