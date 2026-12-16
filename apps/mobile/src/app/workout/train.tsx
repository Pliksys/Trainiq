import type { StrengthResult } from "@trainiq/core";
import { formatDuration, strengthSequence, volumeFactor, type StrengthExerciseEntry } from "@trainiq/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { NumField, TextField } from "../../components/fields";
import { ExerciseThumb, useExercises } from "../../components/ExerciseThumb";
import { ExerciseTags, describePlannedSet, openExercise } from "../../components/Strength";
import { Button, Card, ErrorText, Loading, Row, Screen, Scale, T } from "../../components/ui";
import { api } from "../../lib/api";
import { useColors } from "../../lib/theme";
import { openVideo } from "../../lib/video";

type SetLog = StrengthResult["sets"][number];

const FEEL = ["😫", "🙁", "😐", "🙂", "😄"];

function useNow(active: boolean) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [active]);
  return now;
}

/**
 * Modo «Iniciar entrenamiento» (fuerza y movilidad): serie a serie, con temporizador,
 * cuenta atrás de descanso y lo hecho (repeticiones y carga). Al terminar se guarda y el
 * entreno queda hecho.
 */
export default function Train() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const c = useColors();
  const qc = useQueryClient();
  const w = useQuery({ queryKey: ["workout", id], queryFn: () => api.workouts.get(id) });
  const steps = useMemo(() => (w.data?.strength ? strengthSequence(w.data.strength) : []), [w.data]);
  const ids = useMemo(() => [...new Set(steps.map((s) => s.exerciseId))], [steps]);
  // Cómo se apunta cada serie: kg por mancuerna (×2) o repeticiones por lado.
  const entryOf = (i: number): StrengthExerciseEntry | undefined => {
    const s = steps[i];
    return s ? w.data?.strength?.blocks[s.blockIdx]?.exercises[s.exIdx] : undefined;
  };
  // Catálogo de los ejercicios del entreno: miniatura animada y vídeo (el del usuario manda).
  const exs = useExercises(ids);

  const [startedAt, setStartedAt] = useState<string | null>(null);
  const [pausedMs, setPausedMs] = useState(0);
  const [pausedAt, setPausedAt] = useState<number | null>(null);
  const [current, setCurrent] = useState(0);
  const [logs, setLogs] = useState<Record<number, SetLog>>({});
  const [restUntil, setRestUntil] = useState<number | null>(null);
  const [finished, setFinished] = useState(false);
  const [rpe, setRpe] = useState<number | null>(null);
  const [feel, setFeel] = useState<number | null>(null);
  const [notes, setNotes] = useState("");
  const now = useNow(!!startedAt && !finished);

  const elapsedS = () => Math.max(0, ((pausedAt ?? Date.now()) - Date.parse(startedAt!) - pausedMs) / 1000);
  const save = useMutation({
    mutationFn: () => {
      const result: StrengthResult = {
        startedAt: startedAt!,
        finishedAt: new Date().toISOString(),
        durationS: Math.max(1, Math.round(elapsedS())),
        sets: steps.map((s, i) => logs[i] ?? { blockIdx: s.blockIdx, exIdx: s.exIdx, setIdx: s.setIdx, done: false }),
      };
      return api.workouts.complete(id, { result, rpe, feel, athleteNotes: notes || null });
    },
    onSuccess: () => {
      for (const k of ["calendar", "dashboard", "workout", "activity", "activities"]) void qc.invalidateQueries({ queryKey: [k] });
      router.back();
    },
  });

  if (w.isPending) return <Loading />;
  if (!w.data) return <Screen><ErrorText error={w.error} /></Screen>;
  if (!steps.length) return <Screen><T muted>Este entreno no tiene ejercicios de fuerza o movilidad.</T></Screen>;

  const close = () =>
    startedAt && !finished
      ? Alert.alert("Salir del entreno", "Se perderá lo que llevas hecho.", [
          { text: "Seguir entrenando", style: "cancel" },
          { text: "Salir", style: "destructive", onPress: () => router.back() },
        ])
      : router.back();
  const header = (
    <Stack.Screen
      options={{
        title: w.data.title,
        headerLeft: () => (
          <Pressable onPress={close} hitSlop={8}>
            <T style={{ color: c.accent }}>Cerrar</T>
          </Pressable>
        ),
      }}
    />
  );

  if (!startedAt) {
    return (
      <Screen>
        {header}
        <T bold style={{ fontSize: 22 }}>{w.data.title}</T>
        <T muted>
          {steps.length} series · {ids.length} ejercicios. Irás serie a serie: apunta lo que haces y descansa con la cuenta atrás. Al terminar se guarda y el
          entreno queda hecho.
        </T>
        <Button kind="brand" title="▶ Empezar" onPress={() => setStartedAt(new Date().toISOString())} />
      </Screen>
    );
  }

  const paused = pausedAt != null;
  const elapsed = Math.max(0, ((paused ? pausedAt! : now) - Date.parse(startedAt) - pausedMs) / 1000);
  const step = steps[current];
  const resting = restUntil != null && restUntil > now && !paused;
  const restLeft = resting ? Math.ceil((restUntil! - now) / 1000) : 0;
  const doneCount = Object.values(logs).filter((l) => l.done).length;
  const volume = Object.entries(logs).reduce((t, [i, l]) => t + (l.done && l.reps && l.loadKg ? l.reps * l.loadKg * volumeFactor(entryOf(Number(i)) ?? {}) : 0), 0);
  const entry: Pick<StrengthExerciseEntry, "perDumbbell" | "perSide"> = entryOf(current) ?? {};

  const logOf = (i: number): SetLog => {
    const s = steps[i]!;
    return (
      logs[i] ?? {
        blockIdx: s.blockIdx,
        exIdx: s.exIdx,
        setIdx: s.setIdx,
        done: false,
        reps: s.set.reps ?? null,
        loadKg: s.set.load?.type === "kg" ? s.set.load.value : null,
        durationS: s.set.durationS ?? null,
      }
    );
  };
  const setLog = (i: number, patch: Partial<SetLog>) => setLogs((x) => ({ ...x, [i]: { ...logOf(i), ...patch } }));
  const done = () => {
    const s = steps[current]!;
    const last = current >= steps.length - 1;
    setLogs((x) => ({ ...x, [current]: { ...logOf(current), done: true } }));
    if (last) setFinished(true);
    else {
      setCurrent(current + 1);
      setRestUntil(s.restAfterS > 0 ? Date.now() + s.restAfterS * 1000 : null);
    }
  };
  const togglePause = () => {
    if (pausedAt != null) {
      const d = Date.now() - pausedAt;
      setPausedMs((m) => m + d);
      setRestUntil((r) => (r ? r + d : r));
      setPausedAt(null);
    } else setPausedAt(Date.now());
  };

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      {header}
      {/* Todo dentro del scroll con el ajuste de iOS: la cabecera nativa es translúcida y lo de
          arriba (cronómetro y progreso) queda fijo justo debajo de ella. */}
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        stickyHeaderIndices={[0]}
        contentContainerStyle={{ paddingBottom: 60 }}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
      >
      <View style={[styles.top, { backgroundColor: c.panel, borderBottomColor: c.border }]}>
          <Row>
            <T style={styles.clock}>{formatDuration(Math.round(elapsed))}</T>
            <View style={{ flex: 1 }} />
            {!finished && (
              <Pressable onPress={togglePause} hitSlop={8}>
                <T style={{ color: c.accent, fontWeight: "600" }}>{paused ? "▶ Seguir" : "⏸ Pausa"}</T>
              </Pressable>
            )}
          </Row>
          <View style={[styles.bar, { backgroundColor: c.border }]}>
            <View style={{ width: `${(doneCount / steps.length) * 100}%`, height: 6, backgroundColor: c.progress }} />
          </View>
          <T muted small>
            {doneCount} de {steps.length} series{volume > 0 ? ` · ${Math.round(volume)} kg` : ""}
          </T>
        </View>
        <View style={{ padding: 16, gap: 14 }}>
        {finished ? (
          <Card>
            <T bold style={{ fontSize: 22 }}>¡Hecho! {formatDuration(Math.round(elapsed))}</T>
            <T muted>
              {doneCount} de {steps.length} series{volume > 0 ? ` · ${Math.round(volume)} kg` : ""}. ¿Cómo ha ido?
            </T>
            <T muted small>RPE (esfuerzo percibido)</T>
            <Scale value={rpe} max={10} onChange={setRpe} />
            <T muted small>Sensaciones</T>
            <Scale value={feel} max={5} onChange={setFeel} labels={FEEL} />
            <TextField value={notes} onChange={setNotes} placeholder="Notas (opcional)" multiline />
            <ErrorText error={save.error} />
            <Button kind="brand" title="Guardar entreno" onPress={() => save.mutate()} loading={save.isPending} />
            <Button title="Volver a las series" kind="plain" onPress={() => setFinished(false)} />
          </Card>
        ) : resting ? (
          <Card style={{ alignItems: "center" }}>
            <T muted>Descanso</T>
            <T style={styles.countdown}>{formatDuration(restLeft)}</T>
            <Row style={{ gap: 18 }}>
              <Button title="+30 s" kind="plain" onPress={() => setRestUntil((r) => (r ?? Date.now()) + 30_000)} />
              <Button title="Saltar descanso" onPress={() => setRestUntil(null)} />
            </Row>
            {step && (
              <T muted small style={{ textAlign: "center" }}>
                Siguiente: <T small bold>{step.name}</T> · {step.label} · {describePlannedSet(step.set, entry)}
              </T>
            )}
          </Card>
        ) : step ? (
          <Card style={{ borderTopWidth: 4, borderTopColor: "#a855f7" }}>
            <Row style={{ gap: 12, alignItems: "flex-start" }}>
              {/* Tocar la miniatura abre la ficha; el entreno sigue montado debajo y se vuelve a él tal cual. */}
              <ExerciseThumb
                name={step.name}
                images={exs.map.get(step.exerciseId)?.images}
                size={96}
                onPress={() => openExercise(step.exerciseId, step.name, "train")}
              />
              <View style={{ flex: 1, gap: 4 }}>
                <Row>
                  <T muted style={{ flex: 1 }}>{step.label}</T>
                  {exs.map.get(step.exerciseId)?.videoUrl && (
                    <Pressable onPress={() => void openVideo(exs.map.get(step.exerciseId)!.videoUrl!)} hitSlop={8}>
                      <T style={{ color: c.accent, fontWeight: "600" }}>▶ Vídeo</T>
                    </Pressable>
                  )}
                </Row>
                <Pressable onPress={() => openExercise(step.exerciseId, step.name, "train")} hitSlop={4}>
                  <T bold style={{ fontSize: 24 }}>{step.name}</T>
                </Pressable>
                <ExerciseTags ex={entry} />
              </View>
            </Row>
            <T muted>Previsto: {describePlannedSet(step.set, entry)}</T>
            <Row style={{ gap: 10, alignItems: "flex-start" }}>
              <NumField label={entry.perSide ? "Reps por lado" : "Repeticiones"} value={logOf(current).reps} onChange={(v) => setLog(current, { reps: v == null ? null : Math.round(v) })} />
              <NumField label={entry.perDumbbell ? "kg por mancuerna (×2)" : "Carga (kg)"} mode="decimal" value={logOf(current).loadKg} onChange={(v) => setLog(current, { loadKg: v })} />
              {logOf(current).durationS != null && (
                <NumField label="Tiempo (s)" value={logOf(current).durationS} onChange={(v) => setLog(current, { durationS: v })} />
              )}
            </Row>
            <Button title="✓ Serie hecha" onPress={done} />
            <Button
              title="Saltar"
              kind="plain"
              onPress={() => (current >= steps.length - 1 ? setFinished(true) : setCurrent(current + 1))}
            />
          </Card>
        ) : null}

        <Card title="Series">
          {steps.map((s, i) => {
            const l = logs[i];
            const isCurrent = i === current && !finished;
            return (
              <Pressable
                key={i}
                onPress={() => {
                  setCurrent(i);
                  setRestUntil(null);
                  setFinished(false);
                }}
                style={{ flexDirection: "row", gap: 8, paddingVertical: 6, borderRadius: 8, backgroundColor: isCurrent ? c.strengthSoft : "transparent" }}
              >
                <T small style={{ flex: 1, color: l?.done ? c.muted : c.text }} numberOfLines={1}>
                  <T small bold>{s.name}</T> · {s.label}
                </T>
                <T small muted>
                  {l?.done
                    ? `✓ ${[l.reps != null && `${l.reps}${entryOf(i)?.perSide ? "/lado" : ""}×`, l.loadKg != null && `${entryOf(i)?.perDumbbell ? "2 × " : ""}${l.loadKg} kg`].filter(Boolean).join(" ")}`
                    : describePlannedSet(s.set, entryOf(i) ?? {})}
                </T>
              </Pressable>
            );
          })}
        </Card>
        {!finished && <Button title="Terminar ya" kind="plain" onPress={() => setFinished(true)} />}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  top: { paddingHorizontal: 16, paddingVertical: 10, gap: 6, borderBottomWidth: StyleSheet.hairlineWidth },
  clock: { fontSize: 30, fontWeight: "700", fontVariant: ["tabular-nums"] },
  bar: { height: 6, borderRadius: 3, overflow: "hidden" },
  countdown: { fontSize: 64, fontWeight: "700", fontVariant: ["tabular-nums"] },
});
