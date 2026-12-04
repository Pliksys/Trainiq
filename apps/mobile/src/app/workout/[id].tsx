import type { Workout } from "@trainiq/client";
import {
  SPORT_LABELS,
  STEP_KIND_LABELS,
  describeDuration,
  describeSet,
  describeTarget,
  strengthBlockRounds,
  type Step,
  type StrengthWorkout,
  type WorkoutStructure,
} from "@trainiq/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Stack, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { TextInput, View } from "react-native";
import { ActivityItem } from "../../components/items";
import { Button, Card, ErrorText, Loading, Row, Scale, Screen, SportLabel, Stat, T } from "../../components/ui";
import { api } from "../../lib/api";
import { capitalize, fmt } from "../../lib/format";
import { useColors } from "../../lib/theme";

const FEEL = ["😫", "🙁", "😐", "🙂", "😄"];

export default function WorkoutScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useQuery({ queryKey: ["workout", id], queryFn: () => api.workouts.get(id) });
  const activityId = q.data?.activityId;
  const act = useQuery({ queryKey: ["activity", activityId], queryFn: () => api.activities.get(activityId!), enabled: !!activityId });

  if (q.isPending) return <Loading />;
  if (q.error) return <Screen><ErrorText error={q.error} /></Screen>;
  const w = q.data;

  return (
    <Screen onRefresh={q.refetch} refreshing={q.isRefetching}>
      <Stack.Screen options={{ title: SPORT_LABELS[w.sport] }} />
      <View style={{ gap: 4 }}>
        <SportLabel sport={w.sport} />
        <T style={{ fontSize: 26, fontWeight: "700" }}>{w.title}</T>
        <T muted>{capitalize(fmt.dayLong(w.date))}</T>
      </View>

      <Card title="Plan">
        <Row style={{ alignItems: "flex-start" }}>
          <Stat label="Duración" value={fmt.dur(w.plannedDurationS)} />
          {w.plannedDistanceM ? <Stat label="Distancia" value={fmt.dist(w.plannedDistanceM)} /> : null}
          <Stat label="TSS" value={fmt.tss(w.plannedTss)} />
          {w.plannedIf ? <Stat label="IF" value={w.plannedIf.toFixed(2)} /> : null}
        </Row>
      </Card>

      {(w.description || w.coachNotes) && (
        <Card title="Descripción">
          {w.description && <T>{w.description}</T>}
          {w.coachNotes && <T muted>{w.coachNotes}</T>}
        </Card>
      )}

      {w.structure && w.structure.items.length > 0 && <StructureView structure={w.structure} sport={w.sport} />}
      {w.strength && w.strength.blocks.length > 0 && <StrengthView strength={w.strength} />}

      {act.data && (
        <View style={{ gap: 8 }}>
          <T bold>Realizado</T>
          <ActivityItem
            a={{ ...act.data, title: act.data.title ?? null }}
          />
        </View>
      )}

      <Feedback w={w} />
    </Screen>
  );
}

function StepRow({ step, sport }: { step: Step; sport: Workout["sport"] }) {
  const c = useColors();
  const color =
    step.kind === "active" ? c.accent : step.kind === "warmup" || step.kind === "cooldown" ? c.warn : step.kind === "recovery" || step.kind === "rest" ? c.ok : c.muted;
  return (
    <View style={{ flexDirection: "row", gap: 10 }}>
      <View style={{ width: 4, borderRadius: 2, backgroundColor: color }} />
      <View style={{ flex: 1, gap: 1, paddingVertical: 2 }}>
        <Row style={{ justifyContent: "space-between" }}>
          <T bold>{step.name || STEP_KIND_LABELS[step.kind]}</T>
          <T bold>{describeDuration(step.duration)}</T>
        </Row>
        {(step.target || step.secondaryTarget) && (
          <T muted small>
            {[step.target, step.secondaryTarget].filter((t) => !!t).map((t) => describeTarget(t!, sport)).join(" · ")}
          </T>
        )}
        {step.notes && <T muted small>{step.notes}</T>}
      </View>
    </View>
  );
}

function StructureView({ structure, sport }: { structure: WorkoutStructure; sport: Workout["sport"] }) {
  const c = useColors();
  return (
    <Card title="Pasos">
      {structure.items.map((item, i) =>
        item.type === "step" ? (
          <StepRow key={i} step={item} sport={sport} />
        ) : (
          <View key={i} style={{ borderRadius: 10, borderWidth: 1, borderColor: c.border, padding: 10, gap: 8 }}>
            <T bold style={{ color: c.accent }}>{item.count} ×</T>
            {item.steps.map((s, j) => <StepRow key={j} step={s} sport={sport} />)}
          </View>
        ),
      )}
    </Card>
  );
}

const BLOCK_LABELS = { single: "", superset: "Superserie", circuit: "Circuito" } as const;

function StrengthView({ strength }: { strength: StrengthWorkout }) {
  const c = useColors();
  return (
    <>
      {strength.blocks.map((b, i) => (
        <Card key={i} title={[b.name, BLOCK_LABELS[b.type] && `${BLOCK_LABELS[b.type]} · ${strengthBlockRounds(b)} rondas`].filter(Boolean).join(" · ") || undefined}>
          {b.exercises.map((e, j) => (
            <View key={j} style={{ gap: 3 }}>
              <T bold>{e.name ?? e.exerciseId}</T>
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

/** RPE, sensaciones y comentarios del atleta tras el entreno. */
function Feedback({ w }: { w: Workout }) {
  const c = useColors();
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
    <Card title="¿Cómo fue?">
      <T muted small>Esfuerzo percibido (RPE)</T>
      <Scale value={rpe} max={10} onChange={setRpe} />
      <T muted small>Sensaciones</T>
      <Scale value={feel} max={5} onChange={setFeel} labels={FEEL} />
      <TextInput
        value={notes}
        onChangeText={setNotes}
        placeholder="Comentarios para ti o para tu entrenador"
        placeholderTextColor={c.muted}
        multiline
        style={{ minHeight: 80, backgroundColor: c.bg, color: c.text, borderRadius: 10, padding: 10, fontSize: 16, textAlignVertical: "top" }}
      />
      <ErrorText error={save.error} />
      <Button title={save.isSuccess && !dirty ? "Guardado" : "Guardar"} onPress={() => save.mutate()} disabled={!dirty} loading={save.isPending} />
    </Card>
  );
}
