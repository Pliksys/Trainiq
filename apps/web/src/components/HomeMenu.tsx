import { MEAL_LABELS, plannedDetail, scaleNutrients, type MenuWeekView, type NutritionDay, type PlannedItem } from "@trainiq/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { api } from "../api";
import { MealPicker, labelJpeg } from "./FoodModals";
import { Icon } from "./Icon";
import { ListField, ListGroup } from "./List";
import { FourMacros, n0, useNutritionChanged } from "./Nutrition";
import { NumberInput } from "./inputs";
import { ErrorText, Modal, fmt } from "./ui";

/** Menú de una semana: los platos de casa y lo que los completa, por día. */
export function MenuWeek({ week }: { week: string }) {
  const [reading, setReading] = useState(false);
  const [open, setOpen] = useState<PlannedItem | null>(null);
  const q = useQuery({ queryKey: ["nutrition", "menu", week], queryFn: () => api.nutrition.menu(week), refetchInterval: (x) => (x.state.data?.status === "generating" ? 3000 : false) });
  const v = q.data;
  if (!v) return <ErrorText error={q.error} />;
  const busy = v.status === "generating";
  return (
    <div className="card" style={{ padding: 0, overflow: "hidden" }}>
      <div className="row" style={{ padding: "14px 16px" }}>
        <h2 style={{ margin: 0 }}>Menú de la semana</h2>
        <div className="spacer" />
        {v.ai && !busy && <button type="button" onClick={() => setReading(true)}>{v.status === "ready" ? "Cambiar el menú" : "Pasar el menú"}</button>}
      </div>
      {v.error && <div style={{ padding: "0 16px 14px" }}><ErrorText error={new Error(v.error)} /></div>}
      {busy && <p className="ai-thinking" style={{ padding: "0 16px 16px" }}>Colocando los platos y completando la semana. Tarda uno o dos minutos; puedes salir de aquí.</p>}
      {v.status === "none" && (
        <p className="muted" style={{ margin: 0, padding: "0 16px 16px", maxWidth: "75ch" }}>
          Pasa los platos que hacéis en casa esta semana, escritos o en foto. La IA los coloca en su día, completa el resto con lo que sueles tomar y ajusta tu ración a lo que te toca.
          {!v.ai && " Para leerlo hace falta la IA: actívala en Configuración › IA."}
        </p>
      )}
      {v.status === "ready" && !busy && (
        <div className="nu-menu">
          {v.days.filter((d) => d.meals.length).map((d) => (
            <div key={d.date}>
              <strong>{d.date === v.today ? "Hoy" : fmt.date(d.date, { weekday: "long", day: "numeric" }).replace(",", "")}</strong>
              <div className="muted small">{n0(d.total.kcal)} de {n0(d.goal.kcal)} kcal</div>
              {d.meals.map((m) => (
                <div key={m.meal}>
                  <h4>{MEAL_LABELS[m.meal]} · {n0(m.kcal)}</h4>
                  {m.items.map((i) => (
                    <button key={i.id} type="button" className={`dish${i.home ? " home" : ""}${i.logged ? " logged" : ""}`} disabled={i.logged} onClick={() => setOpen(i)}>
                      {i.name}<small>{plannedDetail(i)}{i.logged ? " · apuntado" : i.estimated ? " · estimado" : ""}</small>
                    </button>
                  ))}
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
      {reading && <MenuModal v={v} onClose={() => setReading(false)} />}
      {open && <PlannedModal item={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

/** Pasar el menú: escrito, en foto o uno anterior. */
function MenuModal({ v, onClose }: { v: MenuWeekView; onClose: () => void }) {
  const qc = useQueryClient();
  const [text, setText] = useState(v.text);
  const [people, setPeople] = useState<number | null>(v.people);
  const file = useRef<HTMLInputElement>(null);
  const send = useMutation({
    mutationFn: async (photo: File | null) => api.nutrition.prepareMenu({ week: v.weekStart, people: people ?? 1, text: photo ? "" : text.trim(), ...(photo ? { image: await labelJpeg(photo) } : {}) }),
    onSuccess: (next) => {
      qc.setQueryData(["nutrition", "menu", v.weekStart], next);
      onClose();
    },
  });
  return (
    <Modal title="Menú de casa" onClose={onClose} narrow>
      <form className="stack" style={{ gap: 16 }} onSubmit={(e) => { e.preventDefault(); send.mutate(null); }}>
        <textarea autoFocus rows={8} maxLength={4000} aria-label="Menú de casa" placeholder={"Lunes: lentejas; tortilla y ensalada\nMartes: arroz con pollo; crema de calabacín\nMiércoles: …"} value={text} onChange={(e) => setText(e.target.value)} />
        <ListGroup footer={v.status === "ready" ? "Sustituye lo previsto desde hoy. Lo ya apuntado no cambia." : "Escríbelo como lo tengáis en casa: un día por línea basta."}>
          <ListField label="Cocináis para" suffix={people === 1 ? "adulto" : "adultos"}><NumberInput min={1} value={people} onChange={setPeople} /></ListField>
        </ListGroup>
        {v.previous.length > 0 && (
          <div className="nu-chips">
            {v.previous.map((p) => <button key={p.weekStart} type="button" className={text === p.text ? "on" : undefined} onClick={() => setText(p.text)}>Menú del {fmt.date(p.weekStart, { day: "numeric", month: "short" })}</button>)}
          </div>
        )}
        <ErrorText error={send.error} />
        <div className="row">
          <button className="primary" disabled={!text.trim() || !people || send.isPending}>Preparar la semana</button>
          <button type="button" disabled={!people || send.isPending} onClick={() => file.current?.click()}><Icon name="camera" /> Foto del menú</button>
          <input ref={file} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) send.mutate(f); e.target.value = ""; }} />
        </div>
      </form>
    </Modal>
  );
}

const VALUES = [["kcal", "Energía", "kcal"], ["protein", "Proteínas", "g"], ["carbs", "Hidratos", "g"], ["fat", "Grasas", "g"]] as const;

/** Algo previsto: cuánto, en qué comida y, si es un plato de casa, sus valores o su receta. */
export function PlannedModal({ item, onClose }: { item: PlannedItem; onClose: () => void }) {
  const changed = useNutritionChanged();
  const recipes = useQuery({ queryKey: ["recipes"], queryFn: api.recipes.list });
  const [amount, setAmount] = useState<number | null>(item.amount);
  const [meal, setMeal] = useState(item.meal);
  const [recipeId, setRecipeId] = useState(item.recipeId ?? "");
  const [per, setPer] = useState<Record<(typeof VALUES)[number][0], number | null>>({ kcal: item.per.kcal, protein: item.per.protein, carbs: item.per.carbs, fat: item.per.fat });
  const dish = item.unit === "serving";
  const edited = VALUES.some(([k]) => per[k] !== item.per[k]);
  const newRecipe = recipeId && recipeId !== item.recipeId ? recipes.data?.find((r) => r.id === recipeId) : undefined;
  const shown = newRecipe?.perServing ?? { kcal: per.kcal ?? 0, protein: per.protein ?? 0, carbs: per.carbs ?? 0, fat: per.fat ?? 0 };
  const done = () => {
    changed();
    onClose();
  };
  const save = useMutation({
    mutationFn: async () => {
      const patch = {
        ...(amount !== item.amount ? { amount: amount! } : {}),
        ...(meal !== item.meal ? { meal } : {}),
        ...(newRecipe ? { recipeId } : edited ? { per: shown } : {}),
      };
      if (Object.keys(patch).length) await api.nutrition.updateMenuItem(item.id, patch);
    },
    onSuccess: done,
  });
  const remove = useMutation({ mutationFn: () => api.nutrition.removeMenuItem(item.id), onSuccess: done });
  const busy = save.isPending || remove.isPending;
  return (
    <Modal title={item.name} onClose={onClose} narrow>
      <form className="stack" style={{ gap: 16 }} onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <FourMacros n={scaleNutrients(shown, dish ? (amount ?? 0) : (amount ?? 0) / 100)} />
        <ListGroup footer={item.fixed ? undefined : "Trainiq ajusta la cantidad a lo que te toca ese día. Si la cambias, se queda la tuya."}>
          <ListField label={dish ? "Raciones" : "Cantidad"} suffix={dish ? undefined : item.unit}><NumberInput step={0.1} value={amount} onChange={setAmount} /></ListField>
          <ListField label="Comida"><MealPicker value={meal} onChange={setMeal} /></ListField>
          {dish && !!recipes.data?.length && (
            <ListField label="Receta">
              <select value={recipeId} onChange={(e) => setRecipeId(e.target.value)} aria-label="Receta">
                {!item.recipeId && <option value="">Sin receta</option>}
                {recipes.data.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
            </ListField>
          )}
        </ListGroup>
        {dish && !recipeId && (
          <ListGroup title={`Una ración${item.estimated ? " (estimado)" : ""}`} footer="Si los corriges, o le pones una receta, valen siempre que salga este plato.">
            {VALUES.map(([k, label, suffix]) => <ListField key={k} label={label} suffix={suffix}><NumberInput step={0.1} value={per[k]} onChange={(x) => setPer((p) => ({ ...p, [k]: x }))} /></ListField>)}
          </ListGroup>
        )}
        <ErrorText error={save.error ?? remove.error} />
        <div className="row">
          <button className="primary" disabled={!amount || busy || VALUES.some(([k]) => per[k] == null)}>Guardar</button>
          <div className="spacer" />
          <button type="button" className="ghost danger" disabled={busy} onClick={() => remove.mutate()}>Quitar del menú</button>
        </div>
      </form>
    </Modal>
  );
}

/** «Hoy ceno pizza fuera»: la IA recoloca lo que queda por comer. */
export function AdjustDay({ d }: { d: NutritionDay }) {
  const changed = useNutritionChanged();
  const ai = useQuery({ queryKey: ["ai"], queryFn: api.ai.status, staleTime: 300_000 });
  const [text, setText] = useState("");
  const send = useMutation({
    mutationFn: () => api.nutrition.adjustDay({ date: d.date, message: text.trim() }),
    onSuccess: () => {
      setText("");
      changed();
    },
  });
  if (d.date < d.today || !ai.data?.available || !ai.data.enabled) return null;
  return (
    <form className="card ai-card stack" style={{ gap: 10 }} onSubmit={(e) => { e.preventDefault(); if (text.trim()) send.mutate(); }}>
      <h3 className="ai-title"><Icon name="spark" /> Ajustar el resto del día</h3>
      {d.plannedKcal > 0 && <span className="small">Previsto por comer: {n0(d.plannedKcal)} kcal, y te quedan {n0(Math.max(0, d.left.kcal))}.</span>}
      {send.data?.reply && !send.isPending && <p style={{ margin: 0 }}>{send.data.reply}</p>}
      <div className="row" style={{ flexWrap: "nowrap" }}>
        <input style={{ flex: 1, minWidth: 0 }} maxLength={1000} aria-label="Qué cambia" placeholder={d.date === d.today ? "Hoy ceno pizza fuera" : "Ese día como fuera"} value={text} disabled={send.isPending} onChange={(e) => setText(e.target.value)} />
        <button disabled={!text.trim() || send.isPending}>{send.isPending ? "Ajustando…" : "Ajustar"}</button>
      </div>
      <ErrorText error={send.error} />
    </form>
  );
}
