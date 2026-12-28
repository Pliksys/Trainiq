import { kcalOfMacros, type NutritionDay } from "@trainiq/core";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Stack, router } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { HeaderButton, MACROS, n0 } from "../../components/Nutrition";
import { Segmented } from "../../components/Segmented";
import { NumField } from "../../components/fields";
import { ListRow, ListSection, ListSwitch } from "../../components/list";
import { Card, ErrorText, Loading, Row, Screen, T } from "../../components/ui";
import { api } from "../../lib/api";
import { useNutritionChanged } from "../../lib/nutrition";
import { useColors } from "../../lib/theme";

/** Objetivo de cada día y si se suma lo que se gasta entrenando. */
export default function Targets() {
  const q = useQuery({ queryKey: ["nutrition", "day", "hoy"], queryFn: () => api.nutrition.day() });
  if (!q.data) return q.error ? <Screen><ErrorText error={q.error} /></Screen> : <Loading />;
  return <Form targets={q.data.targets} />;
}

function Form({ targets }: { targets: NutritionDay["targets"] }) {
  const c = useColors();
  const changed = useNutritionChanged();
  const [g, setG] = useState<Record<"protein" | "carbs" | "fat", number | null>>({ protein: targets.protein, carbs: targets.carbs, fat: targets.fat });
  const [addTraining, setAdd] = useState(targets.addTraining);
  const [trainingMacro, setMacro] = useState(targets.trainingMacro);
  const done = () => {
    changed();
    router.back();
  };
  const grams = { protein: Math.round(g.protein ?? 0), carbs: Math.round(g.carbs ?? 0), fat: Math.round(g.fat ?? 0) };
  const kcal = kcalOfMacros(grams);
  const share = { protein: grams.protein * 4, carbs: grams.carbs * 4, fat: grams.fat * 9 };
  const save = useMutation({ mutationFn: () => api.nutrition.setTargets({ ...grams, addTraining, trainingMacro }), onSuccess: done });
  const reset = useMutation({ mutationFn: () => api.nutrition.setTargets(null), onSuccess: done });
  return (
    <>
      <Stack.Screen
        options={{
          headerLeft: () => <HeaderButton title="Cancelar" onPress={() => router.back()} />,
          headerRight: () => <HeaderButton title="Guardar" bold disabled={kcal < 500 || save.isPending} onPress={() => save.mutate()} />,
        }}
      />
      <Screen>
        <ErrorText error={save.error ?? reset.error} />
        <Card title="Objetivo de cada día" style={{ gap: 12 }}>
          <Row style={{ alignItems: "baseline", gap: 6 }}><T style={{ fontSize: 28, fontWeight: "800" }}>{n0(kcal)}</T><T muted>kcal</T></Row>
          {MACROS.map((m) => (
            <Row key={m.key} style={{ gap: 10 }}>
              <View style={{ width: 9, height: 9, borderRadius: 3, backgroundColor: c[m.key] }} />
              <T style={{ flex: 1 }}>{m.label}</T>
              <Row style={{ width: 110 }}><NumField suffix="g" value={g[m.key]} onChange={(v) => setG((x) => ({ ...x, [m.key]: v }))} /></Row>
              <T muted small style={{ width: 40, textAlign: "right" }}>{kcal ? Math.round((share[m.key] / kcal) * 100) : 0} %</T>
            </Row>
          ))}
          <T muted small>{targets.suggested ? "Propuesta a partir de tu peso para un día sin entrenar. " : ""}Cambia los gramos y las calorías se recalculan.</T>
        </Card>
        <ListSection title="Días de entreno" footer="Antes de entrenar cuenta la estimación del entreno; después, las kcal activas de Garmin. Apagado, el objetivo es igual todos los días.">
          <ListSwitch label="Sumar lo que gasto" value={addTraining} onChange={setAdd} />
          {addTraining && <ListRow label="Añadirlo en" value={<View style={{ width: 190 }}><Segmented value={trainingMacro} onChange={setMacro} options={[["carbs", "Hidratos"], ["all", "Repartido"]]} /></View>} />}
        </ListSection>
        {!targets.suggested && <ListSection><ListRow label="Volver a la propuesta" tone="accent" onPress={() => reset.mutate()} /></ListSection>}
      </Screen>
    </>
  );
}
