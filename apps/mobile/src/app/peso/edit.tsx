import { MAX_WEIGHT_KG, MIN_WEIGHT_KG } from "@trainiq/core";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Alert, Pressable } from "react-native";
import { MonthPicker } from "../../components/MonthPicker";
import { NumField, TextField } from "../../components/fields";
import { ListRow, ListSection } from "../../components/list";
import { Card, ErrorText, Screen, T } from "../../components/ui";
import { api } from "../../lib/api";
import { capitalize, fmt } from "../../lib/format";
import { weightChanged } from "../../lib/scale";
import { useColors } from "../../lib/theme";

const localDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** `/peso/edit` añade un peso a mano; con `id`, `kg` y `at`, corrige o borra un pesaje. */
export default function PesoEdit() {
  const c = useColors();
  const qc = useQueryClient();
  const { id, kg: kg0, at } = useLocalSearchParams<{ id?: string; kg?: string; at?: string }>();
  const [start] = useState(() => (at ? new Date(at) : new Date()));
  const [kg, setKg] = useState<number | null>(kg0 ? Number(kg0) : null);
  const [date, setDate] = useState(localDay(start));
  const [time, setTime] = useState(fmt.time(start.toISOString()));
  const [picking, setPicking] = useState(false);
  const done = () => {
    weightChanged(qc);
    router.back();
  };
  const hm = /^([01]?\d|2[0-3])[:.]([0-5]\d)$/.exec(time.trim());
  const save = useMutation({
    mutationFn: () => {
      // Sin tocar la hora se conserva la original, con sus segundos.
      const same = date === localDay(start) && time === fmt.time(start.toISOString());
      const measuredAt = same ? (id ? undefined : start.toISOString()) : new Date(`${date}T${hm![1]!.padStart(2, "0")}:${hm![2]}:00`).toISOString();
      return id ? api.weight.update(id, { weightKg: kg!, measuredAt }) : api.weight.add({ weightKg: kg!, measuredAt });
    },
    onSuccess: done,
  });
  const remove = useMutation({ mutationFn: () => api.weight.remove(id!), onSuccess: done });
  const canSave = kg != null && kg >= MIN_WEIGHT_KG && kg <= MAX_WEIGHT_KG && hm != null && !save.isPending;
  return (
    <>
      <Stack.Screen
        options={{
          title: id ? "Editar pesaje" : "Añadir peso",
          headerLeft: () => (
            <Pressable onPress={() => router.back()} hitSlop={8}>
              <T style={{ color: c.accent }}>Cancelar</T>
            </Pressable>
          ),
          headerRight: () => (
            <Pressable onPress={() => canSave && save.mutate()} disabled={!canSave} hitSlop={8}>
              <T style={{ color: c.accent, fontWeight: "700", opacity: canSave ? 1 : 0.4 }}>{id ? "Guardar" : "Añadir"}</T>
            </Pressable>
          ),
        }}
      />
      <Screen>
        <ErrorText error={save.error ?? remove.error} />
        <Card>
          <NumField label="Peso" mode="decimal" suffix="kg" value={kg} onChange={setKg} style={{ flex: 0 }} />
        </Card>
        <ListSection>
          <ListRow label="Fecha" value={capitalize(fmt.dayLong(date))} onPress={() => setPicking((x) => !x)} />
        </ListSection>
        <TextField label="Hora" value={time} onChange={setTime} placeholder="7:12" />
        {picking && (
          <Card>
            <MonthPicker
              value={date}
              onChange={(d) => {
                setDate(d);
                setPicking(false);
              }}
            />
          </Card>
        )}
        {id && (
          <ListSection>
            <ListRow
              label="Borrar pesaje"
              tone="danger"
              onPress={() =>
                Alert.alert("Borrar pesaje", "¿Borrar este pesaje?", [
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
