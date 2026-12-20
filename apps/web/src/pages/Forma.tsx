import { useQuery } from "@tanstack/react-query";
import { addDays, FORM_LEGEND, FORM_STATES, SPORT_LABELS, formatDuration, rampSummary } from "@trainiq/core";
import type { FormReport } from "@trainiq/client";
import { Link } from "react-router";
import { api } from "../api";
import { AiCard } from "../components/AiCard";
import { PmcChart } from "../components/PmcChart";
import { ZoneWeeksChart } from "../components/ZoneTime";
import { ErrorText, Loading, SportDot, fmt } from "../components/ui";
import { Icon } from "../components/Icon";

const n0 = (x: number) => Math.round(x);

/** Pantalla «Forma»: estado de hoy, evolución y proyección, próximo evento, IA y leyenda. */
export function FormaPage() {
  const q = useQuery({ queryKey: ["form"], queryFn: api.form });
  const today = q.data?.today ?? null;
  const zones = useQuery({ queryKey: ["zone-time", "12w", today], queryFn: () => api.zoneTime(addDays(today!, -77), today!), enabled: !!today });
  if (q.isLoading) return <Loading />;
  if (q.error || !q.data) return <ErrorText error={q.error} />;
  const r = q.data;
  const st = FORM_STATES[r.form.status];
  return (
    <div className="stack" style={{ gap: 16 }}>
      <div className="row">
        <Link to="/" className="muted"><Icon name="left" /> Inicio</Link>
      </div>
      <h1 style={{ margin: 0 }}>Forma</h1>

      <div className="grid grid-2" style={{ alignItems: "start" }}>
        <div className="stack">
          <div className="card stack" style={{ gap: 10 }}>
            <div className="kpis">
              <div><b style={{ color: "var(--accent-text)" }}>{r.form.ctl.toFixed(1).replace(".", ",")}</b><span>Fitness (CTL)</span></div>
              <div><b style={{ color: "#db2777" }}>{r.form.atl.toFixed(1).replace(".", ",")}</b><span>Fatiga (ATL)</span></div>
              <div><b style={{ color: "var(--tsb)" }}>{r.form.tsb.toFixed(1).replace(".", ",")}</b><span>Forma (TSB)</span></div>
            </div>
            <div className="row" style={{ gap: 8 }}>
              <span className="pill" style={{ background: `${st.color}1f`, color: st.color }}>{st.label}</span>
              {rampSummary(r.form.rampRate).level === "too_fast" && <span className="pill" style={{ background: "var(--missed-bg)", color: "var(--missed-text)" }}>Subida muy rápida</span>}
            </div>
            <p style={{ margin: 0 }}>{r.form.summary}</p>
          </div>
          <EventsCard r={r} />
        </div>
        <AiCard kind="form" title="Coach IA" />
      </div>

      <div className="card">
        <h2>Evolución y proyección</h2>
        <PmcChart data={r} height={320} events={r.events.map((e) => ({ date: e.date, name: e.name }))} />
        <p className="muted small" style={{ margin: "6px 0 0" }}>Línea continua: real · discontinua: con lo planificado hasta el evento.</p>
      </div>

      {zones.data && <ZoneWeeksChart weeks={zones.data.weeks} />}

      <div className="grid grid-2" style={{ alignItems: "start" }}>
        <RecoveryTable r={r} />
        <LoadBySport r={r} />
      </div>

      <div className="card stack" style={{ gap: 10 }}>
        <h2 style={{ margin: 0 }}>Qué es cada cosa</h2>
        {FORM_LEGEND.map((l) => (
          <div key={l.key} className="legend-row"><i style={{ background: l.color }} /><span><strong>{l.label}:</strong> {l.text}</span></div>
        ))}
        <div className="legend-row">
          <i style={{ background: "#94a3b8" }} />
          <span>
            <strong>Estados de forma:</strong>{" "}
            {Object.values(FORM_STATES).map((s, i) => (
              <span key={s.label}>{i ? " · " : ""}<span style={{ color: s.color, fontWeight: 600 }}>{s.label}</span> ({s.hint.toLowerCase()})</span>
            ))}
          </span>
        </div>
      </div>
    </div>
  );
}

const signedInt = (n: number) => `${n > 0 ? "+" : ""}${Math.round(n)}`;

/** El texto de la previsión sin la cabecera «Llegarías con fitness ~X y forma ~Y», que ya va en la píldora. */
function outlookRest(text: string) {
  const rest = text.replace(/^Llegarías con [^:.]*[:.]\s*/, "");
  return rest ? rest[0]!.toUpperCase() + rest.slice(1) : text;
}

function EventsCard({ r }: { r: FormReport }) {
  if (!r.events.length) return <div className="card muted">Sin eventos próximos. Añádelos desde el calendario para ver cómo llegarás.</div>;
  return (
    <div className="card stack" style={{ gap: 12 }}>
      <h2 style={{ margin: 0 }}>Próximos eventos</h2>
      {r.events.map((e) => (
        <div key={e.id} className="stack" style={{ gap: 2 }}>
          <div className="row" style={{ gap: 8 }}>
            <strong>{e.name}</strong>
            {e.priority && <span className={`tag prio-${e.priority}`}>{e.priority}</span>}
            <div className="spacer" />
            <span className="muted small">{fmt.date(e.date, { day: "numeric", month: "short" })} · {e.daysToGo} días</span>
          </div>
          <div className="row small" style={{ gap: 8, alignItems: "baseline" }}>
            {e.projected && <span className={`pill outlook-pill outlook-${e.outlook.level}`}>forma {signedInt(e.projected.tsb)}</span>}
            <span className={e.projected ? "muted" : undefined}>{outlookRest(e.outlook.text)}</span>
          </div>
          {e.goal && <span className="muted small">Objetivo: {e.goal}</span>}
        </div>
      ))}
    </div>
  );
}

function RecoveryTable({ r }: { r: FormReport }) {
  if (!r.recovery.length) return null;
  return (
    <div className="card">
      <h2>Recuperación</h2>
      <table>
        <thead><tr><th>Día</th><th>Sueño</th><th>VFC</th><th>FC reposo</th><th>Body Battery</th></tr></thead>
        <tbody>
          {r.recovery.slice(0, 7).map((m) => (
            <tr key={m.date}>
              <td>{fmt.date(m.date)}</td>
              <td>{m.sleepSeconds ? formatDuration(m.sleepSeconds).replace(/:\d\d$/, "") : "—"}{m.sleepScore ? <span className="muted small"> · {m.sleepScore}</span> : null}</td>
              <td>{m.hrvLastNight ?? "—"}{m.hrvWeeklyAvg ? <span className="muted small"> / {m.hrvWeeklyAvg}</span> : null}</td>
              <td>{m.restingHr ?? "—"}</td>
              <td>{m.bodyBatteryHigh ?? "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="muted small" style={{ margin: "6px 0 0" }}>VFC: la de la noche / la media semanal. De Garmin.</p>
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
          <div className="bar"><div style={{ width: `${(s.tss / max) * 100}%` }} /></div>
        </div>
      ))}
    </div>
  );
}
