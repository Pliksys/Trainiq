import { DIRECTION_LABELS, NutritionDirection, goalProblem, paceOptions, weeksToGoal, type NutritionGoal, type NutritionPlanView } from "@trainiq/core";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Alert, View } from "react-native";
import { HeaderButton, n1 } from "../../components/Nutrition";
import { Segmented } from "../../components/Segmented";
import { NumField, TextField } from "../../components/fields";
import { ListRow, ListSection } from "../../components/list";
import { Button, Card, ErrorText, Loading, Row, Screen, T } from "../../components/ui";
import { api } from "../../lib/api";
import { fmt } from "../../lib/format";
import { useNutritionChanged } from "../../lib/nutrition";

/** Objetivo del plan de nutrición: bajar, mantener o subir, a qué ritmo y lo que debe saber la IA. */
export default function Goal() {
  const { week } = useLocalSearchParams<{ week?: string }>();
  const q = useQuery({ queryKey: ["nutrition", "plan", week ?? "ahora"], queryFn: () => api.nutrition.plan(week) });
  if (!q.data) return q.error ? <Screen><ErrorText error={q.error} /></Screen> : <Loading />;
  return <Form v={q.data} />;
}

const EMPTY: NutritionGoal = { direction: "maintain", targetKg: null, weeklyKg: 0, avoid: "", notes: "" };

function Form({ v }: { v: NutritionPlanView }) {
  const changed = useNutritionChanged();
  const [g, setG] = useState<NutritionGoal>(v.goal ?? EMPTY);
  const set = (p: Partial<NutritionGoal>) => setG((x) => ({ ...x, ...p }));
  const paces = v.weightKg ? paceOptions(g.direction, v.weightKg) : [];
  const pace = paces.find((p) => p.weeklyKg === g.weeklyKg) ?? paces[0];
  const goal = { ...g, weeklyKg: pace?.weeklyKg ?? 0 };
  const problem = goalProblem(goal, v);
  const weeks = weeksToGoal(goal, v.weightKg);
  const save = useMutation({
    mutationFn: async (prepare: boolean) => {
      await api.nutrition.setGoal(goal);
      if (prepare) await api.nutrition.preparePlan({ week: v.weekStart });
    },
    onSuccess: () => router.dismissTo("/nutricion?ver=semana"),
    onSettled: changed,
  });
  const stop = useMutation({ mutationFn: () => api.nutrition.setGoal(null), onSuccess: () => { changed(); router.back(); } });
  const choose = (direction: NutritionDirection) => set({ direction, targetKg: direction === g.direction ? g.targetKg : null });
  return (
    <>
      <Stack.Screen
        options={{
          headerLeft: () => <HeaderButton title="Cancelar" onPress={() => router.back()} />,
          headerRight: () => (v.goal ? <HeaderButton title="Guardar" bold disabled={!!problem || save.isPending} onPress={() => save.mutate(false)} /> : null),
        }}
      />
      <Screen>
        <Card title="Quiero" style={{ gap: 12 }}>
          <Segmented value={g.direction} onChange={choose} options={NutritionDirection.options.map((d) => [d, DIRECTION_LABELS[d]])} />
          {g.direction !== "maintain" && v.weightKg && (
            <>
              <Row style={{ alignItems: "flex-end" }}>
                <View style={{ flex: 1 }}><T muted small>Peso ahora (media de 7 días)</T><T bold style={{ fontSize: 20, paddingVertical: 8 }}>{n1(v.weightKg)} kg</T></View>
                <NumField label="Peso objetivo" mode="decimal" suffix="kg" value={g.targetKg} onChange={(targetKg) => set({ targetKg })} />
              </Row>
              <T muted small>Ritmo</T>
              <Segmented value={String(pace!.weeklyKg)} onChange={(k) => set({ weeklyKg: Number(k) })} options={paces.map((p) => [String(p.weeklyKg), `${p.label} · ${n1b(p.weeklyKg)} kg/sem.`])} />
            </>
          )}
          {!problem && weeks != null && <T muted small>Unas {weeks} semanas. {g.direction === "lose" ? "La semana de una carrera A no se recorta, así que puede tardar algo más." : ""}</T>}
          {problem && <T>{problem}.</T>}
          {!v.weightKg && <Button kind="plain" title="Añadir mi peso" onPress={() => router.push("/peso/edit")} />}
          {v.race && <T muted small>Próxima carrera A: {v.race.name}, {fmt.short(v.race.date)}.</T>}
        </Card>
        <Card title="Para la IA" style={{ gap: 12 }}>
          <TextField label="Alergias o lo que no comes" placeholder="Ninguna" value={g.avoid} onChange={(avoid) => set({ avoid })} />
          <TextField multiline label="Algo que deba saber" placeholder="Los martes entreno a las 19:00 y ceno tarde. Los jueves como fuera." value={g.notes} onChange={(notes) => set({ notes })} />
        </Card>
        <ErrorText error={save.error ?? stop.error} />
        <Button kind="brand" title="Preparar mi plan" disabled={!!problem} loading={save.isPending} onPress={() => save.mutate(true)} />
        {v.goal && (
          <ListSection footer="Vuelven los objetivos fijos. Lo apuntado y los días pasados no cambian.">
            <ListRow
              label="Dejar el plan"
              tone="danger"
              onPress={() => Alert.alert("Dejar el plan", "Vuelven tus objetivos fijos desde hoy.", [{ text: "Cancelar", style: "cancel" }, { text: "Dejar el plan", style: "destructive", onPress: () => stop.mutate() }])}
            />
          </ListSection>
        )}
      </Screen>
    </>
  );
}

const n1b = (v: number) => String(v).replace(".", ",");
