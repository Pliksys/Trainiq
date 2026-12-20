import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { TrainerPlanConnection } from "@trainiq/client";
import { useState } from "react";
import { api } from "../api";
import { ErrorText } from "./ui";
import { Icon } from "./Icon";

type Rules = TrainerPlanConnection["rules"];
const DAYS = ["L", "M", "X", "J", "V", "S", "D"];
const SPORTS: [keyof Rules, string][] = [
  ["run", "Carrera"],
  ["swim", "Natación"],
  ["bike", "Bici"],
];
const when = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString("es-ES", { dateStyle: "medium", timeStyle: "short" }) : "nunca");

/** Reglas: qué días de la semana se importan de cada disciplina. */
function RulesEditor({ value, onChange, disabled }: { value: Rules; onChange: (r: Rules) => void; disabled?: boolean }) {
  return (
    <div className="stack" style={{ gap: 6 }}>
      {SPORTS.map(([k, label]) => (
        <div key={k} className="row" style={{ gap: 6 }}>
          <span style={{ width: 80 }}>{label}</span>
          {DAYS.map((d, i) => {
            const on = value[k].includes(i + 1);
            return (
              <button
                key={d}
                type="button"
                disabled={disabled}
                className={`pill${on ? " active" : ""}`}
                style={{ padding: "4px 10px", ...(on ? { background: "var(--accent-strong)", color: "var(--on-accent)", borderColor: "var(--accent-strong)" } : {}) }}
                onClick={() => onChange({ ...value, [k]: on ? value[k].filter((x) => x !== i + 1) : [...value[k], i + 1].sort() })}
              >
                {d}
              </button>
            );
          })}
          <button type="button" className="ghost small" disabled={disabled} onClick={() => onChange({ ...value, [k]: value[k].length === 7 ? [] : [1, 2, 3, 4, 5, 6, 7] })}>
            {value[k].length === 7 ? "Ninguno" : "Todos"}
          </button>
        </div>
      ))}
    </div>
  );
}

/**
 * TrainerPlan (app de la entrenadora): Trainiq importa solo los entrenos según las reglas,
 * los actualiza si la entrenadora los cambia y los quita si los borra. Solo lectura.
 */
export function TrainerPlanCard() {
  const qc = useQueryClient();
  const status = useQuery({ queryKey: ["trainerplan"], queryFn: api.trainerplan.status });
  const [key, setKey] = useState("");
  const [rules, setRules] = useState<Rules>({ run: [1, 2, 3, 4, 5, 6, 7], swim: [5], bike: [6] });
  const done = () => {
    setKey("");
    for (const k of ["trainerplan", "calendar", "dashboard"]) void qc.invalidateQueries({ queryKey: [k] });
  };
  const connect = useMutation({ mutationFn: () => api.trainerplan.connect(key, rules), onSuccess: done });
  const save = useMutation({ mutationFn: (r: Rules) => api.trainerplan.setRules(r), onSuccess: done });
  const sync = useMutation({ mutationFn: api.trainerplan.sync, onSuccess: done });
  const disconnect = useMutation({ mutationFn: api.trainerplan.disconnect, onSuccess: done });
  const s = status.data;
  if (s && !s.available) return null;
  const c = s?.connection;
  return (
    <div className="card stack">
      <h2 style={{ margin: 0 }}>TrainerPlan (entrenos de la entrenadora)</h2>
      <p className="muted small" style={{ margin: 0 }}>
        Trainiq importa solo los entrenos de TrainerPlan de los días que elijas (cada 30 minutos, de una semana atrás a cuatro
        por delante), con su estructura, los actualiza si la entrenadora los cambia y los quita si los borra (salvo que ya
        estén hechos). Si borras uno en Trainiq, no vuelve. Solo lee TrainerPlan.
      </p>
      {c ? (
        <>
          <div className="row">
            <span><Icon name="check" /> Conectado{c.athleteName ? ` como ${c.athleteName}` : ""}</span>
            <span className="muted small">Última importación: {when(c.lastSyncAt)}</span>
            <div className="spacer" />
            <button disabled={sync.isPending} onClick={() => sync.mutate()}>{sync.isPending ? "Importando…" : "Importar ahora"}</button>
            <button className="danger" onClick={() => confirm("¿Desconectar TrainerPlan? Los entrenos ya importados se quedan.") && disconnect.mutate()}>
              Desconectar
            </button>
          </div>
          {c.lastError && <span className="small error">Último error: {c.lastError}</span>}
          <strong className="small">Qué se importa</strong>
          <RulesEditor value={c.rules} onChange={(r) => save.mutate(r)} disabled={save.isPending} />
          {sync.data && (
            <span className="small">
              {sync.data.created} nuevos · {sync.data.updated} cambiados · {sync.data.deleted} quitados
            </span>
          )}
        </>
      ) : (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            connect.mutate();
          }}
        >
          <label className="field">
            Clave de TrainerPlan (tp_live_…) o la URL de su conector
            <input type="password" value={key} onChange={(e) => setKey(e.target.value)} autoComplete="off" required />
          </label>
          <p className="muted small" style={{ margin: 0 }}>
            En TrainerPlan, crea una clave para Trainiq (con lectura basta). Se guarda cifrada y solo se usa para leer tu calendario.
          </p>
          <strong className="small">Qué se importa</strong>
          <RulesEditor value={rules} onChange={setRules} />
          <div>
            <button className="primary" disabled={connect.isPending || !key}>{connect.isPending ? "Conectando…" : "Conectar"}</button>
          </div>
        </form>
      )}
      <ErrorText error={connect.error ?? save.error ?? sync.error ?? disconnect.error} />
    </div>
  );
}
