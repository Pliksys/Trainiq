import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { CpEstimate, Performance } from "@trainiq/client";
import { formatDuration, formatPace, vo2Trend, weeklyHours, type RunPaceSource, type SportGroup } from "@trainiq/core";
import { useEffect, useState, type CSSProperties } from "react";
import { Link } from "react-router";
import { SettingsLink } from "../components/SettingsLink";
import { Bar, BarChart, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Scatter, Tooltip, XAxis, YAxis } from "recharts";
import { api } from "../api";
import { NumberInput, PaceInput } from "../components/inputs";
import { GROUP_COLORS } from "../components/home/Panels";
import { ErrorText, Loading, fmt } from "../components/ui";
import { WeightSection } from "../components/Weight";

const RUN = "#f97316";
const BIKE = "#22c55e";
const GROUP_LABELS: Record<SportGroup, string> = { run: "Carrera", bike: "Ciclismo", swim: "Natación", strength: "Fuerza", other: "Otros" };
const SPORT_GROUPS = Object.keys(GROUP_LABELS) as SportGroup[];

export const DISTANCE_LABELS: Record<number, string> = {
  400: "400 m",
  1000: "1 km",
  1609: "1 milla",
  3000: "3 km",
  5000: "5 km",
  10000: "10 km",
  15000: "15 km",
  21097: "Media maratón",
  42195: "Maratón",
};

const durLabel = (s: number) => (s < 60 ? `${s} s` : s < 3600 ? `${Math.round(s / 60)} min` : `${(s / 3600).toLocaleString("es-ES")} h`);
const shortDate = (d: string) => fmt.date(d, { day: "numeric", month: "short" });

/** CP de carrera, FTP de ciclismo, VDOT y predicciones con los entrenos de los últimos 90 días. */
export function PerformancePage() {
  const qc = useQueryClient();
  const perf = useQuery({ queryKey: ["performance"], queryFn: api.performance.get });
  const setAuto = useMutation({
    mutationFn: api.performance.setAuto,
    onSuccess: (p) => {
      qc.setQueryData(["performance"], p);
      for (const k of ["me", "dashboard", "calendar"]) void qc.invalidateQueries({ queryKey: [k] });
    },
  });
  const setManual = useMutation({
    mutationFn: api.performance.setManual,
    onSuccess: (p) => {
      qc.setQueryData(["performance"], p);
      for (const k of ["me", "dashboard", "calendar"]) void qc.invalidateQueries({ queryKey: [k] });
    },
  });
  if (perf.isLoading) return <Loading />;
  const p = perf.data;
  if (!p) return <ErrorText error={perf.error} />;

  return (
    <div className="stack" style={{ gap: 18 }}>
      <div>
        <h1 style={{ marginBottom: 4 }}>Rendimiento</h1>
        <span className="muted">Estimado con tus entrenos de los últimos {p.windowDays} días. Se recalcula con cada actividad nueva.</span>
      </div>
      {p.applied.length > 0 && <div className="banner">Actualizado automáticamente: {p.applied.join(" · ")}</div>}
      <ErrorText error={setAuto.error ?? setManual.error} />

      <h2 className="section-title">{p.vo2max ? "Frecuencia cardíaca y VO₂máx" : "Frecuencia cardíaca"}</h2>
      <div className="perf-grid">
        <HrCard
          p={p}
          busy={setAuto.isPending}
          onAuto={(v) =>
            setAuto.mutate(
              { hrFromGarmin: v },
              // Al activarlo, se piden ya a Garmin (la sincronización los aplica).
              { onSuccess: () => v && void api.garmin.sync().finally(() => qc.invalidateQueries({ queryKey: ["performance"] })) },
            )
          }
        />
        {p.vo2max && <Vo2Card v={p.vo2max} />}
      </div>

      <h2 className="section-title">Potencia</h2>
      <div className="perf-grid">
        <ThresholdCard
          title="CP de carrera"
          subtitle="Potencia crítica (Stryd)"
          color={RUN}
          fit={p.runCp}
          curve={p.runCurve}
          inUse={p.inUse.runCp}
          auto={p.auto.runCp}
          history={p.history.map((h) => ({ date: h.date, value: h.runCp }))}
          onAuto={(v) => setAuto.mutate({ runCp: v })}
          onManual={(v) => setManual.mutate({ runCp: v })}
          busy={setAuto.isPending || setManual.isPending}
        />
        <ThresholdCard
          title="FTP de ciclismo"
          subtitle="Estimado como la potencia crítica"
          color={BIKE}
          fit={p.bikeFtp}
          curve={p.bikeCurve}
          inUse={p.inUse.bikeFtp}
          auto={p.auto.bikeFtp}
          history={p.history.map((h) => ({ date: h.date, value: h.bikeFtp }))}
          onAuto={(v) => setAuto.mutate({ bikeFtp: v })}
          onManual={(v) => setManual.mutate({ bikeFtp: v })}
          busy={setAuto.isPending || setManual.isPending}
        />
      </div>

      <h2 className="section-title">Carrera</h2>
      <div className="perf-grid">
        <RunCard
          p={p}
          onSource={(s) => setAuto.mutate({ runPace: s })}
          onManual={(v) => setManual.mutate({ runPace: v })}
          busy={setAuto.isPending || setManual.isPending}
        />
        <BestEffortsCard p={p} />
      </div>

      <HoursSection />

      <WeightSection />
    </div>
  );
}

/** Horas de cada semana por deporte: las 13 últimas, con la de ahora a medias. */
function HoursSection() {
  const home = useQuery({ queryKey: ["dashboard", "home"], queryFn: api.home });
  if (!home.data?.consistency.sessions) return null;
  const weeks = weeklyHours(home.data.consistency).map((w) => ({
    from: w.from,
    ...Object.fromEntries(SPORT_GROUPS.map((g) => [g, Math.round(((w.seconds[g] ?? 0) / 3600) * 100) / 100])),
  }));
  const used = SPORT_GROUPS.filter((g) => home.data.consistency.days.some((d) => d.seconds[g]));
  return (
    <>
      <h2 className="section-title">Volumen</h2>
      <div className="card stack" style={{ gap: 8 }}>
        <h3 style={{ margin: 0 }}>Horas por semana</h3>
        <ResponsiveContainer width="100%" height={210}>
          <BarChart data={weeks} margin={{ top: 5, right: 0, left: -25, bottom: 0 }}>
            <CartesianGrid stroke="var(--border)" vertical={false} />
            <XAxis dataKey="from" tickFormatter={shortDate} tick={{ fontSize: 11 }} />
            <YAxis tick={{ fontSize: 11 }} unit=" h" />
            <Tooltip cursor={{ fill: "var(--hover)" }} labelFormatter={(v) => `Semana del ${shortDate(String(v))}`} formatter={(v, n) => [formatDuration(Number(v) * 3600).replace(/:\d\d$/, " h"), n]} />
            <Legend iconType="circle" iconSize={8} />
            {used.map((g) => <Bar key={g} isAnimationActive={false} dataKey={g} name={GROUP_LABELS[g]} stackId="h" fill={GROUP_COLORS[g]} />)}
          </BarChart>
        </ResponsiveContainer>
      </div>
    </>
  );
}

function ThresholdCard(props: {
  title: string;
  subtitle: string;
  color: string;
  fit: CpEstimate | null;
  curve: { durationS: number; power: number }[];
  inUse: number | null;
  auto: boolean;
  history: { date: string; value: number | null }[];
  onAuto: (v: boolean) => void;
  onManual: (v: number) => void;
  busy: boolean;
}) {
  const { fit } = props;
  const [manual, setManual] = useState<number | null>(props.inUse != null ? Math.round(props.inUse) : null);
  useEffect(() => setManual(props.inUse != null ? Math.round(props.inUse) : null), [props.inUse]);
  const canUseEstimate = fit && (props.inUse == null || Math.abs(fit.cp - props.inUse) >= 1);
  // Curva del modelo P = CP + W′/t sobre la curva real.
  const curve = props.curve.filter((c) => c.durationS >= 60).map((c) => ({
    durationS: c.durationS,
    power: c.power,
    model: fit ? Math.round(fit.cp + fit.wPrime / c.durationS) : null,
    used: fit?.points.some((x) => x.durationS === c.durationS) ? c.power : null,
  }));
  const hist = props.history.filter((h) => h.value != null);
  return (
    <div className="card stack" style={{ gap: 12 }}>
      <div className="row" style={{ alignItems: "flex-start" }}>
        <div className="stack" style={{ gap: 2 }}>
          <h3 className="tinted" style={{ margin: 0, "--k": props.color } as CSSProperties}>{props.title}</h3>
          <span className="muted small">{props.subtitle}</span>
        </div>
        <div className="spacer" />
        <label className="row small" title="Actualiza el umbral en Zonas con cada entreno">
          <input type="checkbox" checked={props.auto} disabled={props.busy} onChange={(e) => props.onAuto(e.target.checked)} /> Actualizar solo
        </label>
      </div>
      {fit ? (
        <div className="head-boxes">
          <div className="head-box"><span className="label">Estimado</span><span className="value">{fit.cp} W</span></div>
          <div className="head-box"><span className="label">W′</span><span className="value">{(fit.wPrime / 1000).toFixed(1)} kJ</span></div>
          <div className="head-box"><span className="label">En uso</span><span className="value">{props.inUse != null ? `${Math.round(props.inUse)} W` : "—"}</span></div>
        </div>
      ) : null}
      {props.auto ? (
        <span className="muted small">Se actualiza solo con cada entreno. Para fijarlo a mano, desmarca «Actualizar solo».</span>
      ) : (
        <form
          className="row small"
          onSubmit={(e) => {
            e.preventDefault();
            if (manual) props.onManual(manual);
          }}
        >
          <span>En uso, a mano:</span>
          <NumberInput value={manual} min={50} onChange={setManual} width={80} />
          <span>W</span>
          <button disabled={props.busy || !manual || manual === Math.round(props.inUse ?? -1)}>Guardar</button>
          {canUseEstimate && (
            <button type="button" className="ghost" disabled={props.busy} onClick={() => props.onManual(fit.cp)}>
              Usar estimado ({fit.cp} W)
            </button>
          )}
        </form>
      )}
      {fit ? null : (
        <p className="muted small" style={{ margin: 0 }}>
          Sin datos suficientes. Hacen falta al menos tres esfuerzos a tope entre 3 y 20 minutos (uno de 10 min o más) en los últimos 90 días, con
          potenciómetro.
          {props.curve.length === 0 && props.title.includes("carrera") && (
            <>
              {" "}Tus carreras no traen potencia. Si usas Stryd con su campo de Connect IQ, en{" "}
              <SettingsLink section="garmin">Configuración → Conexiones</SettingsLink> importa el histórico: recupera su potencia.
            </>
          )}
        </p>
      )}
      {curve.length > 1 && (
        <>
          <span className="muted small">Curva de potencia (90 días) y modelo{fit ? ` · esfuerzos usados: ${fit.points.map((x) => durLabel(x.durationS)).join(", ")}` : ""}</span>
          <ResponsiveContainer width="100%" height={180}>
            <ComposedChart data={curve} margin={{ top: 5, right: 10, left: -15, bottom: 0 }}>
              <CartesianGrid stroke="var(--border)" vertical={false} />
              <XAxis dataKey="durationS" type="number" scale="log" domain={["dataMin", "dataMax"]} ticks={[60, 300, 1200, 3600]} tickFormatter={durLabel} tick={{ fontSize: 11 }} />
              <YAxis tick={{ fontSize: 11 }} domain={["auto", "auto"]} />
              <Tooltip labelFormatter={(v) => durLabel(Number(v))} formatter={(v, n) => [`${v} W`, n]} />
              <Line isAnimationActive={false} dataKey="power" name="Mejor potencia" stroke={props.color} strokeWidth={2} dot={false} />
              <Line isAnimationActive={false} dataKey="model" name="Modelo CP" stroke="var(--muted)" strokeDasharray="4 4" dot={false} />
              <Scatter isAnimationActive={false} dataKey="used" name="Usado en el ajuste" fill={props.color} />
            </ComposedChart>
          </ResponsiveContainer>
        </>
      )}
      {hist.length > 1 && (
        <>
          <span className="muted small">Evolución (estimación semanal, último año)</span>
          <ResponsiveContainer width="100%" height={140}>
            <ComposedChart data={props.history} margin={{ top: 5, right: 10, left: -15, bottom: 0 }}>
              <CartesianGrid stroke="var(--border)" vertical={false} />
              <XAxis dataKey="date" tickFormatter={shortDate} tick={{ fontSize: 11 }} minTickGap={40} />
              <YAxis tick={{ fontSize: 11 }} domain={["auto", "auto"]} />
              <Tooltip labelFormatter={(v) => shortDate(String(v))} formatter={(v) => [`${v} W`, props.title]} />
              <Line isAnimationActive={false} dataKey="value" stroke={props.color} strokeWidth={2} dot={false} connectNulls />
            </ComposedChart>
          </ResponsiveContainer>
        </>
      )}
    </div>
  );
}

const HR_ROWS = [
  { key: "default", label: "General" },
  { key: "run", label: "Carrera" },
  { key: "bike", label: "Ciclismo" },
  { key: "swim", label: "Natación" },
] as const;

/** FC umbral, máxima y en reposo: en uso y lo que usa Garmin; opción de tomarlas de Garmin. */
function HrCard({ p, onAuto, busy }: { p: Performance; onAuto: (v: boolean) => void; busy: boolean }) {
  const g = p.garminHr;
  const fromGarmin = (sport: string) => g?.sports.find((s) => s.sport === sport);
  const cell = (inUse: number | null, garmin: number | null | undefined) => (
    <td className="num">
      <strong>{inUse != null ? Math.round(inUse) : "—"}</strong>
      {garmin != null && inUse != null && Math.abs(garmin - inUse) >= 1 && <span className="muted small"> (Garmin {Math.round(garmin)})</span>}
    </td>
  );
  return (
    <div className="card stack" style={{ gap: 12 }}>
      <div className="row" style={{ alignItems: "flex-start" }}>
        <div className="stack" style={{ gap: 2 }}>
          <h3 className="tinted" style={{ margin: 0, "--k": "#db2777" } as CSSProperties}>Umbral de lactato y FC</h3>
          <span className="muted small">Las zonas de FC por umbral (Friel, Coggan…) se recalculan con estos valores.</span>
        </div>
        <div className="spacer" />
        <label className="row small" title="FC máxima, en reposo y umbral de lactato de las zonas de FC de Garmin">
          <input type="checkbox" checked={p.auto.hrFromGarmin} disabled={busy} onChange={(e) => onAuto(e.target.checked)} /> Actualizar desde Garmin
        </label>
      </div>
      <table>
        <thead>
          <tr><th /><th className="num">Umbral</th><th className="num">Máxima</th><th className="num">Reposo</th></tr>
        </thead>
        <tbody>
          {HR_ROWS.map((r) => {
            const u = p.inUse.hr[r.key];
            const gs = fromGarmin(r.key);
            const lt = r.key === "run" ? (gs?.lthr ?? g?.lactateThreshold.heartRate) : gs?.lthr;
            return (
              <tr key={r.key}>
                <td>{r.label}</td>
                {cell(u.lthr, lt)}
                {cell(u.maxHr, gs?.maxHr)}
                {cell(u.restHr, gs?.restHr)}
              </tr>
            );
          })}
        </tbody>
      </table>
      <span className="muted small">
        {g
          ? `Garmin: zonas de FC del reloj${g.lactateThreshold.heartRate ? ` · último umbral detectado ${Math.round(g.lactateThreshold.heartRate)} ppm${g.lactateThreshold.date ? ` (${shortDate(g.lactateThreshold.date)})` : ""}` : ""}${g.fetchedAt ? ` · consultado ${shortDate(g.fetchedAt.slice(0, 10))}` : ""}.`
          : "Activa «Actualizar desde Garmin» para traer la FC máxima, en reposo y el umbral de lactato de tu reloj (se revisan cada 2 horas como mucho)."}{" "}
        En uso, ppm; entre paréntesis, lo de Garmin si es distinto.
      </span>
    </div>
  );
}

const n1 = (v: number) => v.toLocaleString("es-ES", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** VO₂máx de Garmin (carrera y ciclismo), su cambio en un mes y la evolución del último año. */
function Vo2Card({ v }: { v: NonNullable<Performance["vo2max"]> }) {
  const sports = [
    { key: "run", label: "Carrera", color: RUN, now: v.run, prev: v.runPrev },
    { key: "bike", label: "Ciclismo", color: BIKE, now: v.bike, prev: v.bikePrev },
  ].filter((s) => s.now != null);
  return (
    <div className="card stack" style={{ gap: 12 }}>
      <div className="stack" style={{ gap: 2 }}>
        <h3 style={{ margin: 0, color: "var(--accent-text)" }}>VO₂máx</h3>
        <span className="muted small">Lo calcula Garmin con tus carreras y salidas en bici (ml/kg/min).</span>
      </div>
      <div className="head-boxes">
        {sports.map((s) => (
          <div key={s.key} className="head-box">
            <span className="label">{s.label}</span>
            <span className="value">{n1(s.now!)}</span>
            {s.prev != null && <span className="hint">{vo2Trend(s.now!, s.prev)}</span>}
          </div>
        ))}
      </div>
      {v.history.length > 1 && (
        <>
          <div className="gh-keys">
            <span>Evolución (último año)</span>
            {sports.map((s) => <span key={s.key}><i style={{ background: s.color }} />{s.label}</span>)}
          </div>
          <ResponsiveContainer width="100%" height={180}>
            <ComposedChart data={v.history} margin={{ top: 5, right: 10, left: -15, bottom: 0 }}>
              <CartesianGrid stroke="var(--border)" vertical={false} />
              <XAxis dataKey="date" tickFormatter={shortDate} tick={{ fontSize: 11 }} minTickGap={40} />
              <YAxis tick={{ fontSize: 11 }} domain={["auto", "auto"]} />
              <Tooltip labelFormatter={(d) => `Semana del ${shortDate(String(d))}`} formatter={(x, n) => [n1(Number(x)), n]} />
              {sports.map((s) => <Line key={s.key} isAnimationActive={false} dataKey={s.key} name={s.label} stroke={s.color} strokeWidth={2} dot={false} connectNulls />)}
            </ComposedChart>
          </ResponsiveContainer>
        </>
      )}
    </div>
  );
}

function RunCard({ p, onSource, onManual, busy }: { p: Performance; onSource: (s: RunPaceSource | null) => void; onManual: (v: number) => void; busy: boolean }) {
  const hist = p.history.filter((h) => h.vdot != null);
  const [manual, setManual] = useState<number | null>(p.inUse.runPace);
  useEffect(() => setManual(p.inUse.runPace), [p.inUse.runPace]);
  return (
    <div className="card stack" style={{ gap: 12 }}>
      <h3 className="tinted" style={{ margin: 0, "--k": RUN } as CSSProperties}>Predicciones de carrera</h3>
      {p.vdot ? (
        <>
          <div className="head-boxes">
            <div className="head-box"><span className="label">VDOT</span><span className="value">{p.vdot.vdot.toFixed(1)}</span></div>
            <div className="head-box">
              <span className="label">A partir de</span>
              <span className="value" style={{ fontSize: 15 }}>
                {DISTANCE_LABELS[p.vdot.distanceM] ?? `${p.vdot.distanceM} m`} en {formatDuration(p.vdot.timeS)}
              </span>
              <span className="hint"><Link to={`/actividades/${p.vdot.activityId}`}>{p.vdot.title ?? "Actividad"}</Link> · {shortDate(p.vdot.date)}</span>
            </div>
          </div>
          <table>
            <thead><tr><th>Distancia</th><th className="num">Tiempo</th><th className="num">Ritmo</th></tr></thead>
            <tbody>
              {p.predictions.map((r) => (
                <tr key={r.key}><td>{r.label}</td><td className="num"><strong>{formatDuration(r.timeS)}</strong></td><td className="num">{formatPace(r.paceS)} /km</td></tr>
              ))}
            </tbody>
          </table>
          <span className="muted small">
            VDOT de Jack Daniels con tu mejor marca de los últimos 90 días (de 1 milla en adelante, dentro de cualquier entreno). Las de maratón
            suponen haber entrenado tiradas largas.
          </span>
        </>
      ) : (
        <p className="muted small" style={{ margin: 0 }}>Sin carreras con GPS de 1 milla o más en los últimos 90 días.</p>
      )}

      <div className="stack" style={{ gap: 6 }}>
        <strong>Ritmo umbral de carrera</strong>
        <label className="row small">
          <span>Actualizar solo con</span>
          <select value={p.auto.runPace ?? ""} disabled={busy} onChange={(e) => onSource((e.target.value || null) as RunPaceSource | null)}>
            <option value="">A mano (no se actualiza)</option>
            {p.paceSources.map((s) => (
              <option key={s.id} value={s.id} disabled={s.paceS == null}>
                {s.label}{s.paceS != null ? ` · ${formatPace(s.paceS)} /km` : ""}
              </option>
            ))}
          </select>
        </label>
        {p.auto.runPace ? (
          <span className="muted small">En uso: {p.inUse.runPace != null ? `${formatPace(p.inUse.runPace)} /km` : "—"} (se actualiza solo).</span>
        ) : (
          <form
            className="row small"
            onSubmit={(e) => {
              e.preventDefault();
              if (manual) onManual(manual);
            }}
          >
            <span>En uso, a mano:</span>
            <PaceInput value={manual} onChange={setManual} width={70} />
            <span>/km</span>
            <button disabled={busy || !manual || manual === p.inUse.runPace}>Guardar</button>
            {p.paceSources
              .filter((s) => s.paceS != null && s.paceS !== p.inUse.runPace)
              .map((s) => (
                <button key={s.id} type="button" className="ghost" disabled={busy} onClick={() => onManual(s.paceS!)} title={s.label}>
                  Usar {s.id === "vdot_t" ? "T" : s.id === "pred_10k" ? "10K" : "5K"} ({formatPace(s.paceS!)})
                </button>
              ))}
          </form>
        )}
        <span className="muted small">
          Las zonas de ritmo se recalculan con él (modelo «Jack Daniels · VDOT» en Configuración → Zonas para usar los ritmos E, M, T, I y R).
        </span>
      </div>

      {hist.length > 1 && (
        <>
          <span className="muted small">Evolución del VDOT (último año)</span>
          <ResponsiveContainer width="100%" height={140}>
            <ComposedChart data={p.history} margin={{ top: 5, right: 10, left: -15, bottom: 0 }}>
              <CartesianGrid stroke="var(--border)" vertical={false} />
              <XAxis dataKey="date" tickFormatter={shortDate} tick={{ fontSize: 11 }} minTickGap={40} />
              <YAxis tick={{ fontSize: 11 }} domain={["auto", "auto"]} />
              <Tooltip labelFormatter={(v) => shortDate(String(v))} formatter={(v) => [Number(v).toFixed(1), "VDOT"]} />
              <Line isAnimationActive={false} dataKey="vdot" stroke={RUN} strokeWidth={2} dot={false} connectNulls />
            </ComposedChart>
          </ResponsiveContainer>
        </>
      )}
    </div>
  );
}

function BestEffortsCard({ p }: { p: Performance }) {
  return (
    <div className="card stack" style={{ gap: 12 }}>
      <h3 className="tinted" style={{ margin: 0, "--k": RUN } as CSSProperties}>Mejores marcas (90 días)</h3>
      {p.bestEfforts.length ? (
        <table>
          <thead><tr><th>Distancia</th><th className="num">Tiempo</th><th className="num">Ritmo</th><th>Actividad</th></tr></thead>
          <tbody>
            {p.bestEfforts.map((e) => (
              <tr key={e.distanceM}>
                <td>{DISTANCE_LABELS[e.distanceM] ?? `${e.distanceM} m`}</td>
                <td className="num"><strong>{formatDuration(e.timeS)}</strong></td>
                <td className="num">{formatPace((e.timeS / e.distanceM) * 1000)} /km</td>
                <td><Link to={`/actividades/${e.activityId}`}>{e.title ?? "Actividad"}</Link> <span className="muted small">{shortDate(e.date)}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="muted small" style={{ margin: 0 }}>Todavía no hay carreras con GPS en los últimos 90 días.</p>
      )}
      <span className="muted small">El mejor tramo de cada distancia dentro de cualquier entreno, como los «mejores esfuerzos» de Strava.</span>
    </div>
  );
}
