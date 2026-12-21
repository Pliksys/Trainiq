import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { FuelingView } from "@trainiq/client";
import type { FuelingSettings, FuelProduct, FuelProductKind, FuelSegment } from "@trainiq/core";
import { useEffect, useState } from "react";
import { api } from "../api";
import { ListGroup } from "./List";
import { ErrorText, Field, Loading, Modal } from "./ui";

/** Plan de avituallamiento: pautas por hora, plan minuto a minuto y lo que hay que llevar. */

const SEG_LABEL: Record<FuelSegment["sport"], string> = { swim: "Natación", bike: "Bici", run: "Carrera", other: "Prueba" };
const KIND_LABEL: Record<FuelProductKind, string> = { gel: "Gel", drink: "Bebida", bar: "Barrita", chew: "Gominolas", other: "Otro" };

/** «1:05», «−0:15». */
export function clock(s: number): string {
  const neg = s < 0;
  const m = Math.round(Math.abs(s) / 60);
  return `${neg ? "−" : ""}${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`;
}

function parseClock(t: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(t.trim());
  return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 : null;
}

const liters = (ml: number) => `${(ml / 1000).toFixed(1).replace(".", ",")} l`;

export function FuelingPanel({ v }: { v: FuelingView }) {
  const s = v.settings;
  const multi = s.segments.length > 1;
  const carbs = multi
    ? s.segments.filter((x) => x.sport !== "swim").map((x) => `${x.carbsPerHour ?? s.carbsPerHour} ${SEG_LABEL[x.sport].toLowerCase()}`).join(" · ")
    : String(s.carbsPerHour);
  return (
    <div className="stack" style={{ gap: 12 }}>
      <div className="fuel-kpis">
        <div><b>{carbs}</b><span>g/h de hidratos</span></div>
        <div><b>{s.fluidMlPerHour}</b><span>ml/h de líquido</span></div>
        <div><b>{s.sodiumMgPerHour}</b><span>mg/h de sodio</span></div>
      </div>
      <span className="muted small">
        {multi ? `${s.segments.map((x) => `${SEG_LABEL[x.sport]} ${clock(x.durationS)}`).join(" · ")}. ` : `Duración prevista ${clock(v.plan.totals.durationS)}. `}
        Total: {v.plan.totals.carbsG} g de hidratos · {liters(v.plan.totals.fluidMl)} · {(v.plan.totals.sodiumMg / 1000).toFixed(1).replace(".", ",")} g de sodio
        {v.tempC != null ? `. Máxima prevista ${v.tempC} °C.` : "."}
      </span>
      {v.plan.items.length ? (
        <table className="fuel-plan">
          <tbody>
            {v.plan.items.map((x, i) => (
              <tr key={i}>
                <td>{clock(x.atS)}</td>
                <td>{x.text}{multi && <span className="muted small"> · {SEG_LABEL[x.segment].toLowerCase()}</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <span className="muted">Con esta duración no hace falta comer: bebe según la sed.</span>
      )}
      {v.plan.carry.length > 0 && (
        <span className="small"><b>Lleva:</b> {v.plan.carry.map((c) => `${String(c.count).replace(".", ",")} × ${c.name}`).join(" · ")}</span>
      )}
      {s.notes && <span className="small muted" style={{ whiteSpace: "pre-wrap" }}>{s.notes}</span>}
      <span className="muted small">Son pautas generales de deporte de resistencia, no consejo médico. Pruébalo antes en los entrenos largos.</span>
    </div>
  );
}

/** Ventana del plan de una carrera (editable) o de un entreno largo (propuesto). */
export function FuelingModal({ eventId, workoutId, title, onClose }: { eventId?: string; workoutId?: string; title: string; onClose: () => void }) {
  const qc = useQueryClient();
  const key = ["fueling", eventId ?? workoutId];
  const q = useQuery({ queryKey: key, queryFn: () => (eventId ? api.events.fueling(eventId) : api.workouts.fueling(workoutId!)) });
  const [edit, setEdit] = useState(false);
  const save = useMutation({
    mutationFn: (s: FuelingSettings | null) => api.events.setFueling(eventId!, s),
    onSuccess: (v) => {
      qc.setQueryData(key, v);
      setEdit(false);
    },
  });
  const v = q.data;
  return (
    <Modal title={`Avituallamiento · ${title}`} onClose={onClose}>
      {q.isLoading ? (
        <Loading />
      ) : !v ? (
        q.error ? <ErrorText error={q.error} /> : <span className="muted">Este entreno es corto: no necesita plan de avituallamiento.</span>
      ) : edit ? (
        <FuelingEditor v={v} saving={save.isPending} error={save.error} onCancel={() => setEdit(false)} onSave={(s) => save.mutate(s)} onReset={() => save.mutate(null)} />
      ) : (
        <div className="stack" style={{ gap: 14 }}>
          {v.suggested && <span className="muted small">Propuesto según la duración{v.tempC != null ? " y el calor previsto" : ""}. {eventId ? "Ajústalo a lo que te funciona." : ""}</span>}
          <FuelingPanel v={v} />
          {eventId && (
            <div className="row">
              <button className="primary" onClick={() => setEdit(true)}>Editar</button>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}

function FuelingEditor(props: { v: FuelingView; saving: boolean; error: unknown; onSave: (s: FuelingSettings) => void; onReset: () => void; onCancel: () => void }) {
  const [s, setS] = useState<FuelingSettings>(props.v.settings);
  const [times, setTimes] = useState(props.v.settings.segments.map((x) => clock(x.durationS)));
  const set = (p: Partial<FuelingSettings>) => setS((x) => ({ ...x, ...p }));
  const multi = s.segments.length > 1;
  const setSeg = (i: number, p: Partial<FuelSegment>) => set({ segments: s.segments.map((x, j) => (j === i ? { ...x, ...p } : x)) });
  const selected = new Set(s.productIds ?? []);
  const toggle = (id: string) => {
    const all = props.v.products.map((p) => p.id);
    const cur = selected.size ? selected : new Set(all);
    cur.has(id) ? cur.delete(id) : cur.add(id);
    set({ productIds: cur.size === all.length ? [] : [...cur] });
  };
  const valid = times.every((t) => parseClock(t) != null);
  return (
    <form className="stack" style={{ gap: 14 }} onSubmit={(e) => { e.preventDefault(); props.onSave(s); }}>
      <div className="stack" style={{ gap: 8 }}>
        <strong>Objetivo de tiempo</strong>
        {s.segments.map((seg, i) => (
          <div key={i} className="fuel-seg">
            <span>{SEG_LABEL[seg.sport]}</span>
            <Field label="Duración (h:mm)">
              <input
                value={times[i]}
                onChange={(e) => {
                  const t = e.target.value;
                  setTimes((x) => x.map((y, j) => (j === i ? t : y)));
                  const sec = parseClock(t);
                  if (sec) setSeg(i, { durationS: sec });
                }}
              />
            </Field>
            {multi && seg.sport !== "swim" ? (
              <Field label="Hidratos (g/h)"><input type="number" min={0} max={150} value={seg.carbsPerHour ?? s.carbsPerHour} onChange={(e) => setSeg(i, { carbsPerHour: Number(e.target.value) })} /></Field>
            ) : <span />}
          </div>
        ))}
      </div>
      <div className="row" style={{ flexWrap: "wrap" }}>
        {!multi && <Field label="Hidratos (g/h)"><input type="number" min={0} max={150} value={s.carbsPerHour} onChange={(e) => set({ carbsPerHour: Number(e.target.value) })} /></Field>}
        <Field label="Líquido (ml/h)"><input type="number" min={0} max={1500} step={50} value={s.fluidMlPerHour} onChange={(e) => set({ fluidMlPerHour: Number(e.target.value) })} /></Field>
        <Field label="Sodio (mg/h)"><input type="number" min={0} max={2000} step={50} value={s.sodiumMgPerHour} onChange={(e) => set({ sodiumMgPerHour: Number(e.target.value) })} /></Field>
        <Field label="Cada (min)"><input type="number" min={10} max={45} step={5} value={s.intervalMin ?? 20} onChange={(e) => set({ intervalMin: Number(e.target.value) })} /></Field>
      </div>
      <div className="stack" style={{ gap: 6 }}>
        <strong>Mis productos</strong>
        <div className="pill-row">
          {props.v.products.map((p) => (
            <button key={p.id} type="button" className={`pill${!selected.size || selected.has(p.id) ? " on" : ""}`} aria-pressed={!selected.size || selected.has(p.id)} onClick={() => toggle(p.id)}>
              {p.name} · {p.carbsG} g
            </button>
          ))}
        </div>
        <span className="muted small">Los productos se editan en Configuración › Avituallamiento.</span>
      </div>
      <Field label="Notas (avituallamientos de la organización, qué te sienta bien…)"><textarea value={s.notes ?? ""} onChange={(e) => set({ notes: e.target.value || null })} /></Field>
      <ErrorText error={props.error} />
      <div className="row">
        <button className="primary" disabled={props.saving || !valid}>Generar plan</button>
        <button type="button" onClick={props.onCancel}>Cancelar</button>
        <div className="spacer" />
        {!props.v.suggested && <button type="button" className="ghost" onClick={props.onReset}>Volver a lo propuesto</button>}
      </div>
    </form>
  );
}

const newProduct = (): FuelProduct => ({ id: `p${Date.now().toString(36)}`, name: "", kind: "gel", carbsG: 25, sodiumMg: 0, fluidMl: 0, caffeineMg: 0 });

/** Configuración › Avituallamiento: los geles, bebidas y barritas que usa el atleta. */
export function FuelProductsSettings() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["fuel-products"], queryFn: api.fuelProducts.get });
  const [list, setList] = useState<FuelProduct[] | null>(null);
  useEffect(() => {
    if (q.data) setList(q.data.products);
  }, [q.data]);
  const save = useMutation({
    mutationFn: (p: FuelProduct[] | null) => api.fuelProducts.set(p),
    onSuccess: (r) => {
      qc.setQueryData(["fuel-products"], r);
      void qc.invalidateQueries({ queryKey: ["fueling"] });
    },
  });
  if (!list || !q.data) return q.error ? <ErrorText error={q.error} /> : <Loading />;
  const dirty = JSON.stringify(list) !== JSON.stringify(q.data.products);
  const upd = (i: number, p: Partial<FuelProduct>) => setList(list.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const num = (v: string) => (v === "" ? 0 : Number(v));
  return (
    <form className="stack" style={{ gap: 16 }} onSubmit={(e) => { e.preventDefault(); save.mutate(list.filter((p) => p.name.trim())); }}>
      <ListGroup title="Mis productos" footer={q.data.custom ? "Los usa el plan de avituallamiento de tus carreras y entrenos largos." : "Son productos de ejemplo: pon los tuyos para que el plan diga cuántos llevar."}>
        <div className="stack" style={{ gap: 10, padding: 12 }}>
          {list.map((p, i) => (
            <div key={p.id} className="fuel-prod">
              <Field label="Nombre"><input value={p.name} onChange={(e) => upd(i, { name: e.target.value })} placeholder="p. ej. Maurten 100" /></Field>
              <Field label="Tipo">
                <select value={p.kind} onChange={(e) => upd(i, { kind: e.target.value as FuelProductKind })}>
                  {Object.entries(KIND_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                </select>
              </Field>
              <Field label="Hidratos (g)"><input type="number" min={0} value={p.carbsG} onChange={(e) => upd(i, { carbsG: num(e.target.value) })} /></Field>
              <Field label="Sodio (mg)"><input type="number" min={0} value={p.sodiumMg} onChange={(e) => upd(i, { sodiumMg: num(e.target.value) })} /></Field>
              <Field label="Líquido (ml)"><input type="number" min={0} value={p.fluidMl} onChange={(e) => upd(i, { fluidMl: num(e.target.value) })} /></Field>
              <Field label="Cafeína (mg)"><input type="number" min={0} value={p.caffeineMg} onChange={(e) => upd(i, { caffeineMg: num(e.target.value) })} /></Field>
              <button type="button" className="ghost danger" onClick={() => setList(list.filter((_, j) => j !== i))}>Quitar</button>
            </div>
          ))}
          <div className="row">
            <button type="button" className="ghost" onClick={() => setList([...list, newProduct()])}>Añadir producto</button>
          </div>
        </div>
      </ListGroup>
      <div className="row">
        <button className="primary" disabled={!dirty || save.isPending}>Guardar</button>
        {q.data.custom && <button type="button" className="ghost" onClick={() => save.mutate(null)}>Volver a los de ejemplo</button>}
        {save.isSuccess && !dirty && <span className="small" style={{ color: "var(--ok)" }}>Guardado</span>}
        <ErrorText error={save.error} />
      </div>
    </form>
  );
}
