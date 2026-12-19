import { SPORT_LABELS, type Sport } from "@trainiq/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Stack, router } from "expo-router";
import { useMemo, useState } from "react";
import { ActionSheetIOS, Alert, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { ErrorText, Loading, SportDot, T } from "../../components/ui";
import { api } from "../../lib/api";
import { NO_FOLDER, groupTemplates, templateSummary } from "../../lib/templates";
import { useColors } from "../../lib/theme";

/**
 * Biblioteca de entrenos: plantillas por carpeta (también las vacías); tocar una abre su ficha. Crear
 * plantillas desde cero y carpetas, y cambiar de nombre o borrar una carpeta desde su «⋯».
 */
export default function Library() {
  const c = useColors();
  const [text, setText] = useState("");
  const [sport, setSport] = useState<Sport | null>(null);
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ["templates"], queryFn: api.templates.list });
  const folders = useQuery({ queryKey: ["templates", "folders"], queryFn: api.templates.folders });
  const sports = useMemo(() => [...new Set((list.data ?? []).map((t) => t.sport))], [list.data]);
  const groups = useMemo(() => groupTemplates(list.data ?? [], text, sport, (folders.data ?? []).map((f) => f.name)), [list.data, folders.data, text, sport]);
  const chip = (on: boolean) => [styles.chip, { borderColor: on ? c.accent : c.border, backgroundColor: on ? `${c.accent}22` : "transparent" }];
  const refresh = () => void qc.invalidateQueries({ queryKey: ["templates"] });

  const create = useMutation({ mutationFn: api.templates.createFolder, onSuccess: refresh, onError: (e) => Alert.alert("No se pudo crear", e.message) });
  const rename = useMutation({ mutationFn: (v: { from: string; to: string }) => api.templates.renameFolder(v.from, v.to), onSuccess: refresh, onError: (e) => Alert.alert("No se pudo cambiar", e.message) });
  const remove = useMutation({ mutationFn: (v: { name: string; templates: "move" | "delete" }) => api.templates.deleteFolder(v.name, v.templates), onSuccess: refresh, onError: (e) => Alert.alert("No se pudo borrar", e.message) });

  const newTemplate = (folder?: string) => router.push({ pathname: "/library/edit", params: folder ? { folder } : {} });
  const newFolder = () =>
    Alert.prompt("Nueva carpeta", "Nombre de la carpeta", [
      { text: "Cancelar", style: "cancel" },
      { text: "Crear", onPress: (name?: string) => name?.trim() && create.mutate(name.trim().slice(0, 80)) },
    ]);
  const addMenu = () =>
    ActionSheetIOS.showActionSheetWithOptions({ options: ["Nueva plantilla", "Nueva carpeta", "Cancelar"], cancelButtonIndex: 2 }, (i) => {
      if (i === 0) newTemplate();
      if (i === 1) newFolder();
    });
  const folderMenu = (name: string, count: number) =>
    ActionSheetIOS.showActionSheetWithOptions(
      {
        title: `Carpeta «${name}» · ${count} ${count === 1 ? "plantilla" : "plantillas"}`,
        options: ["Nueva plantilla aquí", "Cambiar nombre", "Borrar carpeta", "Cancelar"],
        destructiveButtonIndex: 2,
        cancelButtonIndex: 3,
      },
      (i) => {
        if (i === 0) newTemplate(name);
        if (i === 1)
          Alert.prompt(
            "Cambiar nombre",
            `Se cambia en ${count === 1 ? "su plantilla" : `sus ${count} plantillas`}.`,
            [
              { text: "Cancelar", style: "cancel" },
              { text: "Guardar", onPress: (to?: string) => to?.trim() && to.trim() !== name && rename.mutate({ from: name, to: to.trim().slice(0, 80) }) },
            ],
            "plain-text",
            name,
          );
        if (i === 2)
          Alert.alert(
            "Borrar carpeta",
            count ? `«${name}» tiene ${count} ${count === 1 ? "plantilla" : "plantillas"}. ¿Qué hago con ${count === 1 ? "ella" : "ellas"}?` : `¿Borrar «${name}»?`,
            count
              ? [
                  { text: "Cancelar", style: "cancel" },
                  { text: "Dejarlas sin carpeta", onPress: () => remove.mutate({ name, templates: "move" }) },
                  { text: "Borrarlas también", style: "destructive", onPress: () => remove.mutate({ name, templates: "delete" }) },
                ]
              : [
                  { text: "Cancelar", style: "cancel" },
                  { text: "Borrar", style: "destructive", onPress: () => remove.mutate({ name, templates: "move" }) },
                ],
          );
      },
    );

  if (list.isPending) return <Loading />;
  const empty = list.data?.length === 0;
  return (
    <ScrollView style={{ flex: 1, backgroundColor: c.bg }} contentInsetAdjustmentBehavior="automatic" contentContainerStyle={{ paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
      <Stack.Screen
        options={{
          headerRight: () => (
            <Pressable onPress={addMenu} hitSlop={8} accessibilityLabel="Nueva plantilla o carpeta">
              <T style={{ color: c.accent, fontSize: 26, lineHeight: 28 }}>＋</T>
            </Pressable>
          ),
        }}
      />
      <ErrorText error={list.error ?? folders.error} />
      <TextInput
        value={text}
        onChangeText={setText}
        placeholder="Buscar plantilla"
        placeholderTextColor={c.muted}
        clearButtonMode="while-editing"
        style={[styles.search, { backgroundColor: c.panel, color: c.text }]}
      />
      <View style={styles.actions}>
        <Pressable onPress={() => newTemplate()} style={({ pressed }) => [styles.action, { backgroundColor: c.panel }, pressed && { opacity: 0.6 }]}>
          <T bold style={{ color: c.accent }}>＋ Nueva plantilla</T>
        </Pressable>
        <Pressable onPress={newFolder} style={({ pressed }) => [styles.action, { backgroundColor: c.panel }, pressed && { opacity: 0.6 }]}>
          <T bold style={{ color: c.accent }}>＋ Nueva carpeta</T>
        </Pressable>
      </View>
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
          <View style={styles.headRow}>
            <T muted small style={styles.head}>{folder}</T>
            {folder !== NO_FOLDER && (
              <Pressable onPress={() => folderMenu(folder, folders.data?.find((f) => f.name === folder)?.count ?? items.length)} hitSlop={10} accessibilityLabel={`Opciones de la carpeta ${folder}`}>
                <T style={{ color: c.accent, fontSize: 20, lineHeight: 22 }}>⋯</T>
              </Pressable>
            )}
          </View>
          <View style={[styles.group, { backgroundColor: c.panel }]}>
            {!items.length && (
              <T muted small style={{ padding: 14, fontStyle: "italic" }}>Carpeta vacía. Crea una plantilla aquí o guarda un entreno con 📚.</T>
            )}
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
      {empty && (
        <T muted small style={{ padding: 20, textAlign: "center" }}>
          Aún no tienes plantillas: crea una desde cero o abre un entreno y toca 📚.
        </T>
      )}
      {!empty && !groups.length && <T muted style={{ padding: 20, textAlign: "center" }}>Nada con ese filtro.</T>}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  search: { marginHorizontal: 16, marginTop: 8, marginBottom: 8, paddingHorizontal: 12, paddingVertical: 9, borderRadius: 10, fontSize: 16 },
  chip: { flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, borderWidth: 1 },
  headRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingTop: 16, paddingBottom: 6, paddingLeft: 32, paddingRight: 28 },
  head: { fontWeight: "700", textTransform: "uppercase" },
  actions: { flexDirection: "row", gap: 8, paddingHorizontal: 16, paddingBottom: 8 },
  action: { flex: 1, alignItems: "center", paddingVertical: 10, borderRadius: 10 },
  group: { marginHorizontal: 16, borderRadius: 12, overflow: "hidden" },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 11 },
});
