import type { Workout } from "@trainiq/client";
import {
  SPORTS,
  SPORT_LABELS,
  addDays,
  defaultStructure,
  estimateStructure,
  isEndurance,
  thresholdFamily,
  type Sport,
  type WorkoutStructure,
} from "@trainiq/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet } from "react-native";
import { NumField, TextField } from "../../components/fields";
import { StepStrip } from "../../components/Session";
import { Stepper, StructureEditor } from "../../components/StructureEditor";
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


const styles = StyleSheet.create({
  chip: { flexDirection: "row", alignItems: "center", gap: 6, borderWidth: 1, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 7 },
});
