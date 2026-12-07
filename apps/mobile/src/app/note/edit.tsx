import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { CalendarNote } from "@trainiq/client";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Alert, Pressable } from "react-native";
import { TextField } from "../../components/fields";
import { ListRow, ListSection } from "../../components/list";
import { MonthPicker } from "../../components/MonthPicker";
import { Card, ErrorText, Loading, Screen, T } from "../../components/ui";
import { api } from "../../lib/api";
import { capitalize, fmt } from "../../lib/format";
import { useColors } from "../../lib/theme";

/** `/note/edit?id=…` edita; `/note/edit?date=…` crea una nota del día (para la entrenadora o la IA). */
export default function NoteEdit() {
  const params = useLocalSearchParams<{ id?: string; date?: string }>();
  const q = useQuery({ queryKey: ["note", params.id], queryFn: () => api.notes.get(params.id!), enabled: !!params.id });
  if (params.id && q.isPending) return <Loading />;
  if (params.id && !q.data) return <Screen><ErrorText error={q.error} /></Screen>;
  return <Editor note={q.data} date={params.date} />;
}

function Editor({ note, date }: { note?: CalendarNote; date?: string }) {
  const c = useColors();
  const qc = useQueryClient();
  const [form, setForm] = useState({ date: note?.date ?? date ?? new Date().toISOString().slice(0, 10), title: note?.title ?? "", body: note?.body ?? "" });
  const [pickingDate, setPickingDate] = useState(false);
  const done = () => {
    for (const k of ["calendar", "dashboard", "note"]) void qc.invalidateQueries({ queryKey: [k] });
    router.back();
  };
  const save = useMutation({ mutationFn: () => (note ? api.notes.update(note.id, form) : api.notes.create(form)), onSuccess: done });
  const remove = useMutation({ mutationFn: () => api.notes.remove(note!.id), onSuccess: done });
  const canSave = !!form.title.trim() && !save.isPending;
  return (
    <>
      <Stack.Screen
        options={{
          title: note ? "Editar nota" : "Añadir nota",
          headerLeft: () => (
            <Pressable onPress={() => router.back()} hitSlop={8}>
              <T style={{ color: c.accent }}>Cancelar</T>
            </Pressable>
          ),
          headerRight: () => (
            <Pressable onPress={() => canSave && save.mutate()} disabled={!canSave} hitSlop={8}>
              <T style={{ color: c.accent, fontWeight: "700", opacity: canSave ? 1 : 0.4 }}>{note ? "Guardar" : "Añadir"}</T>
            </Pressable>
          ),
        }}
      />
      <Screen>
        <ErrorText error={save.error ?? remove.error} />
        <TextField label="Título*" value={form.title} onChange={(title) => setForm({ ...form, title })} placeholder="p. ej. Para la entrenadora" />
        <ListSection>
          <ListRow label="Fecha" value={capitalize(fmt.dayLong(form.date))} onPress={() => setPickingDate((x) => !x)} />
        </ListSection>
        {pickingDate && (
          <Card>
            <MonthPicker
              value={form.date}
              onChange={(d) => {
                setForm({ ...form, date: d });
                setPickingDate(false);
              }}
            />
          </Card>
        )}
        <TextField
          label="Nota"
          value={form.body}
          onChange={(body) => setForm({ ...form, body })}
          placeholder="Sensaciones, molestias, disponibilidad, cambios… La leen la entrenadora y la IA en el calendario."
          multiline
        />
        {note && (
          <ListSection>
            <ListRow
              label="Borrar nota"
              tone="danger"
              onPress={() =>
                Alert.alert("Borrar nota", `¿Borrar «${note.title}»?`, [
                  { text: "Cancelar", style: "cancel" },
                  { text: "Borrar", style: "destructive", onPress: () => remove.mutate() },
                ])
              }
            />
          </ListSection>
        )}
      </Screen>
    </>
  );
}
