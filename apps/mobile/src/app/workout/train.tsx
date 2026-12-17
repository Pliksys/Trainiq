import type { LivePos, LiveSession, LiveSet } from "@trainiq/core";
import {
  addLiveExercises,
  addLiveSet,
  formatDuration,
  isGrouped,
  isLivePr,
  liveCounts,
  liveFromPlan,
  liveOrder,
  liveSetAt,
  liveToResult,
  liveVolume,
  mergeLiveBlocks,
  nextPending,
  removeLiveExercise,
  removeLiveSet,
  splitLiveBlock,
  updateLiveSet,
} from "@trainiq/core";
import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { ActionSheetIOS, Alert, Platform, Pressable, ScrollView, StyleSheet, Vibration, View, type ScrollViewInstance } from "react-native";
import { TextField } from "../../components/fields";
import { useExercises } from "../../components/ExerciseThumb";
import { kgLabel, openExercise } from "../../components/Strength";
import { AddExerciseSheet } from "../../components/train/AddExerciseSheet";
import { ExerciseCard } from "../../components/train/ExerciseCard";
import { FocusView } from "../../components/train/FocusView";
import { RestBar } from "../../components/train/RestBar";
import { ReorderSheet } from "../../components/train/ReorderSheet";
import { fallbackOf, prevInfo, shortSet, useSupersetStyles, type PrevInfo } from "../../components/train/shared";
import { Button, Card, ErrorText, Loading, Scale, Screen, T } from "../../components/ui";
import { api } from "../../lib/api";
import { useColors } from "../../lib/theme";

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

/** Menú de opciones: hoja de acciones en iOS y alerta en el resto. */
function menu(title: string, options: { label: string; destructive?: boolean; onPress: () => void }[]) {
  if (Platform.OS === "ios") {
    ActionSheetIOS.showActionSheetWithOptions(
      {
        title,
        options: [...options.map((o) => o.label), "Cancelar"],
        cancelButtonIndex: options.length,
        destructiveButtonIndex: options.flatMap((o, i) => (o.destructive ? [i] : [])),
      },
      (i) => options[i]?.onPress(),
    );
  } else {
    Alert.alert(title, undefined, [...options.map((o) => ({ text: o.label, style: o.destructive ? ("destructive" as const) : ("default" as const), onPress: o.onPress })), { text: "Cancelar", style: "cancel" as const }]);
  }
}

/**
 * Modo «Iniciar entrenamiento» (fuerza y movilidad). Vista «Lista»: toda la sesión, con una
 * tabla de series por ejercicio (lo de la última vez, kg, reps y ✓). Vista «Tarjeta»: una
 * serie cada vez. Al marcar una serie empieza el descanso. La sesión se puede cambiar sobre
 * la marcha (series y ejercicios, superseries y orden); al terminar se guarda lo hecho.
 */
export default function Train() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const c = useColors();
  const qc = useQueryClient();
  const w = useQuery({ queryKey: ["workout", id], queryFn: () => api.workouts.get(id) });

  const [live, setLive] = useState<LiveSession | null>(null);
  useEffect(() => {
    if (w.data?.strength && !live) setLive(liveFromPlan(w.data.strength));
  }, [w.data, live]);

  const ids = useMemo(() => [...new Set((live?.blocks ?? []).flatMap((b) => b.exercises.map((e) => e.exerciseId)))], [live]);
  // Catálogo (miniatura y vídeo) y lo de la última vez de cada ejercicio.
  const exs = useExercises(ids);
  const histories = useQueries({ queries: ids.map((x) => ({ queryKey: ["exercise-history", x], queryFn: () => api.exercises.history(x), staleTime: 5 * 60_000 })) });
  const prevById = useMemo(() => {
    const m = new Map<string, PrevInfo>();
    ids.forEach((x, i) => {
      const p = prevInfo(histories[i]?.data, id);
      if (p) m.set(x, p);
    });
    return m;
  }, [ids, histories, id]);

  const [view, setView] = useState<"list" | "card">("list");
  const [startedAt, setStartedAt] = useState<string | null>(null);
  const [pausedMs, setPausedMs] = useState(0);
  const [pausedAt, setPausedAt] = useState<number | null>(null);
  const [rest, setRest] = useState<{ until: number; total: number } | null>(null);
  const [skipped, setSkipped] = useState<Set<string>>(new Set());
  const [undo, setUndo] = useState<{ prev: LiveSession; text: string } | null>(null);
  const [sheet, setSheet] = useState<null | "add" | "reorder">(null);
  const [finished, setFinished] = useState(false);
  const [rpe, setRpe] = useState<number | null>(null);
  const [feel, setFeel] = useState<number | null>(null);
  const [notes, setNotes] = useState("");
  const now = useNow(!!startedAt && !finished);
  const scrollRef = useRef<ScrollViewInstance>(null);
  const ssStyles = useSupersetStyles(live?.blocks ?? []);
  // Al cambiar de vista o al terminar, arriba del todo.
  useEffect(() => {
    scrollRef.current?.scrollTo({ y: 0, animated: false });
  }, [view, finished]);

  // Aviso al acabar el descanso.
  const resting = rest != null && rest.until > now && pausedAt == null;
  const wasResting = useRef(false);
  useEffect(() => {
    if (wasResting.current && !resting && rest) {
      Vibration.vibrate();
      setRest(null);
    }
    wasResting.current = resting;
  }, [resting, rest]);
  useEffect(() => {
    if (!undo) return;
    const t = setTimeout(() => setUndo(null), 5000);
    return () => clearTimeout(t);
  }, [undo]);

  const elapsedS = () => Math.max(0, ((pausedAt ?? Date.now()) - Date.parse(startedAt!) - pausedMs) / 1000);
  const save = useMutation({
    mutationFn: () => {
      const result = liveToResult(live!, { startedAt: startedAt!, finishedAt: new Date().toISOString(), durationS: Math.max(1, Math.round(elapsedS())) });
      return api.workouts.complete(id, { result, rpe, feel, athleteNotes: notes || null });
    },
    onSuccess: () => {
      for (const k of ["calendar", "dashboard", "workout", "activity", "activities", "exercise-history"]) void qc.invalidateQueries({ queryKey: [k] });
      router.back();
    },
  });

  if (w.isPending || (w.data?.strength && !live)) return <Loading />;
  if (!w.data) return <Screen><ErrorText error={w.error} /></Screen>;
  if (!live || !w.data.strength?.blocks.length) return <Screen><T muted>Este entreno no tiene ejercicios de fuerza o movilidad.</T></Screen>;

  const counts = liveCounts(live);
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
        ...(startedAt && !finished
          ? {
              headerTitle: () => <ViewSwitch value={view} onChange={setView} />,
              headerRight: () => (
                <Pressable onPress={() => setFinished(true)} hitSlop={8}>
                  <T style={{ color: c.accent, fontWeight: "700" }}>Terminar</T>
                </Pressable>
              ),
            }
          : { headerTitle: undefined, headerRight: undefined }),
      }}
    />
  );

  if (!startedAt) {
    return (
      <Screen>
        {header}
        <T bold style={{ fontSize: 22 }}>{w.data.title}</T>
        <T muted>
          {counts.total} series · {ids.length} ejercicios. Marca cada serie con ✓ y descansa con la cuenta atrás. Puedes añadir o quitar series y
          ejercicios sobre la marcha. Al terminar se guarda y el entreno queda hecho.
        </T>
        <Button kind="brand" title="▶ Empezar" onPress={() => setStartedAt(new Date().toISOString())} />
      </Screen>
    );
  }

  const paused = pausedAt != null;
  const elapsed = Math.max(0, ((paused ? pausedAt! : now) - Date.parse(startedAt) - pausedMs) / 1000);
  const volume = liveVolume(live);
  const order = liveOrder(live);
  const pending = nextPending(live);
  const focus = order.find((p) => !liveSetAt(live, p)!.done && !skipped.has(liveSetAt(live, p)!.key)) ?? pending;
  const exAt = (p: { b: number; e: number }) => live.blocks[p.b]!.exercises[p.e]!;
  const imagesOf = (exerciseId: string) => exs.map.get(exerciseId)?.images;
  const prevOf = (p: LivePos) => prevById.get(exAt(p).exerciseId)?.sets[p.s];

  // Cambios en la estructura: con «Deshacer» cuando se borra algo.
  const edit = (fn: (s: LiveSession) => LiveSession, undoText?: string) => {
    if (undoText) setUndo({ prev: live, text: undoText });
    setLive(fn(live));
  };
  const setPatch = (p: LivePos, patch: Partial<Pick<LiveSet, "reps" | "loadKg" | "durationS">>) => setLive((s) => (s ? updateLiveSet(s, p, patch) : s));
  const markDone = (p: LivePos) => {
    const set = liveSetAt(live, p);
    if (!set) return;
    if (set.done) return setLive(updateLiveSet(live, p, { done: false }));
    const next = updateLiveSet(live, p, { ...fallbackOf(set, prevOf(p)), done: true });
    setLive(next);
    const step = liveOrder(next).find((x) => x.b === p.b && x.e === p.e && x.s === p.s);
    if (!nextPending(next)) {
      setRest(null);
      setFinished(true);
    } else if (step && step.restAfterS > 0) setRest({ until: Date.now() + step.restAfterS * 1000, total: step.restAfterS });
    else setRest(null);
  };
  const togglePause = () => {
    if (pausedAt != null) {
      const d = Date.now() - pausedAt;
      setPausedMs((m) => m + d);
      setRest((r) => (r ? { ...r, until: r.until + d } : r));
      setPausedAt(null);
    } else setPausedAt(Date.now());
  };

  const exerciseMenu = (b: number, e: number) => {
    const block = live.blocks[b]!;
    const ex = block.exercises[e]!;
    const others = live.blocks.map((x, i) => ({ x, i })).filter(({ x, i }) => i !== b && !isGrouped(x));
    menu(ex.name, [
      { label: "Añadir serie", onPress: () => edit((s) => addLiveSet(s, b, e)) },
      isGrouped(block)
        ? { label: "Separar superserie", onPress: () => edit((s) => splitLiveBlock(s, b)) }
        : {
            label: "Hacer superserie con…",
            onPress: () =>
              others.length
                ? menu(
                    "Superserie con",
                    others.map(({ x, i }) => ({ label: x.exercises[0]!.name, onPress: () => edit((s) => mergeLiveBlocks(s, i, b)) })),
                  )
                : Alert.alert("No hay otro ejercicio libre", "Todos los demás ya están en una superserie."),
          },
      { label: "Ordenar ejercicios", onPress: () => setSheet("reorder") },
      { label: "Ver ficha", onPress: () => openExercise(ex.exerciseId, ex.name, "train") },
      { label: "Quitar ejercicio", destructive: true, onPress: () => edit((s) => removeLiveExercise(s, b, e), `${ex.name} quitado`) },
    ]);
  };

  const nextText = (() => {
    if (!pending) return undefined;
    const ex = exAt(pending);
    const set = ex.sets[pending.s]!;
    const fb = fallbackOf(set, prevOf(pending));
    return `${ex.name} · ${shortSet(fb)}`;
  })();

  // Récords de la sesión: la mejor serie con récord de cada ejercicio.
  const records = live.blocks.flatMap((b) =>
    b.exercises.flatMap((e) => {
      const pr = e.sets.filter((s) => s.done && isLivePr(s, prevById.get(e.exerciseId)?.records)).sort((a, z) => (z.loadKg ?? 0) - (a.loadKg ?? 0))[0];
      return pr ? [{ key: e.key, name: e.name, text: `${e.perDumbbell ? "2 × " : ""}${String(pr.loadKg).replace(".", ",")} kg × ${pr.reps ?? "—"}` }] : [];
    }),
  );

  const bottomPad = resting ? 170 : 60;
  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      {header}
      <ScrollView
        ref={scrollRef}
        contentInsetAdjustmentBehavior="automatic"
        stickyHeaderIndices={[0]}
        contentContainerStyle={{ paddingBottom: bottomPad }}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        automaticallyAdjustKeyboardInsets
      >
        <View style={[styles.top, { backgroundColor: c.panel, borderBottomColor: c.border }]}>
          <View style={{ flexDirection: "row", alignItems: "baseline", gap: 10 }}>
            <T style={styles.clock}>{formatDuration(Math.round(elapsed))}</T>
            <T small muted numberOfLines={1} style={{ flex: 1 }}>{w.data.title}</T>
            {!finished && (
              <Pressable onPress={togglePause} hitSlop={8}>
                <T style={{ color: c.accent, fontWeight: "600" }}>{paused ? "▶ Seguir" : "Pausa"}</T>
              </Pressable>
            )}
          </View>
          <View style={[styles.bar, { backgroundColor: c.border }]}>
            <View style={{ width: `${counts.total ? (counts.done / counts.total) * 100 : 0}%`, height: 6, borderRadius: 3, backgroundColor: c.progress }} />
          </View>
          <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
            <T small muted><T small bold>{counts.done}</T> de {counts.total} series</T>
            {volume > 0 && <T small muted>Volumen <T small bold>{kgLabel(volume)}</T></T>}
          </View>
        </View>

        <View style={{ padding: 12, gap: 10 }}>
          {finished ? (
            <Summary
              durationS={elapsed}
              volume={volume}
              counts={counts}
              records={records}
              rpe={rpe}
              feel={feel}
              notes={notes}
              onRpe={setRpe}
              onFeel={setFeel}
              onNotes={setNotes}
              error={save.error}
              saving={save.isPending}
              onSave={() => save.mutate()}
              onBack={() => setFinished(false)}
            />
          ) : view === "card" && focus ? (
            <FocusView
              ex={exAt(focus)}
              pos={focus}
              images={imagesOf(exAt(focus).exerciseId)}
              prev={prevById.get(exAt(focus).exerciseId)}
              next={(() => {
                const i = order.findIndex((p) => p.b === focus.b && p.e === focus.e && p.s === focus.s);
                const n = order.slice(i + 1).find((p) => !liveSetAt(live, p)!.done && (p.b !== focus.b || p.e !== focus.e));
                return n ? { ex: exAt(n), s: n.s, images: imagesOf(exAt(n).exerciseId) } : undefined;
              })()}
              onSet={(patch) => setPatch(focus, patch)}
              onDone={() => markDone(focus)}
              onSkip={() => setSkipped((x) => new Set(x).add(liveSetAt(live, focus)!.key))}
              onOpen={() => openExercise(exAt(focus).exerciseId, exAt(focus).name, "train")}
            />
          ) : (
            <>
              {live.blocks.map((block, b) => {
                const cards = block.exercises.map((ex, e) => (
                  <ExerciseCard
                    key={ex.key}
                    ex={ex}
                    b={b}
                    e={e}
                    images={imagesOf(ex.exerciseId)}
                    prev={prevById.get(ex.exerciseId)}
                    current={pending}
                    onSet={setPatch}
                    onToggleDone={markDone}
                    onRemoveSet={(p) => edit((s) => removeLiveSet(s, p), `Serie eliminada de ${ex.name}`)}
                    onAddSet={() => edit((s) => addLiveSet(s, b, e))}
                    onRemove={() => edit((s) => removeLiveExercise(s, b, e), `${ex.name} quitado`)}
                    onMenu={() => exerciseMenu(b, e)}
                    onOpen={() => openExercise(ex.exerciseId, ex.name, "train")}
                  />
                ));
                if (!isGrouped(block)) return cards;
                const rounds = Math.max(...block.exercises.map((x) => x.sets.length));
                const ss = ssStyles.get(block.key) ?? { color: c.accent, letter: "" };
                return (
                  <View key={block.key} style={[styles.superset, { borderLeftColor: ss.color }]}>
                    <T small style={{ color: ss.color, fontWeight: "800", letterSpacing: 0.5 }}>
                      {block.type === "circuit" ? "CIRCUITO" : "SUPERSERIE"} {ss.letter} · {rounds} {rounds === 1 ? "VUELTA" : "VUELTAS"}
                    </T>
                    {cards}
                  </View>
                );
              })}
              <Pressable onPress={() => setSheet("add")} style={({ pressed }) => [styles.addEx, { borderColor: c.border }, pressed && { opacity: 0.6 }]}>
                <T style={{ color: c.accent, fontWeight: "800" }}>+ Añadir ejercicio</T>
              </Pressable>
              {live.blocks.length > 1 && (
                <Pressable onPress={() => setSheet("reorder")} style={{ alignItems: "center", paddingVertical: 6 }}>
                  <T style={{ color: c.accent, fontWeight: "600" }}>Ordenar ejercicios</T>
                </Pressable>
              )}
            </>
          )}
          {view === "card" && !finished && (
            <Pressable onPress={() => setSheet("add")} style={{ alignItems: "center", paddingVertical: 6 }}>
              <T style={{ color: c.accent, fontWeight: "600" }}>+ Añadir ejercicio</T>
            </Pressable>
          )}
        </View>
      </ScrollView>

      {resting && !finished && (
        <RestBar
          left={Math.ceil((rest!.until - now) / 1000)}
          total={rest!.total}
          next={nextText}
          onAdd={(s) => setRest((r) => (r ? { until: Math.max(Date.now() + 1000, r.until + s * 1000), total: Math.max(r.total + s, 1) } : r))}
          onSkip={() => setRest(null)}
        />
      )}
      {undo && (
        <View style={[styles.toast, { bottom: resting && !finished ? 140 : 24 }]}>
          <T style={{ color: "#e6edf7", flex: 1 }} numberOfLines={1}>{undo.text}</T>
          <Pressable
            onPress={() => {
              setLive(undo.prev);
              setUndo(null);
            }}
            hitSlop={8}
          >
            <T style={{ color: "#04c8f8", fontWeight: "800" }}>Deshacer</T>
          </Pressable>
        </View>
      )}

      <AddExerciseSheet
        visible={sheet === "add"}
        session={live}
        currentBlock={(view === "card" ? focus : pending)?.b ?? null}
        onClose={() => setSheet(null)}
        onAdd={(list, where) => {
          edit((s) => addLiveExercises(s, list, where));
          setSheet(null);
          if (where.kind === "end") setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 300);
        }}
      />
      <ReorderSheet
        visible={sheet === "reorder"}
        session={live}
        images={imagesOf}
        onClose={() => setSheet(null)}
        onApply={(s) => {
          setLive(s);
          setSheet(null);
        }}
      />
    </View>
  );
}

function ViewSwitch({ value, onChange }: { value: "list" | "card"; onChange: (v: "list" | "card") => void }) {
  const c = useColors();
  const opt = (k: "list" | "card", label: string) => (
    <Pressable onPress={() => onChange(k)} style={[styles.segOpt, value === k && { backgroundColor: c.panel }]}>
      <T small style={{ color: value === k ? c.text : c.muted, fontWeight: value === k ? "700" : "500" }}>{label}</T>
    </Pressable>
  );
  return (
    <View style={[styles.seg, { backgroundColor: c.panel2 }]}>
      {opt("list", "Lista")}
      {opt("card", "Tarjeta")}
    </View>
  );
}

function Summary(props: {
  durationS: number;
  volume: number;
  counts: { done: number; total: number };
  records: { key: string; name: string; text: string }[];
  rpe: number | null;
  feel: number | null;
  notes: string;
  onRpe: (v: number | null) => void;
  onFeel: (v: number | null) => void;
  onNotes: (v: string) => void;
  error: unknown;
  saving: boolean;
  onSave: () => void;
  onBack: () => void;
}) {
  const c = useColors();
  const tile = (value: string, label: string) => (
    <View style={[styles.tile, { backgroundColor: c.panel, borderColor: c.border }]}>
      <T style={{ fontSize: 20, fontWeight: "800", fontVariant: ["tabular-nums"] }}>{value}</T>
      <T small muted style={{ fontSize: 11 }}>{label}</T>
    </View>
  );
  return (
    <View style={{ gap: 12 }}>
      <View style={{ alignItems: "center", paddingTop: 4 }}>
        <T style={{ fontSize: 34 }}>💪</T>
        <T bold style={{ fontSize: 26, fontWeight: "800" }}>¡Sesión hecha!</T>
      </View>
      <View style={{ flexDirection: "row", gap: 8 }}>
        {tile(formatDuration(Math.round(props.durationS)), "Duración")}
        {tile(props.volume ? kgLabel(props.volume).replace(" kg", "") : "—", "kg de volumen")}
        {tile(`${props.counts.done}/${props.counts.total}`, "Series")}
      </View>
      {props.records.length > 0 && (
        <Card>
          <T bold>🏆 Récords de hoy</T>
          {props.records.map((r) => (
            <View key={r.key} style={{ flexDirection: "row", justifyContent: "space-between", gap: 8 }}>
              <T style={{ flex: 1 }} numberOfLines={1}>{r.name}</T>
              <T muted>{r.text}</T>
            </View>
          ))}
        </Card>
      )}
      <Card>
        <T muted small>RPE (esfuerzo percibido)</T>
        <Scale value={props.rpe} max={10} onChange={props.onRpe} />
        <T muted small>Sensaciones</T>
        <Scale value={props.feel} max={5} onChange={props.onFeel} labels={FEEL} />
        <TextField value={props.notes} onChange={props.onNotes} placeholder="Notas (opcional)" multiline />
      </Card>
      <ErrorText error={props.error} />
      <Button kind="brand" title="Guardar entreno" onPress={props.onSave} loading={props.saving} />
      <Button title="Volver a las series" kind="plain" onPress={props.onBack} />
    </View>
  );
}

const styles = StyleSheet.create({
  top: { paddingHorizontal: 16, paddingVertical: 10, gap: 6, borderBottomWidth: StyleSheet.hairlineWidth },
  clock: { fontSize: 28, fontWeight: "700", fontVariant: ["tabular-nums"] },
  bar: { height: 6, borderRadius: 3, overflow: "hidden" },
  superset: { borderLeftWidth: 3, paddingLeft: 8, gap: 8 },
  addEx: { borderWidth: 2, borderStyle: "dashed", borderRadius: 14, padding: 14, alignItems: "center" },
  toast: { position: "absolute", left: 14, right: 14, backgroundColor: "#0f1b2d", borderRadius: 14, padding: 14, flexDirection: "row", alignItems: "center", gap: 10 },
  seg: { flexDirection: "row", borderRadius: 8, padding: 2 },
  segOpt: { paddingHorizontal: 12, paddingVertical: 4, borderRadius: 6 },
  tile: { flex: 1, borderRadius: 12, borderWidth: StyleSheet.hairlineWidth, padding: 8, alignItems: "center" },
});
