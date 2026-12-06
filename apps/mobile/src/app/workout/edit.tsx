import type { Workout } from "@trainiq/client";
import {
  BUILDER_PRESETS,
  SPORTS,
  SPORT_LABELS,
  STEP_KIND_LABELS,
  TARGET_UNIT_INFO,
  addDays,
  defaultStructure,
  estimateStructure,
  isEndurance,
  newStep,
  targetFromOption,
  targetOptionLabel,
  targetOptionOf,
  targetOptionsFor,
  thresholdFamily,
  type Sport,
  type Step,
  type StepKind,
  type StepTarget,
  type StructureItem,
  type WorkoutStructure,
} from "@trainiq/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { useState, type ReactNode } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { NumField, TextField, pickFrom } from "../../components/fields";
import { StepStrip } from "../../components/Session";
import { Button, Card, ErrorText, Loading, Row, Screen, SportDot, T } from "../../components/ui";
import { api } from "../../lib/api";
import { capitalize, fmt } from "../../lib/format";
import { sportColor, useColors } from "../../lib/theme";

const localToday = () => {
  const t = new Date();
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`;
};

/**
 * Crear o editar un entreno: deporte, fecha, título, descripción y pasos (o valores
 * manuales); en uno ya creado, copiar, borrar y vincular/desvincular la actividad.
 * `/workout/edit?id=…` edita; `/workout/edit?date=…&sport=…` crea.
 */
export default function EditWorkoutScreen() {
  const params = useLocalSearchParams<{ id?: string; date?: string; sport?: Sport }>();
  const q = useQuery({ queryKey: ["workout", params.id], queryFn: () => api.workouts.get(params.id!), enabled: !!params.id });
  if (params.id && q.isPending) return <Loading />;
  if (params.id && !q.data) return <Screen><ErrorText error={q.error} /></Screen>;
  return <Editor workout={q.data} date={params.date ?? localToday()} sport={params.sport} />;
}

function Editor({ workout, date: initialDate, sport: initialSport }: { workout?: Workout; date: string; sport?: Sport }) {
  const qc = useQueryClient();
  const c = useColors();
  const me = useQuery({ queryKey: ["me"], queryFn: api.me.get });
  const [sport, setSport] = useState<Sport>(workout?.sport ?? initialSport ?? "run");
  const [date, setDate] = useState(workout?.date ?? initialDate);
  const [title, setTitle] = useState(workout?.title ?? "");
  const [description, setDescription] = useState(workout?.description ?? "");
  const [videoUrl, setVideoUrl] = useState(workout?.videoUrl ?? "");
  const [structure, setStructure] = useState<WorkoutStructure>(workout?.structure ?? defaultStructure(sport));
  const hasStructure = !!workout?.structure || !!workout?.strength;
  const [duration, setDuration] = useState<number | null>(hasStructure ? null : (workout?.plannedDurationS ?? null));
  const [distanceKm, setDistanceKm] = useState<number | null>(hasStructure || !workout?.plannedDistanceM ? null : workout.plannedDistanceM / 1000);
  const [tss, setTss] = useState<number | null>(hasStructure ? null : (workout?.plannedTss ?? null));
  const [copyDate, setCopyDate] = useState(addDays(workout?.date ?? initialDate, 7));

  const endurance = isEndurance(sport);
  const steps = endurance && structure.items.length > 0;
  const estimate = steps ? estimateStructure(structure, sport, me.data ?? {}) : null;
  const strength = sport === "strength";

  const changeSport = (s: Sport) => {
    // Cambiar de familia (carrera ↔ bici…) cambia los objetivos: se empieza de cero.
    if (thresholdFamily(s) !== thresholdFamily(sport) && structure.items.length) {
      Alert.alert("Cambiar deporte", "Los pasos usan objetivos de otro deporte. ¿Borrarlos?", [
        { text: "Mantener", onPress: () => setSport(s) },
        { text: "Borrar pasos", style: "destructive", onPress: () => (setSport(s), setStructure(defaultStructure(s))) },
      ]);
    } else setSport(s);
  };

  const done = (id?: string) => {
    for (const k of ["calendar", "dashboard", "workout", "activity"]) void qc.invalidateQueries({ queryKey: [k] });
    if (id && !workout) router.replace(`/workout/${id}`);
    else router.back();
  };

  const save = useMutation({
    mutationFn: () => {
      const body = {
        date,
        sport,
        title: title.trim() || SPORT_LABELS[sport],
        description: description.trim() || undefined,
        videoUrl: /^https?:\/\//.test(videoUrl.trim()) ? videoUrl.trim() : null,
        structure: steps ? structure : null,
        // La fuerza por bloques se edita en la web: se conserva tal cual.
        strength: strength ? (workout?.strength ?? null) : null,
        plannedDurationS: steps ? null : duration,
        plannedDistanceM: steps ? null : distanceKm != null ? Math.round(distanceKm * 1000) : null,
        plannedTss: steps ? null : tss,
      };
      return workout ? api.workouts.update(workout.id, { ...body, description: body.description ?? "" }) : api.workouts.create(body);
    },
    onSuccess: (w) => done(w.id),
  });
  const remove = useMutation({ mutationFn: () => api.workouts.remove(workout!.id), onSuccess: () => {
    for (const k of ["calendar", "dashboard"]) void qc.invalidateQueries({ queryKey: [k] });
    router.dismissTo("/calendario");
  } });
  const copy = useMutation({
    mutationFn: () => api.workouts.copy(workout!.id, copyDate),
    onSuccess: () => {
      for (const k of ["calendar", "dashboard"]) void qc.invalidateQueries({ queryKey: [k] });
      Alert.alert("Copiado", `Entreno copiado al ${fmt.dayLong(copyDate)}.`);
    },
  });

  return (
    <>
      <Stack.Screen
        options={{
          title: workout ? "Editar entreno" : "Nuevo entreno",
          headerLeft: () => (
            <Pressable onPress={() => router.back()} hitSlop={8}>
              <T style={{ color: c.accent }}>Cancelar</T>
            </Pressable>
          ),
          headerRight: () => (
            <Pressable onPress={() => save.mutate()} disabled={save.isPending} hitSlop={8}>
              <T style={{ color: c.accent, fontWeight: "700", opacity: save.isPending ? 0.5 : 1 }}>Guardar</T>
            </Pressable>
          ),
        }}
      />
      <Screen>
        <ErrorText error={save.error} />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          {SPORTS.map((s) => (
            <Pressable
              key={s}
              onPress={() => changeSport(s)}
              style={[styles.chip, { borderColor: s === sport ? sportColor(s) : c.border, backgroundColor: s === sport ? c.panel : "transparent" }]}
            >
              <SportDot sport={s} size={8} />
              <T small bold={s === sport}>{SPORT_LABELS[s]}</T>
            </Pressable>
          ))}
        </ScrollView>

        <Card>
          <TextField label="Título" value={title} onChange={setTitle} placeholder={SPORT_LABELS[sport]} />
          <T muted small>Fecha</T>
          <Row style={{ justifyContent: "space-between" }}>
            <Stepper onPress={() => setDate(addDays(date, -1))}>‹</Stepper>
            <T bold>{capitalize(fmt.dayLong(date))}</T>
            <Stepper onPress={() => setDate(addDays(date, 1))}>›</Stepper>
          </Row>
          <TextField label="Descripción" value={description} onChange={setDescription} placeholder="Objetivo, indicaciones…" multiline />
          <TextField label="Vídeo (YouTube, TikTok, Instagram…)" value={videoUrl} onChange={setVideoUrl} placeholder="https://…" />
        </Card>

        {endurance && (
          <Card title="Pasos">
            {steps && <StepStrip structure={structure} sport={sport} me={me.data} />}
            {estimate && (
              <T muted small>
                Previsto: {fmt.dur(estimate.durationS)} · {fmt.dist(estimate.distanceM)} · {Math.round(estimate.tss)} TSS · IF {estimate.intensityFactor.toFixed(2)}
              </T>
            )}
            <StructureEditor sport={sport} value={structure} onChange={setStructure} />
          </Card>
        )}

        {strength && (
          <Card title="Fuerza">
            <T muted small>
              {workout?.strength?.blocks.length
                ? `${workout.strength.blocks.length} bloques. Los ejercicios y series se editan en la web; aquí se mantienen.`
                : "Los bloques de ejercicios se crean en la web (o pidiéndoselo a la IA por MCP)."}
            </T>
          </Card>
        )}

        {!steps && (
          <Card title="Planificado">
            <Row style={{ gap: 10, alignItems: "flex-start" }}>
              <NumField label="Duración" mode="duration" value={duration} onChange={setDuration} />
              {!strength && <NumField label="Distancia" mode="decimal" suffix="km" value={distanceKm} onChange={setDistanceKm} />}
              <NumField label="TSS" value={tss} onChange={setTss} placeholder="auto" />
            </Row>
            <T muted small>Sin pasos, el TSS se estima con la duración si lo dejas vacío.</T>
          </Card>
        )}

        {workout && <LinkedActivity workout={workout} />}

        {workout && (
          <Card title="Más">
            <Row style={{ justifyContent: "space-between" }}>
              <Stepper onPress={() => setCopyDate(addDays(copyDate, -1))}>‹</Stepper>
              <T>{capitalize(fmt.dayLong(copyDate))}</T>
              <Stepper onPress={() => setCopyDate(addDays(copyDate, 1))}>›</Stepper>
            </Row>
            <Button title="Copiar a ese día" kind="plain" onPress={() => copy.mutate()} loading={copy.isPending} />
            <ErrorText error={copy.error ?? remove.error} />
            <Button
              title="Borrar entreno"
              kind="danger"
              onPress={() =>
                Alert.alert("Borrar entreno", "¿Seguro? La actividad vinculada, si la hay, no se borra.", [
                  { text: "Cancelar", style: "cancel" },
                  { text: "Borrar", style: "destructive", onPress: () => remove.mutate() },
                ])
              }
            />
          </Card>
        )}
        <Button title={workout ? "Guardar cambios" : "Crear entreno"} onPress={() => save.mutate()} loading={save.isPending} />
      </Screen>
    </>
  );
}

function Stepper({ onPress, children }: { onPress: () => void; children: ReactNode }) {
  const c = useColors();
  return (
    <Pressable onPress={onPress} hitSlop={10} style={{ paddingHorizontal: 10 }}>
      <T style={{ fontSize: 24, color: c.accent }}>{children}</T>
    </Pressable>
  );
}

/** Actividad hecha: desvincular, o vincular una del mismo día que esté suelta. */
function LinkedActivity({ workout: w }: { workout: Workout }) {
  const qc = useQueryClient();
  const day = useQuery({ queryKey: ["calendar", w.date, w.date], queryFn: () => api.calendar(w.date, w.date) });
  const link = useMutation({
    mutationFn: (activityId: string | null) => api.workouts.update(w.id, { activityId }),
    onSuccess: (updated) => {
      qc.setQueryData(["workout", w.id], updated);
      for (const k of ["calendar", "dashboard", "activity"]) void qc.invalidateQueries({ queryKey: [k] });
    },
  });
  const loose = day.data?.days.flatMap((d) => d.activities) ?? [];
  if (!w.activityId && !loose.length) return null;
  return (
    <Card title="Actividad">
      <ErrorText error={link.error} />
      {w.activityId ? (
        <>
          <T muted small>Este entreno está hecho con una actividad. Al desvincularla, vuelve a quedar como planificado.</T>
          <Button title="Desvincular la actividad" kind="plain" onPress={() => link.mutate(null)} loading={link.isPending} />
        </>
      ) : (
        <>
          <T muted small>Actividades de ese día sin entreno: vincula la que lo completa.</T>
          {loose.map((a) => (
            <Pressable key={a.id} onPress={() => link.mutate(a.id)} style={{ paddingVertical: 6 }}>
              <Row>
                <SportDot sport={a.sport} />
                <T style={{ flex: 1 }} numberOfLines={1}>{a.title ?? SPORT_LABELS[a.sport]}</T>
                <T muted small>{fmt.dur(a.durationS)}</T>
                <T style={{ color: "#2563eb", fontWeight: "600" }}>Vincular</T>
              </Row>
            </Pressable>
          ))}
        </>
      )}
    </Card>
  );
}

// ── Constructor de pasos ───────────────────────────────────────────────────────────

const KINDS = Object.keys(STEP_KIND_LABELS) as StepKind[];

function StructureEditor({ sport, value, onChange }: { sport: Sport; value: WorkoutStructure; onChange: (s: WorkoutStructure) => void }) {
  const c = useColors();
  const items = value.items;
  const setItems = (next: StructureItem[]) => onChange({ ...value, items: next });
  const update = (i: number, item: StructureItem) => setItems(items.map((it, j) => (j === i ? item : it)));
  const remove = (i: number) => setItems(items.filter((_, j) => j !== i));
  const move = (i: number, dir: -1 | 1) => {
    const j = i + dir;
    if (j < 0 || j >= items.length) return;
    const next = [...items];
    [next[i], next[j]] = [next[j]!, next[i]!];
    setItems(next);
  };
  const tools = (i: number) => (
    <Row style={{ gap: 14 }}>
      <Pressable onPress={() => move(i, -1)} hitSlop={8}><T style={{ color: c.accent }}>↑</T></Pressable>
      <Pressable onPress={() => move(i, 1)} hitSlop={8}><T style={{ color: c.accent }}>↓</T></Pressable>
    </Row>
  );

  return (
    <View style={{ gap: 10 }}>
      {items.map((item, i) =>
        item.type === "step" ? (
          <StepEditor key={i} step={item} sport={sport} onChange={(s) => update(i, s)} onRemove={() => remove(i)} tools={tools(i)} />
        ) : (
          <View key={i} style={[styles.block, { borderColor: c.accent }]}>
            <Row style={{ justifyContent: "space-between" }}>
              <Row style={{ gap: 10 }}>
                <T bold>Repetir</T>
                <Stepper onPress={() => update(i, { ...item, count: Math.max(1, item.count - 1) })}>−</Stepper>
                <T bold style={{ fontSize: 18 }}>{item.count}</T>
                <Stepper onPress={() => update(i, { ...item, count: Math.min(100, item.count + 1) })}>+</Stepper>
                <T muted>veces</T>
              </Row>
              {tools(i)}
            </Row>
            {item.steps.map((s, k) => (
              <StepEditor
                key={k}
                step={s}
                sport={sport}
                onChange={(ns) => update(i, { ...item, steps: item.steps.map((x, m) => (m === k ? ns : x)) })}
                onRemove={() => {
                  const rest = item.steps.filter((_, m) => m !== k);
                  if (rest.length) update(i, { ...item, steps: rest });
                  else remove(i);
                }}
              />
            ))}
            <Row style={{ justifyContent: "space-between" }}>
              <Pressable onPress={() => update(i, { ...item, steps: [...item.steps, newStep(sport, "active", 60, 0.7, 0.75)] })} hitSlop={6}>
                <T style={{ color: c.accent, fontWeight: "600" }}>+ Paso en el bloque</T>
              </Pressable>
              <Pressable onPress={() => remove(i)} hitSlop={6}>
                <T style={{ color: c.danger }}>Quitar bloque</T>
              </Pressable>
            </Row>
          </View>
        ),
      )}
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {BUILDER_PRESETS.map((p) => (
          <Pressable key={p.label} onPress={() => setItems([...items, p.make(sport)])} style={[styles.chip, { borderColor: c.border }]}>
            <T small style={{ color: c.accent, fontWeight: "600" }}>+ {p.label}</T>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

function StepEditor({ step, sport, onChange, onRemove, tools }: { step: Step; sport: Sport; onChange: (s: Step) => void; onRemove: () => void; tools?: ReactNode }) {
  const c = useColors();
  const d = step.duration;
  const options = targetOptionsFor(sport);
  const t = step.target;
  const info = t ? TARGET_UNIT_INFO[t.unit] : undefined;
  const setT = (patch: Partial<StepTarget>) => t && onChange({ ...step, target: { ...t, ...patch } });
  const swim = thresholdFamily(sport) === "swim";

  return (
    <View style={[styles.step, { borderColor: c.border, backgroundColor: c.bg }]}>
      <Row style={{ justifyContent: "space-between" }}>
        <Pressable onPress={() => pickFrom("Tipo de paso", KINDS.map((k) => STEP_KIND_LABELS[k]), (i) => onChange({ ...step, kind: KINDS[i]! }))} hitSlop={6}>
          <T bold>{STEP_KIND_LABELS[step.kind]} <T small style={{ color: c.accent }}>▾</T></T>
        </Pressable>
        <Row style={{ gap: 14 }}>
          {tools}
          <Pressable onPress={onRemove} hitSlop={8}><T style={{ color: c.danger }}>✕</T></Pressable>
        </Row>
      </Row>

      <Row style={{ gap: 8, alignItems: "flex-end" }}>
        <Pressable
          onPress={() =>
            pickFrom("Duración", ["Tiempo", "Distancia", "Libre (hasta pulsar vuelta)"], (i) =>
              onChange({ ...step, duration: i === 0 ? { type: "time", seconds: 300 } : i === 1 ? { type: "distance", meters: swim ? 100 : 1000 } : { type: "open" } }),
            )
          }
          style={[styles.select, { borderColor: c.border }]}
        >
          <T small>{d.type === "time" ? "Tiempo" : d.type === "distance" ? "Distancia" : "Libre"} ▾</T>
        </Pressable>
        {d.type === "time" && <NumField mode="duration" value={d.seconds} onChange={(v) => v && onChange({ ...step, duration: { type: "time", seconds: v } })} />}
        {d.type === "distance" && <NumField value={d.meters} suffix="m" onChange={(v) => v && onChange({ ...step, duration: { type: "distance", meters: v } })} />}
        {d.type === "open" && <View style={{ flex: 1 }} />}
      </Row>

      <Row style={{ gap: 8, alignItems: "flex-end" }}>
        <Pressable
          onPress={() =>
            pickFrom("Objetivo", ["Sin objetivo", ...options.map(targetOptionLabel)], (i) => onChange({ ...step, target: i === 0 ? undefined : targetFromOption(options[i - 1]!) }))
          }
          style={[styles.select, { borderColor: c.border }]}
        >
          <T small>{t ? targetOptionLabel(targetOptionOf(t) || "rpe") : "Sin objetivo"} ▾</T>
        </Pressable>
        {t && info?.pct && (
          <>
            <NumField value={t.low * 100} onChange={(v) => setT({ low: (v ?? 0) / 100 })} />
            <T muted>–</T>
            <NumField value={t.high * 100} suffix="%" onChange={(v) => setT({ high: (v ?? 0) / 100 })} />
          </>
        )}
        {t && info?.pace && (
          <>
            <NumField mode="pace" value={t.low} onChange={(v) => setT({ low: v ?? 0 })} />
            <T muted>–</T>
            <NumField mode="pace" value={t.high} suffix={swim ? "/100m" : "/km"} onChange={(v) => setT({ high: v ?? 0 })} />
          </>
        )}
        {t && !info?.pct && !info?.pace && (
          <>
            <NumField value={t.low} onChange={(v) => setT({ low: v ?? 0 })} placeholder={t.unit === "zone" ? "Z" : undefined} />
            <T muted>–</T>
            <NumField value={t.high} onChange={(v) => setT({ high: v ?? 0 })} />
          </>
        )}
        {!t && <View style={{ flex: 1 }} />}
      </Row>
      <TextField value={step.notes ?? ""} onChange={(v) => onChange({ ...step, notes: v || undefined })} placeholder="Nota del paso (opcional)" />
    </View>
  );
}

const styles = StyleSheet.create({
  chip: { flexDirection: "row", alignItems: "center", gap: 6, borderWidth: 1, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 7 },
  block: { borderWidth: 1, borderRadius: 12, padding: 10, gap: 10 },
  step: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 12, padding: 10, gap: 8 },
  select: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 12, minWidth: 96 },
});
