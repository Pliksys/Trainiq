import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { FuelingView } from "@trainiq/client";
import type { FuelingSettings, FuelSegment } from "@trainiq/core";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { NumField, TextField } from "../../components/fields";
import { clock, SEG_LABEL } from "../../components/Fueling";
import { ListRow, ListSection } from "../../components/list";
import { ErrorText, Loading, Row, Screen, T } from "../../components/ui";
import { api } from "../../lib/api";
import { useColors } from "../../lib/theme";

/** Editar el plan de avituallamiento de una carrera. */
export default function FuelingEdit() {
  const { eventId } = useLocalSearchParams<{ eventId: string }>();
  const q = useQuery({ queryKey: ["fueling", eventId], queryFn: () => api.events.fueling(eventId) });
  if (q.isPending) return <Loading />;
  if (!q.data) return <Screen><ErrorText error={q.error} /></Screen>;
  return <Editor eventId={eventId} v={q.data} />;
}

function Editor({ eventId, v }: { eventId: string; v: FuelingView }) {
  const c = useColors();
  const qc = useQueryClient();
  const [s, setS] = useState<FuelingSettings>(v.settings);
  const set = (p: Partial<FuelingSettings>) => setS((x) => ({ ...x, ...p }));
  const setSeg = (i: number, p: Partial<FuelSegment>) => set({ segments: s.segments.map((x, j) => (j === i ? { ...x, ...p } : x)) });
  const multi = s.segments.length > 1;
  const save = useMutation({
    mutationFn: (x: FuelingSettings | null) => api.events.setFueling(eventId, x),
    onSuccess: (r) => {
      qc.setQueryData(["fueling", eventId], r);
      router.back();
    },
  });
  const selected = new Set(s.productIds ?? []);
  const isOn = (id: string) => !selected.size || selected.has(id);
  const toggle = (id: string) => {
    const all = v.products.map((p) => p.id);
    const cur = selected.size ? new Set(selected) : new Set(all);
    cur.has(id) ? cur.delete(id) : cur.add(id);
    set({ productIds: cur.size === all.length || !cur.size ? [] : [...cur] });
  };
  return (
    <>
      <Stack.Screen
        options={{
          title: "Avituallamiento",
          headerRight: () => (
            <Pressable onPress={() => save.mutate(s)} disabled={save.isPending} hitSlop={8}>
              <T style={{ color: c.accent, fontWeight: "700" }}>Generar</T>
            </Pressable>
          ),
        }}
      />
      <Screen>
        <ErrorText error={save.error} />
        <T bold>Objetivo de tiempo</T>
        {s.segments.map((seg, i) => (
          <Row key={i} style={{ alignItems: "flex-end" }}>
            <NumField label={`${SEG_LABEL[seg.sport]} (h:mm:ss)`} mode="duration" value={seg.durationS} onChange={(d) => d && setSeg(i, { durationS: d })} placeholder={clock(seg.durationS)} />
            {multi && seg.sport !== "swim" ? <NumField label="Hidratos (g/h)" value={seg.carbsPerHour ?? s.carbsPerHour} onChange={(n) => setSeg(i, { carbsPerHour: n ?? 0 })} /> : <View style={{ flex: 1 }} />}
          </Row>
        ))}
        <Row style={{ alignItems: "flex-end" }}>
          {!multi && <NumField label="Hidratos (g/h)" value={s.carbsPerHour} onChange={(n) => set({ carbsPerHour: n ?? 0 })} />}
          <NumField label="Líquido (ml/h)" value={s.fluidMlPerHour} onChange={(n) => set({ fluidMlPerHour: n ?? 0 })} />
          <NumField label="Sodio (mg/h)" value={s.sodiumMgPerHour} onChange={(n) => set({ sodiumMgPerHour: n ?? 0 })} />
        </Row>
        <NumField label="Tomar algo cada (min)" value={s.intervalMin ?? 20} onChange={(n) => n && set({ intervalMin: Math.min(45, Math.max(10, n)) })} />
        <View style={{ gap: 6 }}>
          <T bold>Mis productos</T>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {v.products.map((p) => (
              <Pressable
                key={p.id}
                onPress={() => toggle(p.id)}
                style={{ paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, borderWidth: 1, borderColor: isOn(p.id) ? c.accent : c.border, backgroundColor: isOn(p.id) ? c.accentSoft : c.panel }}
              >
                <T small style={{ color: isOn(p.id) ? c.accent : c.text, fontWeight: "600" }}>{p.name} · {p.carbsG} g</T>
              </Pressable>
            ))}
          </View>
          <T muted small>Los productos se editan en Configuración › Avituallamiento.</T>
        </View>
        <TextField label="Notas" value={s.notes ?? ""} onChange={(notes) => set({ notes: notes || null })} placeholder="Avituallamientos de la organización, qué te sienta bien…" multiline />
        {!v.suggested && (
          <ListSection>
            <ListRow label="Volver a lo propuesto" tone="accent" onPress={() => save.mutate(null)} />
          </ListSection>
        )}
      </Screen>
    </>
  );
}
