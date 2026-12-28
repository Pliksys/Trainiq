import { kcalMismatch, type Food, type FoodInput, type FoodUnit, type LabelDraft, type Meal } from "@trainiq/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { Alert, View } from "react-native";
import { HeaderButton, n0 } from "../../components/Nutrition";
import { Segmented } from "../../components/Segmented";
import { NumField, TextField, pickFrom } from "../../components/fields";
import { ListRow, ListSection } from "../../components/list";
import { Button, Card, ErrorText, Loading, Row, Screen, T } from "../../components/ui";
import { api } from "../../lib/api";
import { useNutritionChanged } from "../../lib/nutrition";

type Values = Record<"kcal" | "protein" | "carbs" | "fat" | "satFat" | "sugars" | "fiber" | "salt", number | null>;
const NONE: Values = { kcal: null, protein: null, carbs: null, fat: null, satFat: null, sugars: null, fiber: null, salt: null };
const ROWS: [keyof Values, string, string][][] = [
  [["kcal", "Energía", "kcal"], ["protein", "Proteínas", "g"]],
  [["carbs", "Hidratos", "g"], ["fat", "Grasas", "g"]],
  [["sugars", "Azúcares", "g"], ["satFat", "Saturadas", "g"]],
  [["fiber", "Fibra", "g"], ["salt", "Sal", "g"]],
];

/** La foto de la etiqueta, reducida a lo que lee bien la IA. Null si se cancela. */
async function labelPhoto(from: "camera" | "library"): Promise<string | null> {
  if (from === "camera" && !(await ImagePicker.requestCameraPermissionsAsync()).granted) throw new Error("Trainiq no tiene permiso para usar la cámara: actívalo en Ajustes › Apps › Trainiq.");
  const r = await (from === "camera" ? ImagePicker.launchCameraAsync : ImagePicker.launchImageLibraryAsync)({ mediaTypes: ["images"], quality: 1 });
  const asset = r.canceled ? null : r.assets[0];
  if (!asset) return null;
  const k = Math.min(1, 1600 / Math.max(asset.width, asset.height));
  const img = await ImageManipulator.manipulate(asset.uri).resize({ width: Math.round(asset.width * k), height: Math.round(asset.height * k) }).renderAsync();
  const out = await img.saveAsync({ format: SaveFormat.JPEG, compress: 0.85, base64: true });
  if (!out.base64) throw new Error("No se pudo procesar la foto");
  return `data:image/jpeg;base64,${out.base64}`;
}

/** `/nutrition/food-edit`: crea un alimento (`name`, `brand`, `barcode` de partida; `photo=1` empieza por la foto) o, con `id`, lo edita o corrige. */
export default function FoodEdit() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const q = useQuery({ queryKey: ["foods", "one", id], queryFn: () => api.foods.get(id!), enabled: !!id });
  if (id && !q.data) return q.error ? <Screen><ErrorText error={q.error} /></Screen> : <Loading />;
  return <Form food={q.data} />;
}

function Form({ food }: { food?: Food }) {
  const p = useLocalSearchParams<{ name?: string; brand?: string; barcode?: string; date?: string; meal?: Meal; pick?: string; photo?: string }>();
  const qc = useQueryClient();
  const changed = useNutritionChanged();
  const ai = useQuery({ queryKey: ["ai"], queryFn: api.ai.status, staleTime: 300_000 });
  const [name, setName] = useState(food?.name ?? p.name ?? "");
  const [brand, setBrand] = useState(food?.brand ?? p.brand ?? "");
  const [barcode, setBarcode] = useState(food?.barcode ?? p.barcode ?? "");
  const [unit, setUnit] = useState<FoodUnit>(food?.unit ?? "g");
  const [values, setValues] = useState<Values>({ ...NONE, ...food?.per100 });
  const [label, setLabel] = useState(food?.portions[0]?.label ?? "");
  const [amount, setAmount] = useState<number | null>(food?.portions[0]?.amount ?? null);
  const [others, setOthers] = useState(food?.portions.slice(1) ?? []);
  const read = useMutation({
    mutationFn: async (from: "camera" | "library"): Promise<LabelDraft | null> => {
      const image = await labelPhoto(from);
      return image ? api.foods.readLabel(image) : null;
    },
    onSuccess: (d) => {
      if (!d) return;
      if (d.name && !name) setName(d.name);
      if (d.brand && !brand) setBrand(d.brand);
      setUnit(d.unit);
      setValues(d.per100);
      if (d.portions[0]) {
        setLabel(d.portions[0].label);
        setAmount(d.portions[0].amount);
        setOthers(d.portions.slice(1));
      }
    },
  });
  // Desde el escáner, «Fotografiar la etiqueta» abre la cámara directamente (cuando acaba de abrirse esta pantalla:
  // iOS no presenta una ventana mientras otra se está moviendo).
  useEffect(() => {
    if (!p.photo) return;
    const t = setTimeout(() => read.mutate("camera"), 700);
    return () => clearTimeout(t);
  }, []);
  const complete = [values.kcal, values.protein, values.carbs, values.fat].every((v) => v != null);
  const mismatch = complete ? kcalMismatch({ kcal: values.kcal!, protein: values.protein!, carbs: values.carbs!, fat: values.fat! }) : null;
  const ready = !!name.trim() && complete;
  const save = useMutation({
    mutationFn: () => {
      const portions = amount ? [{ label: label.trim() || "1 ración", amount }, ...others] : others;
      const input: FoodInput = { name, brand: brand.trim() || null, barcode: barcode.trim() || null, unit, portions, per100: { ...values, kcal: values.kcal!, protein: values.protein!, carbs: values.carbs!, fat: values.fat! } };
      return food?.own ? api.foods.update(food.id, input) : api.foods.create(input);
    },
    onSuccess: (f) => {
      changed();
      qc.setQueryData(["foods", "one", f.id], f);
      if (food?.own || (!food && !p.meal && !p.pick)) return router.back();
      // Recién creado (o corregido, que es otro alimento): a elegir la cantidad.
      if (food) router.back();
      router.replace({ pathname: "/nutrition/food", params: { id: f.id, ...(p.date ? { date: p.date } : {}), ...(p.meal ? { meal: p.meal } : {}), ...(p.pick ? { pick: p.pick } : {}) } });
    },
  });
  const remove = useMutation({
    mutationFn: () => api.foods.remove(food!.id),
    onSuccess: () => {
      changed();
      router.dismiss(2);
    },
  });
  const title = food?.own ? "Editar alimento" : food ? "Corregir datos" : "Alimento nuevo";
  return (
    <>
      <Stack.Screen
        options={{
          title,
          headerLeft: () => <HeaderButton title="Cancelar" onPress={() => router.back()} />,
          headerRight: () => <HeaderButton title="Guardar" bold disabled={!ready || save.isPending} onPress={() => save.mutate()} />,
        }}
      />
      <Screen>
        {!!ai.data?.available && ai.data.enabled && <Button title={read.isPending ? "Leyendo la etiqueta…" : "Rellenar con una foto de la etiqueta"} loading={read.isPending} kind="plain" onPress={() => pickFrom("Foto de la etiqueta", ["Hacer una foto", "Elegir de la fototeca"], (i) => read.mutate(i ? "library" : "camera"))} />}
        <ErrorText error={read.error ?? save.error ?? remove.error} />
        <Card>
          <TextField label="Nombre" value={name} onChange={setName} />
          <TextField label="Marca (opcional)" value={brand} onChange={setBrand} />
          <TextField label="Código de barras (opcional)" value={barcode} onChange={setBarcode} />
        </Card>
        <Segmented value={unit} onChange={setUnit} options={[["g", "En gramos"], ["ml", "En mililitros"]]} />
        <Card title={`Por 100 ${unit}`} style={{ gap: 12 }}>
          {ROWS.map((r) => (
            <Row key={r[0]![0]} style={{ gap: 12 }}>
              {r.map(([k, l, suffix]) => <NumField key={k} label={l} mode="decimal" suffix={suffix} value={values[k]} onChange={(v) => setValues((x) => ({ ...x, [k]: v }))} />)}
            </Row>
          ))}
          {read.data && <T muted small>Leído de la foto: revísalo antes de guardar.</T>}
          {mismatch != null && <T muted small>Con esos macros saldrían unas {n0(mismatch)} kcal: revisa la etiqueta.</T>}
        </Card>
        <Card title="Porción habitual">
          <Row style={{ gap: 12, alignItems: "flex-start" }}>
            <View style={{ flex: 1 }}><TextField label="Nombre" value={label} onChange={setLabel} placeholder="1 unidad" /></View>
            <NumField label="Cantidad" mode="decimal" suffix={unit} value={amount} onChange={setAmount} />
          </Row>
          <T muted small>Para añadirlo sin escribir la cantidad.</T>
        </Card>
        {food?.own && (
          <ListSection>
            <ListRow
              label="Borrar alimento"
              tone="danger"
              onPress={() =>
                Alert.alert("Borrar alimento", `¿Borrar «${food.name}»? Lo ya apuntado se conserva.`, [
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
