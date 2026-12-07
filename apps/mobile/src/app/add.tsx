import { useQueryClient } from "@tanstack/react-query";
import type { CalendarResponse } from "@trainiq/client";
import { SPORTS, SPORT_LABELS, type Sport } from "@trainiq/core";
import { router, useLocalSearchParams } from "expo-router";
import { useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Segmented } from "../components/Segmented";
import { SportDot, T } from "../components/ui";
import { fmt } from "../lib/format";
import { useColors } from "../lib/theme";

/** «Añadir» como TrainingPeaks: entrenamientos (recientes y de la A a la Z) u otros (evento). */
export default function Add() {
  const c = useColors();
  const qc = useQueryClient();
  const { date } = useLocalSearchParams<{ date: string }>();
  const [tab, setTab] = useState<"workouts" | "other">("workouts");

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
        <Segmented value={tab} onChange={setTab} options={[["workouts", "Entrenamientos"], ["other", "Otros"]]} />
        <T style={{ textAlign: "center" }}>{fmt.dayLong(date)}</T>
      </View>
      <View>
        {tab === "workouts" ? (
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

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 14, paddingHorizontal: 16, minHeight: 56, borderBottomWidth: StyleSheet.hairlineWidth },
});
