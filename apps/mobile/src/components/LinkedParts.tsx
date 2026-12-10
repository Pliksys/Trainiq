import { SPORT_LABELS } from "@trainiq/core";
import type { Activity, Workout } from "@trainiq/client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { Pressable, StyleSheet, View } from "react-native";
import { askDeleteActivity } from "../lib/activityActions";
import { api } from "../lib/api";
import { fmt } from "../lib/format";
import { useColors } from "../lib/theme";
import { Card, ErrorText, Row, SportDot, T } from "./ui";

/** Tras cambiar actividades o vínculos, todo lo que muestra lo hecho. */
export function useInvalidateDone() {
  const qc = useQueryClient();
  return () => {
    for (const k of ["activity", "activities", "workout", "calendar", "dashboard", "streams", "peaks", "performance"]) void qc.invalidateQueries({ queryKey: [k] });
  };
}

/**
 * Actividades del entreno (una o varias partes): editar sus datos o desvincularlas, y
 * vincular las sueltas del mismo día (p. ej. la segunda parte de una salida cortada).
 */
export function LinkedParts({ workout: w, parts }: { workout: Workout; parts: Activity[] }) {
  const c = useColors();
  const invalidate = useInvalidateDone();
  const day = useQuery({ queryKey: ["calendar", w.date, w.date], queryFn: () => api.calendar(w.date, w.date) });
  const loose = day.data?.days[0]?.activities ?? [];
  const op = useMutation({
    mutationFn: (p: { add?: string; remove?: string }) => api.workouts.update(w.id, { addActivityId: p.add, removeActivityId: p.remove }),
    onSuccess: invalidate,
  });
  if (!parts.length && !loose.length) return null;
  const link = (label: string, onPress: () => void, color = c.accent) => (
    <Pressable onPress={onPress} hitSlop={6} disabled={op.isPending}>
      <T small style={{ color, fontWeight: "600" }}>{label}</T>
    </Pressable>
  );
  return (
    <Card title={parts.length > 1 ? `Hecho en ${parts.length} partes` : "Actividad"}>
      {parts.map((a, i) => (
        <View key={a.id} style={[styles.item, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border }]}>
          <Row>
            <SportDot sport={a.sport} />
            <T style={{ flex: 1 }} numberOfLines={1}>
              {parts.length > 1 ? `Parte ${i + 1} · ` : ""}
              {fmt.time(a.startTime)}
            </T>
            <T small>{fmt.dur(a.movingTimeS ?? a.durationS)}</T>
            {a.distanceM ? <T small muted>{fmt.dist(a.distanceM)}</T> : null}
            <T small muted>{fmt.tss(a.tss)} TSS{a.tssMethod === "manual" ? "*" : ""}</T>
          </Row>
          <Row style={{ gap: 18 }}>
            {link("Editar datos", () => router.push({ pathname: "/activity/edit", params: { id: a.id } }))}
            {link("Desvincular", () => op.mutate({ remove: a.id }), c.muted)}
            {link("Eliminar", () => askDeleteActivity(a, invalidate), c.danger)}
          </Row>
        </View>
      ))}
      {loose.length > 0 && (
        <View style={{ gap: 6, marginTop: parts.length ? 6 : 0 }}>
          <T muted small>Sueltas de este día{parts.length ? " (p. ej. otra parte de este entreno)" : ""}:</T>
          {loose.map((a) => (
            <Row key={a.id}>
              <SportDot sport={a.sport} />
              <T style={{ flex: 1 }} numberOfLines={1}>{a.title ?? SPORT_LABELS[a.sport]} · {fmt.time(a.startTime)}</T>
              <T small muted>{fmt.dur(a.durationS)}</T>
              {link(parts.length ? "Añadir parte" : "Vincular", () => op.mutate({ add: a.id }))}
            </Row>
          ))}
        </View>
      )}
      <ErrorText error={op.error} />
    </Card>
  );
}

const styles = StyleSheet.create({ item: { gap: 6, paddingVertical: 6 } });
