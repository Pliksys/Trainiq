import { MEAL_TO, nutrientsFor, usualAmount, type Meal } from "@trainiq/core";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { AmountPicker, FourMacros, HeaderButton, n1 } from "../../components/Nutrition";
import { ListRow, ListSection } from "../../components/list";
import { Button, ErrorText, Loading, Screen, T } from "../../components/ui";
import { api } from "../../lib/api";
import { pickIngredient, useNutritionChanged } from "../../lib/nutrition";

const SOURCE = { ciqual: "Ciqual", off: "Open Food Facts", own: "Tuyo" } as const;

/** `/nutrition/food?id&date&meal`: un alimento y la cantidad que se añade. Sin `meal`, solo se consulta. */
export default function FoodScreen() {
  const changed = useNutritionChanged();
  const { id, date, meal, pick } = useLocalSearchParams<{ id: string; date?: string; meal?: Meal; pick?: string }>();
  const q = useQuery({ queryKey: ["foods", "one", id], queryFn: () => api.foods.get(id) });
  const [chosen, setAmount] = useState<number | null | undefined>(undefined);
  const f = q.data;
  const amount = chosen === undefined ? (f ? usualAmount(f) : null) : chosen;
  const add = useMutation({
    mutationFn: async () => {
      if (pick) pickIngredient(f!, amount!);
      else await api.nutrition.add({ date: date!, meal: meal!, items: [{ foodId: id, amount: amount! }] });
    },
    onSuccess: () => {
      if (!pick) changed();
      // Un ingrediente vuelve a la receta; en una comida se puede seguir añadiendo.
      router.dismiss(pick ? 2 : 1);
    },
  });
  const header = <Stack.Screen options={{ title: "", headerRight: () => <HeaderButton title="Cerrar" onPress={() => router.back()} /> }} />;
  if (!f) return <>{header}{q.error ? <Screen><ErrorText error={q.error} /></Screen> : <Loading />}</>;
  const n = nutrientsFor(f.per100, amount ?? 0, f.unit);
  const rows = ([["Fibra", n.fiber], ["Azúcares", n.sugars], ["Grasas saturadas", n.satFat], ["Sal", n.salt]] as const).filter(([, v]) => v != null);
  return (
    <>
      {header}
      <Screen>
        <T style={{ fontSize: 24, fontWeight: "700" }}>{f.name}</T>
        <T muted style={{ marginTop: -8 }}>{[f.brand, SOURCE[f.source]].filter(Boolean).join(" · ")}</T>
        <FourMacros n={n} />
        <AmountPicker food={f} unit={f.unit} amount={amount} onChange={setAmount} />
        <ErrorText error={add.error} />
        {(pick || meal) && <Button title={pick ? "Añadir ingrediente" : `Añadir ${MEAL_TO[meal!]}`} kind="brand" disabled={!amount} loading={add.isPending} onPress={() => add.mutate()} />}
        {rows.length > 0 && (
          <ListSection>{rows.map(([label, v]) => <ListRow key={label} label={label} value={`${label === "Sal" ? String(Math.round(v! * 100) / 100).replace(".", ",") : n1(v!)} g`} />)}</ListSection>
        )}
        <ListSection footer={f.own ? undefined : "Se guarda una copia tuya con tus datos."}>
          <ListRow label={f.own ? "Editar" : "Corregir datos"} tone="accent" onPress={() => router.push({ pathname: "/nutrition/food-edit", params: { id, ...(date ? { date } : {}), ...(meal ? { meal } : {}), ...(pick ? { pick } : {}) } })} />
        </ListSection>
      </Screen>
    </>
  );
}
