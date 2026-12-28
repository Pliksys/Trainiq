import { WEIGHT_RANGES, addDays, kg1, signed1, type WeightRange } from "@trainiq/core";
import type { Dashboard, WeighIn, WeightHome } from "@trainiq/client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router";
import { CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { api } from "../api";
import { Icon } from "./Icon";
import { NumberInput } from "./inputs";
import { ListField, ListGroup } from "./List";
import { ErrorText, Modal, fmt } from "./ui";

export type BodyKey = "weightKg" | "fatPct" | "muscleKg";

const shortDate = (d: string) => fmt.date(d, { day: "numeric", month: "short" });
const clock = (iso: string) => new Date(iso).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });
const ms = (date: string) => Date.parse(`${date}T12:00:00Z`);

/** «hoy, 7:12» o «26 dic, 7:30». */
export const weighedAt = (e: Pick<WeighIn, "date" | "measuredAt">, today: string) => `${e.date === today ? "hoy" : shortDate(e.date)}, ${clock(e.measuredAt)}`;

/** Lo que hay que refrescar al cambiar un pesaje: el del perfil sale en muchas pantallas. */
export function useWeightChanged() {
  const qc = useQueryClient();
  return () => {
    for (const k of ["weight", "dashboard", "me", "activity"]) void qc.invalidateQueries({ queryKey: [k] });
  };
}

/** Evolución: cada pesaje en gris y la media de 7 días en línea. */
export function WeightChart({ rows, unit, height, axes = true }: { rows: { date: string; value: number | null; avg: number | null }[]; unit: string; height: number; axes?: boolean }) {
  const data = rows.filter((r) => r.value != null).map((r) => ({ ...r, t: ms(r.date) }));
  if (!data.length) return null;
  const all = data.flatMap((r) => [r.value!, r.avg ?? r.value!]);
  const lo = Math.floor(Math.min(...all));
  const hi = Math.max(lo + 1, Math.ceil(Math.max(...all)));
  const day = (t: number) => shortDate(new Date(t).toISOString().slice(0, 10));
  return (
    <ResponsiveContainer width="100%" height={height}>
      <ComposedChart data={data} margin={{ top: 6, right: 8, left: axes ? -14 : 2, bottom: 0 }}>
        {axes && <CartesianGrid stroke="var(--border)" vertical={false} />}
        <XAxis dataKey="t" type="number" domain={["dataMin", "dataMax"]} tickFormatter={day} tick={{ fontSize: 11, fill: "var(--muted)" }} tickLine={false} axisLine={false} minTickGap={40} hide={!axes} />
        <YAxis domain={[lo, hi]} allowDecimals={false} tick={{ fontSize: 11, fill: "var(--muted)" }} tickLine={false} axisLine={false} width={48} hide={!axes} />
        <Tooltip
          contentStyle={{ background: "var(--panel)", border: "1px solid var(--border)", borderRadius: 8, fontSize: 12 }}
          labelStyle={{ color: "var(--muted)" }}
          itemStyle={{ color: "var(--text)" }}
          labelFormatter={(t) => day(Number(t))}
          formatter={(v, name) => [`${kg1(Number(v))} ${unit}`, name]}
        />
        <Line isAnimationActive={false} dataKey="value" name="Pesaje" stroke="none" dot={{ r: 2.5, fill: "var(--muted)", fillOpacity: 0.55, stroke: "none" }} activeDot={{ r: 4, fill: "var(--muted)" }} />
        <Line isAnimationActive={false} dataKey="avg" name="Media de 7 días" stroke="var(--accent)" strokeWidth={2} dot={data.length === 1} activeDot={{ r: 4 }} connectNulls />
      </ComposedChart>
    </ResponsiveContainer>
  );
}

export function WeightLegend() {
  return (
    <div className="weight-legend">
      <span><i className="line" />Media de 7 días</span>
      <span><i className="dot" />Cada pesaje</span>
    </div>
  );
}

export function RangePicker({ value, onChange }: { value: WeightRange; onChange: (v: WeightRange) => void }) {
  return (
    <div className="segmented" role="group" aria-label="Periodo">
      {WEIGHT_RANGES.map(([k, label]) => (
        <button key={k} type="button" className={k === value ? "on" : undefined} aria-pressed={k === value} onClick={() => onChange(k)}>{label}</button>
      ))}
    </div>
  );
}

/** Primer día de un periodo (undefined = todo). */
export const rangeFrom = (r: WeightRange, today: string) => {
  const days = WEIGHT_RANGES.find(([k]) => k === r)![2];
  return days == null ? undefined : addDays(today, -(days - 1));
};

/** Tarjeta de Inicio y de Rendimiento: último peso y tendencia. Lleva a la pantalla Peso. */
export function WeightCard({ w, today, title = "Peso" }: { w: WeightHome; today: Dashboard["today"]; title?: string }) {
  const e = w.latest;
  return (
    <Link to="/peso" className="card card-link stack" style={{ gap: 10 }}>
      <h2 className="row" style={{ margin: 0, gap: 8 }}><Icon name="scale" style={{ color: "var(--accent-text)" }} />{title}<Icon name="right" className="chev" /></h2>
      <div className="kpis">
        <div><b>{kg1(e.weightKg)} <small>kg</small></b><span>{weighedAt(e, today)}</span></div>
        {e.fatPct != null && <div><b>{kg1(e.fatPct)} <small>%</small></b><span>Grasa (estimada)</span></div>}
        {e.muscleKg != null && <div><b>{kg1(e.muscleKg)} <small>kg</small></b><span>Músculo (estimado)</span></div>}
      </div>
      {w.trend.length > 1 && <WeightChart rows={w.trend.map((p) => ({ date: p.date, value: p.weightKg, avg: p.avg }))} unit="kg" height={70} axes={false} />}
      <span className="muted small">
        Media de 7 días {kg1(e.avg7.weightKg)} kg{w.change30 != null && ` · ${signed1(w.change30)} kg en 30 días`}
      </span>
    </Link>
  );
}

/** «Peso y composición» de Rendimiento. */
export function WeightSection() {
  const q = useQuery({ queryKey: ["dashboard"], queryFn: api.dashboard });
  if (!q.data) return null;
  return (
    <>
      <h2 className="section-title">Cuerpo</h2>
      <div className="perf-grid">
        {q.data.weight ? (
          <WeightCard w={q.data.weight} today={q.data.today} title="Peso y composición" />
        ) : (
          <Link to="/peso" className="card card-link stack" style={{ gap: 6 }}>
            <h2 className="row" style={{ margin: 0, gap: 8 }}><Icon name="scale" style={{ color: "var(--accent-text)" }} />Peso y composición<Icon name="right" className="chev" /></h2>
            <span className="muted">Pésate con la báscula Xiaomi desde la app o añade tu peso a mano para ver su evolución.</span>
          </Link>
        )}
      </div>
    </>
  );
}

const localInput = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);

/** Añadir un pesaje a mano, o corregir o borrar uno. */
export function WeighInModal({ entry, onClose }: { entry: WeighIn | null; onClose: () => void }) {
  const changed = useWeightChanged();
  const [kg, setKg] = useState<number | null>(entry?.weightKg ?? null);
  const start = localInput(entry ? new Date(entry.measuredAt) : new Date());
  const [when, setWhen] = useState(start);
  const done = () => {
    changed();
    onClose();
  };
  const save = useMutation({
    mutationFn: () => {
      // Sin tocar la hora se conserva la original, con sus segundos.
      const measuredAt = when === start && entry ? undefined : new Date(when).toISOString();
      return entry ? api.weight.update(entry.id, { weightKg: kg!, measuredAt }) : api.weight.add({ weightKg: kg!, measuredAt });
    },
    onSuccess: done,
  });
  const remove = useMutation({ mutationFn: () => api.weight.remove(entry!.id), onSuccess: done });
  const busy = save.isPending || remove.isPending;
  return (
    <Modal title={entry ? "Editar pesaje" : "Añadir peso"} onClose={onClose} narrow>
      <form className="stack" style={{ gap: 16 }} onSubmit={(ev) => { ev.preventDefault(); save.mutate(); }}>
        <ListGroup footer={entry?.source === "scale" ? "Medido con la báscula." : undefined}>
          <ListField label="Peso" suffix="kg"><NumberInput step={0.05} value={kg} onChange={setKg} /></ListField>
          <ListField label="Fecha y hora"><input type="datetime-local" required value={when} max={localInput(new Date())} onChange={(ev) => setWhen(ev.target.value)} /></ListField>
        </ListGroup>
        <ErrorText error={save.error ?? remove.error} />
        <div className="row">
          <button className="primary" disabled={busy || kg == null || !when}>{entry ? "Guardar" : "Añadir peso"}</button>
          <div className="spacer" />
          {entry && <button type="button" className="ghost danger" disabled={busy} onClick={() => confirm("¿Borrar este pesaje?") && remove.mutate()}>Borrar pesaje</button>}
        </div>
      </form>
    </Modal>
  );
}
