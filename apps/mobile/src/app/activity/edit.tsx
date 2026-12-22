import type { ActivityPatch } from "@trainiq/core";
import type { Activity } from "@trainiq/client";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Pressable } from "react-native";
import { NumField } from "../../components/fields";
import { useInvalidateDone } from "../../components/LinkedParts";
import { Card, ErrorText, Loading, Row, Screen, T } from "../../components/ui";
import { api } from "../../lib/api";
import { useColors } from "../../lib/theme";

/**
 * `/activity/edit?id=…`: datos de lo hecho, editables como el «Completado» de
 * TrainingPeaks (si el reloj no contó bien). TSS vacío = el calculado; con valor, a mano.
 */
export default function EditActivityData() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useQuery({ queryKey: ["activity", id], queryFn: () => api.activities.get(id) });
  if (q.isPending) return <Loading />;
  if (!q.data) return <Screen><ErrorText error={q.error} /></Screen>;
  return <Editor a={q.data} />;
}

function Editor({ a }: { a: Activity }) {
  const c = useColors();
  const invalidate = useInvalidateDone();
  const [initial] = useState({
    durationS: a.durationS as number | null,
    movingTimeS: a.movingTimeS,
    distanceKm: a.distanceM != null ? a.distanceM / 1000 : null,
    elevationGainM: a.elevationGainM,
    calories: a.calories,
    avgHr: a.avgHr,
    maxHr: a.maxHr,
    avgPower: a.avgPower,
    normalizedPower: a.normalizedPower,
    tss: a.tssMethod === "manual" ? a.tss : null,
  });
  const [v, setV] = useState(initial);
  const set = (k: keyof typeof v) => (x: number | null) => setV((o) => ({ ...o, [k]: x }));
  const save = useMutation({
    mutationFn: () => {
      // Solo lo que se ha cambiado: aquí se ve redondeado y reenviarlo tocaría el ritmo y el TSS.
      const changed = (k: keyof typeof v) => v[k] !== initial[k];
      const patch: ActivityPatch = {
        ...(v.durationS && changed("durationS") ? { durationS: v.durationS } : {}),
        ...(changed("movingTimeS") ? { movingTimeS: v.movingTimeS || null } : {}),
        ...(changed("distanceKm") ? { distanceM: v.distanceKm != null ? Math.round(v.distanceKm * 1000) : null } : {}),
        ...(changed("elevationGainM") ? { elevationGainM: v.elevationGainM } : {}),
        ...(changed("calories") ? { calories: v.calories } : {}),
        ...(changed("avgHr") ? { avgHr: v.avgHr || null } : {}),
        ...(changed("maxHr") ? { maxHr: v.maxHr || null } : {}),
        ...(changed("avgPower") ? { avgPower: v.avgPower } : {}),
        ...(changed("normalizedPower") ? { normalizedPower: v.normalizedPower } : {}),
        ...(v.tss != null ? { tss: v.tss } : a.tssMethod === "manual" ? { tss: null } : {}),
      };
      return api.activities.update(a.id, patch);
    },
    onSuccess: () => {
      invalidate();
      router.back();
    },
  });
  return (
    <>
      <Stack.Screen
        options={{
          title: "Datos de lo hecho",
          headerLeft: () => (
            <Pressable onPress={() => router.back()} hitSlop={8}>
              <T style={{ color: c.accent }}>Cancelar</T>
            </Pressable>
          ),
          headerRight: () => (
            <Pressable onPress={() => !save.isPending && save.mutate()} hitSlop={8}>
              <T style={{ color: c.accent, fontWeight: "700", opacity: save.isPending ? 0.4 : 1 }}>Guardar</T>
            </Pressable>
          ),
        }}
      />
      <Screen>
        <ErrorText error={save.error} />
        <T muted small>Corrige lo que el reloj no contó bien. Cambiar la distancia o el tiempo recalcula el ritmo medio y el TSS; el pulso y la potencia, solo el TSS (salvo que lo fijes a mano).</T>
        <Card>
          <Row style={{ gap: 12 }}>
            <NumField label="Tiempo total" mode="duration" value={v.durationS} onChange={set("durationS")} />
            <NumField label="En movimiento" mode="duration" value={v.movingTimeS} onChange={set("movingTimeS")} />
          </Row>
          <Row style={{ gap: 12 }}>
            <NumField label="Distancia" mode="decimal" suffix="km" value={v.distanceKm} onChange={set("distanceKm")} />
            <NumField label="Desnivel +" suffix="m" value={v.elevationGainM} onChange={set("elevationGainM")} />
          </Row>
          <Row style={{ gap: 12 }}>
            <NumField label="FC media" suffix="ppm" value={v.avgHr} onChange={set("avgHr")} />
            <NumField label="FC máx" suffix="ppm" value={v.maxHr} onChange={set("maxHr")} />
          </Row>
          <Row style={{ gap: 12 }}>
            <NumField label="Potencia media" suffix="W" value={v.avgPower} onChange={set("avgPower")} />
            <NumField label="PN" suffix="W" value={v.normalizedPower} onChange={set("normalizedPower")} />
          </Row>
          <Row style={{ gap: 12 }}>
            <NumField label="Calorías" suffix="kcal" value={v.calories} onChange={set("calories")} />
            <NumField
              label="TSS (vacío = calculado)"
              mode="decimal"
              value={v.tss}
              onChange={set("tss")}
              placeholder={a.tss != null && a.tssMethod !== "manual" ? String(Math.round(a.tss)) : "—"}
            />
          </Row>
        </Card>
      </Screen>
    </>
  );
}
