import { useQuery } from "@tanstack/react-query";
import { SceneScreen } from "../../components/home/Terrain";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { Pressable } from "react-native";
import { FuelingPlanView } from "../../components/Fueling";
import { ErrorText, Loading, T } from "../../components/ui";
import { api } from "../../lib/api";
import { useColors } from "../../lib/theme";

/** `/fueling?eventId=…` (carrera, editable) o `/fueling?workoutId=…` (entreno largo, propuesto). */
export default function Fueling() {
  const c = useColors();
  const { eventId, workoutId, title } = useLocalSearchParams<{ eventId?: string; workoutId?: string; title?: string }>();
  const q = useQuery({ queryKey: ["fueling", eventId ?? workoutId], queryFn: () => (eventId ? api.events.fueling(eventId) : api.workouts.fueling(workoutId!)) });
  return (
    <>
      <Stack.Screen
        options={{
          title: "Avituallamiento",
          headerRight: eventId && q.data
            ? () => (
                <Pressable onPress={() => router.push({ pathname: "/fueling/edit", params: { eventId } })} hitSlop={8}>
                  <T style={{ color: c.accent }}>Editar</T>
                </Pressable>
              )
            : undefined,
        }}
      />
      {q.isPending ? (
        <Loading />
      ) : (
        <SceneScreen onRefresh={() => void q.refetch()} refreshing={q.isRefetching}>
          {title ? <T bold style={{ fontSize: 20 }}>{title}</T> : null}
          <ErrorText error={q.error} />
          {q.data ? (
            <>
              {q.data.suggested && <T muted small>Propuesto según la duración{q.data.tempC != null ? " y el calor previsto" : ""}.{eventId ? " Ajústalo a lo que te funciona con «Editar»." : ""}</T>}
              <FuelingPlanView v={q.data} />
            </>
          ) : (
            !q.error && <T muted>Este entreno es corto: no necesita plan de avituallamiento.</T>
          )}
        </SceneScreen>
      )}
    </>
  );
}
