import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { TrainingEvent } from "@trainiq/client";
import { EVENT_KINDS, eventKind, type EventInput } from "@trainiq/core";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Alert, Pressable, View } from "react-native";
import { NumField, TextField, pickFrom } from "../../components/fields";
import { ListRow, ListSection } from "../../components/list";
import { MonthPicker } from "../../components/MonthPicker";
import { Segmented } from "../../components/Segmented";
import { Card, ErrorText, Loading, Screen, T } from "../../components/ui";
import { api } from "../../lib/api";
import { capitalize, fmt } from "../../lib/format";
import { useColors } from "../../lib/theme";

/** `/event/edit?id=…` edita; `/event/edit?date=…` crea (como «Añadir evento» de TrainingPeaks). */
export default function EventEdit() {
  const params = useLocalSearchParams<{ id?: string; date?: string }>();
  const q = useQuery({ queryKey: ["event", params.id], queryFn: () => api.events.get(params.id!), enabled: !!params.id });
  if (params.id && q.isPending) return <Loading />;
  if (params.id && !q.data) return <Screen><ErrorText error={q.error} /></Screen>;
  return <Editor event={q.data} date={params.date} />;
}

function Editor({ event, date }: { event?: TrainingEvent; date?: string }) {
  const c = useColors();
  const qc = useQueryClient();
  const [form, setForm] = useState<EventInput>({
    date: event?.date ?? date ?? new Date().toISOString().slice(0, 10),
    name: event?.name ?? "",
    type: event?.type ?? "race",
    priority: event?.priority ?? "A",
    sport: event?.sport ?? "run",
    subtype: event?.subtype ?? null,
    distanceM: event?.distanceM ?? null,
    location: event?.location ?? "",
    goal: event?.goal ?? "",
    notes: event?.notes ?? "",
  });
  const [pickingDate, setPickingDate] = useState(false);
  const set = (p: Partial<EventInput>) => setForm((f) => ({ ...f, ...p }));
  const kind = eventKind(form.sport);
  const subtype = kind?.subtypes.find((s) => s.id === form.subtype);

  const done = () => {
    for (const k of ["calendar", "dashboard", "event"]) void qc.invalidateQueries({ queryKey: [k] });
    router.back();
  };
  const save = useMutation({ mutationFn: () => (event ? api.events.update(event.id, form) : api.events.create(form)), onSuccess: done });
  const remove = useMutation({ mutationFn: () => api.events.remove(event!.id), onSuccess: done });
  const canSave = !!form.name.trim() && !save.isPending;

  return (
    <>
      <Stack.Screen
        options={{
          title: event ? "Editar evento" : "Añadir evento",
          headerLeft: () => (
            <Pressable onPress={() => router.back()} hitSlop={8}>
              <T style={{ color: c.accent }}>Cancelar</T>
            </Pressable>
          ),
          headerRight: () => (
            <Pressable onPress={() => canSave && save.mutate()} disabled={!canSave} hitSlop={8}>
              <T style={{ color: c.accent, fontWeight: "700", opacity: canSave ? 1 : 0.4 }}>{event ? "Guardar" : "Añadir"}</T>
            </Pressable>
          ),
        }}
      />
      <Screen>
        <ErrorText error={save.error ?? remove.error} />
        <TextField label="Título*" value={form.name} onChange={(name) => set({ name })} placeholder="p. ej. Media maratón de Aspe" />
        <ListSection>
          <ListRow label="Fecha del evento*" value={capitalize(fmt.dayLong(form.date))} onPress={() => setPickingDate((x) => !x)} />
          <ListRow
            label="Tipo*"
            value={kind?.label ?? "—"}
            onPress={() => pickFrom("Tipo", EVENT_KINDS.map((k) => k.label), (i) => set({ sport: EVENT_KINDS[i]!.sport, subtype: null }))}
          />
          {kind && kind.subtypes.length > 0 && (
            <ListRow
              label="Subtipo"
              value={subtype?.label ?? "—"}
              onPress={() =>
                pickFrom("Subtipo", kind.subtypes.map((s) => s.label), (i) => {
                  const st = kind.subtypes[i]!;
                  set({ subtype: st.id, ...(st.distanceM ? { distanceM: st.distanceM } : {}) });
                })
              }
            />
          )}
        </ListSection>
        {pickingDate && (
          <Card>
            <MonthPicker
              value={form.date}
              onChange={(d) => {
                set({ date: d });
                setPickingDate(false);
              }}
            />
          </Card>
        )}
        <View style={{ gap: 6 }}>
          <T muted small>Prioridad</T>
          <Segmented
            value={form.priority ?? "C"}
            onChange={(priority) => set({ priority })}
            options={[["A", "A · objetivo"], ["B", "B"], ["C", "C"]]}
          />
        </View>
        <NumField
          label="Distancia"
          mode="decimal"
          suffix="km"
          value={form.distanceM != null ? +(form.distanceM / 1000).toFixed(3) : null}
          onChange={(v) => set({ distanceM: v != null ? v * 1000 : null })}
        />
        <TextField label="Lugar" value={form.location ?? ""} onChange={(location) => set({ location })} />
        <TextField label="Descripción" value={form.notes ?? ""} onChange={(notes) => set({ notes })} multiline />
        <TextField label="Objetivos" value={form.goal ?? ""} onChange={(goal) => set({ goal })} placeholder="p. ej. bajar de 1h30" multiline />
        {event && event.type === "race" && (
          <ListSection footer="Hidratos, líquido y sodio por hora y el plan minuto a minuto con tus productos.">
            <ListRow label="Avituallamiento" onPress={() => router.push({ pathname: "/fueling", params: { eventId: event.id, title: event.name } })} />
          </ListSection>
        )}
        {event && (
          <ListSection>
            <ListRow
              label="Borrar evento"
              tone="danger"
              onPress={() =>
                Alert.alert("Borrar evento", `¿Borrar «${event.name}»?`, [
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
