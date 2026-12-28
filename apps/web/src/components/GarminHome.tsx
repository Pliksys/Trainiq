import { LOAD_BALANCE_LABELS, LOAD_STATUS_LABELS, TRAINING_STATUS_LABELS, vo2Trend, type GarminFitness, type GarminHome } from "@trainiq/core";
import type { ReactNode } from "react";
import { Link, useLocation } from "react-router";
import { fmt } from "./ui";
import { Icon, type IconName } from "./Icon";

const n0 = (v: number) => Math.round(v).toLocaleString("es-ES", { useGrouping: "always" });
const n1 = (v: number) => v.toLocaleString("es-ES", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

function Head({ icon, color, children }: { icon: IconName; color?: string; children: ReactNode }) {
  return (
    <div className="gh-head">
      <Icon name={icon} size={18} style={{ color: color ?? "var(--accent-text)" }} />
      {children}
    </div>
  );
}

function Key({ kind, children }: { kind: string; children: ReactNode }) {
  return <span><i className={`gh-${kind}`} />{children}</span>;
}

/** Tarjeta «Tu día»: kcal y su previsión, pasos y minutos de intensidad de Garmin. */
export function GarminDayCard({ day }: { day: NonNullable<GarminHome["day"]> }) {
  const location = useLocation();
  const { kcal: k, steps: s, intensity: i } = day;
  const time = day.dataUntil ?? new Date(day.updatedAt).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });
  const max = Math.max(1, k?.forecast ?? k?.total ?? 1);
  const pct = (v: number) => `${Math.min(100, (v / max) * 100)}%`;
  const left = (k?.restLeft ?? 0) + (k?.movingLeft ?? 0);
  const maxSteps = Math.max(1, ...(s?.days.map((d) => d.steps ?? 0) ?? []));
  return (
    <Link to={`/metricas/${day.date}`} state={{ background: location }} className="card card-link stack" style={{ gap: 14 }}>
      <div className="row" style={{ gap: 8 }}>
        <h2 style={{ margin: 0 }}>Tu día</h2>
        <span className="muted small">Garmin · datos hasta las {time}</span>
        <Icon name="right" className="chev" />
      </div>
      {day.behind && <p className="gh-warn small" style={{ margin: 0 }}>El reloj lleva rato sin enviar datos. Abre Garmin Connect para sincronizarlo.</p>}
      <div className="gh-cols">
        {k && (
          <div>
            <Head icon="flame" color="var(--run)">Calorías</Head>
            <div className="gh-nums">
              <div><b>{n0(k.total)}</b><span>quemadas</span></div>
              {k.forecast != null && <div><b style={{ color: "var(--accent-text)" }}>{n0(k.forecast)}</b><span>previstas al acabar el día</span></div>}
            </div>
            <div className="gh-bar">
              <i className="gh-rest" style={{ width: pct(k.resting) }} />
              <i className="gh-active" style={{ width: pct(k.active) }} />
              {!!k.workoutsLeft && <i className="gh-plan" style={{ width: pct(k.workoutsLeft) }} />}
            </div>
            <div className="gh-keys">
              <Key kind="rest">Reposo {n0(k.resting)}</Key>
              <Key kind="active">Activas {n0(k.active)}</Key>
              {!!k.workoutsLeft && <Key kind="plan">Entrenos por hacer ~{n0(k.workoutsLeft)}</Key>}
              {left > 0 && <Key kind="left">Reposo y movimiento que faltan ~{n0(left)}</Key>}
            </div>
          </div>
        )}
        {s && (
          <div>
            <Head icon="steps">Pasos</Head>
            <div className="gh-nums">
              <div><b>{n0(s.today)}</b><span>{[s.goal && `de ${n0(s.goal)}`, s.avg7 != null && `media 7 d: ${n0(s.avg7)}`].filter(Boolean).join(" · ")}</span></div>
            </div>
            <div className="gh-steps">
              {s.days.map((d) => (
                <div key={d.date} className={d.date === day.date ? "today" : undefined} title={`${fmt.date(d.date)}: ${d.steps != null ? `${n0(d.steps)} pasos` : "sin datos"}`}>
                  <u><i style={{ height: `${((d.steps ?? 0) / maxSteps) * 100}%` }} /></u>
                  <span>{fmt.date(d.date, { weekday: "narrow" })}</span>
                </div>
              ))}
            </div>
          </div>
        )}
        <div>
          <Head icon="clock">Minutos de intensidad</Head>
          <div className="gh-nums">
            <div><b>{n0(i.week)}</b><span>{i.goal ? `de ${i.goal} esta semana` : "esta semana"} · hoy {i.today}</span></div>
          </div>
          {!!i.goal && <div className="gh-bar"><i className="gh-done" style={{ width: `${Math.min(100, (i.week / i.goal) * 100)}%` }} /></div>}
          <div className="gh-keys">
            {day.floors != null && <span>Pisos hoy {day.floors}</span>}
            {day.stressAvg != null && <span>Estrés medio {day.stressAvg}</span>}
          </div>
        </div>
      </div>
    </Link>
  );
}

/** «Tu día» mientras el reloj no ha enviado nada de hoy: lo dice y enseña ayer. */
export function GarminWaitingCard({ y }: { y: NonNullable<GarminHome["yesterday"]> }) {
  const location = useLocation();
  return (
    <Link to={`/metricas/${y.date}`} state={{ background: location }} className="card card-link stack" style={{ gap: 14 }}>
      <div className="row" style={{ gap: 8 }}>
        <h2 style={{ margin: 0 }}>Tu día</h2>
        <span className="muted small">Garmin · aún sin datos de hoy</span>
        <Icon name="right" className="chev" />
      </div>
      <p className="muted" style={{ margin: 0 }}>Sincroniza el reloj con Garmin Connect para ver tus calorías y pasos de hoy.</p>
      <div className="gh-nums">
        {y.totalKcal != null && <div><b>{n0(y.totalKcal)}</b><span>kcal ayer</span></div>}
        {y.steps != null && <div><b>{n0(y.steps)}</b><span>pasos ayer</span></div>}
      </div>
    </Link>
  );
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
