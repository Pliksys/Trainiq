import { SPORT_LABELS, type Sport } from "@trainiq/core";
import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { ErrorText, Loading, SportDot, T } from "../../components/ui";
import { api } from "../../lib/api";
import { groupTemplates, templateSummary } from "../../lib/templates";
import { useColors } from "../../lib/theme";

/** Biblioteca de entrenos: plantillas por carpeta; tocar una abre su ficha (ver, poner en un día, editar). */
export default function Library() {
  const c = useColors();
  const [text, setText] = useState("");
  const [sport, setSport] = useState<Sport | null>(null);
  const list = useQuery({ queryKey: ["templates"], queryFn: api.templates.list });
  const sports = useMemo(() => [...new Set((list.data ?? []).map((t) => t.sport))], [list.data]);
  const groups = useMemo(() => groupTemplates(list.data ?? [], text, sport), [list.data, text, sport]);
  const chip = (on: boolean) => [styles.chip, { borderColor: on ? c.accent : c.border, backgroundColor: on ? `${c.accent}22` : "transparent" }];

  if (list.isPending) return <Loading />;
  return (
    <ScrollView style={{ flex: 1, backgroundColor: c.bg }} contentInsetAdjustmentBehavior="automatic" contentContainerStyle={{ paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
      <ErrorText error={list.error} />
      {list.data?.length === 0 && (
        <T muted style={{ padding: 20, textAlign: "center" }}>
          Aún no tienes plantillas. Abre un entreno y toca 📚 para guardarlo en la biblioteca.
        </T>
      )}
      {!!list.data?.length && (
        <>
          <TextInput
            value={text}
            onChangeText={setText}
            placeholder="Buscar"
            placeholderTextColor={c.muted}
            clearButtonMode="while-editing"
            style={[styles.search, { backgroundColor: c.panel, color: c.text }]}
          />
          {sports.length > 1 && (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, paddingHorizontal: 16, paddingBottom: 4 }}>
              <Pressable onPress={() => setSport(null)} style={chip(!sport)}><T small bold={!sport}>Todos</T></Pressable>
              {sports.map((s) => (
                <Pressable key={s} onPress={() => setSport(s)} style={chip(sport === s)}>
                  <SportDot sport={s} size={8} />
                  <T small bold={sport === s}>{SPORT_LABELS[s]}</T>
                </Pressable>
              ))}
            </ScrollView>
          )}
          {groups.map(([folder, items]) => (
            <View key={folder}>
              <T muted small style={styles.head}>{folder}</T>
              <View style={[styles.group, { backgroundColor: c.panel }]}>
                {items.map((t, i) => (
                  <Pressable
                    key={t.id}
                    onPress={() => router.push(`/library/${t.id}`)}
                    style={({ pressed }) => [styles.row, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border }, pressed && { backgroundColor: c.panel2 }]}
                  >
                    <SportDot sport={t.sport} size={11} />
                    <View style={{ flex: 1 }}>
                      <T>{t.title}</T>
                      <T muted small>{templateSummary(t) || SPORT_LABELS[t.sport]}</T>
                    </View>
                    <T muted>›</T>
                  </Pressable>
                ))}
              </View>
            </View>
          ))}
          {!groups.length && <T muted style={{ padding: 20, textAlign: "center" }}>Nada con ese filtro.</T>}
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  search: { marginHorizontal: 16, marginTop: 8, marginBottom: 8, paddingHorizontal: 12, paddingVertical: 9, borderRadius: 10, fontSize: 16 },
  chip: { flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, borderWidth: 1 },
  head: { fontWeight: "700", textTransform: "uppercase", paddingTop: 16, paddingBottom: 6, paddingHorizontal: 32 },
  group: { marginHorizontal: 16, borderRadius: 12, overflow: "hidden" },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 11 },
});
