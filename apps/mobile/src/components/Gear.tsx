import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Gear } from "@trainiq/client";
import { gearKindFor, type Sport } from "@trainiq/core";
import { router } from "expo-router";
import { Pressable, View } from "react-native";
import { api } from "../lib/api";
import { useColors } from "../lib/theme";
import { pickFrom } from "./fields";
import { Card, ErrorText, Row, T } from "./ui";

const km = (n: number) => `${Math.round(n).toLocaleString("es-ES")} km`;

/** Barra de km hacia el máximo: se llena y el contador sigue (750 / 700 km). */
export function GearBar({ g }: { g: Pick<Gear, "totalKm" | "maxKm" | "progress" | "alert"> }) {
  const c = useColors();
  const over = g.progress?.over;
  const color = over ? "#dc2626" : g.alert ? "#ea580c" : c.accent;
  return (
    <View style={{ gap: 3 }}>
      {g.progress && (
        <View style={{ height: 6, borderRadius: 3, backgroundColor: c.border, overflow: "hidden" }}>
          <View style={{ width: `${Math.round(g.progress.pct * 100)}%`, height: "100%", backgroundColor: color }} />
        </View>
      )}
      <T small style={over || g.alert ? { color } : undefined}>
        {km(g.totalKm)}
        {g.maxKm ? ` / ${km(g.maxKm)}` : ""}
        {over ? " · máximo superado" : g.alert ? " · aviso" : ""}
      </T>
    </View>
  );
}

/** Material de una actividad (carrera/caminar/senderismo: zapatillas; bici/BTT: neumáticos). */
export function ActivityGear({ activityId, sport }: { activityId: string; sport: Sport }) {
  const c = useColors();
  const qc = useQueryClient();
  const kind = gearKindFor(sport);
  const all = useQuery({ queryKey: ["gear"], queryFn: api.gear.list, enabled: !!kind });
  const mine = useQuery({ queryKey: ["activity-gear", activityId], queryFn: () => api.activities.gear(activityId), enabled: !!kind });
  const set = useMutation({
    mutationFn: (ids: string[]) => api.activities.setGear(activityId, ids),
    onSuccess: (r) => (qc.setQueryData(["activity-gear", activityId], r), void qc.invalidateQueries({ queryKey: ["gear"] })),
  });
  if (!kind || !all.data || !mine.data) return null;
  const chosen = mine.data.map((g) => g.id);
  const options = all.data.filter((g) => g.kind === kind && (!g.retiredAt || chosen.includes(g.id)));
  const choose = () => {
    if (!options.length) {
      router.push("/ajustes/material");
      return;
    }
    if (kind === "shoes") {
      pickFrom("Zapatillas", ["Sin zapatillas", ...options.map((g) => `${g.label} · ${Math.round(g.totalKm)} km`)], (i) => set.mutate(i === 0 ? [] : [options[i - 1]!.id]));
      return;
    }
    // Neumáticos: tocar uno lo pone o lo quita (como mucho dos).
    pickFrom(
      "Neumáticos (toca para poner o quitar)",
      options.map((g) => `${chosen.includes(g.id) ? "✓ " : ""}${g.label} · ${Math.round(g.totalKm)} km`),
      (i) => {
        const id = options[i]!.id;
        set.mutate(chosen.includes(id) ? chosen.filter((x) => x !== id) : [...chosen, id].slice(-2));
      },
    );
  };
  return (
    <Card title={kind === "shoes" ? "Zapatillas" : "Neumáticos"}>
      <Pressable onPress={choose} hitSlop={6}>
        <Row>
          <T style={{ flex: 1 }}>{mine.data.length ? mine.data.map((g) => g.label).join(" · ") : options.length ? "Elegir" : "Añadir en Configuración › Material"}</T>
          <T style={{ color: c.accent }}>Cambiar</T>
        </Row>
      </Pressable>
      {mine.data.map((g) => (
        <View key={g.id} style={{ gap: 2 }}>
          {mine.data.length > 1 && <T small>{g.label}</T>}
          <GearBar g={g} />
        </View>
      ))}
      <ErrorText error={set.error} />
    </Card>
  );
}
