import { LOAD_BALANCE_LABELS, LOAD_STATUS_LABELS, TRAINING_STATUS_LABELS, vo2Trend, type GarminFitness } from "@trainiq/core";
import type { ReactNode } from "react";
import { Icon } from "./Icon";

const n0 = (v: number) => Math.round(v).toLocaleString("es-ES", { useGrouping: "always" });
const n1 = (v: number) => v.toLocaleString("es-ES", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

function Key({ kind, children }: { kind: string; children: ReactNode }) {
  return <span><i className={`gh-${kind}`} />{children}</span>;
}

/** Tarjeta «Condición»: VO₂máx, estado de entrenamiento y carga según Garmin. */
export function ConditionCard({ c }: { c: GarminFitness }) {
  const { vo2max: v, load, balance: b } = c;
  const vo2 = [
    { sport: "run" as const, label: "carrera", now: v?.run, prev: v?.runPrev },
    { sport: "bike" as const, label: "bici", now: v?.bike, prev: v?.bikePrev },
  ].filter((x) => x.now != null);
  const parts = [
    { label: "Aeróbica baja", kind: "low", value: b?.aerobicLow ?? 0 },
    { label: "Aeróbica alta", kind: "active", value: b?.aerobicHigh ?? 0 },
    { label: "Anaeróbica", kind: "ana", value: b?.anaerobic ?? 0 },
  ];
  const total = parts.reduce((s, p) => s + p.value, 0);
  const status = c.status ? TRAINING_STATUS_LABELS[c.status] : undefined;
  const loadLabel = load?.status ? LOAD_STATUS_LABELS[load.status] : undefined;
  const balanceLabel = b?.feedback ? LOAD_BALANCE_LABELS[b.feedback] : undefined;
  return (
    <div className="card stack" style={{ gap: 12 }}>
      <h2 style={{ margin: 0 }}>Condición <span className="muted small" style={{ fontWeight: 400 }}>· Garmin</span></h2>
      {vo2.length > 0 && (
        <div className="kpis">
          {vo2.map((x) => (
            <div key={x.sport}>
              <b>{n1(x.now!)}</b>
              <span><Icon name={x.sport} size={14} style={{ color: `var(--${x.sport})` }} /> VO₂máx {x.label}</span>
              {x.prev != null && <span style={{ display: "block" }}>{vo2Trend(x.now!, x.prev)}</span>}
            </div>
          ))}
        </div>
      )}
      {status && <div className="gh-line"><span className="muted">Estado de entrenamiento</span><strong>{status}</strong></div>}
      {load?.acute != null && load.chronic != null && (
        <div className="gh-line">
          <span className="muted">Carga 7 d / 28 d</span>
          <span>
            <strong>{n0(load.acute)}</strong> / {n0(load.chronic)}{" "}
            {loadLabel && <span className={load.status === "OPTIMAL" ? "gh-ok" : "gh-warn"}>{loadLabel}{load.ratio != null && ` · ${n1(load.ratio)}`}</span>}
          </span>
        </div>
      )}
      {total > 0 && (
        <div>
          <div className="gh-line">
            <span className="muted">Reparto de la carga (4 semanas)</span>
            {balanceLabel && <span className={b?.feedback === "BALANCED" ? "gh-ok" : "gh-warn"}>{balanceLabel}</span>}
          </div>
          <div className="gh-bar">{parts.map((p) => <i key={p.kind} className={`gh-${p.kind}`} style={{ width: `${(p.value / total) * 100}%` }} />)}</div>
          <div className="gh-keys">{parts.map((p) => <Key key={p.kind} kind={p.kind}>{p.label} {Math.round((p.value / total) * 100)} %</Key>)}</div>
        </div>
      )}
    </div>
  );
}
