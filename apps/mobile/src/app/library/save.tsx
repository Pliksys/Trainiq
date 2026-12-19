import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { FolderPicker } from "../../components/FolderPicker";
import { TextField } from "../../components/fields";
import { Button, Card, ErrorText, Screen, T } from "../../components/ui";
import { api } from "../../lib/api";

/** Guardar en la biblioteca una copia de un entreno (desde su ficha). */
export default function SaveTemplate() {
  const { workoutId, title: initial } = useLocalSearchParams<{ workoutId: string; title?: string }>();
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ["templates"], queryFn: api.templates.list });
  const [title, setTitle] = useState(initial ?? "");
  const [folder, setFolder] = useState("");
  const save = useMutation({
    mutationFn: () => api.templates.fromWorkout(workoutId, { title: title.trim(), folder: folder.trim() || null }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["templates"] });
      router.back();
    },
  });
  return (
    <Screen>
      <Card>
        <TextField label="Nombre" value={title} onChange={setTitle} />
        <FolderPicker value={folder} onChange={setFolder} folders={list.data ?? []} />
      </Card>
      <T muted small>
        Se guardan los pasos (o los ejercicios), la descripción y las notas. Las intensidades van relativas a tu umbral: la duración y el TSS se recalculan al
        ponerla en un día. Si luego cambias el entreno, la plantilla no cambia.
      </T>
      <ErrorText error={save.error} />
      <Button kind="brand" title="Guardar en la biblioteca" onPress={() => save.mutate()} disabled={!title.trim()} loading={save.isPending} />
    </Screen>
  );
}
