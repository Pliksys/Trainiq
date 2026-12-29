import {
  MEAL_LABELS,
  MEAL_OF,
  MEAL_VERBS,
  addDays,
  entryDetail,
  foldText,
  looksLikeBarcode,
  nutrientsFor,
  usualAmount,
  type EntryItem,
  type Food,
  type Meal,
  type Recipe,
  type Suggestion,
} from "@trainiq/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { TextInput, View } from "react-native";
import { Credit, FoodRow, HeaderButton, Note, SoftButton, n0 } from "../../components/Nutrition";
import { Segmented } from "../../components/Segmented";
import { ListRow, ListSection } from "../../components/list";
import { Button, Card, ErrorText, Loading, Row, Screen, T } from "../../components/ui";
import { api } from "../../lib/api";
import { fmt } from "../../lib/format";
import { useNutritionChanged } from "../../lib/nutrition";
import { useColors } from "../../lib/theme";

/**
 * `/nutrition/add?date&meal`: buscar y añadir a una comida. Con `pick=1`, elige un ingrediente
 * para la receta que se está editando.
 */
export default function Add() {
  const c = useColors();
  const qc = useQueryClient();
  const changed = useNutritionChanged();
  const { date, meal, pick } = useLocalSearchParams<{ date: string; meal: Meal; pick?: string }>();
  const [q, setQ] = useState("");
  const [text, setText] = useState("");
  const [tab, setTab] = useState<"usual" | "recipes" | "mine">(pick ? "mine" : "usual");
  useEffect(() => {
    const t = setTimeout(() => setText(q.trim()), 250);
    return () => clearTimeout(t);
  }, [q]);
  const isCode = looksLikeBarcode(text);
  const found = useQuery({ queryKey: ["foods", "search", text], queryFn: () => api.foods.search(text), enabled: text.length > 1 && !isCode, placeholderData: (p) => p });
  const byCode = useQuery({ queryKey: ["foods", "barcode", text], queryFn: () => api.foods.barcode(text), enabled: isCode, retry: false });
  const recipes = useQuery({ queryKey: ["recipes"], queryFn: api.recipes.list, enabled: !pick });
  const mine = useQuery({ queryKey: ["foods", "mine"], queryFn: api.foods.mine, enabled: tab === "mine" });
  const sugg = useQuery({ queryKey: ["nutrition", "suggestions", meal, date], queryFn: () => api.nutrition.suggestions(meal, date), enabled: !pick });
  const day = useQuery({ queryKey: ["nutrition", "day", date], queryFn: () => api.nutrition.day(date), enabled: !pick });
  const add = useMutation({ mutationFn: (items: EntryItem[]) => api.nutrition.add({ date, meal, items }), onSuccess: changed });

  const openFood = (f: Food) => {
    qc.setQueryData(["foods", "one", f.id], f);
    router.push({ pathname: "/nutrition/food", params: { id: f.id, date, meal, ...(pick ? { pick } : {}) } });
  };
  const openRecipe = (id: string) => router.push({ pathname: "/nutrition/recipe", params: { id, date, meal } });
  const again = (s: Suggestion): EntryItem =>
    s.foodId ? { foodId: s.foodId, amount: s.amount } : s.recipeId ? { recipeId: s.recipeId, servings: s.amount } : { name: s.name, kcal: s.nutrients.kcal, protein: s.nutrients.protein, carbs: s.nutrients.carbs, fat: s.nutrients.fat };
  const suggested = (list: Suggestion[]) =>
    list.map((s) => (
      <FoodRow
        key={s.foodId ?? s.recipeId ?? s.name}
        name={s.name}
        detail={entryDetail(s)}
        kcal={s.nutrients.kcal}
        onOpen={() => (s.foodId ? router.push({ pathname: "/nutrition/food", params: { id: s.foodId, date, meal } }) : s.recipeId ? openRecipe(s.recipeId) : add.mutate([again(s)]))}
        onAdd={() => add.mutateAsync([again(s)])}
      />
    ));
  const foods = (list: Food[]) =>
    list.map((f) => {
      const amount = usualAmount(f);
      return (
        <FoodRow
          key={f.id}
          name={f.name}
          detail={entryDetail({ amount, unit: f.unit, brand: f.brand, portion: f.portions.find((p) => p.amount === amount)?.label })}
          kcal={nutrientsFor(f.per100, amount, f.unit).kcal}
          onOpen={() => openFood(f)}
          onAdd={pick ? undefined : () => add.mutateAsync([{ foodId: f.id, amount }])}
        />
      );
    });
  const recipeRows = (list: Recipe[]) =>
    list.map((r) => <FoodRow key={r.id} name={r.name} detail="Receta · 1 ración" kcal={r.perServing.kcal} onOpen={() => openRecipe(r.id)} onAdd={() => add.mutateAsync([{ recipeId: r.id, servings: 1 }])} />);

  const matching = pick ? [] : (recipes.data ?? []).filter((r) => foldText(r.name).includes(foldText(text)));
  const s = sugg.data;
  const repeat = s?.repeat;
  const now = day.data?.meals.find((m) => m.meal === meal);
  const create = (p: { name?: string; brand?: string; barcode?: string }) => router.push({ pathname: "/nutrition/food-edit", params: { ...p, date, meal, ...(pick ? { pick } : {}) } });

  return (
    <>
      <Stack.Screen options={{ title: pick ? "Ingrediente" : day.data && date !== day.data.today ? `${MEAL_LABELS[meal]}, ${fmt.weekdayShort(date)} ${fmt.short(date)}` : MEAL_LABELS[meal], headerRight: () => <HeaderButton title={pick ? "Cancelar" : "Listo"} bold={!pick} onPress={() => router.back()} /> }} />
      <Screen>
        <TextInput
          value={q}
          onChangeText={setQ}
          placeholder="Nombre o código de barras"
          placeholderTextColor={c.muted}
          clearButtonMode="while-editing"
          autoCorrect={false}
          returnKeyType="search"
          accessibilityLabel="Buscar alimento, receta o código de barras"
          style={{ backgroundColor: c.panel, color: c.text, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, fontSize: 17 }}
        />
        <Row><SoftButton icon="barcode.viewfinder" glyph="▥" title="Escanear código de barras" onPress={() => router.push({ pathname: "/nutrition/scan", params: { date, meal, ...(pick ? { pick } : {}) } })} /></Row>
        {!!now?.entries.length && !!day.data && (
          <T muted small style={{ paddingHorizontal: 16 }}>
            Llevas {n0(now.kcal)} kcal en {MEAL_OF[meal]}. {day.data.left.kcal >= 0 ? `Te quedan ${n0(day.data.left.kcal)} del día.` : `${n0(-day.data.left.kcal)} por encima del objetivo del día.`}
          </T>
        )}
        <ErrorText error={add.error ?? (text.length > 1 ? (found.error ?? byCode.error) : (sugg.error ?? mine.error))} />
        {text.length > 1 ? (
          isCode ? (
            byCode.isLoading ? <Loading /> : byCode.data?.food ? <ListSection>{foods([byCode.data.food])}</ListSection> : byCode.data ? (
              <Card style={{ gap: 12 }}>
                <T bold>{byCode.data.draft?.name ? `«${byCode.data.draft.name}» está en Open Food Facts, pero sin sus valores` : "Este producto no está"}</T>
                <T muted>Añádelo una vez y la próxima lo reconocerá.</T>
                <Button title="Añadir producto" kind="brand" onPress={() => create({ barcode: byCode.data!.barcode, name: byCode.data!.draft?.name ?? undefined, brand: byCode.data!.draft?.brand ?? undefined })} />
              </Card>
            ) : null
          ) : (
            <>
              {(matching.length > 0 || !!found.data?.length) && <ListSection>{[...recipeRows(matching), ...foods(found.data ?? [])]}</ListSection>}
              {found.isLoading && <Loading />}
              {found.data && !found.data.length && !matching.length && <Note>Nada con ese nombre. Si es un producto de marca, escanea su código de barras o escribe los números.</Note>}
            </>
          )
        ) : (
          <>
            {!pick && <Segmented value={tab} onChange={setTab} options={[["usual", "Habituales"], ["recipes", "Recetas"], ["mine", "Míos"]]} />}
            {tab === "usual" && s && (
              <>
                {s.usual.length > 0 && <ListSection title={`Sueles ${MEAL_VERBS[meal]}`}>{suggested(s.usual)}</ListSection>}
                {repeat && (
                  <ListSection title="Repetir">
                    <FoodRow
                      name={`${MEAL_LABELS[meal]} ${repeat.date === addDays(date, -1) ? "del día anterior" : `del ${fmt.day(repeat.date)}`}`}
                      detail={repeat.items.map((i) => i.name).join(", ")}
                      kcal={repeat.kcal}
                      onOpen={() => add.mutate(repeat.items.map(again))}
                      onAdd={() => add.mutateAsync(repeat.items.map(again))}
                    />
                  </ListSection>
                )}
                {s.recent.length > 0 && <ListSection title="Recientes">{suggested(s.recent)}</ListSection>}
                {!s.usual.length && !s.recent.length && <Note>Busca un alimento para empezar. Lo que repitas en {MEAL_OF[meal]} saldrá aquí.</Note>}
              </>
            )}
            {tab === "recipes" && (
              <>
                {recipes.data?.length ? <ListSection>{recipeRows(recipes.data)}</ListSection> : <Note>Aún no tienes recetas.</Note>}
                <ListSection><ListRow label="Nueva receta" tone="accent" onPress={() => router.push("/nutrition/recipe-edit")} /></ListSection>
              </>
            )}
            {tab === "mine" && (mine.data?.length ? <ListSection title={pick ? "Míos" : undefined}>{foods(mine.data)}</ListSection> : <Note>{pick ? "Busca el ingrediente por su nombre o su código de barras." : "Aquí salen los alimentos que crees o corrijas."}</Note>)}
          </>
        )}
        <ListSection><ListRow label="Crear alimento" tone="accent" onPress={() => create({ name: text && !isCode ? text : undefined })} /></ListSection>
        <View><Credit /></View>
      </Screen>
    </>
  );
}
