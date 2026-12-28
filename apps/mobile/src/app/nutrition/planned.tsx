import { MEAL_LABELS, scaleNutrients, type PlannedItem } from "@trainiq/core";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { AmountPicker, FourMacros, HeaderButton, pickMeal } from "../../components/Nutrition";
import { NumField, pickFrom } from "../../components/fields";
import { ListRow, ListSection } from "../../components/list";
import { Card, ErrorText, Loading, Row, Screen, T } from "../../components/ui";
import { api } from "../../lib/api";
import { useNutritionChanged } from "../../lib/nutrition";

/** `/nutrition/planned?id&date`: algo previsto en el menú: cuánto, en qué comida y sus valores. */
export default function Planned() {
  const { id, date } = useLocalSearchParams<{ id: string; date: string }>();
  const q = useQuery({ queryKey: ["nutrition", "day", date], queryFn: () => api.nutrition.day(date) });
  const [first, setFirst] = useState<PlannedItem | null>(null);
  const item = q.data?.meals.flatMap((m) => m.planned).find((p) => p.id === id);
  if (item && !first) setFirst(item);
  if (!first) return q.error ? <Screen><ErrorText error={q.error} /></Screen> : q.data ? <Screen><T muted>Ya no está en el menú.</T></Screen> : <Loading />;
  return <Form item={first} />;
}

const VALUES = [["kcal", "Energía", "kcal"], ["protein", "Proteínas", "g"], ["carbs", "Hidratos", "g"], ["fat", "Grasas", "g"]] as const;

function Form({ item }: { item: PlannedItem }) {
  const changed = useNutritionChanged();
  const recipes = useQuery({ queryKey: ["recipes"], queryFn: api.recipes.list });
  const [amount, setAmount] = useState<number | null>(item.amount);
  const [meal, setMeal] = useState(item.meal);
  const [recipeId, setRecipeId] = useState(item.recipeId);
  const [per, setPer] = useState<Record<(typeof VALUES)[number][0], number | null>>({ kcal: item.per.kcal, protein: item.per.protein, carbs: item.per.carbs, fat: item.per.fat });
  const dish = item.unit === "serving";
  const recipe = recipes.data?.find((r) => r.id === recipeId);
  const newRecipe = recipeId !== item.recipeId ? recipe : undefined;
  const shown = newRecipe?.perServing ?? { kcal: per.kcal ?? 0, protein: per.protein ?? 0, carbs: per.carbs ?? 0, fat: per.fat ?? 0 };
  const done = () => {
    changed();
    router.back();
  };
  const save = useMutation({
    mutationFn: async () => {
      const patch = {
        ...(amount !== item.amount ? { amount: amount! } : {}),
        ...(meal !== item.meal ? { meal } : {}),
        ...(newRecipe ? { recipeId: newRecipe.id } : VALUES.some(([k]) => per[k] !== item.per[k]) ? { per: shown } : {}),
      };
      if (Object.keys(patch).length) await api.nutrition.updateMenuItem(item.id, patch);
    },
    onSuccess: done,
  });
  const remove = useMutation({ mutationFn: () => api.nutrition.removeMenuItem(item.id), onSuccess: done });
  const busy = save.isPending || remove.isPending;
  const ready = !!amount && VALUES.every(([k]) => per[k] != null);
  return (
    <>
      <Stack.Screen
        options={{
          title: "",
          headerLeft: () => <HeaderButton title="Cancelar" onPress={() => router.back()} />,
          headerRight: () => <HeaderButton title="Guardar" bold disabled={!ready || busy} onPress={() => save.mutate()} />,
        }}
      />
      <Screen>
        <T style={{ fontSize: 24, fontWeight: "700" }}>{item.name}</T>
        <FourMacros n={scaleNutrients(shown, (amount ?? 0) / (dish ? 1 : 100))} />
        <AmountPicker unit={item.unit} amount={amount} onChange={setAmount} />
        {!item.fixed && <T muted small style={{ paddingHorizontal: 16 }}>Trainiq ajusta la cantidad a lo que te toca ese día. Si la cambias, se queda la tuya.</T>}
        <ErrorText error={save.error ?? remove.error} />
        <ListSection>
          <ListRow label="Comida" value={MEAL_LABELS[meal]} onPress={() => pickMeal(setMeal)} />
          {dish && !!recipes.data?.length && <ListRow label="Receta" value={recipe?.name ?? "Sin receta"} onPress={() => pickFrom("¿Qué receta es?", recipes.data.map((r) => r.name), (i) => setRecipeId(recipes.data[i]!.id))} />}
        </ListSection>
        {dish && !recipeId && (
          <>
            <Card title={`Una ración${item.estimated ? " (estimado)" : ""}`} style={{ gap: 12 }}>
              {[VALUES.slice(0, 2), VALUES.slice(2)].map((row, i) => (
                <Row key={i}>{row.map(([k, label, suffix]) => <NumField key={k} label={label} mode="decimal" suffix={suffix} value={per[k]} onChange={(x) => setPer((p) => ({ ...p, [k]: x }))} />)}</Row>
              ))}
            </Card>
            <T muted small style={{ paddingHorizontal: 16 }}>Si los corriges, o le pones una receta, valen siempre que salga este plato.</T>
          </>
        )}
        <ListSection><ListRow label="Quitar del menú" tone="danger" onPress={() => !busy && remove.mutate()} /></ListSection>
      </Screen>
    </>
  );
}
