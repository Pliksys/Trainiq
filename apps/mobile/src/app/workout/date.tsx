import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { MonthPicker } from "../../components/MonthPicker";
import { Button, Card, ErrorText, Screen, T } from "../../components/ui";
import { api } from "../../lib/api";
import { fmt } from "../../lib/format";

/** Copiar o mover un entreno a otro día (deslizar en el calendario), o poner una plantilla de la biblioteca (`mode=template`, `id` de la plantilla). */
export default function WorkoutDate() {
  const { id, mode, date, title } = useLocalSearchParams<{ id: string; mode: "copy" | "move" | "template"; date: string; title?: string }>();
  const qc = useQueryClient();
  const [target, setTarget] = useState(date);
  const copy = mode === "copy";
  const template = mode === "template";
  const save = useMutation({
    mutationFn: () => (template ? api.templates.schedule(id, target) : copy ? api.workouts.copy(id, target) : api.workouts.update(id, { date: target })),
    onSuccess: (w) => {
      for (const k of ["calendar", "dashboard", "workout", "templates", "week"]) void qc.invalidateQueries({ queryKey: [k] });
      if (template) router.replace(`/workout/${w.id}`);
      else router.back();
    },
  });
  return (
    <Screen>
      <Stack.Screen options={{ title: template ? "Añadir al calendario" : copy ? "Copiar entreno" : "Mover entreno" }} />
      {title ? <T bold style={{ fontSize: 17 }}>{title}</T> : null}
      {!template && <T muted small>Ahora el {fmt.dayLong(date)}.</T>}
      <Card>
        <MonthPicker value={target} onChange={setTarget} />
      </Card>
      <ErrorText error={save.error} />
      <Button
        title={`${template ? "Añadir el" : copy ? "Copiar al" : "Mover al"} ${fmt.dayLong(target)}`}
        onPress={() => save.mutate()}
        disabled={mode === "move" && target === date}
        loading={save.isPending}
      />
    </Screen>
  );
}
