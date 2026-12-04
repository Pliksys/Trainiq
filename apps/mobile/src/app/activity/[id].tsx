import { SPORT_LABELS } from "@trainiq/core";
import { useQuery } from "@tanstack/react-query";
import { Redirect, Stack, useLocalSearchParams } from "expo-router";
import { Session } from "../../components/Session";
import { ErrorText, Loading, Screen } from "../../components/ui";
import { api } from "../../lib/api";

/**
 * Actividad. Si completa un entreno planificado se abre la sesión del entreno (plan +
 * actividad juntos), como en TrainingPeaks.
 */
export default function ActivityScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useQuery({ queryKey: ["activity", id], queryFn: () => api.activities.get(id) });
  const date = q.data?.date;
  const day = useQuery({ queryKey: ["calendar", date, date], queryFn: () => api.calendar(date!, date!), enabled: !!date });

  if (q.isPending || (date && day.isPending)) return <Loading />;
  if (q.error) return <Screen><ErrorText error={q.error} /></Screen>;
  const linked = day.data?.days.flatMap((d) => d.workouts).find((w) => w.activityId === id);
  if (linked) return <Redirect href={`/workout/${linked.id}`} />;
  return (
    <>
      <Stack.Screen options={{ title: SPORT_LABELS[q.data.sport] }} />
      <Session activity={q.data} refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />
    </>
  );
}
