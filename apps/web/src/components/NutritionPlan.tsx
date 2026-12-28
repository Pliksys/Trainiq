import { DIRECTION_LABELS, NutritionDirection, addDays, goalLabel, goalProblem, paceOptions, reviewPoints, reviewTitle, startOfWeek, weeksToGoal, type NutritionGoal, type NutritionPlanView } from "@trainiq/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router";
import { api } from "../api";
import { Icon } from "./Icon";
import { MenuWeek } from "./HomeMenu";
import { ListField, ListGroup } from "./List";
import { MACROS, n0, n1, useNutritionChanged } from "./Nutrition";
import { WeightChart, WeightLegend } from "./Weight";
import { NumberInput } from "./inputs";
import { ErrorText, Loading, Modal, fmt } from "./ui";

const kg = (v: number) => `${v < 0 ? "−" : v > 0 ? "+" : ""}${n1(Math.abs(v))} kg`;
const short = (d: string) => fmt.date(d, { day: "numeric", month: "short" });

/** Plan de nutrición de una semana: lo propuesto o lo que está en marcha, y la revisión. */
export function PlanWeek() {
  const qc = useQueryClient();
  const changed = useNutritionChanged();
  const [week, setWeek] = useState<string | undefined>();
  const [editing, setEditing] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const key = ["nutrition", "plan", week ?? "ahora"];
  const q = useQuery({ queryKey: key, queryFn: () => api.nutrition.plan(week), placeholderData: (p) => p, refetchInterval: (x) => (x.state.data?.status === "generating" ? 3000 : false) });
  const v = q.data;
  const show = (next: NutritionPlanView) => {
    qc.setQueryData(key, next);
    changed();
  };
  const prepare = useMutation({
    mutationFn: (msg?: string) => api.nutrition.preparePlan({ week: v!.weekStart, message: msg }),
    onSuccess: (next) => {
      setMessage(null);
      show(next);
    },
  });
  const accept = useMutation({ mutationFn: () => api.nutrition.acceptPlan(v!.weekStart), onSuccess: show });
  const discard = useMutation({ mutationFn: () => api.nutrition.discardPlan(v!.weekStart), onSuccess: show });
  if (!v) return q.error ? <ErrorText error={q.error} /> : <Loading />;
  const thisWeek = startOfWeek(v.today);
  const isThis = v.weekStart === thisWeek;
  const busy = v.status === "generating";
  const proposed = v.status === "proposed";
  const pending = prepare.isPending || accept.isPending || discard.isPending;
  return (
    <>
      <div className="row">
        <div className="row" style={{ gap: 4, flexWrap: "nowrap" }}>
          <button type="button" className="ghost" aria-label="Esta semana" disabled={isThis} onClick={() => setWeek(thisWeek)}><Icon name="left" /></button>
          <strong>{short(v.weekStart)} – {short(addDays(v.weekStart, 6))}</strong>
          <button type="button" className="ghost" aria-label="Semana siguiente" disabled={!isThis} onClick={() => setWeek(addDays(thisWeek, 7))}><Icon name="right" /></button>
        </div>
        <div className="spacer" />
        {v.goal && <button type="button" onClick={() => setEditing(true)}>{goalLabel(v.goal)}</button>}
      </div>
      {!v.goal && (
        <div className="card stack" style={{ gap: 12, alignItems: "flex-start" }}>
          <h2 style={{ margin: 0 }}>Tus kcal y macros, cada semana</h2>
          <span className="muted" style={{ maxWidth: "70ch" }}>Di si quieres bajar, mantener o subir. El plan reparte las kcal de cada día según tus entrenos y tus carreras, y los lunes se revisa con tu peso.</span>
          <button type="button" className="primary" onClick={() => setEditing(true)}>Poner mi objetivo</button>
        </div>
      )}
      {v.error && <ErrorText error={new Error(v.error)} />}
      <ErrorText error={prepare.error ?? accept.error ?? discard.error} />
      {busy && <div className="card ai-card"><p className="ai-thinking">Preparando tu plan. Tarda en torno a un minuto; puedes salir de aquí.</p></div>}
      {v.goal && v.status === "none" && <div><button type="button" className="primary" disabled={pending} onClick={() => prepare.mutate(undefined)}>Preparar mi plan</button></div>}
      {!busy && v.plan && (
        <div className="nu-plan">
          <div className="card ai-card stack" style={{ gap: 10 }}>
            <h3 className="ai-title"><Icon name="spark" /> {proposed ? "Propuesta para la semana" : "Plan de la semana"}</h3>
            {v.plan.reply && <p style={{ margin: 0 }}>{v.plan.reply}</p>}
            <p style={{ margin: 0, maxWidth: "72ch" }}>{v.plan.summary}</p>
            {message != null && (
              <form className="stack" style={{ gap: 8 }} onSubmit={(e) => { e.preventDefault(); prepare.mutate(message.trim()); }}>
                <textarea autoFocus rows={3} maxLength={1000} aria-label="Qué quieres cambiar" placeholder="El jueves como fuera, el sábado prefiero no recortar…" value={message} onChange={(e) => setMessage(e.target.value)} />
                <div className="row"><button disabled={!message.trim() || pending}>Pedir el cambio</button><button type="button" className="ghost" onClick={() => setMessage(null)}>Cancelar</button></div>
              </form>
            )}
            <div className="row">
              {proposed && <button type="button" className="primary" disabled={pending} onClick={() => accept.mutate()}>Usar este plan</button>}
              {v.ai && message == null && <button type="button" disabled={pending} onClick={() => setMessage("")}>Pedir un cambio</button>}
              {proposed ? (
                <button type="button" className="ghost" disabled={pending} onClick={() => discard.mutate()}>Descartar</button>
              ) : (
                v.goal && <button type="button" className="ghost" disabled={pending} onClick={() => prepare.mutate(undefined)}>Preparar otra propuesta</button>
              )}
            </div>
          </div>
          {v.plan.review && <Review r={v.plan.review} proposed={proposed} />}
        </div>
      )}
      {!busy && v.days.length > 0 && <WeekTable v={v} />}
      <MenuWeek week={v.weekStart} />
      {editing && <GoalModal v={v} onClose={() => setEditing(false)} />}
    </>
  );
}

function WeekTable({ v }: { v: NutritionPlanView }) {
  return (
    <div className="card nu-diary">
      <div className="kpis" style={{ padding: "14px 16px" }}>
        <div><b>{n0(v.avg!.kcal)}</b><span>kcal de media</span></div>
        <div><b>{n0(v.avg!.protein)} g</b><span>Proteína al día</span></div>
        <div><b>{kg(v.expectedKg)}</b><span>Peso previsto</span></div>
      </div>
      <table className="nu-table nu-week">
        <thead><tr><th>Día</th><th>kcal</th>{MACROS.map((m) => <th key={m.key} className={m.key === "carbs" ? undefined : "opt"}>{m.short} (g)</th>)}</tr></thead>
        <tbody>
          {v.days.map((d) => (
            <tr key={d.date}>
              <td>
                <strong>{d.date === v.today ? "Hoy" : fmt.date(d.date, { weekday: "long", day: "numeric" }).replace(",", "")}</strong> <span>{d.titles.join(" · ") || "Descanso"}</span>
                {d.note && <small style={{ display: "block" }}>{d.note}</small>}
              </td>
              <td><b>{n0(d.goal.kcal)}</b>{d.before && <small style={{ display: "block" }}>antes {n0(d.before.kcal)}</small>}</td>
              {MACROS.map((m) => <td key={m.key} className={m.key === "carbs" ? undefined : "opt"}>{n0(d.goal[m.key])}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="muted small" style={{ margin: 0, padding: "10px 16px 14px" }}>Si cambia un entreno, cambia el objetivo de ese día. Es una ayuda, no sustituye a un dietista.</p>
    </div>
  );
}

/** Revisión de lo anterior: qué ha hecho el peso, qué se esperaba y qué se ajusta. */
function Review({ r, proposed }: { r: NonNullable<NonNullable<NutritionPlanView["plan"]>["review"]>; proposed: boolean }) {
  const points = reviewPoints(r);
  return (
    <div className="card stack" style={{ gap: 10 }}>
      <h2 style={{ margin: 0 }}>{reviewTitle(r)}</h2>
      {points.length > 1 && <><WeightChart rows={points} unit="kg" height={130} /><WeightLegend /></>}
      <div className="kpis">
        {r.realKg != null && <div><b>{kg(r.realKg)}</b><span>Tu peso</span></div>}
        {r.plannedKg != null && <div><b>{kg(r.plannedKg)}</b><span>Previsto</span></div>}
        <div><b>{r.loggedDays} de {r.days}</b><span>Días apuntados</span></div>
      </div>
      <p style={{ margin: 0 }}>{r.text}</p>
      {r.changeKcal !== 0 && <strong>{r.changeKcal > 0 ? "+" : "−"}{n0(Math.abs(r.changeKcal))} kcal al día en {proposed ? "la propuesta" : "el plan"}</strong>}
    </div>
  );
}

const EMPTY: NutritionGoal = { direction: "maintain", targetKg: null, weeklyKg: 0, avoid: "", notes: "" };

/** Bajar, mantener o subir, a qué ritmo y lo que debe saber la IA. */
function GoalModal({ v, onClose }: { v: NutritionPlanView; onClose: () => void }) {
  const changed = useNutritionChanged();
  const [g, setG] = useState<NutritionGoal>(v.goal ?? EMPTY);
  const set = (p: Partial<NutritionGoal>) => setG((x) => ({ ...x, ...p }));
  const paces = v.weightKg ? paceOptions(g.direction, v.weightKg) : [];
  const pace = paces.find((p) => p.weeklyKg === g.weeklyKg) ?? paces[0];
  const goal = { ...g, weeklyKg: pace?.weeklyKg ?? 0 };
  const problem = goalProblem(goal, v);
  const weeks = weeksToGoal(goal, v.weightKg);
  const save = useMutation({
    mutationFn: async (prepare: boolean) => {
      await api.nutrition.setGoal(goal);
      if (prepare) await api.nutrition.preparePlan({ week: v.weekStart });
    },
    onSuccess: onClose,
    onSettled: changed,
  });
  const stop = useMutation({ mutationFn: () => api.nutrition.setGoal(null), onSuccess: () => { changed(); onClose(); } });
  return (
    <Modal title="Mi objetivo" onClose={onClose} narrow>
      <form className="stack" style={{ gap: 16 }} onSubmit={(e) => { e.preventDefault(); save.mutate(true); }}>
        <ListGroup
          title="Quiero"
          footer={
            <>
              {problem ? <>{problem}. {!v.weightKg && <Link to="/peso">Añadir mi peso</Link>}</> : weeks != null && `Unas ${weeks} semanas. ${g.direction === "lose" ? "La semana de una carrera A no se recorta, así que puede tardar algo más. " : ""}`}
              {v.race && ` Próxima carrera A: ${v.race.name}, ${short(v.race.date)}.`}
            </>
          }
        >
          <div className="list-row">
            <span className="segmented" style={{ flex: 1 }}>
              {NutritionDirection.options.map((d) => <button key={d} type="button" style={{ flex: 1, justifyContent: "center", textAlign: "center" }} className={g.direction === d ? "on" : undefined} aria-pressed={g.direction === d} onClick={() => set({ direction: d, targetKg: d === g.direction ? g.targetKg : null })}>{DIRECTION_LABELS[d]}</button>)}
            </span>
          </div>
          {g.direction !== "maintain" && v.weightKg && (
            <>
              <div className="list-row"><span className="label">Peso ahora (media de 7 días)</span><span className="value">{n1(v.weightKg)} kg</span></div>
              <ListField label="Peso objetivo" suffix="kg"><NumberInput step={0.5} value={g.targetKg} onChange={(targetKg) => set({ targetKg })} /></ListField>
              <div className="list-row">
                <span className="label">Ritmo</span>
                <span className="value"><span className="segmented">{paces.map((p) => <button key={p.weeklyKg} type="button" className={p === pace ? "on" : undefined} aria-pressed={p === pace} onClick={() => set({ weeklyKg: p.weeklyKg })}>{p.label} · {String(p.weeklyKg).replace(".", ",")} kg/sem.</button>)}</span></span>
              </div>
            </>
          )}
        </ListGroup>
        <label className="stack" style={{ gap: 4 }}><span className="muted small">Alergias o lo que no comes</span><input maxLength={500} placeholder="Ninguna" value={g.avoid} onChange={(e) => set({ avoid: e.target.value })} /></label>
        <label className="stack" style={{ gap: 4 }}><span className="muted small">Algo que deba saber la IA</span><textarea rows={3} maxLength={1000} placeholder="Los martes entreno a las 19:00 y ceno tarde. Los jueves como fuera." value={g.notes} onChange={(e) => set({ notes: e.target.value })} /></label>
        <ErrorText error={save.error ?? stop.error} />
        <div className="row">
          <button className="primary" disabled={!!problem || save.isPending}>Preparar mi plan</button>
          {v.goal && <button type="button" disabled={!!problem || save.isPending} onClick={() => save.mutate(false)}>Solo guardar</button>}
          <div className="spacer" />
          {v.goal && <button type="button" className="ghost danger" disabled={stop.isPending} onClick={() => confirm("¿Dejar el plan? Vuelven tus objetivos fijos desde hoy.") && stop.mutate()}>Dejar el plan</button>}
        </div>
      </form>
    </Modal>
  );
}
