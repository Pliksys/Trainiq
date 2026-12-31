import { weekGoal, weekStatus, type DailyMetrics, type Dashboard, type HomeDetail } from "@trainiq/client";
import { FORM_STATES, HRV_STATUS_LABELS, READINESS_LABELS, SLEEP_PHASE_LABELS, SPORT_LABELS, activityLabel, isVirtualRide, sportGroup, weeklyHours, type Consistency, type GarminHome, type Sport, type SportGroup } from "@trainiq/core";
import { router, type Href } from "expo-router";
import { useState, type ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import Svg, { Circle, G, Line, Polygon, Polyline, Rect } from "react-native-svg";
import { fmt } from "../../lib/format";
import { sportColor, useColors, useScheme } from "../../lib/theme";
import { Bar, Key, Keys, n0, n1 } from "../GarminHome";
import { PmcChart } from "../PmcChart";
import { Card, Row, SportDot, Stat, T } from "../ui";
import { RaceWeather, useWeather } from "../Weather";
import { useGlass } from "./Hero";

const signed = (v: number) => `${v < 0 ? "−" : ""}${Math.abs(Math.round(v))}`;
/** «5:40»: horas y minutos. */
const hm = (s: number) => `${Math.floor(Math.round(s / 60) / 60)}:${String(Math.round(s / 60) % 60).padStart(2, "0")}`;
const hours = (s: number) => {
  const m = Math.round(s / 60);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}`;
};

/** Tarjeta de Inicio: título, nota a la derecha y, si se abre, la flecha. */
function Panel({ title, note, to, children }: { title: string; note?: ReactNode; to?: Href; children: ReactNode }) {
  const c = useColors();
  return (
    <Card style={[useGlass(), { gap: 11 }]} onPress={to ? () => router.push(to) : undefined}>
      <Row>
        <T style={{ fontSize: 17, fontWeight: "700", flexShrink: 0 }}>{title}</T>
        <T muted small numberOfLines={1} style={{ flex: 1, textAlign: "right" }}>{note ?? ""}</T>
        {to && <T style={{ color: c.faint, fontSize: 20 }}>›</T>}
      </Row>
      {children}
    </Card>
  );
}

/** Las métricas de la última noche con datos (de la semana en curso). */
const lastMetrics = (d: Dashboard): DailyMetrics | null => [...d.week.days].reverse().find((x) => x.date <= d.today && x.metrics)?.metrics ?? null;

/** VFC, forma y peso, en una tira. */
export function MetricStrip({ d }: { d: Dashboard }) {
  const c = useColors();
  const glass = useGlass();
  const m = lastMetrics(d);
  const items: { label: string; value: string; unit?: string; hint?: string; color?: string; to: Href }[] = [
    ...(m?.hrvLastNight ? [{ label: "VFC", value: String(m.hrvLastNight), unit: "ms", hint: m.hrvStatus ? (HRV_STATUS_LABELS[m.hrvStatus] ?? undefined) : undefined, color: m.hrvStatus === "BALANCED" ? c.ok : m.hrvStatus ? c.warn : undefined, to: `/metrics/${m.date}` as Href }] : []),
    { label: "Forma", value: signed(d.form.tsb), hint: FORM_STATES[d.form.status].label.toLowerCase(), color: c.warn, to: "/forma" },
    ...(d.weight ? [{ label: "Peso", value: n1(d.weight.latest.weightKg), unit: "kg", hint: `media ${n1(d.weight.latest.avg7.weightKg)}`, to: "/peso" as Href }] : []),
  ];
  return (
    <View style={{ flexDirection: "row", borderRadius: 14, overflow: "hidden", ...glass }}>
      {items.map((i, k) => (
        <Pressable key={i.label} onPress={() => router.push(i.to)} style={({ pressed }) => ({ flex: 1, padding: 12, gap: 1, borderLeftWidth: k ? StyleSheet.hairlineWidth : 0, borderColor: c.border, opacity: pressed ? 0.6 : 1 })}>
          <T muted small>{i.label}</T>
          <T style={{ fontSize: 22, fontWeight: "700", color: i.color ?? c.text }}>{i.value}{i.unit ? <T small> {i.unit}</T> : null}</T>
          <T muted small numberOfLines={1} style={{ fontSize: 12 }}>{i.hint ?? ""}</T>
        </Pressable>
      ))}
    </View>
  );
}

/** Colores del sueño, como en las métricas del día: profundo, ligero, REM y despierto. */
const SLEEP = { light: ["#1e3a8a", "#60a5fa", "#a855f7", "#f472b6"], dark: ["#3b82f6", "#93c5fd", "#d8b4fe", "#f9a8d4"] } as const;
/** Filas del hipnograma, de arriba abajo: despierto, REM, ligero y profundo. */
const PHASE_ROW = [3, 2, 1, 0];

export function RecoveryPanel({ d, home }: { d: Dashboard; home?: HomeDetail }) {
  const c = useColors();
  const phases = SLEEP[useScheme()];
  const m = lastMetrics(d);
  if (!m) return null;
  const g = d.garmin?.recovery?.date === m.date ? d.garmin.recovery : null;
  const rings = [
    { label: "Disposición", value: g?.score ?? null, r: 50, color: c.accent, hint: g?.level ? READINESS_LABELS[g.level]?.toLowerCase() : undefined },
    { label: "Sueño", value: m.sleepScore, r: 38.5, color: phases[2] },
    { label: "Body Battery", value: g?.bodyBatteryNow ?? m.bodyBatteryHigh, r: 27, color: c.ok },
  ];
  const main = rings.find((x) => x.value != null);
  const note = g?.recoveryTimeMin != null && g.recoveryTimeMin >= 60 ? `${Math.round(g.recoveryTimeMin / 60)} h para recuperarte` : m.date === d.today ? undefined : fmt.short(m.date);
  const night = home?.night?.date === m.date ? home.night : null;
  const battery = home?.bodyBattery?.date === m.date ? home.bodyBattery : null;
  return (
    <Panel title="Recuperación" note={note} to={`/metrics/${m.date}`}>
      <Row style={{ gap: 16 }}>
        <View style={{ width: 112, height: 112, alignItems: "center", justifyContent: "center" }}>
          <Svg width={112} height={112} style={StyleSheet.absoluteFill}>
            <G rotation={-90} origin="56, 56">
              {rings.map(({ r, color, value }) => {
                const len = 2 * Math.PI * r;
                return (
                  <G key={r}>
                    <Circle cx={56} cy={56} r={r} fill="none" stroke={c.border} strokeWidth={8} />
                    {!!value && <Circle cx={56} cy={56} r={r} fill="none" stroke={color} strokeWidth={8} strokeLinecap="round" strokeDasharray={[(len * Math.min(100, value)) / 100, len]} />}
                  </G>
                );
              })}
            </G>
          </Svg>
          {main && <T maxFontSizeMultiplier={1.1} style={{ fontSize: 21, fontWeight: "700" }}>{main.value}</T>}
        </View>
        <View style={{ flex: 1 }}>
          {rings.map((x, i) => (
            <Row key={x.label} style={{ paddingVertical: 6, borderTopWidth: i ? StyleSheet.hairlineWidth : 0, borderColor: c.border }}>
              <View style={{ width: 9, height: 9, borderRadius: 3, backgroundColor: x.color }} />
              <T small style={{ flex: 1 }}>{x.label}{x.hint ? <T muted small> {x.hint}</T> : null}</T>
              <T bold>{x.value ?? "—"}</T>
            </Row>
          ))}
        </View>
      </Row>
      {(m.restingHr || (!night && m.sleepSeconds)) && (
        <T small>{[!night && m.sleepSeconds ? `Has dormido ${hours(m.sleepSeconds)}` : null, m.restingHr ? `FC en reposo ${m.restingHr} ppm` : null, m.hrvWeeklyAvg ? `VFC media ${m.hrvWeeklyAvg} ms` : null].filter(Boolean).join(" · ")}</T>
      )}
      {night && <Hypnogram m={m} levels={night.levels} colors={phases} />}
      {battery && <Battery b={battery} />}
    </Panel>
  );
}

const Ends = ({ items }: { items: (string | null)[] }) => (
  <View style={{ flexDirection: "row", justifyContent: "space-between" }}>{items.map((x, i) => <T key={i} muted small style={{ fontSize: 11 }}>{x ?? ""}</T>)}</View>
);

function Hypnogram({ m, levels, colors }: { m: DailyMetrics; levels: NonNullable<HomeDetail["night"]>["levels"]; colors: readonly string[] }) {
  const c = useColors();
  const total = Math.max(1, levels.at(-1)![1]);
  const [w, setW] = useState(0);
  const x = (v: number) => (v / total) * w;
  const y = (phase: number) => PHASE_ROW.indexOf(phase) * 20 + 1;
  const by = [m.deepSleepSeconds, m.lightSleepSeconds, m.remSleepSeconds, m.awakeSleepSeconds];
  return (
    <View style={{ gap: 5 }}>
      <Row><T bold small style={{ flex: 1 }}>Sueño</T>{m.sleepSeconds ? <T muted small>{hours(m.sleepSeconds)}</T> : null}</Row>
      <View style={{ height: 80 }} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
        {w > 0 && (
          <Svg width={w} height={80}>
            {levels.slice(1).map(([from, , phase], i) => {
              const [a, b] = [y(levels[i]![2]), y(phase)];
              return <Line key={from} x1={x(from)} x2={x(from)} y1={Math.min(a, b) + 8} y2={Math.max(a, b) + 8} stroke={c.faint} />;
            })}
            {levels.map(([from, to, phase]) => <Rect key={from} x={x(from)} y={y(phase)} width={Math.max(2, x(to) - x(from))} height={16} rx={3} fill={colors[phase]!} />)}
          </Svg>
        )}
      </View>
      <Ends items={[m.sleepStart, m.sleepEnd]} />
      <Keys>{by.map((s, i) => (s != null ? <Key key={i} color={colors[i]!}>{SLEEP_PHASE_LABELS[i as 0 | 1 | 2 | 3]} {hm(s)}</Key> : null))}</Keys>
    </View>
  );
}

function Battery({ b }: { b: NonNullable<HomeDetail["bodyBattery"]> }) {
  const c = useColors();
  const [w, setW] = useState(0);
  const H = 62;
  const pts = b.values.flatMap((v, i) => (v == null ? [] : [[((i * b.stepMin) / 1440) * w, H - (v / 100) * H] as const]));
  if (pts.length < 2) return null;
  const line = pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  return (
    <View style={{ gap: 5 }}>
      <Row><T bold small style={{ flex: 1 }}>Body Battery</T>{b.wake != null && <T muted small>al despertar {b.wake}</T>}</Row>
      <View style={{ height: H }} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
        {w > 0 && (
          <Svg width={w} height={H}>
            <Line x1={0} x2={w} y1={H - 0.5} y2={H - 0.5} stroke={c.border} />
            <Polygon points={`${pts[0]![0]},${H} ${line} ${pts.at(-1)![0]},${H}`} fill={c.ok} fillOpacity={0.18} />
            <Polyline points={line} fill="none" stroke={c.ok} strokeWidth={2} />
          </Svg>
        )}
      </View>
      <Ends items={["0 h", "12 h", "24 h"]} />
    </View>
  );
}

const LETTERS = ["L", "M", "X", "J", "V", "S", "D"];

/** La semana: tiempo y TSS, y una columna por día con lo hecho (lleno) y lo que falta (contorno). */
export function WeekPanel({ d }: { d: Dashboard }) {
  const c = useColors();
  const t = d.week.totals;
  const H = 84;
  const days = d.week.days.map((x) => ({
    date: x.date,
    parts: [
      ...x.workouts.map((w) => ({ sport: w.sport, s: w.activity?.durationS ?? w.plannedDurationS ?? 0, state: w.activity ? "done" : w.status === "missed" ? "missed" : "plan" })),
      ...x.activities.map((a) => ({ sport: a.sport, s: a.durationS, state: "done" })),
    ].filter((p) => p.s > 0),
  }));
  const max = Math.max(3600, ...days.map((x) => x.parts.reduce((s, p) => s + p.s, 0)));
  return (
    <Panel title="Semana" note={weekStatus(d)} to="/semana">
      <Row style={{ alignItems: "baseline", gap: 18 }}>
        <T muted small><T style={{ fontSize: 22, fontWeight: "700" }}>{hm(t.completedDurationS)}</T> de {hm(weekGoal(t).durationS)} h</T>
        <T muted small><T style={{ fontSize: 22, fontWeight: "700" }}>{Math.round(t.completedTss)}</T> de {Math.round(weekGoal(t).tss)} TSS</T>
      </Row>
      <View style={{ flexDirection: "row", gap: 6 }}>
        {days.map((x, i) => (
          <View key={x.date} style={{ flex: 1, gap: 4 }}>
            <View style={{ height: H, justifyContent: "flex-end", gap: 2 }}>
              {x.parts.map((p, k) => (
                <View key={k} style={{ height: Math.max(6, (p.s / max) * (H - 6)), borderRadius: 4, ...(p.state === "done" ? { backgroundColor: sportColor(p.sport) } : { borderWidth: 1.5, borderStyle: "dashed", borderColor: p.state === "missed" ? c.missed : sportColor(p.sport) }) }} />
              ))}
              {!x.parts.length && <View style={{ height: 3, borderRadius: 2, backgroundColor: c.border }} />}
            </View>
            <T small maxFontSizeMultiplier={1.2} bold={x.date === d.today} style={{ textAlign: "center", fontSize: 12, color: x.date === d.today ? c.accent : c.muted }}>{LETTERS[i]}</T>
          </View>
        ))}
      </View>
      <Keys>{d.week.bySport.filter((s) => s.completedDurationS > 0).map((s) => <Key key={s.sport} color={sportColor(s.sport)}>{SPORT_LABELS[s.sport]} {hm(s.completedDurationS)}</Key>)}</Keys>
    </Panel>
  );
}

/** Kcal y su previsión, pasos y minutos de intensidad de Garmin; sin datos de hoy, lo dice y enseña ayer. */
export function DayPanel({ g }: { g: GarminHome }) {
  const c = useColors();
  const { day, yesterday: y } = g;
  if (y)
    return (
      <Panel title="Tu día" note="Garmin, aún sin datos de hoy" to={`/metrics/${y.date}`}>
        <T muted small>Sincroniza el reloj con Garmin Connect para ver tus calorías y pasos de hoy.</T>
        <Row style={{ alignItems: "flex-start" }}>
          {y.totalKcal != null && <Stat label="Kcal ayer" value={n0(y.totalKcal)} />}
          {y.steps != null && <Stat label="Pasos ayer" value={n0(y.steps)} />}
        </Row>
      </Panel>
    );
  if (!day) return null;
  const { kcal: k, steps: s, intensity: i } = day;
  const left = (k?.restLeft ?? 0) + (k?.movingLeft ?? 0);
  const active = sportColor("run");
  const rest = sportColor("other");
  const max = Math.max(1, ...(s?.days ?? []).map((x) => x.steps ?? 0));
  return (
    <Panel title="Tu día" note={`Garmin, hasta las ${day.dataUntil ?? fmt.time(day.updatedAt)}`} to={`/metrics/${day.date}`}>
      {day.behind && <T small style={{ color: c.warnInk, fontWeight: "600" }}>El reloj lleva rato sin enviar datos. Abre Garmin Connect para sincronizarlo.</T>}
      {k && (
        <>
          <Row style={{ alignItems: "flex-start" }}>
            <Stat label="Kcal quemadas" value={n0(k.total)} />
            {k.forecast != null && <Stat label="Previstas hoy" value={n0(k.forecast)} color={c.accent} />}
          </Row>
          <Bar max={k.forecast ?? k.total} parts={[{ value: k.resting, color: rest }, { value: k.active, color: active }, { value: k.workoutsLeft ?? 0, color: active, faded: true }]} />
          <Keys>
            <Key color={rest}>Reposo {n0(k.resting)}</Key>
            <Key color={active}>Activas {n0(k.active)}</Key>
            {!!k.workoutsLeft && <Key color={active} faded>Entrenos por hacer ~{n0(k.workoutsLeft)}</Key>}
            {left > 0 && <Key color={c.border}>Reposo y movimiento que faltan ~{n0(left)}</Key>}
          </Keys>
        </>
      )}
      <Row style={{ alignItems: "flex-start", gap: 14, marginTop: k ? 4 : 0 }}>
        {s && (
          <View style={{ flex: 1, gap: 6 }}>
            <Stat label="Pasos" value={n0(s.today)} hint={s.goal ? `de ${n0(s.goal)}` : undefined} />
            <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 4, height: 34 }}>
              {s.days.map((x) => <View key={x.date} style={{ flex: 1, height: Math.max(3, ((x.steps ?? 0) / max) * 34), borderRadius: 3, backgroundColor: c.accent, opacity: x.date === day.date ? 1 : 0.45 }} />)}
            </View>
          </View>
        )}
        <View style={{ flex: 1, gap: 6 }}>
          <Stat label="Min. de intensidad" value={n0(i.week)} hint={i.goal ? `de ${i.goal} esta semana` : "esta semana"} />
          {!!i.goal && <Bar max={i.goal} parts={[{ value: i.week, color: c.progress }]} />}
        </View>
      </Row>
    </Panel>
  );
}

export function FormPanel({ d }: { d: Dashboard }) {
  const c = useColors();
  const at = d.pmc.findIndex((p) => p.date === d.today);
  const st = FORM_STATES[d.form.status];
  return (
    <Panel title="Forma física" to="/forma">
      <PmcChart data={d.pmc.slice(Math.max(0, at - 60), at + 1)} today={d.today} height={110} tsb />
      <Keys>
        <Key color={c.accent}>Fitness {Math.round(d.form.ctl)}</Key>
        <Key color="#db2777">Fatiga {Math.round(d.form.atl)}</Key>
        <Key color="#f59e0b">Forma {signed(d.form.tsb)}, {st.label.toLowerCase()}</Key>
      </Keys>
      <T muted small>{st.hint}.</T>
    </Panel>
  );
}

export function EventsPanel({ d }: { d: Dashboard }) {
  const c = useColors();
  const wx = useWeather();
  const next = d.nextKeyEvent;
  const nextWx = next ? wx.data?.events.find((x) => x.eventId === next.id) : undefined;
  if (!d.upcomingEvents.length) return null;
  return (
    <Panel title="Próximos eventos">
      {d.upcomingEvents.slice(0, 4).map((e) => (
        <Pressable key={e.id} onPress={() => router.push({ pathname: "/event/edit", params: { id: e.id } })} style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 12, opacity: pressed ? 0.6 : 1 })}>
          <View style={{ width: 46, alignItems: "center" }}>
            <T style={{ fontSize: 24, lineHeight: 28, fontWeight: "700", color: c.accent }}>{e.daysToGo}</T>
            <T muted small style={{ fontSize: 11 }}>{e.daysToGo === 1 ? "día" : "días"}</T>
          </View>
          <View style={{ flex: 1, gap: 1 }}>
            <T bold numberOfLines={2}>{e.name}{e.priority ? <T style={{ color: c.accent, fontWeight: "700", fontSize: 13 }}>  {e.priority}</T> : null}</T>
            <T muted small>{[fmt.day(e.date), e.distanceM ? fmt.dist(e.distanceM).replace(".", ",") : null, e.goal].filter(Boolean).join(" · ")}</T>
            {e.id === next?.id && next.projectedForm && <T muted small>Forma prevista {signed(next.projectedForm.tsb)} con lo planificado</T>}
          </View>
        </Pressable>
      ))}
      {nextWx && <RaceWeather w={nextWx} />}
      {next?.type === "race" && (
        <Pressable onPress={() => router.push({ pathname: "/fueling", params: { eventId: next.id, title: next.name } })} hitSlop={8} style={{ minHeight: 32, justifyContent: "center" }}>
          <T style={{ color: c.accent, fontWeight: "600" }}>Avituallamiento para {next.name}</T>
        </Pressable>
      )}
    </Panel>
  );
}

export function RecentPanel({ d }: { d: Dashboard }) {
  const c = useColors();
  if (!d.recentActivities.length) return null;
  return (
    <Panel title="Últimas actividades" to="/actividades">
      {d.recentActivities.slice(0, 5).map((a) => (
        <Pressable key={a.id} onPress={() => router.push(`/activity/${a.id}`)} style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 10, paddingTop: 9, borderTopWidth: StyleSheet.hairlineWidth, borderColor: c.border, opacity: pressed ? 0.6 : 1 })}>
          <SportDot sport={a.sport} />
          <View style={{ flex: 1, gap: 1 }}>
            <T bold numberOfLines={1}>{a.title ?? activityLabel(a)}</T>
            <T muted small numberOfLines={1}>{[fmt.short(a.startTime), fmt.dur(a.durationS), a.distanceM ? fmt.dist(a.distanceM).replace(".", ",") : null, isVirtualRide(a) ? "Virtual" : null].filter(Boolean).join(" · ")}</T>
          </View>
          <T bold>{fmt.tss(a.tss)}<T muted small style={{ fontWeight: "400" }}> TSS</T></T>
        </Pressable>
      ))}
    </Panel>
  );
}

const GROUPS: { key: SportGroup; label: string; sport: Sport }[] = [
  { key: "run", label: "Carrera", sport: "run" },
  { key: "bike", label: "Ciclismo", sport: "bike" },
  { key: "swim", label: "Natación", sport: "swim" },
  { key: "strength", label: "Fuerza", sport: "strength" },
  { key: "other", label: "Otros", sport: "other" },
];

/** «Horas por semana» de Rendimiento: las 13 últimas, por deporte. */
export function HoursCard({ consistency }: { consistency: Consistency }) {
  const c = useColors();
  const weeks = weeklyHours(consistency);
  const max = Math.max(3600, ...weeks.map((w) => w.total));
  const last = weeks.at(-1)!;
  const full = weeks.slice(0, -1);
  const mean = full.reduce((s, w) => s + w.total, 0) / Math.max(1, full.length);
  const used = GROUPS.filter((g) => weeks.some((w) => w.seconds[g.key]));
  return (
    <Card style={{ gap: 10 }}>
      <Row style={{ alignItems: "flex-start" }}>
        <Stat label="Esta semana" value={hours(last.total)} />
        <Stat label="Media semanal" value={hours(mean)} color={c.accent} />
      </Row>
      <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 4, height: 110 }} accessible accessibilityLabel={`Horas de las últimas ${weeks.length} semanas`}>
        {weeks.map((w) => (
          <View key={w.from} style={{ flex: 1, height: Math.max(2, (w.total / max) * 110), borderRadius: 3, overflow: "hidden", justifyContent: "flex-end", backgroundColor: c.border }}>
            {[...used].reverse().map((g) => (w.seconds[g.key] ? <View key={g.key} style={{ flex: w.seconds[g.key], backgroundColor: sportColor(g.sport) }} /> : null))}
          </View>
        ))}
      </View>
      <Ends items={[fmt.short(weeks[0]!.from), `máximo ${hours(max)}`, "ahora"]} />
      <Keys>{used.map((g) => <Key key={g.key} color={sportColor(g.sport)}>{g.label}</Key>)}</Keys>
    </Card>
  );
}
