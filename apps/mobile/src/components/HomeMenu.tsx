import type { NutritionDay } from "@trainiq/core";
import { useMutation, useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, TextInput, View } from "react-native";
import { api } from "../lib/api";
import { useNutritionChanged } from "../lib/nutrition";
import { useColors } from "../lib/theme";
import { Icon } from "./Icon";
import { n0 } from "./Nutrition";
import { Button, Card, ErrorText, Row, T } from "./ui";

export const useMenu = (week: string | undefined) =>
  useQuery({ queryKey: ["nutrition", "menu", week], queryFn: () => api.nutrition.menu(week), refetchInterval: (x) => (x.state.data?.status === "generating" ? 3000 : false) });

/** Tarjeta del menú de la semana en Nutrición › Semana. */
export function MenuCard({ week }: { week: string }) {
  const c = useColors();
  const v = useMenu(week).data;
  if (!v) return null;
  const read = () => router.push(`/nutrition/menu?week=${week}`);
  if (v.status === "generating")
    return (
      <Card>
        <Row><ActivityIndicator color={c.ai} /><T style={{ flex: 1 }}>Preparando el menú de la semana. Tarda uno o dos minutos; puedes salir de aquí.</T></Row>
      </Card>
    );
  if (v.status === "none")
    return (
      <Card style={{ gap: 12 }}>
        <T bold style={{ fontSize: 17 }}>Menú de casa</T>
        <T muted>Pasa los platos que hacéis esta semana, escritos o en foto. La IA los coloca en su día, completa el resto con lo que sueles tomar y ajusta tu ración.</T>
        <ErrorText error={v.error ? new Error(v.error) : null} />
        {v.ai ? <Button kind="plain" title="Pasar el menú" onPress={read} /> : <T muted small>Para leerlo hace falta la IA: actívala en Configuración › IA.</T>}
      </Card>
    );
  const dishes = v.days.flatMap((d) => d.meals.flatMap((m) => m.items)).filter((i) => i.home);
  return (
    <Card onPress={() => router.push(`/nutrition/menu-week?week=${week}`)}>
      <Row>
        <View style={{ flex: 1 }}>
          <T bold>Menú de la semana</T>
          <T muted small numberOfLines={2}>{[...new Set(dishes.map((i) => i.name))].join(", ")}</T>
        </View>
        <T style={{ color: c.faint, fontSize: 20 }}>›</T>
      </Row>
      <ErrorText error={v.error ? new Error(v.error) : null} />
    </Card>
  );
}

/** «Hoy ceno pizza fuera»: la IA recoloca lo que queda por comer. */
export function AdjustDay({ d, onTyping }: { d: NutritionDay; onTyping: (on: boolean) => void }) {
  const c = useColors();
  const changed = useNutritionChanged();
  const ai = useQuery({ queryKey: ["ai"], queryFn: api.ai.status, staleTime: 300_000 });
  const [text, setText] = useState("");
  const send = useMutation({
    mutationFn: () => api.nutrition.adjustDay({ date: d.date, message: text.trim() }),
    onSuccess: () => {
      setText("");
      changed();
    },
  });
  if (d.date < d.today || !ai.data?.available || !ai.data.enabled) return null;
  return (
    <View style={{ backgroundColor: c.aiSoft, borderColor: c.aiBorder, borderWidth: 1, borderRadius: 14, padding: 14, gap: 10 }}>
      <Row>
        <Icon name="sparkles" glyph="+" color={c.ai} size={17} />
        <T bold style={{ flex: 1, color: c.ai }}>Ajustar el resto del día</T>
      </Row>
      {d.plannedKcal > 0 && <T small style={{ color: c.aiInk }}>Previsto por comer: {n0(d.plannedKcal)} kcal, y te quedan {n0(Math.max(0, d.left.kcal))}.</T>}
      {!!send.data?.reply && !send.isPending && <T style={{ color: c.aiInk }}>{send.data.reply}</T>}
      <TextInput
        value={text}
        onChangeText={setText}
        onFocus={() => onTyping(true)}
        onBlur={() => onTyping(false)}
        editable={!send.isPending}
        maxLength={1000}
        placeholder={d.date === d.today ? "Hoy ceno pizza fuera" : "Ese día como fuera"}
        placeholderTextColor={c.muted}
        accessibilityLabel="Qué cambia"
        returnKeyType="send"
        onSubmitEditing={() => text.trim() && send.mutate()}
        style={{ backgroundColor: c.panel, color: c.text, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 11, fontSize: 17 }}
      />
      {(!!text.trim() || send.isPending) && <Button title="Ajustar" loading={send.isPending} onPress={() => send.mutate()} />}
      <ErrorText error={send.error} />
    </View>
  );
}
