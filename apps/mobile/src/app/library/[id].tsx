import { SPORT_LABELS, workoutContentLines } from "@trainiq/core";
import { SceneScreen } from "../../components/home/Terrain";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { Alert, View } from "react-native";
import { FolderPicker } from "../../components/FolderPicker";
import { TextField } from "../../components/fields";
import { Button, Card, ErrorText, Loading, Row, SportDot, T } from "../../components/ui";
import { api } from "../../lib/api";
import { templateSummary } from "../../lib/templates";

/** Ficha de una plantilla: pasos, ponerla en un día, nombre y carpeta, y borrarla. */
export default function TemplateScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ["templates"], queryFn: api.templates.list });
  const t = list.data?.find((x) => x.id === id);
  const [title, setTitle] = useState("");
  const [folder, setFolder] = useState("");
  useEffect(() => {
    if (t) {
      setTitle(t.title);
      setFolder(t.folder ?? "");
    }
  }, [t?.id, t?.title, t?.folder]);
  const save = useMutation({
    mutationFn: () => api.templates.update(id, { title: title.trim(), folder: folder.trim() || null }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["templates"] }),
  });
  const remove = useMutation({
    mutationFn: () => api.templates.remove(id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["templates"] });
      router.back();
    },
  });
  if (list.isPending) return <Loading />;
  if (!t) return <SceneScreen><ErrorText error={list.error ?? new Error("Plantilla no encontrada")} /></SceneScreen>;
  const lines = workoutContentLines(t);
  const dirty = title.trim() !== t.title || (folder.trim() || null) !== t.folder;
  return (
    <SceneScreen>
      <Stack.Screen options={{ title: SPORT_LABELS[t.sport] }} />
      <Row>
        <SportDot sport={t.sport} size={12} />
        <T bold style={{ fontSize: 20, flex: 1 }}>{t.title}</T>
      </Row>
      <T muted>{templateSummary(t) || SPORT_LABELS[t.sport]}{t.uses ? ` · usada ${t.uses} ${t.uses === 1 ? "vez" : "veces"}` : ""}</T>
      <Button kind="brand" title="Añadir al calendario" onPress={() => router.push({ pathname: "/workout/date", params: { id, mode: "template", date: new Date().toISOString().slice(0, 10), title: t.title } })} />
      {lines.length > 0 && (
        <Card title={t.structure?.items.length ? "Pasos" : "Ejercicios"}>
          {lines.map((l, i) => (
            <View key={i} style={{ flexDirection: "row", gap: 8 }}>
              <T muted small style={{ width: 18 }}>{i + 1}.</T>
              <T small style={{ flex: 1 }}>{l}</T>
            </View>
          ))}
        </Card>
      )}
      <Button title={t.strength?.blocks.length ? "Editar plantilla" : "Editar pasos"} kind="plain" onPress={() => router.push({ pathname: "/library/edit", params: { id } })} />
      {t.description ? <Card><T small>{t.description}</T></Card> : null}
      <Card title="Plantilla">
        <TextField label="Nombre" value={title} onChange={setTitle} />
        <FolderPicker value={folder} onChange={setFolder} />
        <Button title={save.isSuccess && !dirty ? "Guardado" : "Guardar cambios"} kind="plain" onPress={() => save.mutate()} disabled={!dirty || !title.trim()} loading={save.isPending} />
      </Card>
      <ErrorText error={save.error ?? remove.error} />
      <Button
        title="Borrar plantilla"
        kind="danger"
        onPress={() =>
          Alert.alert("Borrar plantilla", `¿Borrar «${t.title}»? Los entrenos ya puestos no cambian.`, [
            { text: "Cancelar", style: "cancel" },
            { text: "Borrar", style: "destructive", onPress: () => remove.mutate() },
          ])
        }
      />
    </SceneScreen>
  );
}
