import { SPORT_LABELS } from "@trainiq/core";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Redirect, Stack, router, useLocalSearchParams } from "expo-router";
import { Pressable } from "react-native";
import { Session } from "../../components/Session";
import { ErrorText, Loading, Screen, T } from "../../components/ui";
import { pickFrom } from "../../components/fields";
import { askDeleteActivity } from "../../lib/activityActions";
import { api } from "../../lib/api";
import { useColors } from "../../lib/theme";

/**
 * Actividad. Si completa un entreno planificado se abre la sesión del entreno (plan +
 * actividad juntos), como en TrainingPeaks.
 */
export default function ActivityScreen() {
  const c = useColors();
  const { id } = useLocalSearchParams<{ id: string }>();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["activity", id], queryFn: () => api.activities.get(id) });
  const date = q.data?.date;
  const day = useQuery({ queryKey: ["calendar", date, date], queryFn: () => api.calendar(date!, date!), enabled: !!date });

  if (q.isPending || (date && day.isPending)) return <Loading />;
  if (q.error) return <Screen><ErrorText error={q.error} /></Screen>;
  const linked = day.data?.days.flatMap((d) => d.workouts).find((w) => w.activityId === id || w.parts?.some((p) => p.id === id));
  if (linked) return <Redirect href={`/workout/${linked.id}`} />;
  return (
    <>
      <Stack.Screen
        options={{
          title: SPORT_LABELS[q.data.sport],
          headerRight: () => (
            <Pressable
              hitSlop={8}
              accessibilityLabel="Opciones de la actividad"
              onPress={() =>
                pickFrom(
                  "Actividad",
                  ["Editar datos", "Eliminar actividad"],
                  (i) => {
                    if (i === 0) router.push({ pathname: "/activity/edit", params: { id } });
                    else
                      askDeleteActivity(q.data, () => {
                        for (const k of ["calendar", "dashboard", "activities", "activity"]) void qc.invalidateQueries({ queryKey: [k] });
                        router.back();
                      });
                  },
                  1,
                )
              }
            >
              <T style={{ color: c.accent, fontWeight: "600", fontSize: 20 }}>···</T>
            </Pressable>
          ),
        }}
      />
      <Session parts={[q.data]} refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />
    </>
  );
}
