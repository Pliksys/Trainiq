import { useState } from "react";
import {
  BUCKET_COLORS,
  DISTRIBUTION_LABELS,
  SPORT_LABELS,
  ZONE_KINDS,
  ZONE_KIND_LABELS,
  ZONE_TIME_COLORS,
  distributionLabel,
  intensityBuckets,
  pickZones,
  zoneMinutes,
  zoneSports,
  type Sport,
  type ZoneKind,
  type ZoneTimeEntry,
  type ZoneTimeWeek,
} from "@trainiq/core";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { SportDot, fmt } from "./ui";

const SHORT: Record<ZoneKind, string> = { hr: "FC", power: "Potencia", pace: "Ritmo" };
const total = (z: { seconds: number }[]) => z.reduce((s, x) => s + x.seconds, 0);
const pctOf = (x: number, t: number) => (t > 0 ? Math.round((x / t) * 100) : 0);

/** Tipos de zona con datos (hecho o planificado), en el orden FC, potencia, ritmo. */
function kindsWithData(entries: readonly ZoneTimeEntry[]): ZoneKind[] {
  return ZONE_KINDS.filter((k) => entries.some((e) => e.kind === k && total(e.zones) > 0));
}

/** Tarjeta «Tiempo en zonas» de la semana: hecho frente a planificado y los tres bloques. */
export function ZoneWeekCard({ entries }: { entries: ZoneTimeEntry[] }) {
  const kinds = kindsWithData(entries);
  const [kindSel, setKind] = useState<ZoneKind>("hr");
  const [sport, setSport] = useState<Sport | null>(null);
  const kind = kinds.includes(kindSel) ? kindSel : kinds[0];
  if (!kind) {
    return (
      <div className="card stack">
        <h2 style={{ margin: 0 }}>Tiempo en zonas</h2>
        <span className="muted small">Sin datos de pulso, potencia o ritmo esta semana (o faltan tus umbrales en Configuración → Zonas).</span>
      </div>
    );
  }
  const sports = zoneSports(entries, kind);
  const filter = sport && sports.includes(sport) ? [sport] : null;
  const actual = pickZones(entries, kind, "actual", filter);
  const planned = pickZones(entries, kind, "planned", filter);
  const n = Math.max(actual.length, planned.length);
  const names = Array.from({ length: n }, (_, i) => actual[i]?.name ?? planned[i]?.name ?? `Z${i + 1}`);
  const max = Math.max(1, ...names.map((_, i) => Math.max(actual[i]?.seconds ?? 0, planned[i]?.seconds ?? 0)));
  const ta = total(actual);
  const tp = total(planned);
  const ba = intensityBuckets(actual);
  const bp = intensityBuckets(planned);
  const label = distributionLabel(ba);
  const hint = ta && tp && pctOf(ba.mid, ta) - pctOf(bp.mid, tp) >= 5 ? "Más tiempo en zona media (Z3) de lo planificado." : ta && tp && pctOf(ba.high, ta) - pctOf(bp.high, tp) >= 5 ? "Más tiempo en zona alta de lo planificado." : null;

  return (
    <div className="card stack zone-week">
      <div className="row" style={{ flexWrap: "wrap", gap: 8 }}>
        <h2 style={{ margin: 0 }}>Tiempo en zonas</h2>
        <div className="spacer" />
        {kinds.length > 1 && (
          <div className="tabs">
            {kinds.map((k) => (
              <button key={k} className={k === kind ? "active" : ""} onClick={() => setKind(k)} title={ZONE_KIND_LABELS[k]}>{SHORT[k]}</button>
            ))}
          </div>
        )}
        {sports.length > 1 && (
          <div className="row" style={{ gap: 4, flexWrap: "wrap" }}>
            <button className={`pill zw-chip ${!filter ? "on" : ""}`} onClick={() => setSport(null)}>Todos</button>
            {sports.map((s) => (
              <button key={s} className={`pill zw-chip ${filter?.[0] === s ? "on" : ""}`} onClick={() => setSport(s)}><SportDot sport={s} />{SPORT_LABELS[s]}</button>
            ))}
          </div>
        )}
      </div>
      <div className="zone-week-cols">
        <div>
          {names.map((name, i) => (
            <div key={i} className="zw-row" style={{ ["--z" as string]: ZONE_TIME_COLORS[i % ZONE_TIME_COLORS.length] }}>
              <span className="zw-name"><i className="zw-sw" />{name}</span>
              <div className="zw-track">
                {tp > 0 && <i className="zw-plan" style={{ width: `${((planned[i]?.seconds ?? 0) / max) * 100}%` }} />}
                <i className="zw-done" style={{ width: `${((actual[i]?.seconds ?? 0) / max) * 100}%` }} />
              </div>
              <span className="zw-t">{ta ? zoneMinutes(actual[i]?.seconds ?? 0) : "—"}</span>
              <span className="zw-p muted">{ta ? `${pctOf(actual[i]?.seconds ?? 0, ta)} %` : ""}</span>
            </div>
          ))}
          <div className="row muted small" style={{ gap: 14, marginTop: 6, flexWrap: "wrap" }}>
            <span><i className="zw-sw" style={{ ["--z" as string]: BUCKET_COLORS.low }} /> Hecho</span>
            {tp > 0 && <span><i className="zw-sw" style={{ ["--z" as string]: BUCKET_COLORS.low, opacity: 0.3 }} /> Planificado ({zoneMinutes(tp)})</span>}
            <span>Total: {zoneMinutes(ta)}</span>
          </div>
        </div>
        <div>
          <div className="stat"><span className="label">Distribución</span></div>
          <div className="zw-stack">
            {(["low", "mid", "high"] as const).map((b) => <i key={b} style={{ width: `${pctOf(ba[b], ta)}%`, background: BUCKET_COLORS[b] }} />)}
          </div>
          <div className="zw-tiles">
            {([["low", "Baja · Z1–Z2"], ["mid", "Media · Z3"], ["high", "Alta · Z4+"]] as const).map(([b, l]) => (
              <div key={b} className="zw-tile">
                <span className="label">{l}</span>
                <b>{ta ? `${pctOf(ba[b], ta)} %` : "—"}</b>
                {tp > 0 && <span className="muted small">plan {pctOf(bp[b], tp)} %</span>}
              </div>
            ))}
          </div>
          {(label || hint) && (
            <p className="small" style={{ margin: "10px 0 0" }}>
              {label && <span className="pill zw-label" style={{ background: "color-mix(in srgb, var(--ok) 15%, transparent)", color: "var(--ok)" }}>{DISTRIBUTION_LABELS[label]}</span>} <span className="muted">{hint}</span>
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

/** Horas por zona apiladas de varias semanas (pantalla Forma). */
export function ZoneWeeksChart({ weeks }: { weeks: ZoneTimeWeek[] }) {
  const all = weeks.flatMap((w) => w.entries);
  const kinds = kindsWithData(all.filter((e) => e.source === "actual"));
  const [kindSel, setKind] = useState<ZoneKind>("hr");
  const kind = kinds.includes(kindSel) ? kindSel : kinds[0];
  if (!kind) return null;
  const perWeek = weeks.map((w) => ({ week: w.week, zones: pickZones(w.entries, kind, "actual") }));
  const n = Math.max(0, ...perWeek.map((w) => w.zones.length));
  const names = Array.from({ length: n }, (_, i) => perWeek.find((w) => w.zones[i])?.zones[i]!.name ?? `Z${i + 1}`);
  const data = perWeek.map((w) => ({
    label: fmt.date(w.week, { day: "numeric", month: "short" }),
    ...Object.fromEntries(names.map((_, i) => [`z${i}`, Math.round(((w.zones[i]?.seconds ?? 0) / 3600) * 100) / 100])),
  }));
  return (
    <div className="card stack" style={{ gap: 8 }}>
      <div className="row">
        <h2 style={{ margin: 0 }}>Tiempo en zonas <span className="muted small" style={{ fontWeight: 400 }}>· {weeks.length} semanas</span></h2>
        <div className="spacer" />
        {kinds.length > 1 && (
          <div className="tabs">
            {kinds.map((k) => <button key={k} className={k === kind ? "active" : ""} onClick={() => setKind(k)}>{SHORT[k]}</button>)}
          </div>
        )}
      </div>
      <ResponsiveContainer width="100%" height={220}>
        <BarChart data={data} margin={{ top: 6, right: 6, bottom: 0, left: -18 }}>
          <CartesianGrid stroke="var(--border)" vertical={false} />
          <XAxis dataKey="label" tick={{ fill: "var(--muted)", fontSize: 11 }} tickLine={false} axisLine={false} />
          <YAxis tick={{ fill: "var(--muted)", fontSize: 11 }} tickLine={false} axisLine={false} unit=" h" allowDecimals={false} />
          <Tooltip
            cursor={{ fill: "var(--hover)" }}
            contentStyle={{ background: "var(--panel)", border: "1px solid var(--border)", borderRadius: 8, fontSize: 12 }}
            formatter={(v, key) => [zoneMinutes(Number(v) * 3600), names[Number(String(key).slice(1))] ?? String(key)]}
          />
          {names.map((_, i) => <Bar key={i} dataKey={`z${i}`} stackId="z" fill={ZONE_TIME_COLORS[i % ZONE_TIME_COLORS.length]} isAnimationActive={false} />)}
        </BarChart>
      </ResponsiveContainer>
      <div className="row muted small" style={{ gap: 12, flexWrap: "wrap" }}>
        {names.map((nm, i) => <span key={i}><i className="zw-sw" style={{ ["--z" as string]: ZONE_TIME_COLORS[i % ZONE_TIME_COLORS.length] }} /> {nm}</span>)}
        <span>· horas por semana; la última, en curso</span>
      </div>
    </div>
  );
}
