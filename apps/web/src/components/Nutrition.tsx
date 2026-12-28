import { kcalOfMacros, trainingReason, type Macros, type Nutrients, type NutritionDay, type NutritionDaySummary } from "@trainiq/core";
import type { Dashboard } from "@trainiq/client";
import { useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router";
import { Bar, CartesianGrid, Cell, ComposedChart, ResponsiveContainer, Scatter, Tooltip, XAxis, YAxis } from "recharts";
import { Icon } from "./Icon";
import { fmt } from "./ui";

export const n0 = (v: number) => Math.round(v).toLocaleString("es-ES", { useGrouping: "always" });
export const n1 = (v: number) => v.toLocaleString("es-ES", { maximumFractionDigits: 1 });
const signed = (v: number) => (v < 0 ? `−${n0(-v)}` : v > 0 ? `+${n0(v)}` : "0");

export const MACROS = [
  { key: "protein", label: "Proteínas", short: "Prot." },
  { key: "carbs", label: "Hidratos", short: "Hidr." },
  { key: "fat", label: "Grasas", short: "Grasas" },
] as const;

const pct = (v: number, of: number) => `${of > 0 ? Math.min(100, Math.max(0, (v / of) * 100)) : 0}%`;

/** Lo que hay que refrescar al tocar el diario, los alimentos o las recetas. */
export function useNutritionChanged() {
  const qc = useQueryClient();
  return () => {
    for (const k of ["nutrition", "foods", "recipes", "dashboard"]) void qc.invalidateQueries({ queryKey: [k] });
  };
}

function Left({ left }: { left: number }) {
  return <span>{left >= 0 ? "kcal te quedan" : "kcal por encima"}</span>;
}

/** Barras de proteínas, hidratos y grasas: comido frente al objetivo. */
export function MacroBars({ eaten, goal }: { eaten: Macros; goal: Macros }) {
  return (
    <div className="nu-macros">
      {MACROS.map((m) => (
        <div key={m.key}>
          <span>{m.label}</span>
          <div className="nu-bar"><i className={`nu-${m.key}`} style={{ width: pct(eaten[m.key], goal[m.key]) }} /></div>
          <b>{n0(eaten[m.key])}</b> <span>/ {n0(goal[m.key])} g</span>
        </div>
      ))}
    </div>
  );
}

/** kcal y macros en cuatro columnas. */
export function FourMacros({ n }: { n: Nutrients }) {
  return (
    <div className="nu-four">
      <div><b>{n0(n.kcal)}</b><span>kcal</span></div>
      {MACROS.map((m) => (
        <div key={m.key}><b>{n1(n[m.key])} g</b><span><i className={`nu-key nu-${m.key}`} />{m.short}</span></div>
      ))}
    </div>
  );
}

/** Resumen del día: lo que queda, los macros y de dónde sale el objetivo. */
export function DaySummaryCard({ d, onTargets }: { d: NutritionDay; onTargets: () => void }) {
  const base = kcalOfMacros(d.targets);
  const extra = d.goal.kcal - base;
  const when = d.date === d.today ? "de hoy" : "de ese día";
  const { fiber, sugars, satFat, salt } = d.eaten;
  const rest = [fiber != null && `Fibra ${n1(fiber)} g`, sugars != null && `azúcares ${n1(sugars)} g`, satFat != null && `saturadas ${n1(satFat)} g`, salt != null && `sal ${n1(salt)} g`].filter(Boolean).join(" · ");
  return (
    <div className="card stack" style={{ gap: 14 }}>
      <div className="nu-hero">
        <div><b>{n0(Math.abs(d.left.kcal))}</b><Left left={d.left.kcal} /></div>
        <div className="nu-side">
          <div><b>{n0(d.goal.kcal)}</b><span>objetivo</span></div>
          <div><b>{n0(d.eaten.kcal)}</b><span>comido</span></div>
        </div>
      </div>
      <div className="nu-bar"><i style={{ width: pct(d.eaten.kcal, d.goal.kcal) }} /></div>
      <MacroBars eaten={d.eaten} goal={d.goal} />
      <div className="nu-why">
        {extra > 0
          ? `Objetivo: ${n0(base)} de base + ${n0(extra)} ${trainingReason(d.training, when)}${d.targets.trainingMacro === "carbs" ? ", en hidratos" : ""}.`
          : `Objetivo: ${n0(base)} de base${d.targets.addTraining ? ", sin entreno que sumar" : ""}.`}
        {rest && <div>{rest}</div>}
        {d.targets.suggested && (
          <div style={{ marginTop: 6 }}>
            Es una propuesta a partir de tu peso. <button type="button" className="ghost nu-add" style={{ padding: 0 }} onClick={onTargets}>Pon tus objetivos</button>
          </div>
        )}
      </div>
    </div>
  );
}

/** Quemadas según Garmin y el balance con lo comido (hoy, con lo previsto al acabar el día). */
export function BurnedCard({ d }: { d: NutritionDay }) {
  const b = d.burned;
  if (!b) return null;
  const max = Math.max(1, b.forecast ?? b.total);
  return (
    <div className="card">
      <div className="gh-head" style={{ marginBottom: 6 }}>
        <Icon name="flame" size={18} style={{ color: "var(--run)" }} />Quemadas
        <span className="muted small" style={{ marginLeft: "auto", fontWeight: 400 }}>Garmin{b.dataUntil && ` · ${b.dataUntil}`}</span>
      </div>
      <div className="gh-nums">
        <div><b>{n0(b.total)}</b><span>{b.forecast != null ? "ahora" : "kcal"}</span></div>
        {b.forecast != null && <div><b>{n0(b.forecast)}</b><span>previstas</span></div>}
        {/* Hoy, si come justo su objetivo; en un día pasado, lo que comió. */}
        {(b.forecast != null || d.eaten.kcal > 0) && (
          <div><b>{signed(b.forecast != null ? Math.max(d.goal.kcal, d.eaten.kcal) - b.forecast : d.eaten.kcal - b.total)}</b><span>{b.forecast != null ? "balance previsto" : "balance"}</span></div>
        )}
      </div>
      <div className="gh-bar">
        <i className="gh-rest" style={{ width: pct(b.resting, max) }} />
        <i className="gh-active" style={{ width: pct(b.active, max) }} />
      </div>
      <div className="gh-keys">
        <span><i className="gh-rest" />Reposo {n0(b.resting)}</span>
        <span><i className="gh-active" />Activas {n0(b.active)}</span>
        {b.forecast != null && <span>Balance si comes tu objetivo</span>}
      </div>
    </div>
  );
}

/** Últimos siete días: lo comido en barras y el objetivo de cada día con una marca. */
export function WeekCard({ days, today }: { days: NutritionDaySummary[]; today: string }) {
  const rows = days.map((d) => ({ date: d.date, eaten: d.eaten.kcal, goal: d.goal.kcal }));
  return (
    <div className="card">
      <div className="row" style={{ marginBottom: 8 }}><h2 style={{ margin: 0 }}>Últimos 7 días</h2><span className="muted small" style={{ marginLeft: "auto" }}>kcal al día</span></div>
      <ResponsiveContainer width="100%" height={180}>
        <ComposedChart data={rows} margin={{ top: 6, right: 0, left: -12, bottom: 0 }}>
          <CartesianGrid stroke="var(--border)" vertical={false} />
          <XAxis dataKey="date" tickFormatter={(t: string) => (t === today ? "hoy" : fmt.date(t, { weekday: "short", day: "numeric" }).replace(",", ""))} tick={{ fontSize: 11, fill: "var(--muted)" }} tickLine={false} axisLine={false} interval={0} />
          <YAxis tickFormatter={n0} tick={{ fontSize: 11, fill: "var(--muted)" }} tickLine={false} axisLine={false} width={52} />
          <Tooltip
            cursor={{ fill: "var(--hover)" }}
            contentStyle={{ background: "var(--panel)", border: "1px solid var(--border)", borderRadius: 8, fontSize: 12 }}
            labelStyle={{ color: "var(--muted)" }}
            itemStyle={{ color: "var(--text)" }}
            labelFormatter={(t) => fmt.date(String(t))}
            formatter={(v, name) => [`${n0(Number(v))} kcal`, name]}
          />
          <Bar isAnimationActive={false} dataKey="eaten" name="Comido" barSize={26} radius={[4, 4, 0, 0]}>
            {rows.map((r) => <Cell key={r.date} fill="var(--accent)" fillOpacity={r.date === today ? 1 : 0.55} />)}
          </Bar>
          <Scatter isAnimationActive={false} dataKey="goal" name="Objetivo" shape={(p: { cx?: number; cy?: number }) => <rect x={(p.cx ?? 0) - 18} y={(p.cy ?? 0) - 1} width={36} height={2} fill="var(--text)" />} />
        </ComposedChart>
      </ResponsiveContainer>
      <div className="weight-legend" style={{ margin: "8px 0 0" }}>
        <span><i className="nu-key" style={{ background: "var(--accent)", margin: 0 }} />Comido</span>
        <span><i className="line" style={{ background: "var(--text)" }} />Objetivo del día</span>
      </div>
    </div>
  );
}

/** Tarjeta de Inicio: lo que queda por comer hoy. */
export function NutritionCard({ n }: { n: Dashboard["nutrition"] }) {
  return (
    <Link to="/nutricion" className="card card-link stack" style={{ gap: 12 }}>
      <h2 className="row" style={{ margin: 0, gap: 8 }}><Icon name="food" style={{ color: "var(--accent-text)" }} />Nutrición<Icon name="right" className="chev" /></h2>
      <div className="nu-hero" style={{ justifyContent: "flex-start", alignItems: "baseline", gap: 6 }}>
        <b style={{ fontSize: 28 }}>{n0(Math.abs(n.left.kcal))}</b><span className="muted"><Left left={n.left.kcal} /></span>
      </div>
      <div className="nu-bar"><i style={{ width: pct(n.eaten.kcal, n.goal.kcal) }} /></div>
      <MacroBars eaten={n.eaten} goal={n.goal} />
    </Link>
  );
}
