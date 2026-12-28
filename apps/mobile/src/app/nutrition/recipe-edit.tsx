import { nutrientsFor, scaleNutrients, sumNutrients, type Recipe } from "@trainiq/core";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { Alert, Pressable } from "react-native";
import { Icon } from "../../components/Icon";
import { FourMacros, HeaderButton } from "../../components/Nutrition";
import { NumField, TextField } from "../../components/fields";
import { ListRow, ListSection } from "../../components/list";
import { Card, ErrorText, Loading, Row, Screen, T } from "../../components/ui";
import { api } from "../../lib/api";
import { useNutritionChanged, waitForIngredient } from "../../lib/nutrition";
import { useColors } from "../../lib/theme";

type Ingredient = Pick<Recipe["items"][number], "foodId" | "name" | "brand" | "unit" | "per100"> & { amount: number | null };

/** `/nutrition/recipe-edit`: receta nueva o, con `id`, cambiarla o borrarla. */
export default function RecipeEdit() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const q = useQuery({ queryKey: ["recipes", id], queryFn: () => api.recipes.get(id!), enabled: !!id });
  if (id && !q.data) return q.error ? <Screen><ErrorText error={q.error} /></Screen> : <Loading />;
  return <Form recipe={q.data} />;
}

function Form({ recipe }: { recipe?: Recipe }) {
  const c = useColors();
  const changed = useNutritionChanged();
  const [name, setName] = useState(recipe?.name ?? "");
  const [servings, setServings] = useState<number | null>(recipe?.servings ?? 2);
  const [notes, setNotes] = useState(recipe?.notes ?? "");
  const [items, setItems] = useState<Ingredient[]>(recipe?.items ?? []);
  useEffect(() => {
    waitForIngredient((f, amount) => setItems((l) => [...l, { foodId: f.id, name: f.name, brand: f.brand, unit: f.unit, per100: f.per100, amount }]));
    return () => waitForIngredient(null);
  }, []);
  const save = useMutation({
    mutationFn: () => {
      const input = { name, servings: servings!, notes: notes.trim() || null, items: items.map((i) => ({ foodId: i.foodId, amount: i.amount! })) };
      return recipe ? api.recipes.update(recipe.id, input) : api.recipes.create(input);
    },
    onSuccess: () => {
      changed();
      router.back();
    },
  });
  const remove = useMutation({
    mutationFn: () => api.recipes.remove(recipe!.id),
    onSuccess: () => {
      changed();
      router.dismiss(2);
    },
  });
  const ready = !!name.trim() && !!servings && items.length > 0 && items.every((i) => i.amount);
  const total = sumNutrients(items.map((i) => nutrientsFor(i.per100, i.amount ?? 0, i.unit)));
  return (
    <>
      <Stack.Screen
        options={{
          title: recipe ? "Editar receta" : "Nueva receta",
          headerLeft: () => <HeaderButton title="Cancelar" onPress={() => router.back()} />,
          headerRight: () => <HeaderButton title="Guardar" bold disabled={!ready || save.isPending} onPress={() => save.mutate()} />,
        }}
      />
      <Screen>
        <ErrorText error={save.error ?? remove.error} />
        <Card>
          <TextField label="Nombre" value={name} onChange={setName} />
          <Row><NumField label="Raciones" mode="decimal" value={servings} onChange={setServings} /></Row>
        </Card>
        <ListSection title="Ingredientes" footer="Las cantidades de toda la receta, en crudo si así los pesas.">
          {[
            ...items.map((i, k) => (
              <Row key={`${k}-${i.foodId}`} style={{ paddingLeft: 16, paddingRight: 6, paddingVertical: 6 }}>
                <T numberOfLines={2} style={{ flex: 1 }}>{i.name}</T>
                <Row style={{ width: 112 }}><NumField mode="decimal" suffix={i.unit} value={i.amount} onChange={(v) => setItems((l) => l.map((x, j) => (j === k ? { ...x, amount: v } : x)))} /></Row>
                <Pressable onPress={() => setItems((l) => l.filter((_, j) => j !== k))} style={{ padding: 10 }} accessibilityRole="button" accessibilityLabel={`Quitar ${i.name}`}>
                  <Icon name="xmark" glyph="×" color={c.muted} size={15} />
                </Pressable>
              </Row>
            )),
            <ListRow key="add" label="Añadir ingrediente" tone="accent" onPress={() => router.push({ pathname: "/nutrition/add", params: { pick: "1" } })} />,
          ]}
        </ListSection>
        {items.length > 0 && !!servings && <FourMacros n={scaleNutrients(total, 1 / servings)} title="Por ración, calculado solo" />}
        <Card><TextField label="Preparación (opcional)" multiline value={notes} onChange={setNotes} /></Card>
        {recipe && (
          <ListSection>
            <ListRow
              label="Borrar receta"
              tone="danger"
              onPress={() =>
                Alert.alert("Borrar receta", `¿Borrar «${recipe.name}»? Lo ya apuntado se conserva.`, [
                  { text: "Cancelar", style: "cancel" },
                  { text: "Borrar", style: "destructive", onPress: () => remove.mutate() },
                ])
              }
            />
          </ListSection>
        )}
      </Screen>
    </>
  );
}
