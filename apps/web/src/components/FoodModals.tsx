import {
  MEAL_LABELS,
  MEAL_OF,
  MEAL_TO,
  MEAL_VERBS,
  MEALS,
  addDays,
  amountChoices,
  amountLabel,
  entryDetail,
  foldText,
  kcalMismatch,
  kcalOfMacros,
  looksLikeBarcode,
  nutrientsFor,
  scaleNutrients,
  sumNutrients,
  usualAmount,
  type DiaryEntry,
  type EntryItem,
  type Food,
  type FoodInput,
  type FoodUnit,
  type LabelDraft,
  type Meal,
  type NutritionTargets,
  type Recipe,
  type Suggestion,
} from "@trainiq/core";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { api } from "../api";
import { Icon } from "./Icon";
import { NumberInput } from "./inputs";
import { ListField, ListGroup } from "./List";
import { FourMacros, MACROS, n0, n1, useNutritionChanged } from "./Nutrition";
import { ErrorText, Loading, Modal, fmt } from "./ui";

/** Espera a que se deje de escribir. */
function useSettled<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

export function MealPicker({ value, onChange }: { value: Meal; onChange: (m: Meal) => void }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value as Meal)} aria-label="Comida">
      {MEALS.map((m) => <option key={m} value={m}>{MEAL_LABELS[m]}</option>)}
    </select>
  );
}

/** Fila de un alimento o receta: el nombre abre el detalle y el «+» lo añade tal cual. */
function FoodRow({ name, detail, kcal, onOpen, onAdd }: { name: string; detail: string; kcal: number; onOpen: () => void; onAdd?: () => Promise<unknown> }) {
  const [state, setState] = useState<"idle" | "busy" | "done">("idle");
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const add = async () => {
    setState("busy");
    try {
      await onAdd!();
      setState("done");
      timer.current = setTimeout(() => setState("idle"), 1500);
    } catch {
      setState("idle");
    }
  };
  return (
    <div className="nu-food">
      <button type="button" onClick={onOpen}>{name}<small>{detail}</small></button>
      <span className="nu-kcal">{n0(kcal)}</span>
      {onAdd && (
        <button type="button" className={`nu-plus${state === "done" ? " done" : ""}`} disabled={state === "busy"} onClick={() => void add()} aria-label={state === "done" ? `${name}: añadido` : `Añadir ${name}`}>
          <Icon name={state === "done" ? "check" : "plus"} />
        </button>
      )}
    </div>
  );
}

const Rows = ({ title, children }: { title?: string; children: ReactNode }) => (
  <section>
    {title && <h3 className="list-title">{title}</h3>}
    <div className="list-group">{children}</div>
  </section>
);

const foodDetail = (f: Food) => {
  const amount = usualAmount(f);
  return entryDetail({ amount, unit: f.unit, brand: f.brand, portion: f.portions.find((p) => p.amount === amount)?.label });
};

export function Credit() {
  return (
    <p className="nu-credit" style={{ margin: 0 }}>
      Datos de <a href="https://ciqual.anses.fr/" target="_blank" rel="noreferrer">Ciqual 2020 (ANSES)</a> y <a href="https://es.openfoodfacts.org/" target="_blank" rel="noreferrer">Open Food Facts</a> (ODbL).
    </p>
  );
}

type Dialog = { kind: "food"; food: Food } | { kind: "recipe"; recipe: Recipe } | { kind: "new"; initial: FoodDraft } | null;

/**
 * Buscar y añadir: a una comida del diario o, con `onPick`, como ingrediente de una receta.
 * Sin escribir nada salen los habituales de esa comida.
 */
export function AddFoodModal({ date, meal: initial, onClose, onPick }: { date: string; meal: Meal; onClose: () => void; onPick?: (f: Food, amount: number) => void }) {
  const changed = useNutritionChanged();
  const [meal, setMeal] = useState(initial);
  const [q, setQ] = useState("");
  const [tab, setTab] = useState<"usual" | "recipes" | "mine">(onPick ? "mine" : "usual");
  const [dialog, setDialog] = useState<Dialog>(null);
  const text = useSettled(q.trim(), 250);
  const isCode = looksLikeBarcode(text);
  const found = useQuery({ queryKey: ["foods", "search", text], queryFn: () => api.foods.search(text), enabled: text.length > 1 && !isCode, placeholderData: (p) => p });
  const byCode = useQuery({ queryKey: ["foods", "barcode", text], queryFn: () => api.foods.barcode(text), enabled: isCode, retry: false });
  const recipes = useQuery({ queryKey: ["recipes"], queryFn: api.recipes.list, enabled: !onPick });
  const mine = useQuery({ queryKey: ["foods", "mine"], queryFn: api.foods.mine, enabled: tab === "mine" });
  const sugg = useQuery({ queryKey: ["nutrition", "suggestions", meal, date], queryFn: () => api.nutrition.suggestions(meal, date), enabled: !onPick });
  const add = useMutation({ mutationFn: (items: EntryItem[]) => api.nutrition.add({ date, meal, items }), onSuccess: changed });
  const open = useMutation({
    mutationFn: async (s: { foodId: string | null; recipeId: string | null }): Promise<Dialog> =>
      s.foodId ? { kind: "food", food: await api.foods.get(s.foodId) } : s.recipeId ? { kind: "recipe", recipe: await api.recipes.get(s.recipeId) } : null,
    onSuccess: setDialog,
  });

  const again = (s: Suggestion): EntryItem =>
    s.foodId ? { foodId: s.foodId, amount: s.amount } : s.recipeId ? { recipeId: s.recipeId, servings: s.amount } : { name: s.name, kcal: s.nutrients.kcal, protein: s.nutrients.protein, carbs: s.nutrients.carbs, fat: s.nutrients.fat };
  const suggested = (list: Suggestion[]) =>
    list.map((s) => <FoodRow key={s.foodId ?? s.recipeId ?? s.name} name={s.name} detail={entryDetail(s)} kcal={s.nutrients.kcal} onOpen={() => open.mutate(s)} onAdd={() => add.mutateAsync([again(s)])} />);
  const foods = (list: Food[]) =>
    list.map((f) => (
      <FoodRow
        key={f.id}
        name={f.name}
        detail={foodDetail(f)}
        kcal={nutrientsFor(f.per100, usualAmount(f), f.unit).kcal}
        onOpen={() => setDialog({ kind: "food", food: f })}
        onAdd={onPick ? undefined : () => add.mutateAsync([{ foodId: f.id, amount: usualAmount(f) }])}
      />
    ));
  const recipeRows = (list: Recipe[]) =>
    list.map((r) => <FoodRow key={r.id} name={r.name} detail="Receta · 1 ración" kcal={r.perServing.kcal} onOpen={() => setDialog({ kind: "recipe", recipe: r })} onAdd={() => add.mutateAsync([{ recipeId: r.id, servings: 1 }])} />);
  const matching = onPick ? [] : (recipes.data ?? []).filter((r) => foldText(r.name).includes(foldText(text)));
  const s = sugg.data;
  const repeat = s?.repeat;

  return (
    <Modal title={onPick ? "Añadir ingrediente" : `Añadir ${MEAL_TO[meal]}`} onClose={onClose} narrow actions={onPick ? undefined : <MealPicker value={meal} onChange={setMeal} />}>
      <div className="nu-foods">
        <input autoFocus type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nombre o código de barras" aria-label="Buscar alimento, receta o código de barras" />
        {text.length > 1 ? (
          isCode ? (
            byCode.isLoading ? <Loading /> : byCode.data?.food ? <Rows>{foods([byCode.data.food])}</Rows> : byCode.data ? (
              <div className="stack" style={{ gap: 10 }}>
                <span>{byCode.data.draft?.name ? `«${byCode.data.draft.name}» está en Open Food Facts, pero sin sus valores.` : "Este producto no está."} <span className="muted">Añádelo una vez y la próxima lo reconocerá.</span></span>
                <div><button type="button" className="primary" onClick={() => setDialog({ kind: "new", initial: { barcode: byCode.data!.barcode, name: byCode.data!.draft?.name, brand: byCode.data!.draft?.brand } })}>Añadir producto</button></div>
              </div>
            ) : null
          ) : (
            <>
              {(matching.length > 0 || !!found.data?.length) && <Rows>{recipeRows(matching)}{foods(found.data ?? [])}</Rows>}
              {found.data && !found.data.length && !matching.length && (
                <span className="muted">Nada con ese nombre. Si es un producto de marca, escribe los números de su código de barras.</span>
              )}
            </>
          )
        ) : (
          <>
            {!onPick && (
              <div className="segmented" role="group" aria-label="Qué ver" style={{ alignSelf: "flex-start" }}>
                {([["usual", "Habituales"], ["recipes", "Recetas"], ["mine", "Míos"]] as const).map(([k, l]) => (
                  <button key={k} type="button" className={tab === k ? "on" : undefined} aria-pressed={tab === k} onClick={() => setTab(k)}>{l}</button>
                ))}
              </div>
            )}
            {tab === "usual" && s && (
              <>
                {s.usual.length > 0 && <Rows title={`Sueles ${MEAL_VERBS[meal]}`}>{suggested(s.usual)}</Rows>}
                {repeat && (
                  <Rows title="Repetir">
                    <FoodRow
                      name={`${MEAL_LABELS[meal]} ${repeat.date === addDays(date, -1) ? "del día anterior" : `del ${fmt.date(repeat.date, { weekday: "long", day: "numeric" })}`}`}
                      detail={repeat.items.map((i) => i.name).join(", ")}
                      kcal={repeat.kcal}
                      onOpen={() => add.mutate(repeat.items.map(again))}
                      onAdd={() => add.mutateAsync(repeat.items.map(again))}
                    />
                  </Rows>
                )}
                {s.recent.length > 0 && <Rows title="Recientes">{suggested(s.recent)}</Rows>}
                {!s.usual.length && !s.recent.length && <span className="muted">Busca un alimento para empezar. Lo que repitas en {MEAL_OF[meal]} saldrá aquí.</span>}
              </>
            )}
            {tab === "recipes" && (recipes.data?.length ? <Rows>{recipeRows(recipes.data)}</Rows> : <span className="muted">Aún no tienes recetas. Créalas en la pestaña Recetas.</span>)}
            {tab === "mine" && (mine.data?.length ? <Rows title={onPick ? "Míos" : undefined}>{foods(mine.data)}</Rows> : onPick ? <span className="muted">Busca el ingrediente por su nombre o su código de barras.</span> : <span className="muted">Aquí salen los alimentos que crees o corrijas.</span>)}
          </>
        )}
        <ErrorText error={add.error ?? open.error ?? found.error ?? byCode.error} />
        <div className="row">
          <button type="button" onClick={() => setDialog({ kind: "new", initial: { name: text && !isCode ? text : undefined } })}><Icon name="plus" /> Crear alimento</button>
        </div>
        <Credit />
      </div>
      {dialog?.kind === "food" && (
        <FoodModal
          food={dialog.food}
          action={onPick ? "Añadir ingrediente" : `Añadir ${MEAL_TO[meal]}`}
          onAdd={async (amount) => {
            if (onPick) onPick(dialog.food, amount);
            else await add.mutateAsync([{ foodId: dialog.food.id, amount }]);
            onClose();
          }}
          onFixed={(food) => setDialog({ kind: "food", food })}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === "recipe" && <RecipeModal recipe={dialog.recipe} date={date} meal={meal} onLogged={onClose} onClose={() => setDialog(null)} />}
      {dialog?.kind === "new" && <FoodForm initial={dialog.initial} onSaved={(food) => setDialog({ kind: "food", food })} onClose={() => setDialog(null)} />}
    </Modal>
  );
}

const SOURCE = { ciqual: "Ciqual", off: "Open Food Facts", own: "Tuyo" } as const;

/** Un alimento con la cantidad que se va a añadir. */
export function FoodModal({ food, action, onAdd, onFixed, onClose }: { food: Food; action?: string; onAdd?: (amount: number) => Promise<unknown>; onFixed: (f: Food) => void; onClose: () => void }) {
  const [amount, setAmount] = useState<number | null>(usualAmount(food));
  const [editing, setEditing] = useState(false);
  const save = useMutation({ mutationFn: () => onAdd!(amount!) });
  const n = nutrientsFor(food.per100, Math.max(0, amount ?? 0), food.unit);
  const extra = [n.fiber != null && `Fibra ${n1(n.fiber)} g`, n.sugars != null && `azúcares ${n1(n.sugars)} g`, n.satFat != null && `saturadas ${n1(n.satFat)} g`, n.salt != null && `sal ${(Math.round(n.salt * 100) / 100).toLocaleString("es-ES")} g`].filter(Boolean).join(" · ");
  return (
    <Modal title={food.name} onClose={onClose} narrow>
      <form className="stack" style={{ gap: 16 }} onSubmit={(e) => { e.preventDefault(); if (onAdd && amount) save.mutate(); }}>
        <span className="muted" style={{ marginTop: -12 }}>{[food.brand, SOURCE[food.source]].filter(Boolean).join(" · ")}</span>
        <FourMacros n={n} />
        {extra && <span className="muted small" style={{ textAlign: "center" }}>{extra}</span>}
        <div className="nu-chips">
          {amountChoices(food).map((c) => {
            const plain = amountLabel(c.amount, food.unit);
            return <button key={c.amount} type="button" className={amount === c.amount ? "on" : undefined} aria-pressed={amount === c.amount} onClick={() => setAmount(c.amount)}>{c.label === plain ? plain : `${c.label} · ${plain}`}</button>;
          })}
        </div>
        <ListGroup><ListField label="Cantidad" suffix={food.unit}><NumberInput step={0.1} value={amount} onChange={setAmount} /></ListField></ListGroup>
        <ErrorText error={save.error} />
        <div className="row">
          {onAdd && <button className="primary" disabled={!(amount! > 0) || save.isPending}>{action}</button>}
          <div className="spacer" />
          <button type="button" className="ghost" onClick={() => setEditing(true)}>{food.own ? "Editar" : "Corregir datos"}</button>
        </div>
      </form>
      {editing && <FoodForm food={food} onSaved={(f) => { setEditing(false); onFixed(f); }} onDeleted={onClose} onClose={() => setEditing(false)} />}
    </Modal>
  );
}

interface FoodDraft {
  name?: string | null;
  brand?: string | null;
  barcode?: string | null;
}

type Values = Record<"kcal" | "protein" | "carbs" | "fat" | "satFat" | "sugars" | "fiber" | "salt", number | null>;
const NONE: Values = { kcal: null, protein: null, carbs: null, fat: null, satFat: null, sugars: null, fiber: null, salt: null };
const VALUE_LABELS: [keyof Values, string, string][] = [["kcal", "Energía", "kcal"], ["protein", "Proteínas", "g"], ["carbs", "Hidratos", "g"], ["fat", "Grasas", "g"], ["satFat", "Saturadas", "g"], ["sugars", "Azúcares", "g"], ["fiber", "Fibra", "g"], ["salt", "Sal", "g"]];

/** Reduce la foto a lo que lee bien la IA y la devuelve como JPEG en data URL. */
export async function labelJpeg(file: File): Promise<string> {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bmp.width * k);
  canvas.height = Math.round(bmp.height * k);
  const g = canvas.getContext("2d");
  if (!g) throw new Error("No se pudo procesar la imagen");
  g.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close();
  return canvas.toDataURL("image/jpeg", 0.85);
}

/**
 * Crear un alimento o editar uno propio. Uno que no es suyo se guarda como copia propia con el
 * mismo código de barras: es su corrección. La foto de la etiqueta rellena los datos.
 */
export function FoodForm({ food, initial = {}, onSaved, onDeleted, onClose }: { food?: Food; initial?: FoodDraft; onSaved: (f: Food) => void; onDeleted?: () => void; onClose: () => void }) {
  const changed = useNutritionChanged();
  const ai = useQuery({ queryKey: ["ai"], queryFn: api.ai.status, staleTime: 300_000 });
  const [name, setName] = useState(food?.name ?? initial.name ?? "");
  const [brand, setBrand] = useState(food?.brand ?? initial.brand ?? "");
  const [barcode, setBarcode] = useState(food?.barcode ?? initial.barcode ?? "");
  const [unit, setUnit] = useState<FoodUnit>(food?.unit ?? "g");
  const [values, setValues] = useState<Values>({ ...NONE, ...food?.per100 });
  const [portions, setPortions] = useState(food?.portions ?? []);
  const file = useRef<HTMLInputElement>(null);
  const read = useMutation({
    mutationFn: async (f: File) => api.foods.readLabel(await labelJpeg(f)),
    onSuccess: (d: LabelDraft) => {
      if (d.name && !name) setName(d.name);
      if (d.brand && !brand) setBrand(d.brand);
      setUnit(d.unit);
      setValues(d.per100);
      if (d.portions.length) setPortions(d.portions);
    },
  });
  const serving = portions[0] ?? null;
  const ready = !!name.trim() && [values.kcal, values.protein, values.carbs, values.fat].every((v) => v != null);
  const mismatch = ready ? kcalMismatch({ kcal: values.kcal!, protein: values.protein!, carbs: values.carbs!, fat: values.fat! }) : null;
  const save = useMutation({
    mutationFn: () => {
      const input: FoodInput = { name, brand: brand || null, barcode: barcode.trim() || null, unit, portions, per100: { ...values, kcal: values.kcal!, protein: values.protein!, carbs: values.carbs!, fat: values.fat! } };
      return food?.own ? api.foods.update(food.id, input) : api.foods.create(input);
    },
    onSuccess: (f) => {
      changed();
      onSaved(f);
    },
  });
  const remove = useMutation({
    mutationFn: () => api.foods.remove(food!.id),
    onSuccess: () => {
      changed();
      onDeleted?.();
    },
  });
  const canRead = !!ai.data?.available && ai.data.enabled;
  return (
    <Modal title={food?.own ? "Editar alimento" : food ? "Corregir datos" : "Alimento nuevo"} onClose={onClose} narrow>
      <form className="stack" style={{ gap: 16 }} onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        {canRead && (
          <>
            <button type="button" onClick={() => file.current?.click()} disabled={read.isPending} style={{ justifyContent: "center" }}>
              <Icon name="camera" /> {read.isPending ? "Leyendo la etiqueta…" : "Rellenar con una foto de la etiqueta"}
            </button>
            <input ref={file} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) read.mutate(f); e.target.value = ""; }} />
          </>
        )}
        <ErrorText error={read.error} />
        <ListGroup>
          <ListField label="Nombre"><input required maxLength={120} value={name} onChange={(e) => setName(e.target.value)} /></ListField>
          <ListField label="Marca"><input maxLength={80} value={brand} placeholder="Opcional" onChange={(e) => setBrand(e.target.value)} /></ListField>
          <ListField label="Código de barras"><input inputMode="numeric" value={barcode} placeholder="Opcional" onChange={(e) => setBarcode(e.target.value)} /></ListField>
          <div className="list-row">
            <span className="label">Se mide en</span>
            <span className="value">
              <span className="segmented">
                {(["g", "ml"] as const).map((u) => <button key={u} type="button" className={unit === u ? "on" : undefined} aria-pressed={unit === u} onClick={() => setUnit(u)}>{u === "g" ? "gramos" : "mililitros"}</button>)}
              </span>
            </span>
          </div>
        </ListGroup>
        <ListGroup
          title={`Por 100 ${unit}`}
          footer={read.isSuccess ? "Leído de la foto: revísalo antes de guardar." : mismatch != null ? `Con esos macros saldrían unas ${n0(mismatch)} kcal: revisa la etiqueta.` : undefined}
        >
          {VALUE_LABELS.map(([k, label, suffix], i) => (
            <ListField key={k} label={label} suffix={suffix}><NumberInput step={0.01} placeholder={i > 3 ? "Opcional" : undefined} value={values[k]} onChange={(v) => setValues((x) => ({ ...x, [k]: v }))} /></ListField>
          ))}
        </ListGroup>
        <ListGroup title="Porción habitual" footer="Para añadirlo sin escribir la cantidad.">
          <ListField label="Nombre"><input maxLength={60} placeholder="1 unidad, 1 ración…" value={serving?.label ?? ""} onChange={(e) => setPortions((p) => (e.target.value || p[0]?.amount ? [{ label: e.target.value, amount: p[0]?.amount ?? 0 }, ...p.slice(1)] : p.slice(1)))} /></ListField>
          <ListField label="Cantidad" suffix={unit}><NumberInput step={0.1} placeholder="Opcional" value={serving?.amount || null} onChange={(v) => setPortions((p) => (v || p[0]?.label ? [{ label: p[0]?.label || "1 ración", amount: v ?? 0 }, ...p.slice(1)] : p.slice(1)))} /></ListField>
        </ListGroup>
        <ErrorText error={save.error ?? remove.error} />
        <div className="row">
          <button className="primary" disabled={!ready || save.isPending || portions.some((p) => !p.amount || !p.label.trim())}>Guardar</button>
          <div className="spacer" />
          {food?.own && <button type="button" className="ghost danger" disabled={remove.isPending} onClick={() => confirm(`¿Borrar «${food.name}»? Lo ya apuntado se conserva.`) && remove.mutate()}>Borrar</button>}
        </div>
      </form>
    </Modal>
  );
}

/** Cambiar o quitar algo apuntado. */
export function EntryModal({ entry, onClose }: { entry: DiaryEntry; onClose: () => void }) {
  const changed = useNutritionChanged();
  const [amount, setAmount] = useState<number | null>(entry.amount);
  const [meal, setMeal] = useState(entry.meal);
  const food = useQuery({ queryKey: ["foods", "one", entry.foodId], queryFn: () => api.foods.get(entry.foodId!), enabled: !!entry.foodId, retry: false });
  const done = () => {
    changed();
    onClose();
  };
  const save = useMutation({ mutationFn: () => api.nutrition.update(entry.id, { amount: amount!, meal }), onSuccess: done });
  const remove = useMutation({ mutationFn: () => api.nutrition.remove(entry.id), onSuccess: done });
  const busy = save.isPending || remove.isPending;
  return (
    <Modal title={entry.name} onClose={onClose} narrow>
      <form className="stack" style={{ gap: 16 }} onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <FourMacros n={scaleNutrients(entry.nutrients, Math.max(0, amount ?? 0) / entry.amount)} />
        {food.data && (
          <div className="nu-chips">
            {amountChoices({ ...food.data, lastAmount: null }).map((c) => {
              const plain = amountLabel(c.amount, food.data.unit);
              return <button key={c.amount} type="button" className={amount === c.amount ? "on" : undefined} aria-pressed={amount === c.amount} onClick={() => setAmount(c.amount)}>{c.label === plain ? plain : `${c.label} · ${plain}`}</button>;
            })}
          </div>
        )}
        <ListGroup>
          <ListField label={entry.unit === "serving" ? "Raciones" : "Cantidad"} suffix={entry.unit === "serving" ? undefined : entry.unit}><NumberInput step={0.1} value={amount} onChange={setAmount} /></ListField>
          <ListField label="Comida"><MealPicker value={meal} onChange={setMeal} /></ListField>
        </ListGroup>
        <ErrorText error={save.error ?? remove.error} />
        <div className="row">
          <button className="primary" disabled={!(amount! > 0) || busy}>Guardar</button>
          <div className="spacer" />
          <button type="button" className="ghost danger" disabled={busy} onClick={() => remove.mutate()}>Quitar</button>
        </div>
      </form>
    </Modal>
  );
}

/** Receta: valores por ración, ingredientes y raciones que se apuntan. */
export function RecipeModal({ recipe: r, date, meal: initial, onLogged, onClose }: { recipe: Recipe; date: string; meal: Meal; onLogged: () => void; onClose: () => void }) {
  const changed = useNutritionChanged();
  const [servings, setServings] = useState<number | null>(1);
  const [meal, setMeal] = useState(initial);
  const [editing, setEditing] = useState(false);
  const add = useMutation({
    mutationFn: () => api.nutrition.add({ date, meal, items: [{ recipeId: r.id, servings: servings! }] }),
    onSuccess: () => {
      changed();
      onLogged();
    },
  });
  if (editing) return <RecipeForm recipe={r} date={date} onSaved={onClose} onClose={() => setEditing(false)} />;
  return (
    <Modal title={r.name} onClose={onClose} narrow actions={<button type="button" className="ghost" onClick={() => setEditing(true)}>Editar</button>}>
      <form className="stack" style={{ gap: 16 }} onSubmit={(e) => { e.preventDefault(); add.mutate(); }}>
        <span className="muted" style={{ marginTop: -12 }}>{amountLabel(r.servings, "serving")} · {n0(r.total.kcal)} kcal en total</span>
        <FourMacros n={r.perServing} />
        <span className="muted small" style={{ textAlign: "center", marginTop: -8 }}>por ración</span>
        <ListGroup title="Ingredientes">
          {r.items.map((i, k) => <div key={k} className="list-row"><span className="label" style={{ flexShrink: 1 }}>{i.name}</span><span className="value">{amountLabel(i.amount, i.unit)} · {n0(i.nutrients.kcal)} kcal</span></div>)}
        </ListGroup>
        {r.notes && <div><h3 className="list-title">Preparación</h3><div style={{ whiteSpace: "pre-wrap" }}>{r.notes}</div></div>}
        <ListGroup>
          <ListField label="Raciones"><NumberInput step={0.5} value={servings} onChange={setServings} /></ListField>
          <ListField label="Comida"><MealPicker value={meal} onChange={setMeal} /></ListField>
        </ListGroup>
        <ErrorText error={add.error} />
        <div><button className="primary" disabled={!servings || add.isPending}>Añadir {MEAL_TO[meal]}</button></div>
      </form>
    </Modal>
  );
}

type Ingredient = Pick<Recipe["items"][number], "foodId" | "name" | "brand" | "unit" | "per100"> & { amount: number | null };

export function RecipeForm({ recipe, date, onSaved, onClose }: { recipe?: Recipe; date: string; onSaved: () => void; onClose: () => void }) {
  const changed = useNutritionChanged();
  const [name, setName] = useState(recipe?.name ?? "");
  const [servings, setServings] = useState<number | null>(recipe?.servings ?? 2);
  const [notes, setNotes] = useState(recipe?.notes ?? "");
  const [items, setItems] = useState<Ingredient[]>(recipe?.items ?? []);
  const [picking, setPicking] = useState(false);
  const done = () => {
    changed();
    onSaved();
  };
  const save = useMutation({
    mutationFn: () => {
      const input = { name, servings: servings!, notes: notes || null, items: items.map((i) => ({ foodId: i.foodId, amount: i.amount! })) };
      return recipe ? api.recipes.update(recipe.id, input) : api.recipes.create(input);
    },
    onSuccess: done,
  });
  const remove = useMutation({ mutationFn: () => api.recipes.remove(recipe!.id), onSuccess: done });
  const total = sumNutrients(items.map((i) => nutrientsFor(i.per100, Math.max(0, i.amount ?? 0), i.unit)));
  return (
    <Modal title={recipe ? "Editar receta" : "Nueva receta"} onClose={onClose} narrow>
      <form className="stack" style={{ gap: 16 }} onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <ListGroup>
          <ListField label="Nombre"><input required maxLength={120} value={name} onChange={(e) => setName(e.target.value)} /></ListField>
          <ListField label="Raciones"><NumberInput step={0.5} value={servings} onChange={setServings} /></ListField>
        </ListGroup>
        <ListGroup title="Ingredientes" footer="Las cantidades de toda la receta, en crudo si así los pesas.">
          {items.map((i, k) => (
            <div key={k} className="list-row">
              <span className="label" style={{ flex: 1, minWidth: 0, overflowWrap: "anywhere" }}>{i.name}</span>
              <span className="value" style={{ flex: "0 0 80px" }}><NumberInput step={0.1} value={i.amount} onChange={(v) => setItems((l) => l.map((x, j) => (j === k ? { ...x, amount: v } : x)))} /></span>
              <span className="muted">{i.unit}</span>
              <button type="button" className="ghost" style={{ padding: 4 }} aria-label={`Quitar ${i.name}`} onClick={() => setItems((l) => l.filter((_, j) => j !== k))}><Icon name="x" /></button>
            </div>
          ))}
          <button type="button" className="list-row accent" onClick={() => setPicking(true)}><Icon name="plus" /> Añadir ingrediente</button>
        </ListGroup>
        {items.length > 0 && servings! > 0 && (
          <>
            <FourMacros n={scaleNutrients(total, 1 / servings!)} />
            <span className="muted small" style={{ textAlign: "center", marginTop: -8 }}>por ración</span>
          </>
        )}
        <label className="field">Preparación<textarea rows={4} maxLength={5000} placeholder="Pasos o notas (opcional)" value={notes} onChange={(e) => setNotes(e.target.value)} /></label>
        <ErrorText error={save.error ?? remove.error} />
        <div className="row">
          <button className="primary" disabled={!name.trim() || !servings || !items.length || items.some((i) => !i.amount) || save.isPending}>Guardar</button>
          <div className="spacer" />
          {recipe && <button type="button" className="ghost danger" disabled={remove.isPending} onClick={() => confirm(`¿Borrar «${recipe.name}»? Lo ya apuntado se conserva.`) && remove.mutate()}>Borrar</button>}
        </div>
      </form>
      {picking && <AddFoodModal date={date} meal="lunch" onClose={() => setPicking(false)} onPick={(f, amount) => setItems((l) => [...l, { foodId: f.id, name: f.name, brand: f.brand, unit: f.unit, per100: f.per100, amount }])} />}
    </Modal>
  );
}

/** Objetivo de cada día y si se suma lo que se gasta entrenando. */
export function TargetsModal({ targets, onClose }: { targets: NutritionTargets & { suggested: boolean }; onClose: () => void }) {
  const changed = useNutritionChanged();
  const [g, setG] = useState<{ protein: number | null; carbs: number | null; fat: number | null }>({ protein: targets.protein, carbs: targets.carbs, fat: targets.fat });
  const [addTraining, setAdd] = useState(targets.addTraining);
  const [trainingMacro, setMacro] = useState(targets.trainingMacro);
  const done = () => {
    changed();
    onClose();
  };
  const grams = { protein: Math.round(g.protein ?? 0), carbs: Math.round(g.carbs ?? 0), fat: Math.round(g.fat ?? 0) };
  const kcal = kcalOfMacros(grams);
  const share = { protein: grams.protein * 4, carbs: grams.carbs * 4, fat: grams.fat * 9 };
  const save = useMutation({ mutationFn: () => api.nutrition.setTargets({ ...grams, addTraining, trainingMacro }), onSuccess: done });
  const reset = useMutation({ mutationFn: () => api.nutrition.setTargets(null), onSuccess: done });
  return (
    <Modal title="Objetivos" onClose={onClose} narrow>
      <form className="stack" style={{ gap: 16 }} onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <ListGroup title="Objetivo de cada día" footer={targets.suggested ? "Propuesta a partir de tu peso para un día sin entrenar. Cambia los gramos y las calorías se recalculan." : "Cambia los gramos y las calorías se recalculan."}>
          <div className="list-row"><strong className="label">Calorías</strong><strong className="value" style={{ color: "var(--text)" }}>{n0(kcal)} kcal</strong></div>
          {MACROS.map((m) => (
            <label key={m.key} className="list-row">
              <span className="label"><i className={`nu-key nu-${m.key}`} />{m.label}</span>
              <span className="value"><NumberInput value={g[m.key]} onChange={(v) => setG((x) => ({ ...x, [m.key]: v }))} /></span>
              <span className="muted" style={{ minWidth: 58, textAlign: "right" }}>g · {kcal ? Math.round((share[m.key] / kcal) * 100) : 0} %</span>
            </label>
          ))}
        </ListGroup>
        <ListGroup title="Días de entreno" footer="Antes de entrenar cuenta la estimación del entreno; después, las kcal activas de Garmin. Apagado, el objetivo es igual todos los días.">
          <label className="list-row"><span className="label">Sumar lo que gasto entrenando</span><span className="value" /><input type="checkbox" className="switch" checked={addTraining} onChange={(e) => setAdd(e.target.checked)} /></label>
          {addTraining && (
            <div className="list-row">
              <span className="label">Añadirlo en</span>
              <span className="value">
                <span className="segmented">
                  {([["carbs", "Hidratos"], ["all", "Repartido"]] as const).map(([k, l]) => <button key={k} type="button" className={trainingMacro === k ? "on" : undefined} aria-pressed={trainingMacro === k} onClick={() => setMacro(k)}>{l}</button>)}
                </span>
              </span>
            </div>
          )}
        </ListGroup>
        <ErrorText error={save.error ?? reset.error} />
        <div className="row">
          <button className="primary" disabled={save.isPending || kcal < 500}>Guardar</button>
          <div className="spacer" />
          {!targets.suggested && <button type="button" className="ghost" disabled={reset.isPending} onClick={() => reset.mutate()}>Volver a la propuesta</button>}
        </div>
      </form>
    </Modal>
  );
}
