import { MEAL_LABELS, scaleNutrients, type DiaryEntry } from "@trainiq/core";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { AmountPicker, FourMacros, HeaderButton, pickMeal } from "../../components/Nutrition";
import { ListRow, ListSection } from "../../components/list";
import { ErrorText, Loading, Screen, T } from "../../components/ui";
import { api } from "../../lib/api";
import { useNutritionChanged } from "../../lib/nutrition";

/** `/nutrition/entry?id&date`: cambiar o quitar algo apuntado. */
export default function Entry() {
  const { id, date } = useLocalSearchParams<{ id: string; date: string }>();
  const q = useQuery({ queryKey: ["nutrition", "day", date], queryFn: () => api.nutrition.day(date) });
  const [first, setFirst] = useState<DiaryEntry | null>(null);
  const entry = q.data?.meals.flatMap((m) => m.entries).find((e) => e.id === id);
  // Al quitarlo desaparece del día antes de que se cierre la pantalla: se queda con lo primero que vio.
  if (entry && !first) setFirst(entry);
  if (!first) return q.error ? <Screen><ErrorText error={q.error} /></Screen> : q.data ? <Screen><T muted>Ya no está en el diario.</T></Screen> : <Loading />;
  return <Form entry={first} />;
}

function Form({ entry }: { entry: DiaryEntry }) {
  const changed = useNutritionChanged();
  const [amount, setAmount] = useState<number | null>(entry.amount);
  const [meal, setMeal] = useState(entry.meal);
  const food = useQuery({ queryKey: ["foods", "one", entry.foodId], queryFn: () => api.foods.get(entry.foodId!), enabled: !!entry.foodId, retry: false });
  const done = () => {
    changed();
    router.back();
  };
  const save = useMutation({ mutationFn: () => api.nutrition.update(entry.id, { amount: amount!, meal }), onSuccess: done });
  const remove = useMutation({ mutationFn: () => api.nutrition.remove(entry.id), onSuccess: done });
  const busy = save.isPending || remove.isPending;
  return (
    <>
      <Stack.Screen
        options={{
          title: "",
          headerLeft: () => <HeaderButton title="Cancelar" onPress={() => router.back()} />,
          headerRight: () => <HeaderButton title="Guardar" bold disabled={!amount || busy} onPress={() => save.mutate()} />,
        }}
      />
      <Screen>
        <T style={{ fontSize: 24, fontWeight: "700" }}>{entry.name}</T>
        <FourMacros n={scaleNutrients(entry.nutrients, (amount ?? 0) / entry.amount)} />
        <AmountPicker food={food.data ? { ...food.data, lastAmount: null } : undefined} unit={entry.unit} amount={amount} onChange={setAmount} />
        <ErrorText error={save.error ?? remove.error} />
        <ListSection><ListRow label="Comida" value={MEAL_LABELS[meal]} onPress={() => pickMeal(setMeal)} /></ListSection>
        <ListSection><ListRow label="Quitar del diario" tone="danger" onPress={() => !busy && remove.mutate()} /></ListSection>
      </Screen>
    </>
  );
}
