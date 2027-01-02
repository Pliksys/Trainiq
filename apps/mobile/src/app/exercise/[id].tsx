import type { Exercise } from "@trainiq/client";
import { describeDoneSet, exerciseMuscleLevels, type ExerciseHistory, type ExerciseSession, type MuscleGroup } from "@trainiq/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { useState, type ReactNode } from "react";
import { Image, Linking, Pressable, StyleSheet, View } from "react-native";
import Svg, { Circle, Line, Path, Text as SvgText } from "react-native-svg";
import { BodyMap } from "../../components/BodyMap";
import { ExerciseImages } from "../../components/ExerciseThumb";
import { TextField } from "../../components/fields";
import { Segmented } from "../../components/Segmented";
import { kgLabel } from "../../components/Strength";
import { Button, Card, ErrorText, Loading, Row, Screen, T } from "../../components/ui";
import { api } from "../../lib/api";
import { capitalize, fmt } from "../../lib/format";
import { CATEGORY_LABELS, equipmentLabel, muscleLabel } from "../../lib/labels";
import { useColors } from "../../lib/theme";
import { openVideo } from "../../lib/video";
import { Icon } from "../../components/Icon";

type Tab = "about" | "history" | "progress" | "records";
const TABS: [Tab, string][] = [
  ["about", "Acerca de"],
  ["history", "Historial"],
  ["progress", "Progreso"],
  ["records", "Récords"],
];

const openWorkout = (id: string) => router.push({ pathname: "/workout/[id]", params: { id } });
const num = (n: number) => String(Math.round(n * 10) / 10).replace(".", ",");

/**
 * Ficha de un ejercicio (al tocarlo en un entreno de fuerza), en pestañas: Acerca de (imagen
 * animada, vídeo, mapa muscular y detalles), Historial (sesiones hechas), Progreso (gráfica
 * por sesión) y Récords. Desde el modo entrenamiento (`from=train`) vuelve al entreno en curso.
 */
export default function ExerciseScreen() {
  const { id, name, from } = useLocalSearchParams<{ id: string; name?: string; from?: string }>();
  const c = useColors();
  const [tab, setTab] = useState<Tab>("about");
  const q = useQuery({ queryKey: ["exercise", id], queryFn: async () => (await api.exercises.byIds([id]))[0] ?? null });
  const history = useQuery({ queryKey: ["exercise-history", id], queryFn: () => api.exercises.history(id), enabled: tab !== "about" });
  const title = q.data?.name ?? (name || "Ejercicio");
  const header = (
    <Stack.Screen
      options={{
        title,
        ...(from === "train"
          ? {
              headerLeft: () => (
                <Pressable onPress={() => router.back()} hitSlop={8}>
                  <T style={{ color: c.accent }}>‹ Entreno</T>
                </Pressable>
              ),
            }
          : {}),
      }}
    />
  );
  if (q.isPending) return <>{header}<Loading /></>;
  const ex = q.data;
  if (!ex)
    return (
      <Screen>
        {header}
        {q.error ? <ErrorText error={q.error} /> : <T muted>Este ejercicio ya no está en el catálogo.</T>}
      </Screen>
    );
  return (
    <Screen>
      {header}
      <T style={{ fontSize: 26, fontWeight: "700" }}>{ex.name}</T>
      <Segmented value={tab} onChange={setTab} options={TABS} />
      {tab === "about" ? (
        <About ex={ex} />
      ) : history.isPending ? (
        <Loading />
      ) : !history.data ? (
        <ErrorText error={history.error} />
      ) : tab === "history" ? (
        <History h={history.data} />
      ) : tab === "progress" ? (
        <Progress h={history.data} />
      ) : (
        <Records h={history.data} />
      )}
    </Screen>
  );
}

// ── Acerca de ─────────────────────────────────────────────────────────────────────

function About({ ex }: { ex: Exercise }) {
  const c = useColors();
  const primary = ex.primaryMuscles as MuscleGroup[];
  const secondary = (ex.secondaryMuscles as MuscleGroup[]).filter((m) => !primary.includes(m));
  const list = (ms: string[]) => ms.map(muscleLabel).join(", ");
  const tipo = [CATEGORY_LABELS[ex.category] ?? ex.category, ex.unilateral ? "Unilateral (por lado)" : "Bilateral", ex.defaultMeasure === "time" ? "por tiempo" : ex.defaultMeasure === "distance" ? "por distancia" : null]
    .filter(Boolean)
    .join(" · ");
  // Las del catálogo son animaciones de ExerciseDB; otra URL es la imagen o GIF del usuario.
  const fromExerciseDb = ex.images.some((i) => i.includes("static.exercisedb.dev"));
  const customImage = ex.images.length > 0 && !fromExerciseDb && !ex.images[0]!.startsWith("/") ? ex.images[0]! : null;
  return (
    <>
      {ex.images.length > 0 && (
        <ExerciseImages images={ex.images} resizeMode="contain" style={{ height: 230, borderRadius: 14, backgroundColor: "#ffffff", borderWidth: StyleSheet.hairlineWidth, borderColor: c.border }} />
      )}
      {fromExerciseDb && (
        <Pressable onPress={() => void Linking.openURL("https://ascendapi.com")}>
          <T small muted>Animación de ExerciseDB · AscendAPI</T>
        </Pressable>
      )}
      {ex.movekit && (
        <>
          <Image source={{ uri: ex.movekit.posterUrl }} resizeMode="contain" style={{ height: 230, borderRadius: 14, backgroundColor: "#ffffff" }} />
          <Button title="▶ Ver vídeo 3D de MoveKit" onPress={() => void openVideo(ex.movekit!.videoUrl)} />
          <T small muted>Vista previa de MoveKit, solo para evaluarla</T>
        </>
      )}
      {ex.id.startsWith("mk-") && (
        <Pressable onPress={() => void Linking.openURL("https://movekit.com")}>
          <T small muted>Datos de MoveKit, adaptados (CC BY 4.0)</T>
        </Pressable>
      )}
      {ex.videoUrl && <Button kind="brand" title="▶ Ver vídeo" onPress={() => void openVideo(ex.videoUrl!)} />}
      <Card>
        <MediaEditor ex={ex} kind="image" current={customImage} />
        <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: c.border }} />
        <MediaEditor ex={ex} kind="video" current={ex.videoUrl} />
      </Card>
      <Card>
        <BodyMap levels={exerciseMuscleLevels({ primaryMuscles: primary, secondaryMuscles: secondary })} height={250} />
      </Card>
      <Card>
        {primary.length > 0 && <Field label="Músculos principales">{list(primary)}</Field>}
        {secondary.length > 0 && <Field label="Secundarios">{list(secondary)}</Field>}
        {ex.equipment.length > 0 && <Field label="Material">{ex.equipment.map(equipmentLabel).join(" · ")}</Field>}
        <Field label="Tipo">{tipo}</Field>
      </Card>
      {ex.instructions ? (
        <Card title="Instrucciones">
          <T>{ex.instructions}</T>
        </Card>
      ) : null}
    </>
  );
}

/** Poner, cambiar o quitar la imagen/GIF o el vídeo del ejercicio (por URL) para este usuario. */
function MediaEditor({ ex, kind, current }: { ex: Exercise; kind: "image" | "video"; current: string | null }) {
  const c = useColors();
  const qc = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [url, setUrl] = useState(current ?? "");
  const label = kind === "image" ? "Imagen o GIF (URL)" : "Vídeo (URL)";
  const save = useMutation({
    mutationFn: (v: string | null) => (kind === "image" ? api.exercises.setImage(ex.id, v) : api.exercises.setVideo(ex.id, v)),
    onSuccess: (updated) => {
      qc.setQueryData(["exercise", ex.id], updated);
      for (const k of ["exercise", "exercises-by-ids", "exercise-videos"]) void qc.invalidateQueries({ queryKey: [k] });
      setEditing(false);
    },
  });
  if (!editing)
    return (
      <Row>
        <View style={{ flex: 1 }}>
          <T small bold>{kind === "image" ? "Imagen o GIF" : "Vídeo"}</T>
          <T muted small numberOfLines={1}>{current ?? (kind === "image" ? (ex.images.length ? "La del catálogo" : "Sin imagen") : "Sin vídeo")}</T>
        </View>
        <Pressable
          onPress={() => {
            setUrl(current ?? "");
            setEditing(true);
          }}
          hitSlop={8}
        >
          <T style={{ color: c.accent, fontWeight: "600" }}>{current ? "Cambiar" : "Poner"}</T>
        </Pressable>
      </Row>
    );
  const value = url.trim();
  return (
    <View style={{ gap: 8 }}>
      <TextField label={label} value={url} onChange={setUrl} placeholder="https://…" />
      <ErrorText error={save.error} />
      <Row style={{ gap: 10 }}>
        <View style={{ flex: 1 }}>
          <Button title="Guardar" onPress={() => save.mutate(value || null)} disabled={!/^https?:\/\//.test(value)} loading={save.isPending} />
        </View>
        {current && (
          <View style={{ flex: 1 }}>
            <Button title="Quitar" kind="danger" onPress={() => save.mutate(null)} disabled={save.isPending} />
          </View>
        )}
      </Row>
      <Button title="Cancelar" kind="plain" onPress={() => setEditing(false)} />
    </View>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <View style={{ gap: 2 }}>
      <T muted small style={{ textTransform: "uppercase", fontWeight: "600" }}>{label}</T>
      <T>{children}</T>
    </View>
  );
}

// ── Historial ─────────────────────────────────────────────────────────────────────

function History({ h }: { h: ExerciseHistory }) {
  const c = useColors();
  if (!h.sessions.length) return <Empty />;
  return (
    <>
      {h.sessions.map((s) => (
        <Card key={s.workoutId} onPress={() => openWorkout(s.workoutId)}>
          <Row>
            <View style={{ flex: 1 }}>
              <T bold>{capitalize(fmt.dayLong(s.date))}</T>
              <T muted small numberOfLines={1}>{s.title}{s.source === "planned" ? " · según lo planificado" : ""}</T>
            </View>
            <T style={{ color: c.faint, fontSize: 20 }}>›</T>
          </Row>
          {s.sets.map((set, k) => (
            <Row key={k} style={{ borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border, paddingTop: 5 }}>
              <T muted small style={{ width: 22 }}>{k + 1}</T>
              <T style={{ flex: 1, color: set.setType === "warmup" ? c.muted : c.text }}>
                {set.setType === "warmup" ? "Calentamiento · " : ""}
                {describeDoneSet(set, s)}
              </T>
              {set.volumeKg > 0 && <T muted small>{kgLabel(set.volumeKg)}</T>}
            </Row>
          ))}
          <T muted small>
            {s.sets.length} {s.sets.length === 1 ? "serie" : "series"} · {s.reps} reps{s.volumeKg > 0 ? ` · ${kgLabel(s.volumeKg)}` : ""}
            {s.bests.e1rmKg > 0 ? ` · 1RM est. ${num(s.bests.e1rmKg)} kg` : ""}
          </T>
        </Card>
      ))}
    </>
  );
}

function Empty() {
  return (
    <Card>
      <T muted style={{ textAlign: "center" }}>Aún no has hecho este ejercicio.</T>
    </Card>
  );
}

// ── Progreso ──────────────────────────────────────────────────────────────────────

type Metric = "e1rm" | "weight" | "volume" | "reps";
const METRICS: Record<Metric, { label: string; unit: string; pick: (s: ExerciseSession) => number }> = {
  e1rm: { label: "1RM est.", unit: "kg", pick: (s) => s.bests.e1rmKg },
  weight: { label: "Peso máx.", unit: "kg", pick: (s) => s.bests.weightKg },
  volume: { label: "Volumen", unit: "kg", pick: (s) => s.volumeKg },
  reps: { label: "Reps máx.", unit: "reps", pick: (s) => s.bests.maxReps },
};

function Progress({ h }: { h: ExerciseHistory }) {
  const loaded = h.sessions.some((s) => s.bests.weightKg > 0);
  const options: Metric[] = loaded ? ["e1rm", "weight", "volume"] : ["reps"];
  const [chosen, setMetric] = useState<Metric>(options[0]!);
  const metric = options.includes(chosen) ? chosen : options[0]!;
  if (!h.sessions.length) return <Empty />;
  const m = METRICS[metric];
  const points = [...h.sessions]
    .reverse()
    .map((s) => ({ date: s.date, value: m.pick(s) }))
    .filter((p) => p.value > 0);
  return (
    <>
      {options.length > 1 && <Segmented value={metric} onChange={setMetric} options={options.map((k) => [k, METRICS[k].label])} />}
      <Card title={`${m.label} por sesión`}>
        {points.length < 2 ? (
          <T muted>Hacen falta al menos dos sesiones para ver la evolución.</T>
        ) : (
          <>
            <LineChart points={points} unit={m.unit} />
            <Row style={{ justifyContent: "space-between" }}>
              <T muted small>Primera: {num(points[0]!.value)} {m.unit}</T>
              <T small bold>Última: {num(points[points.length - 1]!.value)} {m.unit}</T>
            </Row>
          </>
        )}
      </Card>
    </>
  );
}

/** Gráfica de línea sencilla (una muestra por sesión, cronológica). */
function LineChart({ points, unit }: { points: { date: string; value: number }[]; unit: string }) {
  const c = useColors();
  const [width, setWidth] = useState(0);
  const height = 190;
  const pad = { l: 44, r: 10, t: 12, b: 24 };
  const values = points.map((p) => p.value);
  let lo = Math.min(...values);
  let hi = Math.max(...values);
  if (hi === lo) {
    lo = Math.max(0, lo - 1);
    hi = hi + 1;
  }
  const span = hi - lo;
  lo = Math.max(0, lo - span * 0.1);
  hi = hi + span * 0.1;
  const w = Math.max(1, width - pad.l - pad.r);
  const hh = height - pad.t - pad.b;
  const x = (i: number) => pad.l + (points.length === 1 ? w / 2 : (i / (points.length - 1)) * w);
  const y = (v: number) => pad.t + hh - ((v - lo) / (hi - lo)) * hh;
  const d = points.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join(" ");
  const ticks = [lo, (lo + hi) / 2, hi];
  return (
    <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={{ height }}>
      {width > 0 && (
        <Svg width={width} height={height}>
          {ticks.map((t, i) => (
            <Line key={i} x1={pad.l} x2={width - pad.r} y1={y(t)} y2={y(t)} stroke={c.border} strokeWidth={1} />
          ))}
          {ticks.map((t, i) => (
            <SvgText key={`t${i}`} x={pad.l - 6} y={y(t) + 4} fontSize={11} fill={c.muted} textAnchor="end">
              {unit === "reps" ? Math.round(t) : num(t)}
            </SvgText>
          ))}
          <Path d={d} stroke={c.accentFill} strokeWidth={2.5} fill="none" strokeLinejoin="round" strokeLinecap="round" />
          {points.map((p, i) => (
            <Circle key={i} cx={x(i)} cy={y(p.value)} r={3.5} fill={c.panel} stroke={c.accentFill} strokeWidth={2} />
          ))}
          <SvgText x={pad.l} y={height - 6} fontSize={11} fill={c.muted} textAnchor="start">{fmt.short(points[0]!.date)}</SvgText>
          <SvgText x={width - pad.r} y={height - 6} fontSize={11} fill={c.muted} textAnchor="end">{fmt.short(points[points.length - 1]!.date)}</SvgText>
        </Svg>
      )}
    </View>
  );
}

// ── Récords ───────────────────────────────────────────────────────────────────────

function Records({ h }: { h: ExerciseHistory }) {
  const r = h.records;
  if (!h.sessions.length) return <Empty />;
  const cards: { label: string; value: string; date: string; workoutId: string }[] = [];
  if (r.weight) cards.push({ label: "Peso máximo", value: `${num(r.weight.valueKg)} kg${r.weight.reps ? ` × ${r.weight.reps}` : ""}`, date: r.weight.date, workoutId: r.weight.workoutId });
  if (r.e1rm) cards.push({ label: "1RM estimado", value: `${num(r.e1rm.valueKg)} kg`, date: r.e1rm.date, workoutId: r.e1rm.workoutId });
  if (r.setVolume) cards.push({ label: "Mejor serie (volumen)", value: kgLabel(r.setVolume.valueKg), date: r.setVolume.date, workoutId: r.setVolume.workoutId });
  if (r.sessionVolume) cards.push({ label: "Volumen en una sesión", value: kgLabel(r.sessionVolume.valueKg), date: r.sessionVolume.date, workoutId: r.sessionVolume.workoutId });
  if (r.maxReps) cards.push({ label: "Más repeticiones", value: `${r.maxReps.reps} reps`, date: r.maxReps.date, workoutId: r.maxReps.workoutId });
  if (!cards.length) return <Card><T muted>Sin récords todavía: apunta series con repeticiones o carga.</T></Card>;
  return <>{cards.map((k) => <RecordCard key={k.label} {...k} />)}</>;
}

function RecordCard({ label, value, date, workoutId }: { label: string; value: string; date: string; workoutId: string }) {
  const c = useColors();
  return (
    <Card onPress={() => openWorkout(workoutId)}>
      <Row>
        <Icon name="medal" color={c.warn} size={24} glyph="🏅" />
        <View style={{ flex: 1, marginLeft: 10 }}>
          <T muted small style={{ textTransform: "uppercase", fontWeight: "600" }}>{label}</T>
          <T style={{ fontSize: 22, fontWeight: "700" }}>{value}</T>
          <T muted small>{capitalize(fmt.dayLong(date))}</T>
        </View>
        <T style={{ color: c.faint, fontSize: 20 }}>›</T>
      </Row>
    </Card>
  );
}
