import { useQuery } from "@tanstack/react-query";
import { addDays, FORM_LEGEND, FORM_STATES, SPORT_LABELS, formChart, formScaleAt, formScaleSteps, formStatus, formatDuration, outlookRest, rampSummary } from "@trainiq/core";
import type { FormReport } from "@trainiq/client";
import { useMemo, useState, type CSSProperties } from "react";
import { Link } from "react-router";
import { api } from "../api";
import { AiCard } from "../components/AiCard";
import { SPORT_COLORS } from "../components/CalendarParts";
import { Key } from "../components/home/Hero";
import { PageCredit, PageTerrain } from "../components/home/Terrain";
import { ZoneWeeksChart } from "../components/ZoneTime";
import { ErrorText, Loading, SportDot, fmt } from "../components/ui";
import { Icon } from "../components/Icon";

const n0 = (x: number) => Math.round(x);

const n1 = (x: number) => x.toFixed(1).replace(".", ",");
const signed = (x: number, d = 0) => `${x > 0 ? "+" : ""}${x.toFixed(d)}`.replace("-", "−").replace(".", ",");

/** Pantalla «Forma», sobre el relieve: cómo estás, la evolución como una montaña, los eventos y la IA. */
export function FormaPage() {
  const q = useQuery({ queryKey: ["form"], queryFn: api.form });
  const today = q.data?.today ?? null;
  const zones = useQuery({ queryKey: ["zone-time", "12w", today], queryFn: () => api.zoneTime(addDays(today!, -77), today!), enabled: !!today });
  if (q.isLoading) return <Loading />;
  if (q.error || !q.data) return <ErrorText error={q.error} />;
  const r = q.data;
  const f = r.form;
  const st = FORM_STATES[f.status];
  const ramp = rampSummary(f.rampRate);
  return (
    <div className="scene-page">
      <PageTerrain />
      <Link to="/" className="scene-back"><Icon name="left" /> Inicio</Link>
      <div className="row">
        <h1>Forma</h1>
        <span className="pill state-pill" style={{ "--c": st.color } as CSSProperties}>{st.label}</span>
        {ramp.level === "too_fast" && <span className="pill" style={{ background: "var(--missed-bg)", color: "var(--missed-text)" }}>Subida muy rápida</span>}
        <div className="spacer" />
        <a href="#leyenda" className="btn scene-btn">Qué es cada cosa</a>
      </div>

      <section className="fm-now" aria-label="Forma de hoy">
        <div className="fm-tsb"><b>{signed(f.tsb)}</b><span>Forma (TSB) de hoy, con los valores de ayer</span></div>
        <div className="fm-side">
          <div className="hero-kpis">
            <div><b style={{ color: "var(--accent-text)" }}>{n1(f.ctl)}</b><span>Estado físico (CTL)</span></div>
            <div><b style={{ color: "var(--atl)" }}>{n1(f.atl)}</b><span>Fatiga (ATL)</span></div>
            <div><b>{signed(f.rampRate, 1)}</b><span>de estado físico por semana</span></div>
          </div>
          <FormScale tsb={f.tsb} />
        </div>
        <p>{f.summary}</p>
      </section>

      <FormRidge r={r} />

      <div className="scene-2">
        <AiCard kind="form" title="Coach IA" />
        <EventsCard r={r} />
        <RecoveryCard r={r} />
        <LoadBySport r={r} />
      </div>

      {zones.data && <ZoneWeeksChart weeks={zones.data.weeks} />}

      <div className="card stack" id="leyenda" style={{ gap: 10 }}>
        <h2 style={{ margin: 0 }}>Qué es cada cosa</h2>
        {FORM_LEGEND.map((l) => (
          <div key={l.key} className="legend-row"><i style={{ background: l.color }} /><span><strong>{l.label}:</strong> {l.text}</span></div>
        ))}
        <div className="legend-row">
          <i style={{ background: "#94a3b8" }} />
          <span>
            <strong>Estados de forma:</strong>{" "}
            {Object.values(FORM_STATES).map((s, i) => (
              <span key={s.label}>{i ? " · " : ""}<strong>{s.label}</strong> ({s.hint.toLowerCase()})</span>
            ))}
          </span>
        </div>
      </div>
      <PageCredit />
    </div>
  );
}

/** Dónde cae la forma de hoy entre «sobrecarga» y «transición». */
function FormScale({ tsb }: { tsb: number }) {
  const now = formStatus(tsb);
  return (
    <div className="fm-scale">
      <div className="fm-track" aria-hidden>
        {formScaleSteps().map((s) => <i key={s.status} className={s.status === now ? "on" : undefined} style={{ flex: s.span, background: s.color }} />)}
        <u style={{ left: `${formScaleAt(tsb) * 100}%` }} />
      </div>
      <div className="fm-names">
        {formScaleSteps().map((s) => <span key={s.status} className={s.status === now ? "on" : undefined} style={{ flex: s.span }} title={s.hint}>{s.label}</span>)}
      </div>
    </div>
  );
}

const W = 1600;
const H = 300;
const BAND = 74;

/** Evolución y proyección: el estado físico como una montaña, la fatiga encima y la forma en su banda. */
function FormRidge({ r }: { r: FormReport }) {
  const [at, setAt] = useState<number | null>(null);
  const c = useMemo(() => formChart(r.pmc, r.today, W, H, BAND), [r]);
  const n = r.pmc.length;
  if (n < 2) return null;
  const now = c.at(r.today);
  const p = at == null ? undefined : r.pmc[at];
  const lines = (d: string, stroke: string, width: number, dashed: boolean) => d && <path d={d} fill="none" stroke={stroke} strokeWidth={width} strokeDasharray={dashed ? "6 5" : undefined} vectorEffect="non-scaling-stroke" />;
  const pct = (x: number) => `${x * 100}%`;
  // Los nombres de las carreras, en dos alturas; el que no cabe se queda solo con su línea.
  const ends = [0, 0];
  const events = r.events.flatMap((e) => {
    const x = c.at(e.date);
    if (x == null) return [];
    const lane = ends.findIndex((end) => x - (0.02 + e.name.length * 0.0065) >= end);
    if (lane >= 0) ends[lane] = x;
    return [{ ...e, x, lane }];
  });
  return (
    <section
      className="fm-ridge"
      aria-label="Evolución y proyección"
      onPointerMove={(e) => {
        const b = e.currentTarget.getBoundingClientRect();
        setAt(Math.max(0, Math.min(n - 1, Math.round(((e.clientX - b.left) / b.width) * (n - 1)))));
      }}
      onPointerLeave={() => setAt(null)}
    >
      <div className="fm-key">
        {p ? (
          <span><b>{fmt.date(p.date, { day: "numeric", month: "short" })}{p.projected ? " (previsto)" : ""}</b> · estado físico {Math.round(p.ctl)} · fatiga {Math.round(p.atl)} · forma {signed(p.tsb)} · {Math.round(p.tss)} TSS</span>
        ) : (
          <><Key color="var(--accent)">Estado físico</Key><Key color="var(--atl)">Fatiga</Key><span>Discontinua: con lo planificado</span></>
        )}
      </div>
      <div className="fm-scene">
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={`Estado físico de ${Math.round(r.pmc[0]!.ctl)} a ${Math.round(r.form.ctl)}; fatiga, ${Math.round(r.form.atl)}`}>
          <defs><linearGradient id="fm-fill" x2="0" y2="1"><stop style={{ stopColor: "var(--accent)" }} stopOpacity=".6" /><stop offset="1" style={{ stopColor: "var(--accent)" }} stopOpacity=".08" /></linearGradient></defs>
          <g className="wk-rise">
            <path d={c.past.area} fill="url(#fm-fill)" />
            <path d={c.next.area} fill="url(#fm-fill)" opacity=".35" />
            {lines(c.past.atl, "var(--atl)", 1.8, false)}
            {lines(c.next.atl, "var(--atl)", 1.8, true)}
            {lines(c.past.ctl, "var(--accent)", 3, false)}
            {lines(c.next.ctl, "var(--accent)", 3, true)}
          </g>
        </svg>
        {now != null && now < 0.995 && <span className="fm-mark now" style={{ left: pct(now) }}><em>Hoy</em></span>}
        {events.map((e) => (
          <span key={e.id} className="fm-mark" style={{ left: pct(e.x) }} title={`${e.name} · ${fmt.date(e.date, { day: "numeric", month: "short" })}`}>
            {e.lane >= 0 && <em style={{ top: e.lane * 34 }}>{e.name}<small>{fmt.date(e.date, { day: "numeric", month: "short" })}{e.projected && ` · forma ${signed(e.projected.tsb)}`}</small></em>}
          </span>
        ))}
      </div>
      <div className="fm-key"><Key color="var(--tsb)">Forma</Key><span>en verde, la ideal para competir</span></div>
      <svg className="fm-band" viewBox={`0 0 ${W} ${BAND}`} preserveAspectRatio="none" aria-hidden>
        <rect width={W} y={c.ideal.y} height={c.ideal.height} fill="var(--ok)" opacity=".22" />
        {lines(c.tsb, "var(--tsb)", 2.4, false)}
      </svg>
      <div className="fm-axis" aria-hidden>{c.months.map((m) => <span key={m.date} style={{ left: pct(m.x) }}>{fmt.date(m.date, { month: "long" })}</span>)}</div>
      {at != null && <i className="fm-cursor" style={{ left: pct(at / (n - 1)) }} />}
    </section>
  );
}

function EventsCard({ r }: { r: FormReport }) {
  if (!r.events.length) return <div className="card muted">Sin eventos próximos. Añádelos desde el calendario para ver cómo llegarás.</div>;
  return (
    <div className="card stack" style={{ gap: 12 }}>
      <h2 style={{ margin: 0 }}>Cómo llegas</h2>
      {r.events.map((e) => (
        <div key={e.id} className="stack" style={{ gap: 2 }}>
          <div className="row" style={{ gap: 8 }}>
            <strong>{e.name}</strong>
            {e.priority && <span className={`tag prio-${e.priority}`}>{e.priority}</span>}
            <div className="spacer" />
            <span className="muted small">{fmt.date(e.date, { day: "numeric", month: "short" })} · {e.daysToGo} días</span>
          </div>
          <div className="row small" style={{ gap: 8, alignItems: "baseline", flexWrap: "nowrap" }}>
            {e.projected && <span className={`pill outlook-pill outlook-${e.outlook.level}`}>forma {signed(e.projected.tsb)}</span>}
            <span className={e.projected ? "muted" : undefined}>{outlookRest(e.outlook.text)}</span>
          </div>
          {e.goal && <span className="muted small">Objetivo: {e.goal}</span>}
        </div>
      ))}
    </div>
  );
}

const HRV_OUT = new Set(["UNBALANCED", "LOW", "POOR"]);
const hm = (s: number) => formatDuration(s).replace(/:\d\d$/, "");

/** Las últimas noches: la barra es lo que se durmió y encima va la VFC. Al tocar una, todos sus datos. */
function RecoveryCard({ r }: { r: FormReport }) {
  const nights = r.recovery.slice(0, 14).reverse();
  const [pick, setPick] = useState<string | null>(null);
  if (!nights.length) return null;
  const m = nights.find((x) => x.date === pick) ?? nights.at(-1)!;
  const max = Math.max(8 * 3600, ...nights.map((x) => x.sleepSeconds ?? 0));
  const facts = [
    m.sleepSeconds && `sueño ${hm(m.sleepSeconds)} h${m.sleepScore ? ` (${m.sleepScore})` : ""}`,
    m.hrvLastNight && `VFC ${m.hrvLastNight} ms${m.hrvWeeklyAvg ? `, media ${m.hrvWeeklyAvg}` : ""}`,
    m.restingHr && `reposo ${m.restingHr} ppm`,
    m.bodyBatteryHigh && `Body Battery ${m.bodyBatteryHigh}`,
  ].filter(Boolean);
  return (
    <div className="card stack" style={{ gap: 10 }}>
      <h2 style={{ margin: 0 }}>Recuperación</h2>
      <div className="fm-nights">
        {nights.map((x) => (
          <button key={x.date} aria-pressed={x === m} onClick={() => setPick(x.date)} aria-label={fmt.date(x.date, { weekday: "long", day: "numeric", month: "long" })}>
            <b className={x.hrvStatus && HRV_OUT.has(x.hrvStatus) ? "out" : undefined}>{x.hrvLastNight ?? "—"}</b>
            <i style={{ height: `${((x.sleepSeconds ?? 0) / max) * 64}px` }} />
            <span>{Number(x.date.slice(8))}</span>
          </button>
        ))}
      </div>
      <span className="small"><strong>{fmt.date(m.date)}</strong>: {facts.join(" · ") || "sin datos"}</span>
      <span className="muted small">Barra: horas de sueño. Encima, la VFC (en ámbar, fuera de tu rango). De Garmin.</span>
    </div>
  );
}

function LoadBySport({ r }: { r: FormReport }) {
  if (!r.loadBySport.length) return null;
  const max = Math.max(...r.loadBySport.map((s) => s.tss), 1);
  return (
    <div className="card stack" style={{ gap: 8 }}>
      <h2 style={{ margin: 0 }}>Carga por deporte <span className="muted small" style={{ fontWeight: 400 }}>· 4 semanas</span></h2>
      {r.loadBySport.map((s) => (
        <div key={s.sport} className="stack" style={{ gap: 2 }}>
          <div className="row small" style={{ gap: 6 }}>
            <SportDot sport={s.sport} />{SPORT_LABELS[s.sport]}
            <div className="spacer" />
            <span className="muted">{formatDuration(s.durationS).replace(/:\d\d$/, "")} · {s.count} sesiones · <strong>{n0(s.tss)}</strong> TSS</span>
          </div>
          <div className="bar"><div style={{ width: `${(s.tss / max) * 100}%`, background: SPORT_COLORS[s.sport] ?? "var(--other)" }} /></div>
        </div>
      ))}
    </div>
  );
}
