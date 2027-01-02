import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SceneScreen } from "../../../components/home/Terrain";
import * as DocumentPicker from "expo-document-picker";
import { Stack, router } from "expo-router";
import { Alert, Pressable, View } from "react-native";
import { ActivityItem } from "../../../components/items";
import { SwipeRow } from "../../../components/SwipeRow";
import { ErrorText, Loading, T } from "../../../components/ui";
import { askDeleteActivity } from "../../../lib/activityActions";
import { api } from "../../../lib/api";
import { capitalize, fmt } from "../../../lib/format";
import { useColors } from "../../../lib/theme";

/** Sube uno o varios .fit elegidos en Archivos (iCloud, descargas, apps de relojes). */
async function pickAndUpload() {
  const res = await DocumentPicker.getDocumentAsync({ multiple: true, copyToCacheDirectory: true, type: "*/*" });
  if (res.canceled) return null;
  const form = new FormData();
  for (const f of res.assets) {
    // React Native sube ficheros con { uri, name, type }.
    form.append("file", { uri: f.uri, name: f.name, type: f.mimeType ?? "application/octet-stream" } as unknown as Blob);
  }
  return api.activities.upload(form);
}

export default function Actividades() {
  const c = useColors();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["activities"], queryFn: () => api.activities.list({ limit: 60 }) });
  const upload = useMutation({
    mutationFn: pickAndUpload,
    onSuccess: (r) => {
      if (!r) return;
      void qc.invalidateQueries();
      const ok = r.results.filter((x) => x.activityId && !x.duplicate).length;
      const dup = r.results.filter((x) => x.duplicate).length;
      const err = r.results.filter((x) => x.error);
      Alert.alert(
        "Subida",
        [ok && `${ok} importada${ok > 1 ? "s" : ""}`, dup && `${dup} ya estaba${dup > 1 ? "n" : ""}`, ...err.map((e) => `${e.file}: ${e.error}`)]
          .filter(Boolean)
          .join("\n") || "Nada que importar",
      );
    },
    onError: (e) => Alert.alert("No se pudo subir", e instanceof Error ? e.message : String(e)),
  });

  // Agrupar por mes.
  const groups = new Map<string, NonNullable<typeof q.data>>();
  for (const a of q.data ?? []) {
    const k = a.startTime.slice(0, 7);
    groups.set(k, [...(groups.get(k) ?? []), a]);
  }

  return (
    <>
      <Stack.Screen
        options={{
          headerRight: () => (
            <Pressable onPress={() => upload.mutate()} disabled={upload.isPending} hitSlop={8}>
              <T style={{ color: c.accent, fontWeight: "600" }}>{upload.isPending ? "Subiendo…" : "Subir .fit"}</T>
            </Pressable>
          ),
        }}
      />
      {q.isPending ? (
        <Loading />
      ) : (
        <SceneScreen onRefresh={q.refetch} refreshing={q.isRefetching}>
          <ErrorText error={q.error} />
          {q.data?.length === 0 && <T muted>Aún no hay actividades. Conecta Garmin en Ajustes o sube un .fit.</T>}
          {[...groups].map(([month, list]) => (
            <View key={month} style={{ gap: 8 }}>
              <T style={{ fontSize: 17, lineHeight: 24, fontWeight: "700", paddingHorizontal: 16 }}>{capitalize(fmt.month(`${month}-01`))}</T>
              {list.map((a) => (
                <SwipeRow
                  key={a.id}
                  left={[
                    { label: "Datos", color: "#64748b", onPress: () => router.push({ pathname: "/activity/edit", params: { id: a.id } }) },
                    {
                      label: "Eliminar",
                      color: "#dc2626",
                      onPress: () =>
                        askDeleteActivity(a, () => {
                          for (const k of ["calendar", "dashboard", "activities", "activity"]) void qc.invalidateQueries({ queryKey: [k] });
                        }),
                    },
                  ]}
                >
                  <ActivityItem a={a} showDate />
                </SwipeRow>
              ))}
            </View>
          ))}
        </SceneScreen>
      )}
    </>
  );
}
