import { MEAL_LABELS, MEAL_OF, addDays, amountLabel, entryDetail, isIsoDate, mealAt, mealTotal, plannedDetail, today as todayIn, type DiaryEntry, type Food, type Meal, type NutritionDay, type PlannedItem, type Recipe } from "@trainiq/core";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Fragment, useState } from "react";
import { useSearchParams } from "react-router";
import { api } from "../api";
import { AddFoodModal, Credit, EntryModal, FoodForm, FoodModal, RecipeForm, RecipeModal, TargetsModal } from "../components/FoodModals";
import { AdjustDay, PlannedModal } from "../components/HomeMenu";
import { Icon } from "../components/Icon";
import { BurnedCard, DaySummaryCard, FourMacros, WeekCard, n0, useNutritionChanged } from "../components/Nutrition";
import { PlanWeek } from "../components/NutritionPlan";
import { ErrorText, Loading, fmt } from "../components/ui";

const TABS = [["diario", "Diario"], ["semana", "Semana"], ["recetas", "Recetas"], ["alimentos", "Mis alimentos"]] as const;
type Tab = (typeof TABS)[number][0];

/** Nutrición: el diario de un día, las recetas y los alimentos propios. */
export function NutritionPage() {
  const [params, setParams] = useSearchParams();
  const me = useQuery({ queryKey: ["me"], queryFn: api.me.get });
  const today = todayIn(me.data?.timeZone);
  const fromUrl = params.get("fecha");
  const date = fromUrl && isIsoDate(fromUrl) ? fromUrl : today;
  const tab: Tab = TABS.find(([k]) => k === params.get("ver"))?.[0] ?? "diario";
  const day = useQuery({ queryKey: ["nutrition", "day", date], queryFn: () => api.nutrition.day(date), placeholderData: (p) => p });
  const [targets, setTargets] = useState(false);
  const go = (p: { fecha?: string; ver?: Tab }) =>
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      for (const [k, v] of Object.entries(p)) if (v && v !== today && v !== "diario") next.set(k, v); else next.delete(k);
      return next;
    }, { replace: true });
  const label = `${date === today ? "Hoy, " : date === addDays(today, -1) ? "Ayer, " : ""}${fmt.date(date, { weekday: "long", day: "numeric", month: "long", ...(date.slice(0, 4) !== today.slice(0, 4) && { year: "numeric" }) })}`;
  return (
    <div className="stack" style={{ gap: 16 }}>
      <div className="row">
        <h1 style={{ margin: 0 }}>Nutrición</h1>
        {tab === "diario" && (
          <div className="row" style={{ gap: 4, flexWrap: "nowrap" }}>
            <button type="button" className="ghost" style={{ padding: "6px 4px" }} aria-label="Día anterior" onClick={() => go({ fecha: addDays(date, -1) })}><Icon name="left" /></button>
            <label className="goto day-goto" title="Ir a fecha">
              <Icon name="calendar" /> {label}
              <input type="date" aria-label="Ir a fecha" value={date} onClick={(e) => e.currentTarget.showPicker?.()} onChange={(e) => isIsoDate(e.target.value) && go({ fecha: e.target.value })} />
            </label>
            <button type="button" className="ghost" style={{ padding: "6px 4px" }} aria-label="Día siguiente" onClick={() => go({ fecha: addDays(date, 1) })}><Icon name="right" /></button>
            {date !== today && <button type="button" title="Volver a hoy" onClick={() => go({ fecha: today })}>Hoy</button>}
          </div>
        )}
        <div className="spacer" />
        <div className="segmented" role="group" aria-label="Qué ver">
          {TABS.map(([k, l]) => <button key={k} type="button" className={tab === k ? "on" : undefined} aria-pressed={tab === k} onClick={() => go({ ver: k })}>{l}</button>)}
        </div>
        {!day.data?.plan && <button type="button" disabled={!day.data} onClick={() => setTargets(true)}>Objetivos</button>}
      </div>
      {tab === "diario" && (day.data ? <Diary d={day.data} onTargets={() => setTargets(true)} /> : day.error ? <ErrorText error={day.error} /> : <Loading />)}
      {tab === "semana" && <PlanWeek />}
      {tab === "recetas" && <Recipes date={date} />}
      {tab === "alimentos" && <MyFoods />}
      {targets && day.data && <TargetsModal targets={day.data.targets} onClose={() => setTargets(false)} />}
    </div>
  );
}

function Diary({ d, onTargets }: { d: NutritionDay; onTargets: () => void }) {
  const changed = useNutritionChanged();
  const [adding, setAdding] = useState<Meal | null>(null);
  const [entry, setEntry] = useState<DiaryEntry | null>(null);
  const week = useQuery({ queryKey: ["nutrition", "range", d.today], queryFn: () => api.nutrition.range(addDays(d.today, -6), d.today) });
  const copy = useMutation({ mutationFn: () => api.nutrition.copy({ from: addDays(d.date, -1), to: d.date }), onSuccess: changed });
  const [planned, setPlanned] = useState<PlannedItem | null>(null);
  const log = useMutation({ mutationFn: (p: { meal: Meal; id?: string }) => api.nutrition.logMenu({ date: d.date, ...p }), onSuccess: changed });
  const empty = d.meals.every((m) => !m.entries.length);
  return (
    <div className="home-grid">
      <div className="card nu-diary">
        <div className="nu-tools">
          <button type="button" className="nu-find" onClick={() => setAdding(mealAt(new Date().getHours()))}><Icon name="search" /><span>Buscar alimento, receta o código de barras</span></button>
          <button type="button" disabled={copy.isPending} title="Copia todas las comidas del día anterior" onClick={() => (empty || confirm("Este día ya tiene cosas apuntadas. ¿Añadir también las del día anterior?")) && copy.mutate()}>
            <Icon name="copy" /> {d.date === d.today ? "Copiar de ayer" : "Copiar del anterior"}
          </button>
        </div>
        {(copy.error ?? log.error) && <div style={{ padding: "0 16px" }}><ErrorText error={copy.error ?? log.error} /></div>}
        <table className="nu-table">
          <thead>
            <tr><th /><th>kcal</th><th className="opt">Prot. (g)</th><th className="opt">Hidr. (g)</th><th className="opt">Grasas (g)</th><th /></tr>
          </thead>
          <tbody>
            {d.meals.map((m) => {
              const total = mealTotal(m);
              return (
              <Fragment key={m.meal}>
                <tr className="meal">
                  <th scope="row">{MEAL_LABELS[m.meal]}{m.planned.length > 0 && <small>{m.entries.length ? `${n0(total.pending)} por apuntar` : "Previsto"}</small>}</th>
                  {m.entries.length || m.planned.length ? (
                    <><td>{n0(total.kcal)}</td><td className="opt">{n0(total.protein)}</td><td className="opt">{n0(total.carbs)}</td><td className="opt">{n0(total.fat)}</td></>
                  ) : (
                    <><td className="none">Sin apuntar</td><td className="opt" /><td className="opt" /><td className="opt" /></>
                  )}
                  <td><button type="button" className="ghost nu-add" aria-label={`Añadir a ${MEAL_LABELS[m.meal].toLowerCase()}`} onClick={() => setAdding(m.meal)}><Icon name="plus" /> Añadir</button></td>
                </tr>
                {m.entries.map((e) => (
                  <tr key={e.id} className="entry" onClick={() => setEntry(e)}>
                    <td><button type="button" className="nu-entry" aria-label={`Cambiar ${e.name}`}>{e.name}</button> <small>{entryDetail(e)}</small></td>
                    <td>{n0(e.nutrients.kcal)}</td>
                    <td className="opt">{n0(e.nutrients.protein)}</td>
                    <td className="opt">{n0(e.nutrients.carbs)}</td>
                    <td className="opt">{n0(e.nutrients.fat)}</td>
                    <td className="muted"><Icon name="more" style={{ marginRight: 8 }} /></td>
                  </tr>
                ))}
                {m.planned.map((p) => (
                  <tr key={p.id} className="entry planned" onClick={() => setPlanned(p)}>
                    <td><button type="button" className="nu-entry" aria-label={`Cambiar ${p.name}`}>{p.name}</button> <small>{plannedDetail(p)}</small>{p.home && <span className="tag">De casa</span>}</td>
                    <td>{n0(p.nutrients.kcal)}</td>
                    <td className="opt">{n0(p.nutrients.protein)}</td>
                    <td className="opt">{n0(p.nutrients.carbs)}</td>
                    <td className="opt">{n0(p.nutrients.fat)}</td>
                    <td><button type="button" className="ghost nu-add" disabled={log.isPending} aria-label={`Apuntar ${p.name}`} onClick={(e) => { e.stopPropagation(); log.mutate({ meal: m.meal, id: p.id }); }}><Icon name="check" /> Apuntar</button></td>
                  </tr>
                ))}
                {m.planned.length > 1 && (
                  <tr className="planned"><td colSpan={6}><button type="button" className="ghost nu-add" disabled={log.isPending} onClick={() => log.mutate({ meal: m.meal })}><Icon name="check" /> Apuntar {MEAL_OF[m.meal]} entera</button></td></tr>
                )}
              </Fragment>
              );
            })}
            <tr className="meal">
              <th scope="row">{d.plannedKcal > 0 ? "Total apuntado" : "Total"}</th>
              <td>{n0(d.eaten.kcal)}</td><td className="opt">{n0(d.eaten.protein)}</td><td className="opt">{n0(d.eaten.carbs)}</td><td className="opt">{n0(d.eaten.fat)}</td><td />
            </tr>
          </tbody>
        </table>
      </div>
      <div className="stack nu-summary">
        <DaySummaryCard d={d} onTargets={onTargets} />
        <AdjustDay key={d.date} d={d} />
        <BurnedCard d={d} />
        {week.data && <WeekCard days={week.data} today={d.today} />}
      </div>
      {adding && <AddFoodModal date={d.date} meal={adding} onClose={() => setAdding(null)} />}
      {planned && <PlannedModal item={planned} onClose={() => setPlanned(null)} />}
      {entry && <EntryModal entry={entry} onClose={() => setEntry(null)} />}
    </div>
  );
}

function Recipes({ date }: { date: string }) {
  const q = useQuery({ queryKey: ["recipes"], queryFn: api.recipes.list });
  const [open, setOpen] = useState<Recipe | "new" | null>(null);
  const close = () => setOpen(null);
  if (q.error) return <ErrorText error={q.error} />;
  if (!q.data) return <Loading />;
  return (
    <>
      <div className="row">
        <span className="muted">{q.data.length ? "Abre una para apuntarla por raciones." : "Guarda tus platos con sus ingredientes: calcula las kcal y los macros por ración y los apuntas de un toque."}</span>
        <div className="spacer" />
        <button type="button" className="primary" onClick={() => setOpen("new")}><Icon name="plus" /> Nueva receta</button>
      </div>
      <div className="nu-recipes">
        {q.data.map((r) => (
          <button key={r.id} type="button" className="card" onClick={() => setOpen(r)}>
            <div><strong>{r.name}</strong><div className="muted small">{amountLabel(r.servings, "serving")} · por ración:</div></div>
            <FourMacros n={r.perServing} />
          </button>
        ))}
      </div>
      {open === "new" && <RecipeForm date={date} onSaved={close} onClose={close} />}
      {open && open !== "new" && <RecipeModal recipe={open} date={date} meal={mealAt(new Date().getHours())} onLogged={close} onClose={close} />}
    </>
  );
}

function MyFoods() {
  const q = useQuery({ queryKey: ["foods", "mine"], queryFn: api.foods.mine });
  const [open, setOpen] = useState<Food | "new" | null>(null);
  const close = () => setOpen(null);
  if (q.error) return <ErrorText error={q.error} />;
  if (!q.data) return <Loading />;
  return (
    <>
      <div className="row">
        <span className="muted">Los que has creado o corregido. Con código de barras, el escáner los reconoce.</span>
        <div className="spacer" />
        <button type="button" className="primary" onClick={() => setOpen("new")}><Icon name="plus" /> Crear alimento</button>
      </div>
      {q.data.length > 0 && (
        <div className="card nu-diary">
          <table className="nu-table">
            <thead><tr><th>Por 100 g o ml</th><th>kcal</th><th className="opt">Prot. (g)</th><th className="opt">Hidr. (g)</th><th className="opt">Grasas (g)</th></tr></thead>
            <tbody>
              {q.data.map((f) => (
                <tr key={f.id} className="entry" onClick={() => setOpen(f)}>
                  <td><button type="button" className="nu-entry">{f.name}</button> <small>{[f.brand, f.barcode].filter(Boolean).join(" · ")}</small></td>
                  <td>{n0(f.per100.kcal)}</td><td className="opt">{n0(f.per100.protein)}</td><td className="opt">{n0(f.per100.carbs)}</td><td className="opt">{n0(f.per100.fat)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Credit />
      {open === "new" && <FoodForm onSaved={close} onClose={close} />}
      {open && open !== "new" && <FoodModal food={open} onFixed={setOpen} onClose={close} />}
    </>
  );
}
