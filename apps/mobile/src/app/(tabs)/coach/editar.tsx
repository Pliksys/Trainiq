import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Alert, Pressable, TextInput } from "react-native";
import { Card, Loading, Screen, T } from "../../../components/ui";
import { api } from "../../../lib/api";
import { useColors } from "../../../lib/theme";

/** Editar (o crear, sin `path`) un archivo del cerebro de Trainiq. */
export default function Editar() {
  const c = useColors();
  const qc = useQueryClient();
  const { path: initial } = useLocalSearchParams<{ path?: string }>();
  const file = useQuery({ queryKey: ["cerebro-file", initial], queryFn: () => api.cerebro.file(initial!), enabled: !!initial });
  const [path, setPath] = useState(initial ?? "wiki/");
  const [content, setContent] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const text = content ?? file.data?.content ?? (initial ? "" : "# \n");
  const save = useMutation({
    mutationFn: () => api.cerebro.save(path.endsWith(".md") ? path : `${path}.md`, text, message.trim() || undefined),
    onSuccess: () => {
      for (const k of ["cerebro-overview", "cerebro-file", "cerebro"]) void qc.invalidateQueries({ queryKey: [k] });
      router.back();
    },
    onError: (e) => Alert.alert("Cerebro", e instanceof Error ? e.message : String(e)),
  });
  if (initial && file.isPending) return <Loading />;
  return (
    <Screen>
      <Stack.Screen
        options={{
          title: initial ? (initial.split("/").pop() ?? "Editar") : "Nuevo archivo",
          headerLeft: () => <Pressable onPress={() => router.back()} hitSlop={8}><T style={{ color: c.accent, fontSize: 17 }}>Cancelar</T></Pressable>,
          headerRight: () => (
            <Pressable onPress={() => save.mutate()} disabled={save.isPending} hitSlop={8}>
              <T bold style={{ color: c.accent, fontSize: 17 }}>{save.isPending ? "…" : "Guardar"}</T>
            </Pressable>
          ),
        }}
      />
      {!initial && (
        <Card>
          <T muted small>Ruta (p. ej. wiki/mi_archivo.md)</T>
          <TextInput value={path} onChangeText={setPath} autoCapitalize="none" autoCorrect={false} style={{ fontSize: 16, color: c.text }} />
        </Card>
      )}
      <Card>
        <TextInput
          multiline
          value={text}
          onChangeText={setContent}
          autoCorrect={false}
          style={{ minHeight: 380, fontSize: 14, color: c.text, fontFamily: "Menlo", textAlignVertical: "top" }}
        />
      </Card>
      <Card>
        <TextInput value={message} onChangeText={setMessage} placeholder="Qué cambias (queda en el historial)" placeholderTextColor={c.muted} style={{ fontSize: 15, color: c.text }} />
      </Card>
    </Screen>
  );
}
