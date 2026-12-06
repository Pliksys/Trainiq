import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { MonthPicker } from "../../components/MonthPicker";
import { Button, Card, ErrorText, Screen, T } from "../../components/ui";
import { api } from "../../lib/api";
import { fmt } from "../../lib/format";

/** Copiar o mover un entreno a otro día (deslizar en el calendario). */
export default function WorkoutDate() {
  const { id, mode, date, title } = useLocalSearchParams<{ id: string; mode: "copy" | "move"; date: string; title?: string }>();
  const qc = useQueryClient();
  const [target, setTarget] = useState(date);
  const copy = mode === "copy";
  const save = useMutation({
    mutationFn: () => (copy ? api.workouts.copy(id, target) : api.workouts.update(id, { date: target })),
    onSuccess: () => {
      for (const k of ["calendar", "dashboard", "workout"]) void qc.invalidateQueries({ queryKey: [k] });
      router.back();
    },
  });
  return (
    <Screen>
      <Stack.Screen options={{ title: copy ? "Copiar entreno" : "Mover entreno" }} />
      {title ? <T bold style={{ fontSize: 17 }}>{title}</T> : null}
      <T muted small>Ahora el {fmt.dayLong(date)}.</T>
      <Card>
        <MonthPicker value={target} onChange={setTarget} />
      </Card>
      <ErrorText error={save.error} />
      <Button
        title={`${copy ? "Copiar" : "Mover"} al ${fmt.dayLong(target)}`}
        onPress={() => save.mutate()}
        disabled={!copy && target === date}
        loading={save.isPending}
      />
    </Screen>
  );
}
