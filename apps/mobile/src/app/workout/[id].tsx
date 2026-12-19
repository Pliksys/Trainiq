import { SPORT_LABELS } from "@trainiq/core";
import type { Activity } from "@trainiq/client";
import { useQueries, useQuery } from "@tanstack/react-query";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { Pressable, View } from "react-native";
import { Icon } from "../../components/Icon";
import { Session } from "../../components/Session";
import { ErrorText, Loading, Screen, T } from "../../components/ui";
import { api } from "../../lib/api";
import { useColors } from "../../lib/theme";

/** Entreno planificado y, si está hecho, su actividad: una sola sesión con pestañas. */
export default function WorkoutScreen() {
  const c = useColors();
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useQuery({ queryKey: ["workout", id], queryFn: () => api.workouts.get(id) });
  // Una o varias actividades (entreno hecho en varias partes).
  const ids = q.data?.activityIds ?? (q.data?.activityId ? [q.data.activityId] : []);
  const acts = useQueries({ queries: ids.map((aid) => ({ queryKey: ["activity", aid], queryFn: () => api.activities.get(aid) })) });
  const parts = acts.map((x) => x.data).filter((x): x is Activity => !!x);

  if (q.isPending || acts.some((x) => x.isPending)) return <Loading />;
  if (q.error) return <Screen><ErrorText error={q.error} /></Screen>;
  return (
    <>
      <Stack.Screen
        options={{
          title: SPORT_LABELS[q.data.sport],
          headerRight: () => (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 18 }}>
              <Pressable
                onPress={() => router.push({ pathname: "/library/save", params: { workoutId: id, title: q.data.title } })}
                hitSlop={8}
                accessibilityLabel="Guardar en la biblioteca"
              >
                <Icon name="books.vertical" color={c.accent} size={20} glyph="📚" />
              </Pressable>
              <Pressable onPress={() => router.push({ pathname: "/workout/edit", params: { id } })} hitSlop={8}>
                <T style={{ color: c.accent, fontWeight: "600" }}>Editar</T>
              </Pressable>
            </View>
          ),
        }}
      />
      <Session
        workout={q.data}
        parts={parts}
        refreshing={q.isRefetching || acts.some((x) => x.isRefetching)}
        onRefresh={() => void Promise.all([q.refetch(), ...acts.map((x) => x.refetch())])}
      />
    </>
  );
}
