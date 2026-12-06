import type { Activity, ActivityPeaks, Streams, User, Workout } from "@trainiq/client";
import {
  SPORT_LABELS,
  STEP_KIND_LABELS,
  absoluteTarget,
  actualTimeInZones,
  compliance as computeCompliance,
  formatAbsoluteTarget,
  formatDurationWords,
  formatPace,
  plannedTimeInZones,
  targetZoneNames,
  describeDuration,
  describeSet,
  describeTarget,
  estimateStep,
  flattenStructure,
  formatDuration,
  pctDiff,
  seriesStats,
  strengthBlockRounds,
  type Compliance,
  type ComplianceValues,
  type Sport,
  type Step,
  type StepTarget,
  type StrengthWorkout,
  type TimeInZone,
  type WorkoutStructure,
  type ZoneKind,
} from "@trainiq/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";
import { Pressable, StyleSheet, TextInput, View } from "react-native";
import { router } from "expo-router";
import { api } from "../lib/api";
import { openVideo } from "../lib/video";
import { capitalize, fmt, speedLabel } from "../lib/format";
import { COMPLIANCE, sportColor, useColors, type ComplianceKey } from "../lib/theme";
import { Button, Card, ErrorText, Row, Scale, Screen, SportLabel, T } from "./ui";

/**
 * Detalle de una sesión al estilo de TrainingPeaks: el entreno planificado y la
 * actividad que lo completa en una sola pantalla.
 *
 * - Solo planificado: pestañas Resumen (descripción y pasos con objetivos en W, ppm o
 *   ritmo y sus zonas) y Zonas (tiempo planificado en cada zona).
 * - Hecho: pestañas Resumen (cumplimiento), Gráfico, Vueltas, Zonas y Máximos.
 * - Actividad sin plan: las mismas pestañas sin cumplimiento.
 */
export function Session(props: { workout?: Workout; activity?: Activity; onRefresh: () => void; refreshing: boolean }) {
  const { workout: w, activity: a } = props;
  const me = useQuery({ queryKey: ["me"], queryFn: api.me.get });
  const streams = useQuery({ queryKey: ["streams", a?.id], queryFn: () => api.activities.streams(a!.id, 600), enabled: !!a });
  const [tab, setTab] = useState<Tab>("resumen");
  const sport = (a?.sport ?? w?.sport)!;
  const date = w?.date ?? a!.date;
  const comp = w && a ? computeCompliance(planned(w), done(a)) : null;
  const today = new Date().toISOString().slice(0, 10);
  const missed = w && !a && w.date < today;

  return (
    <Screen onRefresh={props.onRefresh} refreshing={props.refreshing}>
      <View style={{ gap: 4 }}>
        <SportLabel sport={sport} />
        <T style={{ fontSize: 26, fontWeight: "700" }}>{w?.title ?? a?.title ?? SPORT_LABELS[sport]}</T>
        <T muted>
          {capitalize(fmt.dayLong(date))}
          {a ? ` · ${fmt.time(a.startTime)}` : ""}
        </T>
      </View>

      <Card>
        <Headline workout={w} activity={a} compliance={comp} />
        {a ? <LapStrip activity={a} /> : w?.structure?.items.length ? <StepStrip structure={w.structure} sport={sport} me={me.data} /> : null}
        {(a || w?.rpe || w?.feel) && <InfoRow workout={w} activity={a} />}
      </Card>

      {missed && (
        <View style={{ backgroundColor: COMPLIANCE.missed.bg, borderRadius: 12, padding: 12 }}>
          <T style={{ color: COMPLIANCE.missed.fg, fontWeight: "600" }}>No se hizo. Si lo hiciste, sincroniza Garmin o sube el .fit.</T>
        </View>
      )}

      {a ? (
        <>
          <Tabs tabs={ACTIVITY_TABS} value={tab} onChange={setTab} />
          {tab === "resumen" && (
            <>
              {w && comp && <ComplianceCard workout={w} activity={a} compliance={comp} />}
              {!w && <ActivityTotals activity={a} />}
              <MetricsCard streams={streams.data} sport={sport} />
              {w && <PlanCard workout={w} me={me.data} collapsible />}
              {w ? <WorkoutFeedback w={w} /> : <ActivityFeedback a={a} />}
            </>
          )}
          {tab === "grafico" && (streams.data ? <Profile streams={streams.data} /> : <T muted>Esta actividad no tiene datos por segundo.</T>)}
          {tab === "vueltas" && <LapsTab activity={a} />}
          {tab === "zonas" && <ZonesTab workout={w} activity={a} streams={streams.data} me={me.data} />}
          {tab === "maximos" && <PeaksTab activity={a} />}
        </>
      ) : (
        w && (
          <>
            {w.structure?.items.length ? <Tabs tabs={PLAN_TABS} value={tab} onChange={setTab} /> : null}
            {tab === "zonas" ? (
              <ZonesTab workout={w} me={me.data} />
            ) : (
              <>
                <PlanCard workout={w} me={me.data} />
                {w.date <= today && <WorkoutFeedback w={w} />}
              </>
            )}
          </>
        )
      )}
    </Screen>
  );
}

// ── Cabecera ───────────────────────────────────────────────────────────────────────

const planned = (w: Workout) => ({ durationS: w.plannedDurationS, distanceM: w.plannedDistanceM, tss: w.plannedTss });
const done = (a: Activity) => ({ durationS: a.movingTimeS ?? a.durationS, distanceM: a.distanceM, tss: a.tss });

function Headline({ workout: w, activity: a, compliance: comp }: { workout?: Workout; activity?: Activity; compliance: Compliance | null }) {
  const c = useColors();
  const v: ComplianceValues = a ? done(a) : w ? planned(w) : {};
  const box = (basis: string, children: ReactNode) => {
    const tone = comp && comp.basis === basis ? COMPLIANCE[comp.color] : null;
    return (
      <View style={[styles.headBox, tone && { borderColor: tone.fg, backgroundColor: tone.bg }]}>
        <T style={{ fontSize: 22, fontWeight: "700", color: tone ? "#0f172a" : c.text }}>{children}</T>
      </View>
    );
  };
  return (
    <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
      {box("duration", fmt.dur(v.durationS))}
      {box("distance", v.distanceM ? fmt.dist(v.distanceM) : "—")}
      {box("tss", <>{fmt.tss(v.tss)}<T muted small> TSS</T></>)}
    </View>
  );
}

const FEEL_LABELS = ["Muy débil", "Débil", "Normal", "Fuerte", "Muy fuerte"];
const SOURCE = { fit: "Archivo .fit", garmin: "Garmin", manual: "Manual" } as const;

function InfoRow({ workout: w, activity: a }: { workout?: Workout; activity?: Activity }) {
  const rpe = w?.rpe ?? a?.rpe;
  return (
    <Row style={{ gap: 14, flexWrap: "wrap" }}>
      {rpe ? <T small>RPE {rpe}</T> : null}
      {w?.feel ? <T small>{["😫", "🙁", "😐", "🙂", "😄"][w.feel - 1]} {FEEL_LABELS[w.feel - 1]}</T> : null}
      <View style={{ flex: 1 }} />
      {a && <T muted small>{SOURCE[a.source]}</T>}
    </Row>
  );
}

/** Vueltas como barras: ancho = duración, alto = potencia o velocidad. */
function LapStrip({ activity: a }: { activity: Activity }) {
  const laps = a.laps ?? [];
  if (laps.length < 2) return null;
  const metric = laps.some((l) => l.avgPower) ? "avgPower" : "avgSpeed";
  const max = Math.max(...laps.map((l) => l[metric] ?? 0)) || 1;
  return (
    <Bars
      items={laps.map((l) => ({ width: l.durationS, height: (l[metric] ?? 0) / max, color: "#8aa9f0" }))}
    />
  );
}

/** El «constructor»: los pasos planificados como bloques (ancho = duración, alto = intensidad). */
export function StepStrip({ structure, sport, me, height }: { structure: WorkoutStructure; sport: Sport; me?: User; height?: number }) {
  const steps = flattenStructure(structure).map((s) => ({ e: estimateStep(s, sport, me ?? {}) }));
  const max = Math.max(1.15, ...steps.map((x) => x.e.intensity));
  return (
    <Bars
      height={height}
      items={steps.map(({ e }) => ({ width: e.durationS, height: e.intensity / max, color: sportColor(sport) }))}
    />
  );
}

function Bars({ items, height = 64 }: { items: { width: number; height: number; color: string }[]; height?: number }) {
  return (
    <View style={{ height, flexDirection: "row", alignItems: "flex-end", gap: 2 }}>
      {items.map((b, i) => (
        <View key={i} style={{ flex: Math.max(b.width, 1), height: `${Math.max(8, b.height * 100)}%`, backgroundColor: b.color, borderTopLeftRadius: 3, borderTopRightRadius: 3 }} />
      ))}
    </View>
  );
}

// ── Pestañas ───────────────────────────────────────────────────────────────────────

type Tab = "resumen" | "grafico" | "vueltas" | "zonas" | "maximos";
const ACTIVITY_TABS: [Tab, string][] = [
  ["resumen", "Resumen"],
  ["grafico", "Gráfico"],
  ["vueltas", "Vueltas"],
  ["zonas", "Zonas"],
  ["maximos", "Máximos"],
];
const PLAN_TABS: [Tab, string][] = [
  ["resumen", "Resumen"],
  ["zonas", "Zonas"],
];

function Tabs({ tabs, value, onChange }: { tabs: [Tab, string][]; value: Tab; onChange: (t: Tab) => void }) {
  const c = useColors();
  return (
    <View style={{ flexDirection: "row", backgroundColor: c.border, borderRadius: 10, padding: 2 }}>
      {tabs.map(([k, label]) => (
        <Pressable
          key={k}
          onPress={() => onChange(k)}
          style={{ flex: 1, paddingVertical: 7, borderRadius: 8, alignItems: "center", backgroundColor: value === k ? c.panel : "transparent" }}
        >
          <T small style={{ fontWeight: value === k ? "700" : "500" }}>{label}</T>
        </Pressable>
      ))}
    </View>
  );
}

// ── Resumen ────────────────────────────────────────────────────────────────────────

const BASIS_LABEL = { duration: "Según la duración", distance: "Según la distancia", tss: "Según el TSS" } as const;
const SEGMENTS: [number, ComplianceKey][] = [
  [50, "orange"],
  [30, "yellow"],
  [40, "green"],
  [30, "yellow"],
  [50, "orange"],
];

function ComplianceCard({ workout: w, activity: a, compliance: comp }: { workout: Workout; activity: Activity; compliance: Compliance }) {
  const c = useColors();
  const pd = planned(w);
  const dn = done(a);
  const plannedSpeed = w.plannedDistanceM && w.plannedDurationS ? w.plannedDistanceM / w.plannedDurationS : null;
  const doneSpeed = a.avgSpeed ?? (a.distanceM && dn.durationS ? a.distanceM / dn.durationS : null);
  const rows: [string, string, string, number | null][] = [
    ["Duración", fmt.dur(pd.durationS), fmt.dur(dn.durationS), pctDiff(pd.durationS, dn.durationS)],
    ["Distancia", pd.distanceM ? fmt.dist(pd.distanceM) : "—", a.distanceM ? fmt.dist(a.distanceM) : "—", pctDiff(pd.distanceM, a.distanceM)],
    [isPace(w.sport) ? "Ritmo medio" : "Velocidad media", speedLabel(w.sport, plannedSpeed), speedLabel(a.sport, doneSpeed), pctDiff(plannedSpeed, doneSpeed)],
    ["Calorías", "—", a.calories ? `${Math.round(a.calories)} kcal` : "—", null],
    ["TSS", fmt.tss(w.plannedTss), fmt.tss(a.tss), pctDiff(w.plannedTss, a.tss)],
    ["IF", w.plannedIf ? w.plannedIf.toFixed(2) : "—", a.intensityFactor ? a.intensityFactor.toFixed(2) : "—", pctDiff(w.plannedIf, a.intensityFactor)],
  ];
  const marker = Math.min(200, Math.max(0, comp.pct ?? 100)) / 2; // % del ancho

  return (
    <Card title="Cumplimiento">
      {comp.pct != null && (
        <View style={{ gap: 6, paddingVertical: 4 }}>
          <View style={{ flexDirection: "row", gap: 3, height: 10 }}>
            {SEGMENTS.map(([flex, key], i) => (
              <View key={i} style={{ flex, backgroundColor: COMPLIANCE[key].fg, opacity: 0.75, borderRadius: 5 }} />
            ))}
            <View style={{ position: "absolute", left: `${marker}%`, top: -5, width: 4, height: 20, marginLeft: -2, borderRadius: 2, backgroundColor: c.text }} />
          </View>
          <T style={{ textAlign: "center", fontSize: 24, fontWeight: "700", color: COMPLIANCE[comp.color].fg }}>{comp.pct} %</T>
          <T muted small style={{ textAlign: "center" }}>{comp.basis ? BASIS_LABEL[comp.basis] : ""}</T>
        </View>
      )}
      <Row style={{ paddingTop: 4 }}>
        <T small muted style={{ flex: 1.2 }}> </T>
        <T small muted style={styles.cell}>Plan</T>
        <T small muted style={styles.cell}>Hecho</T>
        <T small muted style={styles.pct}>%</T>
      </Row>
      {rows.map(([label, p, d, diff]) => (
        <Row key={label} style={{ borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border, paddingTop: 6 }}>
          <T small bold style={{ flex: 1.2 }}>{label}</T>
          <T small muted style={styles.cell}>{p}</T>
          <T small bold style={styles.cell}>{d}</T>
          <T small style={styles.pct}>{diff == null ? "" : `${diff > 0 ? "+" : ""}${diff} %`}</T>
        </Row>
      ))}
    </Card>
  );
}

const isPace = (s: Sport) => s === "run" || s === "swim" || s === "walk" || s === "hike";

function ActivityTotals({ activity: a }: { activity: Activity }) {
  const items: [string, string][] = [
    [isPace(a.sport) ? "Ritmo medio" : "Velocidad media", speedLabel(a.sport, a.avgSpeed)],
    ["IF", a.intensityFactor ? a.intensityFactor.toFixed(2) : "—"],
    ["Potencia media / NP", a.avgPower ? `${Math.round(a.avgPower)} / ${a.normalizedPower ? Math.round(a.normalizedPower) : "—"} W` : "—"],
    ["Desnivel", a.elevationGainM ? `${Math.round(a.elevationGainM)} m` : "—"],
    ["Calorías", a.calories ? `${Math.round(a.calories)} kcal` : "—"],
  ];
  return (
    <Card title="Resumen">
      {items.map(([k, v]) => (
        <Row key={k} style={{ justifyContent: "space-between" }}>
          <T muted>{k}</T>
          <T>{v}</T>
        </Row>
      ))}
    </Card>
  );
}

/** Mín / media / máx de pulso, potencia, cadencia y velocidad. */
function MetricsCard({ streams, sport }: { streams?: Streams | null; sport: Sport }) {
  const c = useColors();
  if (!streams) return null;
  const rows: [string, ReturnType<typeof seriesStats>, (n: number) => string, string][] = [
    ["Frecuencia cardiaca", seriesStats(streams.hr?.map((v) => (v ? v : null))), (n) => String(Math.round(n)), "ppm"],
    ["Potencia", seriesStats(streams.power), (n) => String(Math.round(n)), "W"],
    ["Cadencia", seriesStats(streams.cadence?.map((v) => (v ? v : null))), (n) => String(Math.round(n)), sport === "run" ? "ppm" : "rpm"],
    ["Velocidad", seriesStats(streams.speed), (n) => (n * 3.6).toFixed(1), "km/h"],
  ];
  const shown = rows.filter((r) => r[1]);
  if (!shown.length) return null;
  return (
    <Card title="Métricas del entrenamiento">
      <Row>
        <T small muted style={{ flex: 1.6 }}> </T>
        <T small muted style={styles.cell}>Mín</T>
        <T small muted style={styles.cell}>Media</T>
        <T small muted style={styles.cell}>Máx</T>
      </Row>
      {shown.map(([label, s, f, unit]) => (
        <Row key={label} style={{ borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border, paddingTop: 6 }}>
          <T small style={{ flex: 1.6 }}>
            {label} <T small muted>{unit}</T>
          </T>
          <T small style={styles.cell}>{f(s!.min)}</T>
          <T small bold style={styles.cell}>{f(s!.avg)}</T>
          <T small style={styles.cell}>{f(s!.max)}</T>
        </Row>
      ))}
    </Card>
  );
}

// ── Plan: descripción, pasos y series ──────────────────────────────────────────────

function PlanCard({ workout: w, me, collapsible }: { workout: Workout; me?: User; collapsible?: boolean }) {
  const c = useColors();
  const [open, setOpen] = useState(!collapsible);
  const hasSteps = !!w.structure?.items.length;
  const hasStrength = !!w.strength?.blocks.length;
  if (!w.description && !w.coachNotes && !hasSteps && !hasStrength && !w.videoUrl) return null;
  return (
    <>
      {hasStrength && !w.activityId && (
        <Button title="▶ Iniciar entrenamiento" onPress={() => router.push({ pathname: "/workout/train", params: { id: w.id } })} />
      )}
      <Card title={collapsible ? "Planificado" : undefined}>
        {!collapsible && <T style={{ fontSize: 20, fontWeight: "700" }}>Información sobre el entrenamiento</T>}
        {!collapsible && w.plannedIf ? <T muted small>IF previsto {w.plannedIf.toFixed(2)}</T> : null}
        {w.description && (
          <Section title="Descripción">
            <T>{w.description}</T>
          </Section>
        )}
        {w.videoUrl && (
          <Pressable onPress={() => void openVideo(w.videoUrl!)} hitSlop={6}>
            <T style={{ color: c.accent, fontWeight: "600" }}>▶ Ver vídeo del entreno</T>
          </Pressable>
        )}
        {w.coachNotes && (
          <Section title="Notas del entrenador">
            <T>{w.coachNotes}</T>
          </Section>
        )}
        {open && hasSteps && (
          <Section title="Pasos">
            <StepList structure={w.structure!} sport={w.sport} me={me} />
          </Section>
        )}
        {collapsible && (hasSteps || hasStrength) && (
          <Pressable onPress={() => setOpen((o) => !o)} hitSlop={6}>
            <T style={{ color: c.accent, fontWeight: "600" }}>{open ? "Ocultar pasos" : "Ver pasos"}</T>
          </Pressable>
        )}
      </Card>
      {open && hasStrength && <StrengthView strength={w.strength!} />}
    </>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={{ gap: 4, marginTop: 4 }}>
      <T small style={{ fontWeight: "700", textTransform: "uppercase" }}>{title}</T>
      {children}
    </View>
  );
}

/** Pasos numerados como en TrainingPeaks: «10 min @ 130–156 W» y debajo sus zonas. */
function StepList({ structure, sport, me }: { structure: WorkoutStructure; sport: Sport; me?: User }) {
  return (
    <View style={{ gap: 10 }}>
      {structure.items.map((item, i) =>
        item.type === "step" ? (
          <StepLine key={i} n={`${i + 1}.`} step={item} sport={sport} me={me} />
        ) : (
          <View key={i} style={{ gap: 8 }}>
            <Row style={{ alignItems: "flex-start" }}>
              <T bold style={{ width: 26 }}>{i + 1}.</T>
              <T bold style={{ flex: 1 }}>Repetir {item.count} veces</T>
            </Row>
            <View style={{ paddingLeft: 26, gap: 8 }}>
              {item.steps.map((s, j) => <StepLine key={j} n={`${String.fromCharCode(97 + j)}.`} step={s} sport={sport} me={me} />)}
            </View>
          </View>
        ),
      )}
    </View>
  );
}

function StepLine({ n, step, sport, me }: { n: string; step: Step; sport: Sport; me?: User }) {
  const show = (t: StepTarget) => {
    const abs = me ? absoluteTarget(t, sport, me) : null;
    return { text: abs ? formatAbsoluteTarget(abs) : describeTarget(t, sport), zones: abs && me ? targetZoneNames(abs, sport, me) : null };
  };
  const main = step.target ? show(step.target) : null;
  const second = step.secondaryTarget ? show(step.secondaryTarget) : null;
  const d = step.duration;
  const est = d.type === "distance" && me ? estimateStep(step, sport, me) : null;
  const line =
    (d.type === "time" ? formatDurationWords(d.seconds) : describeDuration(d)) +
    (est ? ` (~${formatDuration(est.durationS)})` : "") +
    (main ? ` @ ${main.text}` : "") +
    (second ? ` · ${second.text}` : "");
  return (
    <Row style={{ alignItems: "flex-start" }}>
      <T bold style={{ width: 26 }}>{n}</T>
      <View style={{ flex: 1, gap: 1 }}>
        <T bold>{step.name || STEP_KIND_LABELS[step.kind]}</T>
        <T>{line}</T>
        {main?.zones && <T muted>{main.zones}</T>}
        {step.notes && <T muted small>{step.notes}</T>}
      </View>
    </Row>
  );
}

const BLOCK_LABELS = { single: "", superset: "Superserie", circuit: "Circuito" } as const;

function StrengthView({ strength }: { strength: StrengthWorkout }) {
  const c = useColors();
  const ids = [...new Set(strength.blocks.flatMap((b) => b.exercises.map((e) => e.exerciseId)))];
  const videos = useQuery({ queryKey: ["exercise-videos", ids], queryFn: () => api.exercises.videos(ids), enabled: ids.length > 0 });
  return (
    <>
      {strength.blocks.map((b, i) => (
        <Card key={i} title={[b.name, BLOCK_LABELS[b.type] && `${BLOCK_LABELS[b.type]} · ${strengthBlockRounds(b)} rondas`].filter(Boolean).join(" · ") || undefined}>
          {b.exercises.map((e, j) => (
            <View key={j} style={{ gap: 3 }}>
              <Row>
                <T bold style={{ flex: 1 }}>{e.name ?? e.exerciseId}</T>
                {videos.data?.[e.exerciseId] && (
                  <Pressable onPress={() => void openVideo(videos.data![e.exerciseId]!)} hitSlop={8}>
                    <T small style={{ color: c.accent, fontWeight: "600" }}>▶ Vídeo</T>
                  </Pressable>
                )}
              </Row>
              {e.sets.map((s, k) => (
                <Row key={k} style={{ alignItems: "flex-start" }}>
                  <T muted small style={{ width: 20 }}>{k + 1}.</T>
                  <T small style={{ flex: 1, color: s.setType === "warmup" ? c.muted : c.text }}>
                    {s.setType === "warmup" ? "Calentamiento · " : s.setType === "amrap" ? "AMRAP · " : s.setType === "failure" ? "Al fallo · " : ""}
                    {describeSet(s)}
                  </T>
                </Row>
              ))}
              {e.notes && <T muted small>{e.notes}</T>}
            </View>
          ))}
          {b.restBetweenRoundsS ? <T muted small>Descanso entre rondas: {fmt.dur(b.restBetweenRoundsS)}</T> : null}
        </Card>
      ))}
    </>
  );
}

// ── Zonas ──────────────────────────────────────────────────────────────────────────

const ZONE_KINDS_UI: { kind: ZoneKind; label: string; stream: "power" | "hr" | "speed" }[] = [
  { kind: "power", label: "Potencia", stream: "power" },
  { kind: "hr", label: "Pulso", stream: "hr" },
  { kind: "pace", label: "Ritmo", stream: "speed" },
];

/** Tiempo planificado y realizado en cada zona del atleta. */
function ZonesTab({ workout: w, activity: a, streams, me }: { workout?: Workout; activity?: Activity; streams?: Streams | null; me?: User }) {
  const c = useColors();
  const sport = (a?.sport ?? w?.sport)!;
  const plan = w?.structure && me ? plannedTimeInZones(w.structure, sport, me) : null;
  const actualOf = (k: (typeof ZONE_KINDS_UI)[number]) => (a && streams && me ? actualTimeInZones(k.kind, streams.t, streams[k.stream], sport, me) : null);
  const options = ZONE_KINDS_UI.map((k) => ({ ...k, planned: plan?.kind === k.kind ? plan : null, actual: actualOf(k) })).filter((k) => k.planned || k.actual);
  const [kind, setKind] = useState<ZoneKind | undefined>(plan?.kind);
  const sel = options.find((o) => o.kind === kind) ?? options[0];
  if (!me) return null;
  if (!sel) return <Card><T muted>Sin zonas: define tus umbrales (FTP, pulso o ritmo umbral) en Ajustes de la web.</T></Card>;
  const base = (sel.actual ?? sel.planned)!;
  const max = Math.max(1, ...base.zones.map((_, i) => Math.max(sel.planned?.zones[i]!.seconds ?? 0, sel.actual?.zones[i]!.seconds ?? 0)));
  const color = sportColor(sport);
  return (
    <Card>
      {options.length > 1 && (
        <Row style={{ gap: 14 }}>
          {options.map((o) => (
            <Pressable key={o.kind} onPress={() => setKind(o.kind)} hitSlop={6}>
              <T small style={{ fontWeight: "600", color: o.kind === sel.kind ? c.accent : c.muted }}>{o.label}</T>
            </Pressable>
          ))}
        </Row>
      )}
      {sel.planned && sel.actual && (
        <Row style={{ gap: 14 }}>
          <Legend color={color} faded label="Planificado" />
          <Legend color={color} label="Hecho" />
        </Row>
      )}
      {base.zones.map((z, i) => (
        <View key={i} style={{ gap: 3, paddingVertical: 2 }}>
          <Row style={{ justifyContent: "space-between" }}>
            <T small bold style={{ flex: 1 }}>{z.name}</T>
            <T muted small>{zoneRange(z, base.unit)}</T>
          </Row>
          {sel.planned && <ZoneBar seconds={sel.planned.zones[i]!.seconds} max={max} color={color} faded={!!sel.actual} />}
          {sel.actual && <ZoneBar seconds={sel.actual.zones[i]!.seconds} max={max} color={color} />}
        </View>
      ))}
    </Card>
  );
}

function zoneRange(z: TimeInZone, unit: string) {
  const pace = unit === "s/km" || unit === "s/100m";
  const f = (v: number) => (pace ? formatPace(v) : String(Math.round(v)));
  const u = pace ? (unit === "s/km" ? " /km" : " /100m") : unit === "bpm" ? " ppm" : ` ${unit}`;
  if (z.min == null) return `< ${f(z.max!)}${u}`;
  if (z.max == null) return `> ${f(z.min)}${u}`;
  // Ritmo: del más lento al más rápido.
  return pace ? `${f(z.max)}–${f(z.min)}${u}` : `${f(z.min)}–${f(z.max)}${u}`;
}

function ZoneBar({ seconds, max, color, faded }: { seconds: number; max: number; color: string; faded?: boolean }) {
  const c = useColors();
  return (
    <Row style={{ gap: 8, flexWrap: "nowrap" }}>
      <View style={{ flex: 1, minWidth: 0, height: 10, borderRadius: 5, backgroundColor: c.border, overflow: "hidden" }}>
        <View style={{ width: `${(seconds / max) * 100}%`, height: 10, borderRadius: 5, backgroundColor: color, opacity: faded ? 0.4 : 1 }} />
      </View>
      <T small style={{ width: 58, textAlign: "right", fontVariant: ["tabular-nums"] }}>{seconds >= 1 ? formatDuration(Math.round(seconds)) : "—"}</T>
    </Row>
  );
}

function Legend({ color, label, faded }: { color: string; label: string; faded?: boolean }) {
  return (
    <Row style={{ gap: 6 }}>
      <View style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: color, opacity: faded ? 0.4 : 1 }} />
      <T muted small>{label}</T>
    </Row>
  );
}

// ── Gráfico ────────────────────────────────────────────────────────────────────────

const SERIES = [
  { key: "power", label: "Potencia", color: "#a855f7" },
  { key: "hr", label: "Pulso", color: "#ef4444" },
  { key: "speed", label: "Velocidad", color: "#0ea5e9" },
  { key: "cadence", label: "Cadencia", color: "#f59e0b" },
  { key: "altitude", label: "Altitud", color: "#64748b" },
] as const;

function Profile({ streams }: { streams: Streams }) {
  const c = useColors();
  const available = SERIES.filter((s) => streams[s.key]?.some((v) => v != null && v !== 0));
  const [key, setKey] = useState(available[0]?.key);
  const serie = available.find((s) => s.key === key) ?? available[0];
  if (!serie) return <T muted>Sin datos para el gráfico.</T>;
  // Reducir a ~150 barras.
  const raw = streams[serie.key]!;
  const step = Math.max(1, Math.ceil(raw.length / 150));
  const values: (number | null)[] = [];
  for (let i = 0; i < raw.length; i += step) {
    const chunk = raw.slice(i, i + step).filter((v): v is number => v != null);
    values.push(chunk.length ? chunk.reduce((x, y) => x + y, 0) / chunk.length : null);
  }
  const nums = values.filter((v): v is number => v != null);
  const max = Math.max(...nums);
  const min = serie.key === "altitude" || serie.key === "hr" ? Math.min(...nums) * 0.9 : 0;
  const span = max - min || 1;

  return (
    <Card>
      <Row style={{ gap: 14, flexWrap: "wrap" }}>
        {available.map((s) => (
          <Pressable key={s.key} onPress={() => setKey(s.key)} hitSlop={6}>
            <T small style={{ fontWeight: "600", color: s.key === serie.key ? s.color : c.muted }}>{s.label}</T>
          </Pressable>
        ))}
      </Row>
      <View style={{ height: 160, flexDirection: "row", alignItems: "flex-end", gap: 1 }}>
        {values.map((v, i) => (
          <View key={i} style={{ flex: 1, height: v == null ? 0 : `${Math.max(2, ((v - min) / span) * 100)}%`, backgroundColor: serie.color, opacity: 0.85 }} />
        ))}
      </View>
      <Row style={{ justifyContent: "space-between" }}>
        <T muted small>0:00</T>
        <T muted small>máx {serie.key === "speed" ? `${(max * 3.6).toFixed(1)} km/h` : Math.round(max)}</T>
        <T muted small>{fmt.dur(streams.t[streams.t.length - 1] ?? 0)}</T>
      </Row>
    </Card>
  );
}

// ── Vueltas ────────────────────────────────────────────────────────────────────────

function LapsTab({ activity: a }: { activity: Activity }) {
  const c = useColors();
  const laps = a.laps ?? [];
  const hasPower = laps.some((l) => l.avgPower);
  const hasHr = laps.some((l) => l.avgHr);
  const metrics = [
    hasHr && { key: "avgHr" as const, label: "FC media", value: a.avgHr ? `${Math.round(a.avgHr)} ppm` : "—" },
    hasPower
      ? { key: "avgPower" as const, label: "Potencia media", value: a.avgPower ? `${Math.round(a.avgPower)} W` : "—" }
      : { key: "avgSpeed" as const, label: isPace(a.sport) ? "Ritmo medio" : "Velocidad media", value: speedLabel(a.sport, a.avgSpeed) },
  ].filter((m): m is { key: "avgHr" | "avgPower" | "avgSpeed"; label: string; value: string } => !!m);
  const [metric, setMetric] = useState(metrics[metrics.length - 1]?.key ?? "avgSpeed");
  if (laps.length === 0) return <T muted>Esta actividad no tiene vueltas.</T>;
  const vals = laps.map((l) => l[metric] ?? 0);
  const max = Math.max(...vals) || 1;
  const min = metric === "avgHr" ? Math.min(...vals.filter(Boolean)) * 0.85 : 0;

  return (
    <>
      <Row>
        {metrics.map((m) => (
          <Pressable
            key={m.key}
            onPress={() => setMetric(m.key)}
            style={{ flex: 1, padding: 10, borderRadius: 12, alignItems: "center", backgroundColor: c.panel, borderWidth: 2, borderColor: metric === m.key ? c.accent : "transparent" }}
          >
            <T bold style={{ fontSize: 18 }}>{m.value}</T>
            <T muted small>{m.label}</T>
          </Pressable>
        ))}
      </Row>
      <Card>
        <View style={{ height: 140, flexDirection: "row", alignItems: "flex-end", gap: 2 }}>
          {laps.map((l, i) => (
            <View
              key={i}
              style={{
                flex: Math.max(l.durationS, 1),
                height: `${Math.max(4, (((l[metric] ?? 0) - min) / (max - min || 1)) * 100)}%`,
                backgroundColor: metric === "avgHr" ? "#f3a0a0" : "#8aa9f0",
                borderTopLeftRadius: 2,
                borderTopRightRadius: 2,
              }}
            />
          ))}
        </View>
      </Card>
      <Card title="Vueltas">
        <Row>
          <T small muted style={{ width: 22 }}>#</T>
          <T small muted style={{ flex: 1 }}>Tiempo</T>
          <T small muted style={{ flex: 1 }}>Dist.</T>
          <T small muted style={{ flex: 1.3 }}>{hasPower ? "Potencia" : isPace(a.sport) ? "Ritmo" : "Velocidad"}</T>
          <T small muted style={{ width: 40, textAlign: "right" }}>FC</T>
        </Row>
        {laps.map((l, i) => (
          <Row key={i} style={{ borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border, paddingTop: 5 }}>
            <T muted small style={{ width: 22 }}>{i + 1}</T>
            <T small style={{ flex: 1 }}>{fmt.dur(l.durationS)}</T>
            <T small style={{ flex: 1 }}>{l.distanceM ? fmt.dist(l.distanceM) : ""}</T>
            <T small style={{ flex: 1.3 }}>{hasPower ? (l.avgPower ? `${Math.round(l.avgPower)} W` : "—") : speedLabel(a.sport, l.avgSpeed)}</T>
            <T small style={{ width: 40, textAlign: "right" }}>{l.avgHr ? Math.round(l.avgHr) : ""}</T>
          </Row>
        ))}
      </Card>
    </>
  );
}

// ── Máximos ────────────────────────────────────────────────────────────────────────

const durLabel = (s: number) => (s < 60 ? `${s} s` : s < 3600 ? `${s / 60} min` : `${formatDuration(s).replace(/:00$/, "")} h`);
const distLabel = (m: number) => ({ 1609: "1 milla", 21097: "Media maratón", 42195: "Maratón" })[m] ?? fmt.dist(m);

function PeaksTab({ activity: a }: { activity: Activity }) {
  const q = useQuery({ queryKey: ["peaks", a.id], queryFn: () => api.activities.peaks(a.id) });
  if (q.isPending) return <T muted>Calculando…</T>;
  if (q.error) return <ErrorText error={q.error} />;
  const p: ActivityPeaks | null = q.data;
  if (!p) return <T muted>Esta actividad no tiene datos por segundo.</T>;
  const pace = isPace(a.sport);
  return (
    <>
      {p.power.length > 0 && <PeakList title="Potencia" rows={p.power.map((x) => [durLabel(x.durationS), `${Math.round(x.value)} W`])} />}
      {pace && p.distance.length > 0 && (
        <PeakList title="Mejores tiempos" rows={p.distance.map((x) => [distLabel(x.distanceM), `${formatDuration(x.timeS)} · ${speedLabel(a.sport, x.distanceM / x.timeS)}`])} />
      )}
      {p.speed.length > 0 && (
        <PeakList title={pace ? "Ritmo" : "Velocidad"} rows={p.speed.map((x) => [durLabel(x.durationS), speedLabel(a.sport, x.value)])} />
      )}
      {p.heartRate.length > 0 && <PeakList title="Frecuencia cardiaca" rows={p.heartRate.map((x) => [durLabel(x.durationS), `${Math.round(x.value)} ppm`])} />}
    </>
  );
}

function PeakList({ title, rows }: { title: string; rows: [string, string][] }) {
  const c = useColors();
  return (
    <Card title={title}>
      {rows.map(([k, v]) => (
        <Row key={k} style={{ justifyContent: "space-between", borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border, paddingTop: 5 }}>
          <T muted>{k}</T>
          <T bold>{v}</T>
        </Row>
      ))}
    </Card>
  );
}

// ── Comentarios: RPE, sensaciones y notas ──────────────────────────────────────────

const FEEL = ["😫", "🙁", "😐", "🙂", "😄"];

function NotesInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const c = useColors();
  return (
    <TextInput
      value={value}
      onChangeText={onChange}
      placeholder="Añade un comentario…"
      placeholderTextColor={c.muted}
      multiline
      style={{ minHeight: 70, backgroundColor: c.bg, color: c.text, borderRadius: 10, padding: 10, fontSize: 16, textAlignVertical: "top" }}
    />
  );
}

function WorkoutFeedback({ w }: { w: Workout }) {
  const qc = useQueryClient();
  const [rpe, setRpe] = useState(w.rpe);
  const [feel, setFeel] = useState(w.feel);
  const [notes, setNotes] = useState(w.athleteNotes ?? "");
  useEffect(() => {
    setRpe(w.rpe);
    setFeel(w.feel);
    setNotes(w.athleteNotes ?? "");
  }, [w.id, w.rpe, w.feel, w.athleteNotes]);
  const dirty = rpe !== w.rpe || feel !== w.feel || notes !== (w.athleteNotes ?? "");
  const save = useMutation({
    mutationFn: () => api.workouts.update(w.id, { rpe, feel, athleteNotes: notes.trim() || null }),
    onSuccess: (updated) => {
      qc.setQueryData(["workout", w.id], updated);
      void qc.invalidateQueries({ queryKey: ["calendar"] });
      void qc.invalidateQueries({ queryKey: ["dashboard"] });
    },
  });
  return (
    <Card title="Comentarios">
      <T muted small>Esfuerzo percibido (RPE)</T>
      <Scale value={rpe} max={10} onChange={setRpe} />
      <T muted small>Sensaciones{feel ? ` · ${FEEL_LABELS[feel - 1]}` : ""}</T>
      <Scale value={feel} max={5} onChange={setFeel} labels={FEEL} />
      <NotesInput value={notes} onChange={setNotes} />
      <ErrorText error={save.error} />
      <Button title={save.isSuccess && !dirty ? "Guardado" : "Guardar"} onPress={() => save.mutate()} disabled={!dirty} loading={save.isPending} />
    </Card>
  );
}

function ActivityFeedback({ a }: { a: Activity }) {
  const qc = useQueryClient();
  const [rpe, setRpe] = useState(a.rpe);
  const [notes, setNotes] = useState(a.notes ?? "");
  useEffect(() => {
    setRpe(a.rpe);
    setNotes(a.notes ?? "");
  }, [a.id, a.rpe, a.notes]);
  const dirty = rpe !== a.rpe || notes !== (a.notes ?? "");
  const save = useMutation({
    mutationFn: () => api.activities.update(a.id, { rpe, notes: notes.trim() || null }),
    onSuccess: (updated) => {
      qc.setQueryData(["activity", a.id], updated);
      void qc.invalidateQueries({ queryKey: ["dashboard"] });
    },
  });
  return (
    <Card title="Comentarios">
      <T muted small>Esfuerzo percibido (RPE)</T>
      <Scale value={rpe} max={10} onChange={setRpe} />
      <NotesInput value={notes} onChange={setNotes} />
      <ErrorText error={save.error} />
      <Button title={save.isSuccess && !dirty ? "Guardado" : "Guardar"} onPress={() => save.mutate()} disabled={!dirty} loading={save.isPending} />
    </Card>
  );
}

const styles = StyleSheet.create({
  headBox: { borderWidth: 1.5, borderColor: "transparent", borderRadius: 8, paddingHorizontal: 8, paddingVertical: 2 },
  cell: { flex: 1, textAlign: "right" },
  pct: { width: 52, textAlign: "right" },
});

