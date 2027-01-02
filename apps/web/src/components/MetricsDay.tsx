import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  HRV_STATUS_LABELS,
  READINESS_LABELS,
  SLEEP_PHASE_LABELS,
  SLEEP_QUALIFIER_LABELS,
  SLEEP_SUBSCORE_LABELS,
  addDays,
  clockPlus,
  meanOf,
  type DailyMetricsSeries,
  type SleepPhase,
} from "@trainiq/core";
import type { DailyMetricsDay, DailyMetricsTrendPoint } from "@trainiq/client";
import type { ReactNode } from "react";
import { api } from "../api";
import { useLocation, useNavigate, useParams } from "react-router";
import { BackButton, ErrorText, Loading, Modal, fmt, useBackLabel } from "./ui";
import { Icon } from "./Icon";

/**
 * Detalle de las métricas diarias de Garmin (se abre desde la tarjeta «Métricas» del
 * calendario): resumen, sueño con hipnograma, la noche cada 5 min, el día y 28 días.
 */

const W = 1000;
const AXIS = 40;

const hm = (s: number) => `${Math.floor(s / 3600)}:${String(Math.round((s % 3600) / 60)).padStart(2, "0")} h`;
const n1 = (v: number) => v.toLocaleString("es-ES", { maximumFractionDigits: 1 });
const PHASE_COLOR: Record<SleepPhase, string> = { 0: "var(--m-deep)", 1: "var(--m-light)", 2: "var(--m-rem)", 3: "var(--m-awake)" };
/** Fila del hipnograma (arriba despierto, abajo profundo). */
const PHASE_ROW: Record<SleepPhase, number> = { 3: 0, 2: 1, 1: 2, 0: 3 };

export function MetricsDayView({ date, onDate }: { date: string; onDate?: (d: string) => void }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["metrics", date], queryFn: () => api.metrics.day(date) });
  const refresh = useMutation({
    mutationFn: () => api.metrics.refresh(date),
    onSuccess: (d) => {
      qc.setQueryData(["metrics", date], d);
      // Inicio y Nutrición enseñan las kcal y los pasos de este mismo día.
      for (const k of ["calendar", "dashboard", "nutrition"]) void qc.invalidateQueries({ queryKey: [k] });
    },
  });
  const head = (
    <div className="mt-head">
      <div>
        <div className="mt-title">
          <Icon name="heart" className="mt-heart" />{" "}
          Métricas · {fmt.date(date, { weekday: "long", day: "numeric", month: "short" })}
        </div>
        {q.data && <div className="muted small">Garmin · consultado {updatedLabel(q.data.metrics.updatedAt)}</div>}
      </div>
      <div className="mt-actions">
        <button className="btn" onClick={() => refresh.mutate()} disabled={refresh.isPending} title="Volver a pedir las métricas de este día a Garmin">
          {refresh.isPending ? "Actualizando…" : <><Icon name="sync" /> Actualizar desde Garmin</>}
        </button>
        {onDate && (
          <>
            <button className="btn" aria-label="Día anterior" onClick={() => onDate(addDays(date, -1))}>
              <Icon name="left" />
            </button>
            <button className="btn" aria-label="Día siguiente" onClick={() => onDate(addDays(date, 1))}>
              <Icon name="right" />
            </button>
          </>
        )}
      </div>
    </div>
  );
  if (q.isLoading) return <>{head}<Loading /></>;
  if (!q.data) {
    return (
      <>
        {head}
        <ErrorText error={refresh.error} />
        <p className="muted">{q.error instanceof Error ? q.error.message : "No hay métricas de este día."}</p>
      </>
    );
  }
  return (
    <div className="mt">
      {head}
      <ErrorText error={refresh.error} />
      <MetricsBody d={q.data} />
    </div>
  );
}

function updatedLabel(iso: string) {
  const d = new Date(iso);
  const today = new Date().toDateString() === d.toDateString();
  const time = d.toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });
  return today ? `a las ${time}` : `el ${d.toLocaleDateString("es-ES", { day: "numeric", month: "short" })} a las ${time}`;
}

function MetricsBody({ d }: { d: DailyMetricsDay }) {
  const m = d.metrics;
  const det = m.details ?? {};
  const day = det.day ?? {};
  const sl = det.sleep ?? {};
  const hrv = det.hrv ?? {};
  const rd = det.readiness ?? {};
  const night = d.series?.night;
  const prev = d.trend.filter((t) => t.date < m.date);
  const avg = (k: keyof DailyMetricsTrendPoint) => meanOf(prev.map((t) => t[k] as number | null));
  const sleepAvg = avg("sleepScore");
  const rhrAvg = avg("restingHr");

  const tiles: ReactNode[] = [];
  if (rd.score != null)
    tiles.push(<Tile key="rd" label="Disposición para entrenar" value={String(rd.score)} color={rd.score < 25 ? "var(--danger)" : rd.score < 50 ? "var(--warn)" : "var(--ok)"} sub={[rd.level && (READINESS_LABELS[rd.level] ?? rd.level), rd.recoveryTimeMin ? `recuperación ${Math.round(rd.recoveryTimeMin / 60)} h` : null]} />);
  if (m.sleepSeconds != null)
    tiles.push(<Tile key="sl" label="Sueño" value={hm(m.sleepSeconds)} sub={[m.sleepScore != null && `puntuación ${m.sleepScore}`, sleepAvg != null && `28 d: ${Math.round(sleepAvg)}`]} />);
  if (m.hrvLastNight != null)
    tiles.push(<Tile key="hrv" label="VFC nocturna" value={`${Math.round(m.hrvLastNight)} ms`} color={m.hrvStatus === "BALANCED" ? "var(--ok)" : m.hrvStatus ? "var(--warn)" : undefined} sub={[m.hrvStatus && (HRV_STATUS_LABELS[m.hrvStatus] ?? m.hrvStatus.toLowerCase()), m.hrvWeeklyAvg != null && `7 d: ${Math.round(m.hrvWeeklyAvg)}`]} />);
  if (m.restingHr != null)
    tiles.push(<Tile key="rhr" label="FC en reposo" value={`${m.restingHr} ppm`} sub={[rhrAvg != null && `28 d: ${Math.round(rhrAvg)}`, day.minHr != null && `mín. ${day.minHr}`]} />);
  if (m.bodyBatteryHigh != null)
    tiles.push(<Tile key="bb" label="Body Battery" value={String(day.bodyBatteryLatest ?? m.bodyBatteryHigh)} color="var(--ok)" sub={[m.bodyBatteryLow != null && `mín. ${m.bodyBatteryLow} · máx. ${m.bodyBatteryHigh}`, sl.bodyBatteryChange != null && `+${sl.bodyBatteryChange} por la noche`]} />);
  if (day.stressAvg != null) tiles.push(<Tile key="st" label="Estrés medio" value={String(day.stressAvg)} sub={[sl.avgStress != null && `en sueño ${Math.round(sl.avgStress)}`, day.stressMax != null && `máx. ${day.stressMax}`]} />);

  const sleepStats: [string, ReactNode][] = [
    ["Despertares", sl.awakeCount],
    ["Momentos inquietos", sl.restlessMoments],
    ["Estrés en sueño", sl.avgStress != null ? Math.round(sl.avgStress) : null],
    ["FC media", sl.avgHr != null ? `${Math.round(sl.avgHr)} ppm` : null],
    ["Respiración", sl.respirationAvg != null ? <>{n1(sl.respirationAvg)} rpm {sl.respirationLow != null && sl.respirationHigh != null && <span className="muted">({sl.respirationLow}–{sl.respirationHigh})</span>}</> : null],
    ["SpO₂", sl.spo2Avg != null ? <>{n1(sl.spo2Avg)} % {sl.spo2Low != null && <span className="muted">(mín. {sl.spo2Low})</span>}</> : null],
    ["Alteraciones resp.", sl.breathingDisruption ? (sl.breathingDisruption === "NONE" ? "ninguna" : sl.breathingDisruption.toLowerCase()) : null],
    ["Siesta", sl.napS ? hm(sl.napS) : null],
  ];
  const dayStats: [string, ReactNode][] = [
    ["Pasos", day.steps != null ? <>{day.steps.toLocaleString("es-ES")} {day.stepGoal && <span className="muted">/ {day.stepGoal.toLocaleString("es-ES")}</span>}</> : null],
    ["Distancia", day.distanceM != null ? fmt.dist(day.distanceM) : null],
    ["Calorías activas", day.activeKcal != null ? `${day.activeKcal} kcal` : null],
    ["Calorías totales", day.totalKcal != null ? `${day.totalKcal} kcal` : null],
    ["Min. de intensidad", day.moderateMin != null || day.vigorousMin != null ? <>{(day.moderateMin ?? 0) + 2 * (day.vigorousMin ?? 0)} {day.intensityGoalMin ? <span className="muted">/ {day.intensityGoalMin} sem.</span> : null}</> : null],
    ["Pisos", day.floorsUp != null ? Math.round(day.floorsUp) : null],
    ["FC mín.–máx.", day.minHr != null && day.maxHr != null ? `${day.minHr}–${day.maxHr} ppm` : null],
    ["FC reposo 7 d", day.restingHr7d != null ? `${day.restingHr7d} ppm` : null],
    ["Activo / sedentario", day.activeS != null || day.sedentaryS != null ? `${hm((day.activeS ?? 0) + (day.highlyActiveS ?? 0))} / ${hm(day.sedentaryS ?? 0)}` : null],
    ["Body Battery", day.bodyBatteryCharged != null ? `+${day.bodyBatteryCharged} / −${day.bodyBatteryDrained ?? 0}` : null],
    ["Respiración (despierto)", day.respirationAvg != null ? `${n1(day.respirationAvg)} rpm` : null],
    ["SpO₂ del día", day.spo2Avg != null ? `${n1(day.spo2Avg)} %` : null],
  ];
  const subs = SLEEP_SUBSCORE_LABELS.map(([k, label]) => [label, sl.scores?.[k]] as const).filter(([, v]) => v);

  return (
    <>
      {tiles.length > 0 && <div className="mt-tiles">{tiles}</div>}

      {m.sleepSeconds != null && (
        <section className="mt-sec">
          <h3>
            Sueño{" "}
            {m.sleepStart && m.sleepEnd && (
              <span className="muted small">
                {m.sleepStart} → {m.sleepEnd}
              </span>
            )}
          </h3>
          {!!night?.levels?.length && m.sleepStart ? <Hypnogram levels={night.levels} start={m.sleepStart} /> : null}
          <div className="mt-phases">
            {(
              [
                [0, m.deepSleepSeconds],
                [1, m.lightSleepSeconds],
                [2, m.remSleepSeconds],
                [3, m.awakeSleepSeconds],
              ] as [SleepPhase, number | null][]
            )
              .filter(([, s]) => s != null)
              .map(([p, s]) => (
                <span key={p}>
                  <i className="mt-sw" style={{ background: PHASE_COLOR[p] }} />
                  {SLEEP_PHASE_LABELS[p]} <strong>{hm(s!)}</strong>
                  {p !== 3 && m.sleepSeconds ? <span className="muted"> {Math.round((s! / m.sleepSeconds) * 100)} %</span> : null}
                </span>
              ))}
          </div>
          <Stats items={sleepStats} />
          {subs.length > 0 && (
            <div className="mt-subs">
              <span className="muted small">Notas de Garmin:</span>
              {subs.map(([label, v]) => (
                <span key={label} className={`mt-chip q-${(v!.qualifier ?? "").toLowerCase()}`}>
                  {label}
                  {v!.qualifier ? ` · ${SLEEP_QUALIFIER_LABELS[v!.qualifier] ?? v!.qualifier.toLowerCase()}` : v!.value != null ? ` · ${v!.value}` : ""}
                </span>
              ))}
            </div>
          )}
        </section>
      )}

      {night && m.sleepStart && (night.hr || night.hrv || night.resp || night.spo2) && (
        <section className="mt-sec half">
          <h3>
            La noche, cada {night.stepMin} min <span className="muted small">sombreado: despierto · discontinua: media</span>
          </h3>
          <NightLine label="FC" unit="ppm" color="var(--m-hr)" night={night} values={night.hr} start={m.sleepStart} />
          <NightLine label="VFC" unit="ms" color="var(--accent)" night={night} values={night.hrv} start={m.sleepStart} band={hrv.baseline?.balancedLow != null && hrv.baseline.balancedUpper != null ? [hrv.baseline.balancedLow, hrv.baseline.balancedUpper] : undefined} extra={[hrv.max5Min != null && `máx. 5 min ${Math.round(hrv.max5Min)}`, hrv.baseline?.balancedLow != null && `rango equilibrado ${Math.round(hrv.baseline.balancedLow)}–${Math.round(hrv.baseline.balancedUpper ?? 0)} (franja)`]} />
          <NightLine label="Respiración" unit="rpm" color="var(--m-resp)" night={night} values={night.resp} start={m.sleepStart} height={50} />
          <NightLine label="SpO₂" unit="%" color="var(--m-spo2)" night={night} values={night.spo2} start={m.sleepStart} height={50} />
          <NightLine label="Estrés" unit="" color="var(--warn)" night={night} values={night.stress} start={m.sleepStart} height={50} />
        </section>
      )}

      {(d.series?.day || dayStats.some(([, v]) => v != null)) && (
        <section className="mt-sec half">
          <h3>
            El día <span className="muted small">se va completando durante el día</span>
          </h3>
          {d.series?.day?.bodyBattery && <DayCurve label="Body Battery" values={d.series.day.bodyBattery} step={d.series.day.stepMin} kind="area" />}
          {d.series?.day?.stress && <DayCurve label="Estrés" note="azul: reposo · naranja: estrés" values={d.series.day.stress} step={d.series.day.stepMin} kind="bars" />}
          <Stats items={dayStats} />
        </section>
      )}

      {d.trend.length > 1 && (
        <section className="mt-sec">
          <h3>
            Últimos {d.trend.length} días <span className="muted small">el día resaltado · discontinua: media</span>
          </h3>
          <div className="mt-trend">
            <TrendBars label="Sueño" trend={d.trend} k="sleepSeconds" color="var(--m-deep)" format={(v) => hm(v)} />
            <TrendBars label="VFC" trend={d.trend} k="hrvLastNight" color="var(--accent)" format={(v) => `${Math.round(v)} ms`} band={hrv.baseline?.balancedLow != null && hrv.baseline.balancedUpper != null ? [hrv.baseline.balancedLow, hrv.baseline.balancedUpper] : undefined} min={20} />
            <TrendBars label="FC en reposo" trend={d.trend} k="restingHr" color="var(--m-hr)" format={(v) => `${Math.round(v)}`} min={30} />
            <TrendBars label="Body Battery recargado" trend={d.trend} k="bodyBatteryChange" color="var(--ok)" format={(v) => `+${Math.round(v)}`} />
            <TrendBars label="Puntuación de sueño" trend={d.trend} k="sleepScore" color="var(--m-light)" format={(v) => `${Math.round(v)}`} />
            <TrendBars label="Disposición para entrenar" trend={d.trend} k="readiness" color="var(--warn)" format={(v) => `${Math.round(v)}`} />
          </div>
        </section>
      )}
    </>
  );
}

function Tile({ label, value, sub, color }: { label: string; value: string; sub: (string | false | null | undefined)[]; color?: string }) {
  return (
    <div className="mt-tile">
      <div className="mt-tl">{label}</div>
      <div className="mt-tv" style={color ? { color } : undefined}>
        {value}
      </div>
      <div className="mt-ts">{sub.filter(Boolean).join(" · ")}</div>
    </div>
  );
}

function Stats({ items }: { items: [string, ReactNode][] }) {
  const shown = items.filter(([, v]) => v != null && v !== "");
  if (!shown.length) return null;
  return (
    <div className="mt-kv">
      {shown.map(([k, v]) => (
        <div key={k}>
          <span className="muted small">{k}</span>
          <strong>{v}</strong>
        </div>
      ))}
    </div>
  );
}

/** Marcas de hora en punto entre el inicio del sueño y `total` minutos después. */
function hourTicks(start: string, total: number, every = 1) {
  const [h, m] = start.split(":").map(Number);
  const first = (60 - m!) % 60;
  const out: { min: number; label: string }[] = [];
  for (let t = first, i = 0; t <= total; t += 60, i++) {
    const hour = (h! + Math.round((t + m!) / 60)) % 24;
    if (i % every === 0) out.push({ min: t, label: `${String(hour).padStart(2, "0")} h` });
  }
  return out;
}

function Hypnogram({ levels, start }: { levels: [number, number, SleepPhase][]; start: string }) {
  const total = Math.max(...levels.map((l) => l[1]));
  const lane = 22;
  const h = lane * 4;
  const x = (min: number) => AXIS + (min / total) * (W - AXIS);
  return (
    <svg viewBox={`0 0 ${W} ${h + 16}`} className="mt-chart" role="img" aria-label="Fases del sueño">
      {([3, 2, 1, 0] as SleepPhase[]).map((p) => (
        <text key={p} x={0} y={PHASE_ROW[p] * lane + lane * 0.65} className="mt-ax">
          {p === 3 ? "Desp." : p === 0 ? "Prof." : SLEEP_PHASE_LABELS[p]}
        </text>
      ))}
      {hourTicks(start, total).map((t) => (
        <g key={t.min}>
          <line x1={x(t.min)} x2={x(t.min)} y1={0} y2={h} className="mt-grid" />
          <text x={x(t.min)} y={h + 12} className="mt-ax" textAnchor="middle">
            {t.label}
          </text>
        </g>
      ))}
      {levels.map(([a, b, p], i) => (
        <rect key={i} x={x(a)} y={PHASE_ROW[p] * lane + 2} width={Math.max(1, x(b) - x(a))} height={lane - 4} rx={2} fill={PHASE_COLOR[p]}>
          <title>{`${clockPlus(start, a)}–${clockPlus(start, b)} · ${SLEEP_PHASE_LABELS[p]} ${b - a} min`}</title>
        </rect>
      ))}
    </svg>
  );
}

type Night = NonNullable<DailyMetricsSeries["night"]>;

function NightLine(props: { label: string; unit: string; color: string; night: Night; values?: (number | null)[]; start: string; height?: number; band?: [number, number]; extra?: (string | false | null | undefined)[] }) {
  const { values, night, start, color } = props;
  const nums = (values ?? []).filter((v): v is number => v != null);
  if (nums.length < 2) return null;
  const h = props.height ?? 70;
  const step = night.stepMin;
  const total = (values!.length - 1) * step;
  const lo = Math.floor(Math.min(...nums, props.band?.[0] ?? Infinity) - 2);
  const hi = Math.ceil(Math.max(...nums, props.band?.[1] ?? -Infinity) + 2);
  const x = (i: number) => AXIS + ((i * step) / total) * (W - AXIS);
  const y = (v: number) => h - ((v - lo) / (hi - lo)) * h;
  const avg = meanOf(nums)!;
  // Tramos con dato seguidos (los huecos cortan la línea).
  const paths: string[] = [];
  let cur = "";
  values!.forEach((v, i) => {
    if (v == null) {
      if (cur) paths.push(cur);
      cur = "";
    } else cur += `${cur ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`;
  });
  if (cur) paths.push(cur);
  const awake = (night.levels ?? []).filter((l) => l[2] === 3);
  const xm = (min: number) => AXIS + (min / total) * (W - AXIS);
  const min = Math.min(...nums);
  const max = Math.max(...nums);
  return (
    <div className="mt-line">
      <div className="small">
        {props.label}{" "}
        <strong style={{ color }}>
          {n1(avg)} {props.unit}
        </strong>{" "}
        <span className="muted">
          {[`${n1(min)}–${n1(max)}`, ...(props.extra ?? [])].filter(Boolean).join(" · ")}
        </span>
      </div>
      <svg viewBox={`0 -6 ${W} ${h + 22}`} className="mt-chart" role="img" aria-label={props.label}>
        {awake.map(([a, b], i) => (
          <rect key={i} x={xm(a)} y={0} width={Math.max(1, xm(b) - xm(a))} height={h} fill="var(--m-awake)" opacity={0.15} />
        ))}
        {props.band && <rect x={AXIS} y={y(props.band[1])} width={W - AXIS} height={y(props.band[0]) - y(props.band[1])} fill={color} opacity={0.1} />}
        {[lo, (lo + hi) / 2, hi].map((v) => (
          <g key={v}>
            <line x1={AXIS} x2={W} y1={y(v)} y2={y(v)} className="mt-grid" />
            <text x={0} y={y(v) + 4} className="mt-ax">
              {Math.round(v)}
            </text>
          </g>
        ))}
        <line x1={AXIS} x2={W} y1={y(avg)} y2={y(avg)} stroke={color} strokeDasharray="3 3" opacity={0.7} />
        {paths.map((d, i) => (
          <path key={i} d={d} fill="none" stroke={color} strokeWidth={1.8} strokeLinejoin="round" />
        ))}
        {hourTicks(start, total, 2).map((t) => (
          <text key={t.min} x={xm(t.min)} y={h + 14} className="mt-ax" textAnchor="middle">
            {t.label}
          </text>
        ))}
      </svg>
    </div>
  );
}

function DayCurve({ label, note, values, step, kind }: { label: string; note?: string; values: (number | null)[]; step: number; kind: "area" | "bars" }) {
  const h = kind === "area" ? 60 : 50;
  const n = (24 * 60) / step;
  const x = (i: number) => 30 + (i / n) * (W - 30);
  const y = (v: number) => h - (v / 100) * h;
  const last = values.reduce<number>((acc, v, i) => (v != null ? i : acc), -1);
  let area = "";
  if (kind === "area") {
    const pts = values.map((v, i) => (v != null ? `${x(i).toFixed(1)},${y(v).toFixed(1)}` : null)).filter(Boolean);
    const firstI = values.findIndex((v) => v != null);
    if (pts.length > 1) area = `${x(firstI)},${h} ${pts.join(" ")} ${x(last)},${h}`;
  }
  return (
    <div className="mt-line">
      <div className="small">
        {label} {note && <span className="muted">{note}</span>}
      </div>
      <svg viewBox={`0 -6 ${W} ${h + 22}`} className="mt-chart" role="img" aria-label={label}>
        {[0, 50, 100].map((v) => (
          <g key={v}>
            <line x1={30} x2={W} y1={y(v)} y2={y(v)} className="mt-grid" />
            <text x={0} y={y(v) + 4} className="mt-ax">
              {v}
            </text>
          </g>
        ))}
        {kind === "area" && area && (
          <>
            <polygon points={area} fill="var(--ok)" opacity={0.18} />
            <polyline points={area.split(" ").slice(1, -1).join(" ")} fill="none" stroke="var(--ok)" strokeWidth={2} />
          </>
        )}
        {kind === "bars" &&
          values.map((v, i) =>
            v == null ? null : <rect key={i} x={x(i)} y={y(v)} width={(W - 30) / n - 0.8} height={h - y(v)} fill={v < 26 ? "var(--m-rest)" : "var(--warn)"} />,
          )}
        {[0, 6, 12, 18, 24].map((hh) => (
          <text key={hh} x={x((hh * 60) / step)} y={h + 14} className="mt-ax" textAnchor="middle">
            {hh} h
          </text>
        ))}
      </svg>
    </div>
  );
}

function TrendBars(props: { label: string; trend: DailyMetricsTrendPoint[]; k: keyof DailyMetricsTrendPoint; color: string; format: (v: number) => string; band?: [number, number]; min?: number }) {
  const vals = props.trend.map((t) => t[props.k] as number | null);
  const nums = vals.filter((v): v is number => v != null);
  if (nums.length < 2) return null;
  const w = 300;
  const h = 56;
  const lo = Math.min(props.min ?? 0, ...nums);
  const hi = Math.max(...nums, props.band?.[1] ?? 0) * 1.06;
  const y = (v: number) => h - ((v - lo) / (hi - lo)) * h;
  const bw = w / vals.length;
  const avg = meanOf(vals.slice(0, -1));
  const lastV = vals.at(-1);
  return (
    <div>
      <div className="small">
        {props.label} <strong>{lastV != null ? props.format(lastV) : "—"}</strong>{" "}
        {avg != null && <span className="muted">media {props.format(avg)}</span>}
      </div>
      <svg viewBox={`0 0 ${w} ${h + 14}`} className="mt-chart" role="img" aria-label={props.label}>
        {props.band && <rect x={0} y={y(props.band[1])} width={w} height={y(props.band[0]) - y(props.band[1])} fill="var(--ok)" opacity={0.1} />}
        {vals.map((v, i) =>
          v == null ? null : (
            <rect key={i} x={i * bw + 1} y={y(v)} width={Math.max(1, bw - 2)} height={h - y(v)} rx={2} fill={props.color} opacity={i === vals.length - 1 ? 1 : 0.38}>
              <title>{`${fmt.date(props.trend[i]!.date, { day: "numeric", month: "short" })}: ${props.format(v)}`}</title>
            </rect>
          ),
        )}
        {avg != null && <line x1={0} x2={w} y1={y(avg)} y2={y(avg)} stroke="var(--text)" strokeDasharray="3 3" opacity={0.45} />}
        <text x={0} y={h + 12} className="mt-ax">
          {fmt.date(props.trend[0]!.date, { day: "numeric", month: "short" })}
        </text>
        <text x={w} y={h + 12} className="mt-ax" textAnchor="end">
          {fmt.date(props.trend.at(-1)!.date, { day: "numeric", month: "short" })}
        </text>
      </svg>
    </div>
  );
}

/** `/metricas/:fecha` en ventana flotante sobre el calendario. */
export function MetricsModal() {
  const navigate = useNavigate();
  const location = useLocation();
  const { date = "" } = useParams();
  return (
    <Modal title={null} back={useBackLabel()} onClose={() => navigate(-1)} wide sheet>
      <MetricsDayView date={date} onDate={(d) => navigate(`/metricas/${d}`, { replace: true, state: location.state })} />
    </Modal>
  );
}

/** `/metricas/:fecha` como página (al entrar por la URL). */
export function MetricsPage() {
  const navigate = useNavigate();
  const { date = "" } = useParams();
  return (
    <>
      <div className="back-row">
        <BackButton label="Calendario" onClick={() => navigate(`/calendario?d=${date}`)} />
      </div>
      <div className="card">
        <MetricsDayView date={date} onDate={(d) => navigate(`/metricas/${d}`, { replace: true })} />
      </div>
    </>
  );
}
