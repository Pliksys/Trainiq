import { exerciseMuscleLevels, type MuscleGroup } from "@trainiq/core";
import { useQuery } from "@tanstack/react-query";
import { Stack, useLocalSearchParams } from "expo-router";
import type { ReactNode } from "react";
import { View } from "react-native";
import { BodyMap } from "../../components/BodyMap";
import { Button, Card, ErrorText, Loading, Screen, T } from "../../components/ui";
import { api } from "../../lib/api";
import { CATEGORY_LABELS, equipmentLabel, muscleLabel } from "../../lib/labels";
import { openVideo } from "../../lib/video";

/**
 * Ficha de un ejercicio (al tocarlo en un entreno de fuerza): mapa muscular, material,
 * músculos, instrucciones y su vídeo si tiene (el del usuario manda sobre el del catálogo).
 */
export default function ExerciseScreen() {
  const { id, name } = useLocalSearchParams<{ id: string; name?: string }>();
  const q = useQuery({ queryKey: ["exercise", id], queryFn: async () => (await api.exercises.byIds([id]))[0] ?? null });
  const title = q.data?.name ?? (name || "Ejercicio");
  const header = <Stack.Screen options={{ title }} />;
  if (q.isPending) return <>{header}<Loading /></>;
  const ex = q.data;
  if (!ex)
    return (
      <Screen>
        {header}
        {q.error ? <ErrorText error={q.error} /> : <T muted>Este ejercicio ya no está en el catálogo.</T>}
      </Screen>
    );
  const primary = ex.primaryMuscles as MuscleGroup[];
  const secondary = (ex.secondaryMuscles as MuscleGroup[]).filter((m) => !primary.includes(m));
  const list = (ms: string[]) => ms.map(muscleLabel).join(", ");
  const tipo = [CATEGORY_LABELS[ex.category] ?? ex.category, ex.unilateral ? "Unilateral (por lado)" : "Bilateral", ex.defaultMeasure === "time" ? "por tiempo" : ex.defaultMeasure === "distance" ? "por distancia" : null]
    .filter(Boolean)
    .join(" · ");
  return (
    <Screen>
      {header}
      <T style={{ fontSize: 26, fontWeight: "700" }}>{ex.name}</T>
      {ex.videoUrl && <Button kind="brand" title="▶ Ver vídeo" onPress={() => void openVideo(ex.videoUrl!)} />}
      <Card>
        <BodyMap levels={exerciseMuscleLevels({ primaryMuscles: primary, secondaryMuscles: secondary })} height={250} />
      </Card>
      <Card>
        {primary.length > 0 && <Field label="Músculos principales">{list(primary)}</Field>}
        {secondary.length > 0 && <Field label="Secundarios">{list(secondary)}</Field>}
        {ex.equipment.length > 0 && <Field label="Material">{ex.equipment.map(equipmentLabel).join(" · ")}</Field>}
        <Field label="Tipo">{tipo}</Field>
      </Card>
      {ex.instructions ? (
        <Card title="Instrucciones">
          <T>{ex.instructions}</T>
        </Card>
      ) : null}
    </Screen>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <View style={{ gap: 2 }}>
      <T muted small style={{ textTransform: "uppercase", fontWeight: "600" }}>{label}</T>
      <T>{children}</T>
    </View>
  );
}
