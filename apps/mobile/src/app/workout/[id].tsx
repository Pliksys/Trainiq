import { SPORT_LABELS } from "@trainiq/core";
import { useQuery } from "@tanstack/react-query";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { Pressable } from "react-native";
import { Session } from "../../components/Session";
import { ErrorText, Loading, Screen, T } from "../../components/ui";
import { api } from "../../lib/api";

/** Entreno planificado y, si está hecho, su actividad: una sola sesión con pestañas. */
export default function WorkoutScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useQuery({ queryKey: ["workout", id], queryFn: () => api.workouts.get(id) });
  const activityId = q.data?.activityId;
  const act = useQuery({ queryKey: ["activity", activityId], queryFn: () => api.activities.get(activityId!), enabled: !!activityId });

  if (q.isPending || (activityId && act.isPending)) return <Loading />;
  if (q.error) return <Screen><ErrorText error={q.error} /></Screen>;
  return (
    <>
      <Stack.Screen
        options={{
          title: SPORT_LABELS[q.data.sport],
          headerRight: () => (
            <Pressable onPress={() => router.push({ pathname: "/workout/edit", params: { id } })} hitSlop={8}>
              <T style={{ color: "#2563eb", fontWeight: "600" }}>Editar</T>
            </Pressable>
          ),
        }}
      />
      <Session
        workout={q.data}
        activity={act.data}
        refreshing={q.isRefetching || act.isRefetching}
        onRefresh={() => void Promise.all([q.refetch(), activityId ? act.refetch() : null])}
      />
    </>
  );
}
