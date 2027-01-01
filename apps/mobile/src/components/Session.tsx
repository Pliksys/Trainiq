import type { Activity, ActivityPeaks, Streams, User, Workout } from "@trainiq/client";
import {
  SPORT_LABELS,
  STEP_KIND_LABELS,
  absoluteTarget,
  actualTimeInZones,
  combineParts,
  compliance as computeCompliance,
  formatAbsoluteTarget,
  formatDurationWords,
  formatPace,
  homeTrack,
  lapBars,
  plannedTimeInZones,
  targetZoneNames,
  thresholdFamily,
  describeDuration,
  describeTarget,
  estimateStep,
  flattenStructure,
  formatDuration,
  pctDiff,
  type Compliance,
  type ComplianceValues,
  type Sport,
  type Step,
  type StepTarget,
  type TimeInZone,
  type WorkoutStructure,
  type ZoneKind,
  decimal,
} from "@trainiq/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Pressable, StyleSheet, TextInput, View } from "react-native";
import { router } from "expo-router";
import { useInProgress } from "../lib/liveWorkout";
import { api } from "../lib/api";
import { openInMapRide } from "../lib/mapride";
import { openVideo } from "../lib/video";
import { capitalize, fmt, speedLabel } from "../lib/format";
import { sportColor, useColors, useCompliance, type ComplianceKey } from "../lib/theme";
import { StepsTab } from "./StepComplianceCard";
import { AnalysisCard, LapsTab, MapCard, StreamChart, isPace } from "./ActivityAnalysis";
import { ActivityGear } from "./Gear";
import { SessionHr } from "./HeartRate";
import { LinkedParts } from "./LinkedParts";
import { AiCard } from "./AiCard";
import { TrackProfile } from "./home/Hero";
import { RouteSpace, useRouteControl } from "./home/RouteMap";
import { SceneScreen } from "./home/Terrain";
import { Segmented } from "./Segmented";
import { StrengthBlocks, StrengthDone, StrengthKpis } from "./Strength";
import { Button, Card, ErrorText, Row, Scale, SportLabel, T } from "./ui";

/**
 * Detalle de una sesión al estilo de TrainingPeaks: el entreno planificado y la
 * actividad que lo completa en una sola pantalla.
 *
 * - Solo planificado: pestañas Resumen (descripción y pasos con objetivos en W, ppm o
 *   ritmo y sus zonas) y Zonas (tiempo planificado en cada zona).
 * - Hecho: pestañas Resumen (cumplimiento), Gráfico, Vueltas, Zonas y Máximos.
 * - Actividad sin plan: las mismas pestañas sin cumplimiento.
 */
export function Session(props: { workout?: Workout; parts: Activity[]; onRefresh: () => void; refreshing: boolean }) {
  const { workout: w, parts } = props;
  const me = useQuery({ queryKey: ["me"], queryFn: api.me.get });
  // Cabecera y cumplimiento con lo hecho en total (varias partes, sumadas); el análisis,
  // de la parte elegida.
  const [partIdx, setPartIdx] = useState(0);
  const total = parts.length ? combineParts(parts) : undefined;
  const a = parts[Math.min(partIdx, parts.length - 1)];
  const streams = useQuery({ queryKey: ["streams", a?.id], queryFn: () => api.activities.streams(a!.id, 800), enabled: !!a });
  const [tab, setTab] = useState<Tab>("resumen");
  const sport = (a?.sport ?? w?.sport)!;
  const date = w?.date ?? a!.date;
  const comp = w && total ? computeCompliance(planned(w), done(total)) : null;
  const today = new Date().toISOString().slice(0, 10);
  const missed = w && !a && w.date < today;
  // Fuerza y movilidad con ejercicios: KPIs propios (sin distancia) y, hecho, su análisis.
  const strength = !!w?.strength?.blocks.length;
  const COMPLIANCE = useCompliance();
  // La ruta sobre el terreno donde se hizo, y su perfil.
  const track = useMemo(() => (a && streams.data && !["strength", "mobility"].includes(a.sport) ? homeTrack(streams.data, a.laps ?? [], a.sport) : null), [a, streams.data]);
  const relief = useQuery({ queryKey: ["relief", a?.id], queryFn: () => api.activities.relief(a!.id), enabled: !!track?.lat, staleTime: (q) => (q.state.data ? Infinity : 0), retry: false });
  const scene = a && track?.lat && relief.data ? { id: a.id, relief: relief.data, track } : null;
  const control = useRouteControl();
  const [center, setCenter] = useState<number | null>(null);

  return (
    <SceneScreen onRefresh={props.onRefresh} refreshing={props.refreshing} scene={scene && { ...scene, center, control }}>
      <View style={{ gap: 4 }}>
        <SportLabel sport={sport} virtual={a?.virtual} />
        <T style={{ fontSize: 26, fontWeight: "700" }}>{w?.title ?? a?.title ?? SPORT_LABELS[sport]}</T>
        <T small>
          {capitalize(fmt.dayLong(date))}
          {a ? ` · ${fmt.time(a.startTime)} · ${SOURCE[a.source]}` : ""}
        </T>
      </View>

      {strength && !a ? <StrengthKpis workout={w!} /> : strength ? null : <Headline workout={w} activity={total} compliance={comp} />}
      {!(strength && a) && (w?.rpe || w?.feel || a?.rpe) ? <InfoRow workout={w} activity={a} /> : null}
      {scene && a && <RouteSpace key={a.id} relief={scene.relief} track={scene.track} title={w?.title ?? a.title ?? SPORT_LABELS[sport]} gain={a.elevationGainM ?? null} control={control} onCenter={setCenter} />}
      {track && a ? (
        <Card style={{ padding: 12 }}><TrackProfile track={track} gain={a.elevationGainM ?? null} control={scene ? control : undefined} /></Card>
      ) : !a && w?.structure?.items.length ? (
        <Card><StepStrip structure={w.structure} sport={sport} me={me.data} /></Card>
      ) : null}

      {missed && (
        <View style={{ backgroundColor: COMPLIANCE.missed.bg, borderRadius: 12, padding: 12 }}>
          <T style={{ color: COMPLIANCE.missed.fg, fontWeight: "600" }}>No se hizo. Si lo hiciste, sincroniza Garmin o sube el .fit.</T>
        </View>
      )}

      {a && strength && w ? (
        <>
          {streams.data && <Tabs tabs={ACTIVITY_TABS} value={tab} onChange={setTab} />}
          {(tab === "resumen" || !streams.data) && (
            <>
              <StrengthDone
                workout={w}
                activity={total}
                pulse={streams.data?.hr && <SessionHr streams={streams.data} result={w.strengthResult} sport={sport} athlete={me.data} avg={a.avgHr} max={a.maxHr} />}
              />
              <WorkoutFeedback w={w} title="Cómo te sentiste" />
              <AiCard kind="activity" refId={a.id} title="Atleta IA" />
              <LinkedParts workout={w} parts={parts} />
            </>
          )}
          {streams.data && tab === "grafico" && <StreamChart streams={streams.data} sport={sport} avgCadence={a.avgCadence} />}
          {streams.data && tab === "vueltas" && <LapsTab activity={a} />}
          {streams.data && tab === "zonas" && <ZonesTab workout={w} activity={a} streams={streams.data} me={me.data} />}
          {streams.data && tab === "maximos" && <PeaksTab activity={a} />}
        </>
      ) : a ? (
        <>
          {parts.length > 1 && (
            <Segmented
              value={String(Math.min(partIdx, parts.length - 1))}
              onChange={(k) => setPartIdx(Number(k))}
              options={parts.map((p, i) => [String(i), `Parte ${i + 1} · ${fmt.dur(p.movingTimeS ?? p.durationS)}`] as [string, string])}
            />
          )}
          <Tabs tabs={w?.structure?.items.length ? [ACTIVITY_TABS[0]!, ["pasos", "Pasos"], ...ACTIVITY_TABS.slice(1)] : ACTIVITY_TABS} value={tab} onChange={setTab} />
          {tab === "pasos" && w?.structure && <StepsTab structure={w.structure} activity={a} streams={streams.data} me={me.data} />}
          {tab === "resumen" && (
            <>
              {w && comp && total && <ComplianceCard workout={w} activity={total} compliance={comp} />}
              <AiCard kind="activity" refId={a.id} title="Atleta IA" />
              {w && <LinkedParts workout={w} parts={parts} />}
              <LapRidge activity={a} />
              <AnalysisCard activity={a} />
              {streams.data && <MapCard streams={streams.data} />}
              <ActivityGear activity={a} />
              {w && <PlanCard workout={w} me={me.data} collapsible />}
              {w ? <WorkoutFeedback w={w} /> : <ActivityFeedback a={a} />}
            </>
          )}
          {tab === "grafico" && (streams.data ? <StreamChart streams={streams.data} sport={sport} avgCadence={a.avgCadence} /> : <T muted>Esta actividad no tiene datos por segundo.</T>)}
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
                {w.date <= today && <LinkedParts workout={w} parts={parts} />}
                {w.date <= today && <WorkoutFeedback w={w} />}
              </>
            )}
          </>
        )
      )}
    </SceneScreen>
  );
}

// ── Cabecera ───────────────────────────────────────────────────────────────────────

const planned = (w: Workout) => ({ durationS: w.plannedDurationS, distanceM: w.plannedDistanceM, tss: w.plannedTss });
const done = (a: Activity) => ({ durationS: a.movingTimeS ?? a.durationS, distanceM: a.distanceM, tss: a.tss });

/** Las cifras de la sesión, en grande; con plan, debajo lo previsto y el color del cumplimiento. */
function Headline({ workout: w, activity: a, compliance: comp }: { workout?: Workout; activity?: Activity; compliance: Compliance | null }) {
  const COMPLIANCE = useCompliance();
  const v: ComplianceValues = a ? done(a) : w ? planned(w) : {};
  const speed = a && (a.avgSpeed ?? (a.distanceM && v.durationS ? a.distanceM / v.durationS : null));
  const box = (basis: string, label: string, value: string, plan?: string | null) => {
    const tone = comp && comp.basis === basis ? COMPLIANCE[comp.color] : null;
    return (
      <View>
        <T style={{ fontSize: 20, fontWeight: "700", fontVariant: ["tabular-nums"] }}>{value}</T>
        <T small>{label}</T>
        {plan ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
            {tone && <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: tone.fg }} />}
            <T small>Plan {plan}</T>
          </View>
        ) : null}
      </View>
    );
  };
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: 18, rowGap: 8 }}>
      {box("duration", "Duración", fmt.dur(v.durationS), a && w?.plannedDurationS ? fmt.dur(w.plannedDurationS) : null)}
      {v.distanceM ? box("distance", "Distancia", fmt.dist(v.distanceM), a && w?.plannedDistanceM ? fmt.dist(w.plannedDistanceM) : null) : null}
      {box("tss", "TSS", fmt.tss(v.tss), a && w?.plannedTss ? fmt.tss(w.plannedTss) : null)}
      {a && speed ? box("speed", isPace(a.sport) ? "Ritmo" : "Velocidad", speedLabel(a.sport, speed)) : null}
      {a?.avgHr ? box("hr", "FC media", `${Math.round(a.avgHr)} ppm`) : null}
      {a?.normalizedPower || a?.avgPower ? box("power", "Potencia (NP)", `${Math.round(a.normalizedPower ?? a.avgPower ?? 0)} W`) : null}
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
    </Row>
  );
}

/** Vuelta a vuelta: lo ancho es lo que dura y lo alto, la intensidad; las series, en color pleno. */
function LapRidge({ activity: a }: { activity: Activity }) {
  const r = lapBars(a.laps ?? [], a.sport);
  if (!r) return null;
  return (
    <Card>
      <View>
        <T bold>Vuelta a vuelta</T>
        <T muted small>{r.byPower ? "Alto, más potencia" : "Alto, más rápido"}; ancho, más largo</T>
      </View>
      <Bars height={84} items={r.bars.map(({ lap, height, easy }) => ({ width: lap.durationS, height, color: `${sportColor(a.sport)}${easy ? "66" : ""}` }))} />
    </Card>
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

type Tab = "resumen" | "pasos" | "grafico" | "vueltas" | "zonas" | "maximos";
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
    <View style={{ flexDirection: "row", backgroundColor: c.panel2, borderRadius: 10, padding: 2 }}>
      {tabs.map(([k, label]) => (
        <Pressable
          key={k}
          onPress={() => onChange(k)}
          style={{ flex: 1, paddingVertical: 7, borderRadius: 8, alignItems: "center", backgroundColor: value === k ? c.panel : "transparent" }}
        >
          <T small numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.2} style={{ fontWeight: value === k ? "700" : "500" }}>{label}</T>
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
  const COMPLIANCE = useCompliance();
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
    ["IF", w.plannedIf ? decimal(w.plannedIf, 2) : "—", a.intensityFactor ? decimal(a.intensityFactor, 2) : "—", pctDiff(w.plannedIf, a.intensityFactor)],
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

// ── Plan: descripción, pasos y series ──────────────────────────────────────────────

function PlanCard({ workout: w, me, collapsible }: { workout: Workout; me?: User; collapsible?: boolean }) {
  const c = useColors();
  const [open, setOpen] = useState(!collapsible);
  const inProgress = useInProgress(w.id);
  const hasSteps = !!w.structure?.items.length;
  const hasStrength = !!w.strength?.blocks.length;
  if (!w.description && !w.coachNotes && !hasSteps && !hasStrength && !w.videoUrl) return null;
  return (
    <>
      {hasStrength && !w.activityId && (
        <Button kind="brand" title={inProgress ? "▶ Continuar entrenamiento (en curso)" : "▶ Iniciar entrenamiento"} onPress={() => router.push({ pathname: "/workout/train", params: { id: w.id } })} />
      )}
      {hasSteps && thresholdFamily(w.sport) === "bike" && !w.activityId && (
        <Button kind="brand" title="▶ Abrir en MapRide" onPress={() => void openInMapRide(w.id)} />
      )}
      {!w.activityId && (w.plannedDurationS ?? 0) >= 90 * 60 && !["strength", "mobility", "swim"].includes(w.sport) && (
        <Pressable onPress={() => router.push({ pathname: "/fueling", params: { workoutId: w.id, title: w.title } })} style={({ pressed }) => ({ backgroundColor: c.panel, borderRadius: 12, padding: 14, flexDirection: "row", alignItems: "center", opacity: pressed ? 0.6 : 1 })}>
          <T style={{ flex: 1, fontSize: 17 }}>Avituallamiento</T>
          <T muted small>Hidratos, líquido y sodio</T>
          <T style={{ color: c.faint, fontSize: 20, marginLeft: 6 }}>›</T>
        </Pressable>
      )}
      <Card title={collapsible ? "Planificado" : undefined}>
        {!collapsible && <T style={{ fontSize: 20, fontWeight: "700" }}>Información sobre el entrenamiento</T>}
        {!collapsible && w.plannedIf ? <T muted small>IF previsto {decimal(w.plannedIf, 2)}</T> : null}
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
      {open && hasStrength && <StrengthBlocks strength={w.strength!} muscles={!w.activityId} />}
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

function WorkoutFeedback({ w, title = "Comentarios" }: { w: Workout; title?: string }) {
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
    <Card title={title}>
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
  cell: { flex: 1, textAlign: "right" },
  pct: { width: 52, textAlign: "right" },
});

