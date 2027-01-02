import type { LivePos, LiveSession, LiveSet } from "@trainiq/core";
import { calendarGoTo } from "../../lib/calendarNav";
import {
  addLiveExercises,
  addLiveSet,
  formatDuration,
  hrSummary,
  hrZones,
  isGrouped,
  isLivePr,
  liveCounts,
  liveFromPlan,
  carriedLoadKg,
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
import { ActionSheetIOS, Alert, Animated, Keyboard, Modal, Platform, Pressable, ScrollView, StyleSheet, Vibration, View, useWindowDimensions, type ScrollViewInstance } from "react-native";
import { TextField } from "../../components/fields";
import { DeviceCard, HeartButton, HrInline, HrPanel } from "../../components/HeartRate";
import { useExercises } from "../../components/ExerciseThumb";
import { kgLabel, openExercise } from "../../components/Strength";
import { AddExerciseSheet } from "../../components/train/AddExerciseSheet";
import { ExerciseCard } from "../../components/train/ExerciseCard";
import { FocusView } from "../../components/train/FocusView";
import { RestBar } from "../../components/train/RestBar";
import { ReorderSheet } from "../../components/train/ReorderSheet";
import { fallbackOf, prevInfo, shortSet, useSupersetStyles, type PrevInfo } from "../../components/train/shared";
import { Button, ErrorText, Loading, Scale, Screen, T } from "../../components/ui";
import { api } from "../../lib/api";
import { holdHeartRate, useHeartRate, workoutHr } from "../../lib/heartRate";
import { clearInProgress, getInProgress, saveInProgress } from "../../lib/liveWorkout";
import { isNetworkError, queueCompletion } from "../../lib/offline";
import { useColors } from "../../lib/theme";

const FEEL = ["😫", "🙁", "😐", "🙂", "😄"];
const FEEL_LABELS = ["Muy débil", "Débil", "Normal", "Fuerte", "Muy fuerte"];

/** Al calendario, en el día del entreno, cerrándolo (y la ficha si se abrió desde ella). */
function toCalendar(date?: string) {
  if (router.canDismiss()) router.dismissAll();
  if (date) calendarGoTo(date);
  router.navigate("/calendario");
}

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
 * la marcha (series y ejercicios, superseries y orden). El entreno en curso se guarda en el
 * móvil (`lib/liveWorkout.ts`): con «‹ Calendario» se sale sin pararlo. Al finalizar se pide
 * cómo ha ido (sensaciones y RPE) y se guarda lo hecho. Con un pulsómetro emparejado
 * (`lib/heartRate.ts`) enseña el pulso y su zona, y se guarda con la sesión. Al bajar por
 * los ejercicios, la cabecera (tiempo, series y pulso) se queda en una línea.
 */
export default function Train() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const c = useColors();
  const { width, fontScale } = useWindowDimensions();
  const qc = useQueryClient();
  const w = useQuery({ queryKey: ["workout", id], queryFn: () => api.workouts.get(id) });
  const me = useQuery({ queryKey: ["me"], queryFn: api.me.get });
  const hr = useHeartRate();
  const { auto } = hr;
  useEffect(() => (auto ? holdHeartRate("entreno") : undefined), [auto]);
  const zones = useMemo(() => (me.data ? hrZones(w.data?.sport ?? "strength", me.data) : null), [me.data, w.data?.sport]);

  // Lo guardado si el entreno ya estaba en curso.
  const [saved] = useState(() => (id ? getInProgress(id) : null));
  const [live, setLive] = useState<LiveSession | null>(saved?.live ?? null);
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

  const [view, setView] = useState<"list" | "card">(saved?.view ?? "list");
  const [startedAt, setStartedAt] = useState<string | null>(saved?.startedAt ?? null);
  const [pausedMs, setPausedMs] = useState(saved?.pausedMs ?? 0);
  const [pausedAt, setPausedAt] = useState<number | null>(saved?.pausedAt ?? null);
  const [rest, setRest] = useState<{ until: number; total: number } | null>(saved?.rest ?? null);
  const [skipped, setSkipped] = useState<Set<string>>(new Set(saved?.skipped ?? []));
  const [undo, setUndo] = useState<{ prev: LiveSession; text: string } | null>(null);
  const [sheet, setSheet] = useState<null | "add" | "reorder" | "complete">(null);
  // Ventana final (sensaciones, RPE y guardar).
  const [finished, setFinished] = useState(false);
  const [discarded, setDiscarded] = useState(false);
  const [rpe, setRpe] = useState<number | null>(null);
  const [feel, setFeel] = useState<number | null>(null);
  const [notes, setNotes] = useState("");
  const now = useNow(!!startedAt && !finished);
  const scrollRef = useRef<ScrollViewInstance>(null);
  // Cabecera: entera arriba del todo y en una línea al bajar.
  const scrollY = useRef(new Animated.Value(0)).current;
  const [topH, setTopH] = useState(110);
  const [thin, setThin] = useState(false);
  const pausedForFinal = useRef(false);
  // Guarda el entreno en curso en el móvil en cada cambio.
  const title = w.data?.title ?? saved?.title ?? "";
  useEffect(() => {
    if (!id || !startedAt || !live || discarded) return;
    saveInProgress({ id, title, startedAt, pausedMs, pausedAt, live, rest, skipped: [...skipped], view });
  }, [id, title, startedAt, pausedMs, pausedAt, live, rest, skipped, view, discarded]);
  const ssStyles = useSupersetStyles(live?.blocks ?? []);
  // Al cambiar de vista, arriba del todo.
  useEffect(() => {
    scrollRef.current?.scrollTo({ y: 0, animated: false });
  }, [view]);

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
    // Se intenta siempre (aunque la app crea que no hay red): si falla la red, queda pendiente.
    networkMode: "always",
    mutationFn: async () => {
      const result = liveToResult(live!, { startedAt: startedAt!, finishedAt: new Date().toISOString(), durationS: Math.max(1, Math.round(elapsedS())) });
      const pulse = workoutHr(id);
      const input = { result, rpe, feel, athleteNotes: notes || null, ...(pulse.length ? { hr: [...pulse] } : {}) };
      try {
        await api.workouts.complete(id, input);
        return { queued: false };
      } catch (e) {
        if (!isNetworkError(e)) throw e;
        queueCompletion({ id, title: w.data?.title ?? "Entreno", at: new Date().toISOString(), input });
        return { queued: true };
      }
    },
    onSuccess: ({ queued }) => {
      if (queued) {
        setDiscarded(true);
        clearInProgress(id);
        setFinished(false);
        Alert.alert("Guardado en el iPhone", "No hay conexión: el entreno queda pendiente de enviar y se manda solo al recuperarla.");
        toCalendar(w.data?.date);
        return;
      }
      setDiscarded(true);
      clearInProgress(id);
      for (const k of ["calendar", "dashboard", "workout", "activity", "activities", "exercise-history"]) void qc.invalidateQueries({ queryKey: [k] });
      setFinished(false);
      // Al análisis del entreno, ya hecho.
      if (router.canDismiss()) router.dismissAll();
      router.push({ pathname: "/workout/[id]", params: { id } });
    },
  });

  if (w.isPending || (w.data?.strength && !live)) return <Loading />;
  if (!w.data) return <Screen><ErrorText error={w.error} /></Screen>;
  if (!live || !w.data.strength?.blocks.length) return <Screen><T muted>Este entreno no tiene ejercicios de fuerza o movilidad.</T></Screen>;

  const counts = liveCounts(live);
  const discard = () =>
    Alert.alert("¿Descartar el entreno?", "Se borrará todo lo que has apuntado y el entreno seguirá como planificado.", [
      { text: "Seguir entrenando", style: "cancel" },
      {
        text: "Descartar",
        style: "destructive",
        onPress: () => {
          setDiscarded(true);
          clearInProgress(id);
          toCalendar(w.data?.date);
        },
      },
    ]);
  // Con letra grande en un iPhone estrecho no caben los tres botones: el de volver se queda en la flecha.
  const compact = width / fontScale < 340;
  const header = (
    <Stack.Screen
      options={{
        title: w.data.title,
        headerLeft: () => (
          <Pressable onPress={() => toCalendar(w.data?.date)} hitSlop={8} style={{ flexDirection: "row", alignItems: "center" }} accessibilityLabel="Volver al calendario">
            <T maxFontSizeMultiplier={HEADER_SCALE} style={{ color: c.accent, fontSize: 26, lineHeight: 26, marginTop: -3 }}>‹</T>
            {!(compact && startedAt) && <T maxFontSizeMultiplier={HEADER_SCALE} style={{ color: c.accent }}> Calendario</T>}
          </Pressable>
        ),
        ...(startedAt
          ? {
              headerTitle: () => <ViewSwitch value={view} onChange={setView} />,
              headerRight: () => (
                <Pressable onPress={discard} hitSlop={8}>
                  <T maxFontSizeMultiplier={HEADER_SCALE} style={{ color: c.danger, fontWeight: "600" }}>Descartar</T>
                </Pressable>
              ),
            }
          : { headerTitle: undefined, headerRight: () => <HeartButton hr={hr} /> }),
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
          ejercicios sobre la marcha, o volver al calendario sin pararlo. Al finalizar se guarda y el entreno queda hecho.
        </T>
        <DeviceCard hr={hr} />
        <Button kind="brand" title="▶ Empezar" onPress={() => setStartedAt(new Date().toISOString())} />
        {hr.status === "find" && !hr.error && <T small muted style={{ textAlign: "center" }}>Puedes empezar ya: se conecta en cuanto lo encuentre.</T>}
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
    // Con el teclado abierto, su botón «Listo» taparía el descanso.
    Keyboard.dismiss();
    if (set.done) return setLive(updateLiveSet(live, p, { done: false, atS: null }));
    const next = updateLiveSet(live, p, { ...fallbackOf(set, prevOf(p), carriedLoadKg(exAt(p), p.s)), done: true, atS: Math.round(elapsed) });
    setLive(next);
    const step = liveOrder(next).find((x) => x.b === p.b && x.e === p.e && x.s === p.s);
    if (!nextPending(next)) {
      // Todo hecho: cartel de «Entrenamiento completado».
      setRest(null);
      setSheet("complete");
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
    const fb = fallbackOf(set, prevOf(pending), carriedLoadKg(ex, pending.s));
    return `${ex.name} · ${shortSet(fb)}`;
  })();

  // Récords de la sesión: la mejor serie con récord de cada ejercicio.
  const records = live.blocks.flatMap((b) =>
    b.exercises.flatMap((e) => {
      const pr = e.sets.filter((s) => s.done && isLivePr(s, prevById.get(e.exerciseId)?.records)).sort((a, z) => (z.loadKg ?? 0) - (a.loadKg ?? 0))[0];
      return pr ? [{ key: e.key, name: e.name, text: `${e.perDumbbell ? "2 × " : ""}${String(pr.loadKg).replace(".", ",")} kg × ${pr.reps ?? "—"}` }] : [];
    }),
  );

  const complete = counts.total > 0 && counts.done === counts.total;
  // Ventana final: se para el reloj mientras se rellena (y sigue si se vuelve al entreno).
  const openFinal = () => {
    setSheet(null);
    setRest(null);
    if (pausedAt == null) {
      pausedForFinal.current = true;
      setPausedAt(Date.now());
    }
    setFinished(true);
  };
  const closeFinal = () => {
    setFinished(false);
    if (pausedForFinal.current && pausedAt != null) togglePause();
    pausedForFinal.current = false;
  };
  const finish = () => {
    if (complete) return setSheet("complete");
    if (!counts.done) return Alert.alert("Aún no has marcado ninguna serie", "Marca con ✓ las series que hagas, o descarta el entreno arriba.");
    const left = counts.total - counts.done;
    const exLeft = live.blocks.flatMap((b) => b.exercises).filter((e) => e.sets.some((x) => !x.done)).length;
    Alert.alert(
      "El entreno no está completo",
      `Faltan ${left} ${left === 1 ? "serie" : "series"} de ${exLeft} ${exLeft === 1 ? "ejercicio" : "ejercicios"}. ¿Quieres finalizarlo igualmente? Se guardará solo lo que has marcado.`,
      [
        { text: "Cancelar", style: "cancel" },
        { text: "Finalizar", onPress: openFinal },
      ],
    );
  };
  const finishButton = (
    <Pressable
      onPress={finish}
      accessibilityRole="button"
      style={({ pressed }) => [
        styles.finish,
        complete ? { backgroundColor: c.progress } : { backgroundColor: c.accentSoft, borderColor: c.accent, borderWidth: 1.5 },
        pressed && { opacity: 0.6 },
      ]}
    >
      <T style={{ color: complete ? "#0b1424" : c.accent, fontWeight: "800", fontSize: 16 }}>{complete ? "✓ Entrenamiento completado" : "Finalizar entrenamiento"}</T>
      {!complete && (
        <T small style={{ color: c.accent, opacity: 0.8 }}>
          Faltan {counts.total - counts.done} {counts.total - counts.done === 1 ? "serie" : "series"}
        </T>
      )}
    </Pressable>
  );

  const collapse = Math.max(1, topH - THIN_H);
  const doneFlex = counts.total ? (counts.done / counts.total) * 100 : 0;
  // En el descanso: cuánto ha bajado el pulso desde el pico de la última serie.
  const restPulse = (() => {
    if (!resting || hr.bpm == null) return undefined;
    const last = Math.max(0, ...live.blocks.flatMap((b) => b.exercises.flatMap((e) => e.sets.flatMap((s) => (s.done && s.atS != null ? [s.atS] : [])))));
    return { now: hr.bpm, peak: Math.max(hr.bpm, hrSummary(workoutHr(id).slice(Math.max(0, Math.floor(last) - 20)))?.max ?? 0) };
  })();
  const bottomPad = resting ? (restPulse ? 200 : 170) : 60;
  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      {header}
      <Animated.ScrollView
        ref={scrollRef}
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ paddingTop: topH, paddingBottom: bottomPad }}
        scrollIndicatorInsets={{ top: THIN_H }}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        automaticallyAdjustKeyboardInsets
        scrollEventThrottle={16}
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], {
          useNativeDriver: true,
          listener: (e: { nativeEvent: { contentOffset: { y: number } } }) => setThin(e.nativeEvent.contentOffset.y > collapse / 2),
        })}
        // Al soltar no se queda a medias: o entera o en una línea (más abajo, libre).
        snapToOffsets={[0, collapse]}
        snapToEnd={false}
      >
        <View style={{ padding: 12, gap: 10 }}>
          {view === "card" && focus ? (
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
          {view === "card" && (
            <Pressable onPress={() => setSheet("add")} style={{ alignItems: "center", paddingVertical: 6 }}>
              <T style={{ color: c.accent, fontWeight: "600" }}>+ Añadir ejercicio</T>
            </Pressable>
          )}
          {finishButton}
        </View>
      </Animated.ScrollView>

      <View style={styles.header} pointerEvents="box-none">
        <Animated.View
          onLayout={(e) => setTopH(Math.round(e.nativeEvent.layout.height))}
          pointerEvents={thin ? "none" : "auto"}
          accessibilityElementsHidden={thin}
          style={[
            styles.top,
            { backgroundColor: c.panel, borderBottomColor: c.border },
            { transform: [{ translateY: scrollY.interpolate({ inputRange: [0, collapse], outputRange: [0, -collapse], extrapolate: "clamp" }) }] },
          ]}
        >
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
            <T style={styles.clock}>{formatDuration(Math.round(elapsed))}</T>
            <T small muted numberOfLines={1} style={{ flex: 1 }}>{w.data.title}</T>
            {(!hr.device || hr.status === "idle") && <HeartButton hr={hr} />}
            <Pressable onPress={togglePause} hitSlop={8}>
              <T style={{ color: c.accent, fontWeight: "600" }}>{paused ? "▶ Seguir" : "Pausa"}</T>
            </Pressable>
          </View>
          <View style={[styles.bar, { backgroundColor: c.border }]}>
            <View style={{ width: `${doneFlex}%`, height: 6, borderRadius: 3, backgroundColor: c.progress }} />
          </View>
          <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
            <T small muted><T small bold>{counts.done}</T> de {counts.total} series</T>
            {volume > 0 && <T small muted>Volumen <T small bold>{kgLabel(volume)}</T></T>}
          </View>
          <HrPanel hr={hr} zones={zones} />
        </Animated.View>
        <Animated.View
          pointerEvents={thin ? "auto" : "none"}
          accessibilityElementsHidden={!thin}
          style={[
            styles.thin,
            { backgroundColor: c.panel, borderBottomColor: c.border },
            { opacity: scrollY.interpolate({ inputRange: [collapse * 0.5, collapse], outputRange: [0, 1], extrapolate: "clamp" }) },
          ]}
        >
          <View style={styles.thinRow}>
            <T style={styles.thinClock}>{formatDuration(Math.round(elapsed))}</T>
            <HrInline hr={hr} zones={zones} />
            <View style={{ flex: 1 }} />
            <T small muted><T small bold>{counts.done}</T>/{counts.total}</T>
            <Pressable onPress={togglePause} hitSlop={10}>
              <T style={{ color: c.accent, fontWeight: "600" }}>{paused ? "▶ Seguir" : "Pausa"}</T>
            </Pressable>
          </View>
          <View style={{ height: 3, backgroundColor: c.border }}>
            <View style={{ width: `${doneFlex}%`, height: 3, backgroundColor: c.progress }} />
          </View>
        </Animated.View>
      </View>

      {resting && !finished && sheet !== "complete" && (
        <RestBar
          left={Math.ceil((rest!.until - now) / 1000)}
          total={rest!.total}
          next={nextText}
          pulse={restPulse}
          onAdd={(s) => setRest((r) => (r ? { until: Math.max(Date.now() + 1000, r.until + s * 1000), total: Math.max(r.total + s, 1) } : r))}
          onSkip={() => setRest(null)}
        />
      )}
      {undo && (
        <View style={[styles.toast, { bottom: resting ? (restPulse ? 175 : 140) : 24 }]}>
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
      <CompleteSheet
        visible={sheet === "complete"}
        durationS={elapsed}
        sets={counts.done}
        volume={volume}
        onConfirm={openFinal}
        onCancel={() => setSheet(null)}
      />
      <FinishModal
        visible={finished}
        durationS={elapsed}
        sets={counts.done}
        volume={volume}
        records={records.length}
        avgHr={finished ? (hrSummary(workoutHr(id))?.avg ?? null) : null}
        rpe={rpe}
        feel={feel}
        notes={notes}
        onRpe={setRpe}
        onFeel={setFeel}
        onNotes={setNotes}
        error={save.error}
        saving={save.isPending}
        onSave={() => save.mutate()}
        onBack={closeFinal}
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

/** Tope de la letra en la cabecera: con los tamaños de accesibilidad no cabría. */
const HEADER_SCALE = 1.35;

function ViewSwitch({ value, onChange }: { value: "list" | "card"; onChange: (v: "list" | "card") => void }) {
  const c = useColors();
  const opt = (k: "list" | "card", label: string) => (
    <Pressable onPress={() => onChange(k)} style={[styles.segOpt, value === k && { backgroundColor: c.panel }]}>
      <T small maxFontSizeMultiplier={HEADER_SCALE} style={{ color: value === k ? c.text : c.muted, fontWeight: value === k ? "700" : "500" }}>{label}</T>
    </Pressable>
  );
  return (
    <View style={[styles.seg, { backgroundColor: c.panel2 }]}>
      {opt("list", "Lista")}
      {opt("card", "Tarjeta")}
    </View>
  );
}

const statsLine = (durationS: number, sets: number, volume: number) =>
  [formatDuration(Math.round(durationS)), `${sets} ${sets === 1 ? "serie" : "series"}`, volume ? kgLabel(volume) : null].filter(Boolean).join(" · ");

function Tick({ size }: { size: number }) {
  const c = useColors();
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: c.progress, alignItems: "center", justifyContent: "center" }}>
      <T style={{ color: "#0b1424", fontSize: size * 0.55, lineHeight: size * 0.7, fontWeight: "900" }}>✓</T>
    </View>
  );
}

/** Cartel flotante al marcar la última serie. */
function CompleteSheet(props: { visible: boolean; durationS: number; sets: number; volume: number; onConfirm: () => void; onCancel: () => void }) {
  const c = useColors();
  const stat = (label: string, value: string) => (
    <View style={[styles.stat, { backgroundColor: c.panel2 }]}>
      <T small muted style={{ fontSize: 11, letterSpacing: 0.4 }}>{label.toUpperCase()}</T>
      <T style={{ fontSize: 17, fontWeight: "800", fontVariant: ["tabular-nums"] }}>{value}</T>
    </View>
  );
  return (
    <Modal visible={props.visible} transparent animationType="slide" onRequestClose={props.onCancel}>
      <Pressable style={styles.backdrop} onPress={props.onCancel} />
      <View style={[styles.sheet, { backgroundColor: c.panel, borderColor: c.border }]}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          <Tick size={28} />
          <T bold style={{ fontSize: 19 }}>Entrenamiento completado</T>
        </View>
        <View style={{ flexDirection: "row", gap: 8 }}>
          {stat("Duración", formatDuration(Math.round(props.durationS)))}
          {stat("Series", String(props.sets))}
          {stat("Volumen", props.volume ? kgLabel(props.volume) : "—")}
        </View>
        <T small muted>Se guardarán todas las series registradas.</T>
        <Button kind="brand" title="Entrenamiento completado" onPress={props.onConfirm} />
        <Button kind="plain" title="Cancelar" onPress={props.onCancel} />
      </View>
    </Modal>
  );
}

/** Ventana final: ✓, cómo te has sentido, RPE de la sesión y «Hecho» para guardar. */
function FinishModal(props: {
  visible: boolean;
  durationS: number;
  sets: number;
  volume: number;
  records: number;
  avgHr: number | null;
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
  return (
    <Modal visible={props.visible} transparent animationType="fade" onRequestClose={props.onBack}>
      <View style={styles.backdrop} />
      <ScrollView contentContainerStyle={styles.modalWrap} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
        <View style={[styles.modal, { backgroundColor: c.panel, borderColor: c.border }]}>
          <View style={{ alignItems: "center", gap: 6 }}>
            <View style={{ padding: 8, borderRadius: 60, backgroundColor: "rgba(24,232,143,0.15)" }}>
              <Tick size={68} />
            </View>
            <T bold style={{ fontSize: 22, fontWeight: "800", textAlign: "center" }}>¡Entrenamiento completado!</T>
            <T small muted style={{ textAlign: "center" }}>
              {statsLine(props.durationS, props.sets, props.volume)}
              {props.avgHr ? ` · ${props.avgHr} ppm de media` : ""}
              {props.records ? ` · ${props.records} ${props.records === 1 ? "récord" : "récords"} 🏆` : ""}
            </T>
          </View>
          <T bold>¿Cómo te has sentido?</T>
          <View style={{ flexDirection: "row", gap: 6 }}>
            {FEEL.map((emoji, i) => {
              const on = props.feel === i + 1;
              return (
                <Pressable
                  key={emoji}
                  onPress={() => props.onFeel(on ? null : i + 1)}
                  style={[styles.feel, { backgroundColor: on ? c.accentSoft : c.panel2, borderColor: on ? c.accent : "transparent" }]}
                >
                  <T style={{ fontSize: 22 }}>{emoji}</T>
                  <T small muted style={{ fontSize: 11 }} numberOfLines={1}>{FEEL_LABELS[i]}</T>
                </Pressable>
              );
            })}
          </View>
          <T bold>RPE de la sesión</T>
          <Scale value={props.rpe} max={10} onChange={props.onRpe} />
          <View style={{ flexDirection: "row", justifyContent: "space-between", marginTop: -4 }}>
            <T small muted>Muy fácil</T>
            <T small muted>Máximo</T>
          </View>
          <TextField value={props.notes} onChange={props.onNotes} placeholder="Notas (opcional)" multiline />
          <ErrorText error={props.error} />
          <Button kind="brand" title="Hecho" onPress={props.onSave} loading={props.saving} />
          <Button kind="plain" title="Volver al entreno" onPress={props.onBack} />
        </View>
      </ScrollView>
    </Modal>
  );
}

/** Alto de la cabecera al bajar por los ejercicios. */
const THIN_H = 44;

const styles = StyleSheet.create({
  header: { position: "absolute", top: 0, left: 0, right: 0, overflow: "hidden" },
  thin: { position: "absolute", top: 0, left: 0, right: 0, height: THIN_H, borderBottomWidth: StyleSheet.hairlineWidth },
  thinRow: { flex: 1, flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16 },
  thinClock: { fontSize: 19, fontWeight: "700", fontVariant: ["tabular-nums"] },
  top: { paddingHorizontal: 16, paddingVertical: 10, gap: 6, borderBottomWidth: StyleSheet.hairlineWidth },
  clock: { fontSize: 28, fontWeight: "700", fontVariant: ["tabular-nums"] },
  bar: { height: 6, borderRadius: 3, overflow: "hidden" },
  superset: { borderLeftWidth: 3, paddingLeft: 8, gap: 8 },
  addEx: { borderWidth: 2, borderStyle: "dashed", borderRadius: 14, padding: 14, alignItems: "center" },
  toast: { position: "absolute", left: 14, right: 14, backgroundColor: "#0f1b2d", borderRadius: 14, padding: 14, flexDirection: "row", alignItems: "center", gap: 10 },
  seg: { flexDirection: "row", borderRadius: 8, padding: 2 },
  segOpt: { paddingHorizontal: 12, paddingVertical: 4, borderRadius: 6 },
  finish: { borderRadius: 14, padding: 14, alignItems: "center", gap: 2, marginTop: 6 },
  backdrop: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, backgroundColor: "rgba(0,0,0,0.5)" },
  sheet: { position: "absolute", left: 10, right: 10, bottom: 28, borderRadius: 20, borderWidth: StyleSheet.hairlineWidth, padding: 16, gap: 12 },
  stat: { flex: 1, borderRadius: 10, padding: 8, gap: 2 },
  modalWrap: { flexGrow: 1, justifyContent: "center", padding: 14 },
  modal: { borderRadius: 22, borderWidth: StyleSheet.hairlineWidth, padding: 18, gap: 12 },
  feel: { flex: 1, borderRadius: 12, paddingVertical: 8, alignItems: "center", gap: 2, borderWidth: 1.5 },
});
