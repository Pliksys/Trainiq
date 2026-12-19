import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { CalendarResponse, WorkoutTemplate } from "@trainiq/client";
import { SPORTS, SPORT_LABELS, type Sport } from "@trainiq/core";
import { router, useLocalSearchParams } from "expo-router";
import { useMemo, useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { Segmented } from "../components/Segmented";
import { ErrorText, Loading, SportDot, T } from "../components/ui";
import { api } from "../lib/api";
import { fmt } from "../lib/format";
import { useColors } from "../lib/theme";

/** «Añadir» como TrainingPeaks: entrenamientos (recientes y de la A a la Z) u otros (evento). */
export default function Add() {
  const c = useColors();
  const qc = useQueryClient();
  const { date } = useLocalSearchParams<{ date: string }>();
  const [tab, setTab] = useState<"workouts" | "library" | "other">("workouts");

  // Deportes de los entrenos más recientes que ya hay en caché del calendario.
  const recent = useMemo(() => {
    const ws = qc
      .getQueriesData<CalendarResponse>({ queryKey: ["calendar"] })
      .flatMap(([, d]) => d?.days ?? [])
      .flatMap((d) => d.workouts)
      .sort((a, b) => b.date.localeCompare(a.date));
    return [...new Set(ws.map((w) => w.sport))].slice(0, 5);
  }, [qc]);
  const az = [...SPORTS].sort((a, b) => SPORT_LABELS[a].localeCompare(SPORT_LABELS[b], "es"));

  const workout = (sport: Sport) => router.replace({ pathname: "/workout/edit", params: { date, sport } });
  const row = (key: string, label: string, left: React.ReactNode, onPress: () => void) => (
    <Pressable key={key} onPress={onPress} style={({ pressed }) => [styles.row, { borderBottomColor: c.border }, pressed && { backgroundColor: c.bg }]}>
      <View style={{ width: 28, alignItems: "center" }}>{left}</View>
      <T style={{ fontSize: 17 }}>{label}</T>
    </Pressable>
  );
  const head = (t: string) => (
    <T key={t} muted small style={{ fontWeight: "700", textTransform: "uppercase", paddingTop: 16, paddingBottom: 4, paddingHorizontal: 16 }}>
      {t}
    </T>
  );

  return (
    // Todo dentro del scroll con el ajuste de iOS: si no, la cabecera translúcida tapa el selector.
    <ScrollView
      style={{ flex: 1, backgroundColor: c.panel }}
      contentInsetAdjustmentBehavior="automatic"
      stickyHeaderIndices={[0]}
      contentContainerStyle={{ paddingBottom: 40 }}
    >
      <View style={{ padding: 16, gap: 10, backgroundColor: c.panel }}>
        <Segmented value={tab} onChange={setTab} options={[["workouts", "Entrenos"], ["library", "Biblioteca"], ["other", "Otros"]]} />
        <T style={{ textAlign: "center" }}>{fmt.dayLong(date)}</T>
      </View>
      <View>
        {tab === "library" ? (
          <Library date={date} />
        ) : tab === "workouts" ? (
          <>
            {recent.length > 0 && head("Más recientes")}
            {recent.map((s) => row(`r-${s}`, SPORT_LABELS[s], <SportDot sport={s} size={12} />, () => workout(s)))}
            {head("Todo A-Z")}
            {az.map((s) => row(s, SPORT_LABELS[s], <SportDot sport={s} size={12} />, () => workout(s)))}
          </>
        ) : (
          <>
            {row("event", "Evento", <T style={{ fontSize: 20 }}>🏆</T>, () => router.replace({ pathname: "/event/edit", params: { date } }))}
            {row("note", "Nota", <T style={{ fontSize: 20 }}>📝</T>, () => router.replace({ pathname: "/note/edit", params: { date } }))}
          </>
        )}
      </View>
    </ScrollView>
  );
}

const summary = (t: WorkoutTemplate) =>
  [
    t.estimate.durationS ? fmt.dur(t.estimate.durationS) : null,
    t.estimate.distanceM ? `${(t.estimate.distanceM / 1000).toFixed(1).replace(".", ",")} km` : null,
    t.estimate.tss ? `${Math.round(t.estimate.tss)} TSS` : null,
    t.strength?.blocks.length ? `${t.strength.blocks.reduce((n, b) => n + b.exercises.length, 0)} ejercicios` : null,
  ]
    .filter(Boolean)
    .join(" · ");

/** Pestaña «Biblioteca»: plantillas por carpeta; al tocar una se pone en ese día. */
function Library({ date }: { date: string }) {
  const c = useColors();
  const qc = useQueryClient();
  const [text, setText] = useState("");
  const list = useQuery({ queryKey: ["templates"], queryFn: api.templates.list });
  const schedule = useMutation({
    mutationFn: (id: string) => api.templates.schedule(id, date),
    onSuccess: (w) => {
      for (const k of ["calendar", "dashboard", "templates", "week", "today"]) void qc.invalidateQueries({ queryKey: [k] });
      router.replace(`/workout/${w.id}`);
    },
  });
  const groups = useMemo(() => {
    const q = text.trim().toLocaleLowerCase("es");
    const m = new Map<string, WorkoutTemplate[]>();
    for (const t of list.data ?? []) {
      if (q && !`${t.title} ${t.folder ?? ""}`.toLocaleLowerCase("es").includes(q)) continue;
      const k = t.folder ?? "Sin carpeta";
      m.set(k, [...(m.get(k) ?? []), t]);
    }
    return [...m].sort(([a], [b]) => (a === "Sin carpeta" ? 1 : b === "Sin carpeta" ? -1 : a.localeCompare(b, "es")));
  }, [list.data, text]);
  if (list.isPending) return <Loading />;
  if (!list.data?.length) {
    return <T muted style={{ padding: 16, textAlign: "center" }}>Aún no tienes plantillas. Guárdalas desde la web: clic derecho en un entreno → «Guardar en la biblioteca».</T>;
  }
  return (
    <View>
      <TextInput
        value={text}
        onChangeText={setText}
        placeholder="Buscar"
        placeholderTextColor={c.muted}
        clearButtonMode="while-editing"
        style={{ marginHorizontal: 16, marginBottom: 4, paddingHorizontal: 12, paddingVertical: 9, borderRadius: 10, backgroundColor: c.panel2, color: c.text, fontSize: 16 }}
      />
      <ErrorText error={list.error ?? schedule.error} />
      {groups.map(([folder, items]) => (
        <View key={folder}>
          <T muted small style={{ fontWeight: "700", textTransform: "uppercase", paddingTop: 16, paddingBottom: 4, paddingHorizontal: 16 }}>{folder}</T>
          {items.map((t) => (
            <Pressable
              key={t.id}
              disabled={schedule.isPending}
              onPress={() =>
                Alert.alert(t.title, `¿Añadirla el ${fmt.dayLong(date)}?`, [
                  { text: "Cancelar", style: "cancel" },
                  { text: "Añadir", onPress: () => schedule.mutate(t.id) },
                ])
              }
              style={({ pressed }) => [styles.row, { borderBottomColor: c.border }, pressed && { backgroundColor: c.bg }]}
            >
              <View style={{ width: 28, alignItems: "center" }}><SportDot sport={t.sport} size={12} /></View>
              <View style={{ flex: 1, paddingVertical: 8 }}>
                <T style={{ fontSize: 17 }}>{t.title}</T>
                <T muted small>{summary(t) || SPORT_LABELS[t.sport]}</T>
              </View>
            </Pressable>
          ))}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 14, paddingHorizontal: 16, minHeight: 56, borderBottomWidth: StyleSheet.hairlineWidth },
});
