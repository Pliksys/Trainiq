import { MEAL_LABELS, MEAL_TO, amountLabel, mealAt, type Meal } from "@trainiq/core";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { Icon } from "../../components/Icon";
import { FourMacros, HeaderButton, n0, pickMeal } from "../../components/Nutrition";
import { ListRow, ListSection } from "../../components/list";
import { Button, Card, ErrorText, Loading, Row, Screen, T } from "../../components/ui";
import { api } from "../../lib/api";
import { useNutritionChanged } from "../../lib/nutrition";
import { useColors } from "../../lib/theme";

/** `/nutrition/recipe?id&date&meal`: valores por ración y raciones que se apuntan (sin `date`, hoy). */
export default function RecipeScreen() {
  const c = useColors();
  const changed = useNutritionChanged();
  const { id, date, meal: initial } = useLocalSearchParams<{ id: string; date?: string; meal?: Meal }>();
  const q = useQuery({ queryKey: ["recipes", id], queryFn: () => api.recipes.get(id) });
  const [servings, setServings] = useState(1);
  const [meal, setMeal] = useState<Meal>(initial ?? mealAt(new Date().getHours()));
  const add = useMutation({
    mutationFn: async () => api.nutrition.add({ date: date ?? (await api.nutrition.day()).today, meal, items: [{ recipeId: id, servings }] }),
    onSuccess: () => {
      changed();
      router.back();
    },
  });
  const r = q.data;
  const header = (
    <Stack.Screen
      options={{
        title: "Receta",
        headerLeft: () => <HeaderButton title="Cerrar" onPress={() => router.back()} />,
        headerRight: () => <HeaderButton title="Editar" disabled={!r} onPress={() => router.push({ pathname: "/nutrition/recipe-edit", params: { id } })} />,
      }}
    />
  );
  if (!r) return <>{header}{q.error ? <Screen><ErrorText error={q.error} /></Screen> : <Loading />}</>;
  const step = (by: number) => (
    <Pressable
      onPress={() => setServings((s) => Math.max(0.5, s + by))}
      disabled={servings + by < 0.5}
      style={({ pressed }) => ({ width: 44, height: 44, borderRadius: 22, backgroundColor: c.accentSoft, alignItems: "center", justifyContent: "center", opacity: pressed || servings + by < 0.5 ? 0.5 : 1 })}
      accessibilityRole="button"
      accessibilityLabel={by > 0 ? "Media ración más" : "Media ración menos"}
    >
      <Icon name={by > 0 ? "plus" : "minus"} glyph={by > 0 ? "+" : "−"} color={c.accent} size={18} />
    </Pressable>
  );
  return (
    <>
      {header}
      <Screen>
        <T style={{ fontSize: 24, fontWeight: "700" }}>{r.name}</T>
        <T muted style={{ marginTop: -8 }}>{amountLabel(r.servings, "serving")} · {n0(r.total.kcal)} kcal en total</T>
        <FourMacros n={r.perServing} title="Por ración" />
        <ListSection title="Ingredientes">
          {r.items.map((i, k) => <ListRow key={k} label={<T numberOfLines={2} style={{ flexShrink: 1, fontSize: 17 }}>{i.name}</T>} value={`${amountLabel(i.amount, i.unit)} · ${n0(i.nutrients.kcal)}`} />)}
        </ListSection>
        {r.notes && <Card title="Preparación"><T>{r.notes}</T></Card>}
        <Card>
          <Row style={{ justifyContent: "space-between" }}>
            {step(-0.5)}
            <View style={{ alignItems: "center" }}><T bold style={{ fontSize: 19 }}>{amountLabel(servings, "serving")}</T><T muted small>{n0(r.perServing.kcal * servings)} kcal</T></View>
            {step(0.5)}
          </Row>
        </Card>
        {!initial && <ListSection><ListRow label="Comida" value={MEAL_LABELS[meal]} onPress={() => pickMeal(setMeal)} /></ListSection>}
        <ErrorText error={add.error} />
        <Button title={`Añadir ${MEAL_TO[meal]}`} kind="brand" loading={add.isPending} onPress={() => add.mutate()} />
      </Screen>
    </>
  );
}
