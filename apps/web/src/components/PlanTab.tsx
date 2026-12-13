import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { PLAN_SPORTS, SPORT_LABELS, addDays, describeDuration, describeTarget, formatDuration, type PlanContent, type Sport, type WorkoutStructure } from "@trainiq/core";
import type { AiPlan } from "@trainiq/client";
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { api } from "../api";
import { ago } from "./AiCard";
import { Markdown } from "./Markdown";
import { WorkoutProfile } from "./StructureBuilder";
import { ErrorText, Loading, SportDot, fmt } from "./ui";

/** Minutos por día: sin límite → descanso → 30' → … → 3 h → sin límite. */
const CYCLE: (number | null)[] = [null, 0, 30, 45, 60, 90, 120, 180];
const minLabel = (m: number | null) => (m == null ? "libre" : m === 0 ? "—" : m < 60 ? `${m}'` : `${Math.floor(m / 60)}h${m % 60 ? String(m % 60).padStart(2, "0") : ""}`);
const STATUS: Record<AiPlan["status"], string> = { generating: "preparándose…", proposed: "pendiente", applied: "aplicada", discarded: "descartada", error: "error" };

/** Coach › Planificar: Atleta IA propone la semana; se revisa y se aplica lo que se quiera. */
export function PlanTab() {
  const qc = useQueryClient();
  const status = useQuery({ queryKey: ["ai-status"], queryFn: api.ai.status });
  const list = useQuery({ queryKey: ["ai-plans"], queryFn: api.ai.plans.list });
  const [openId, setOpenId] = useState<string | null>(null);
  const latest = list.data?.plans[0];
  const current = list.data?.plans.find((p) => p.id === openId) ?? (latest && (latest.status === "generating" || latest.status === "proposed") ? latest : undefined);
  // Mientras se prepara, se consulta cada 3 s.
  const polling = list.data?.plans.some((p) => p.status === "generating");
  useEffect(() => {
    if (!polling) return;
    const t = setInterval(() => void qc.invalidateQueries({ queryKey: ["ai-plans"] }), 3000);
    return () => clearInterval(t);
  }, [polling, qc]);

  if (status.isLoading || list.isLoading) return <Loading />;
  if (!status.data?.available) return <p className="muted">El servidor todavía no tiene configurada la IA.</p>;
  if (!status.data.enabled) return <p className="muted">Atleta IA está desactivado. <Link to="/ajustes?s=ia">Actívalo en Configuración</Link>.</p>;
  if (!list.data) return <ErrorText error={list.error} />;

  return (
    <div className="grid grid-2" style={{ alignItems: "start" }}>
      <div className="stack">
        {current ? <PlanView plan={current} onClose={() => setOpenId(null)} /> : <PlanForm weekStart={list.data.nextWeekStart} />}
      </div>
      <div className="stack">
        {current && current.status !== "generating" && <PlanForm weekStart={list.data.nextWeekStart} compact />}
        <div className="card stack" style={{ gap: 6 }}>
          <h2 style={{ margin: 0 }}>Propuestas anteriores</h2>
          {list.data.plans.length === 0 && <span className="muted small">Aún no hay ninguna.</span>}
          {list.data.plans.map((p) => (
            <button key={p.id} className="ghost row" style={{ justifyContent: "space-between", textAlign: "left", padding: "6px 0" }} onClick={() => setOpenId(p.id)}>
              <span>{fmt.date(p.weekStart, { day: "numeric", month: "short" })} – {fmt.date(addDays(p.weekStart, 6), { day: "numeric", month: "short" })}{p.content ? ` · ${(p.content as PlanContent).title}` : ""}</span>
              <span className="muted small">{STATUS[p.status]}{p.status === "applied" && p.appliedWorkoutIds ? ` · ${p.appliedWorkoutIds.length}` : ""} · {ago(p.createdAt)}</span>
            </button>
          ))}
        </div>
        <div className="card muted small">
          Con Claude (tu suscripción), «Cómo va la semana», «Revisión semanal» y «Proponer semana» leen también los análisis de Atleta IA y estas propuestas.
        </div>
      </div>
    </div>
  );
}

function PlanForm({ weekStart: initialWeek, compact }: { weekStart: string; compact?: boolean }) {
  const qc = useQueryClient();
  const [weekStart, setWeekStart] = useState(initialWeek);
  const prep = useQuery({ queryKey: ["ai-plan-prep", weekStart], queryFn: () => api.ai.plans.prep(weekStart) });
  const week = useQuery({ queryKey: ["week", weekStart], queryFn: () => api.week(weekStart) });
  const [sports, setSports] = useState<Sport[] | null>(null);
  const chosenSports = sports ?? prep.data?.sports ?? [];
  const [mins, setMins] = useState<Record<string, number | null>>({});
  const [note, setNote] = useState("");
  const [respect, setRespect] = useState(true);
  const [strength, setStrength] = useState(true);
  const [open, setOpen] = useState(!compact);
  const start = useMutation({
    mutationFn: () =>
      api.ai.plans.start({
        weekStart,
        availability: Object.entries(mins).map(([date, minutes]) => ({ date, minutes })),
        note: note.trim() || undefined,
        respectExisting: respect,
        includeStrength: strength,
        sports: chosenSports,
      }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["ai-plans"] }),
  });
  const today = week.data?.today ?? "";
  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  const events = week.data?.days.flatMap((d) => d.events.map((e) => ({ ...e, date: d.date }))) ?? [];
  const planned = week.data?.days.flatMap((d) => d.workouts) ?? [];
  if (compact && !open)
    return (
      <button className="primary" style={{ background: "#6d28d9" }} onClick={() => setOpen(true)}>✦ Preparar otra propuesta</button>
    );
  return (
    <div className="card ai-card stack" style={{ gap: 12 }}>
      <div className="row">
        <h3 className="ai-title">✦ Proponer la semana</h3>
        <div className="spacer" />
        {prep.data && (
          <div className="tabs">
            <button className={weekStart === prep.data.thisWeek ? "active" : ""} onClick={() => setWeekStart(prep.data.thisWeek)}>Esta semana</button>
            <button className={weekStart === prep.data.nextWeek ? "active" : ""} onClick={() => setWeekStart(prep.data.nextWeek)}>La que viene</button>
          </div>
        )}
      </div>
      <div>
        <strong>{fmt.date(weekStart, { day: "numeric", month: "short" })} – {fmt.date(addDays(weekStart, 6), { day: "numeric", month: "short" })}</strong>
        {events.length > 0 && <span className="muted"> · termina en {events.map((e) => `${e.name}${e.priority ? ` (${e.priority})` : ""}`).join(", ")}</span>}
      </div>
      <p className="muted small" style={{ margin: 0 }}>
        Atleta IA cierra la semana anterior y prepara los entrenos día a día con tu forma, tus eventos, tu cerebro y lo ya planificado. Tú lo revisas y aplicas lo que quieras.
      </p>
      {prep.data?.trainerplan && (
        <span className="small" style={{ color: prep.data.trainerplan.published > 0 ? "#15803d" : "#c2410c" }}>
          {prep.data.trainerplan.published > 0
            ? `✓ Tiene en cuenta los ${prep.data.trainerplan.published} entrenos de tu entrenador/a en TrainerPlan.`
            : prep.data.trainerplan.published === 0
              ? "Tu entrenador/a aún no ha publicado esta semana en TrainerPlan: si esperas a que la publique, la propuesta la tendrá en cuenta."
              : "TrainerPlan no responde ahora: la propuesta no tendrá en cuenta su plan."}
        </span>
      )}
      <div className="row small" style={{ gap: 6 }}>
        <strong>Deportes</strong>
        {PLAN_SPORTS.map((s) => (
          <button
            key={s}
            type="button"
            className={`avail${chosenSports.includes(s) ? " on" : ""}`}
            style={{ flex: "none", padding: "4px 10px", flexDirection: "row", gap: 6 }}
            onClick={() => setSports(chosenSports.includes(s) ? chosenSports.filter((x) => x !== s) : [...chosenSports, s])}
          >
            <SportDot sport={s} />
            {SPORT_LABELS[s]}
          </button>
        ))}
      </div>
      <div className="stack" style={{ gap: 6 }}>
        <span className="small"><strong>Disponibilidad</strong> <span className="muted">(toca un día para cambiarlo)</span></span>
        <div className="row" style={{ gap: 6 }}>
          {days.map((d) => {
            const m = mins[d] ?? null;
            const ev = events.find((e) => e.date === d);
            const past = !!today && d < today;
            return (
              <button
                key={d}
                type="button"
                disabled={past}
                style={past ? { opacity: 0.35 } : undefined}
                className={`avail${m === 0 ? " off" : m != null ? " on" : ""}`}
                onClick={() => setMins({ ...mins, [d]: CYCLE[(CYCLE.indexOf(m) + 1) % CYCLE.length]! })}
                title={ev ? ev.name : undefined}
              >
                <b>{fmt.date(d, { weekday: "short" }).slice(0, 2)}</b>
                <span>{ev ? "🏁" : minLabel(m)}</span>
              </button>
            );
          })}
        </div>
      </div>
      <label className="stack small" style={{ gap: 4 }}>
        <strong>Para el coach</strong>
        <textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="P. ej. llegar fresco a la carrera sin perder la natación del jueves" />
      </label>
      <label className="row small" style={{ justifyContent: "space-between" }}>
        <span>Respetar lo ya planificado{planned.length ? ` (${planned.length})` : ""}</span>
        <input type="checkbox" className="switch" checked={respect} onChange={(e) => setRespect(e.target.checked)} />
      </label>
      {!respect && planned.length > 0 && <span className="small" style={{ color: "#c2410c" }}>Al aplicar se quitará lo pendiente de esa semana.</span>}
      <label className="row small" style={{ justifyContent: "space-between" }}>
        <span>Incluir fuerza y movilidad</span>
        <input type="checkbox" className="switch" checked={strength} onChange={(e) => setStrength(e.target.checked)} />
      </label>
      <button className="primary" style={{ background: "#6d28d9" }} disabled={start.isPending || !chosenSports.length} onClick={() => start.mutate()}>✦ Preparar propuesta</button>
      <span className="muted small" style={{ textAlign: "center" }}>Tarda ~1 min · unos 0,40 $ con Claude Opus 5.5</span>
      <ErrorText error={start.error} />
    </div>
  );
}

function PlanView({ plan, onClose }: { plan: AiPlan; onClose: () => void }) {
  const qc = useQueryClient();
  const me = useQuery({ queryKey: ["me"], queryFn: api.me.get });
  const c = plan.content as PlanContent | null;
  const [off, setOff] = useState<Set<number>>(new Set());
  const canSave = !!c?.cerebro && !!c.weekFile;
  const [save, setSave] = useState(true);
  const refresh = () => {
    for (const k of ["ai-plans", "calendar", "dashboard", "week", "form"]) void qc.invalidateQueries({ queryKey: [k] });
  };
  const apply = useMutation({ mutationFn: () => api.ai.plans.apply(plan.id, (c?.workouts ?? []).map((_, i) => i).filter((i) => !off.has(i)), canSave && save), onSuccess: refresh });
  const discard = useMutation({ mutationFn: () => api.ai.plans.discard(plan.id), onSuccess: () => (refresh(), onClose()) });
  const again = useMutation({ mutationFn: () => api.ai.plans.start(plan.options), onSuccess: refresh });

  if (plan.status === "generating")
    return (
      <div className="card ai-card stack">
        <h3 className="ai-title">✦ Preparando la semana</h3>
        <p className="ai-thinking">Atleta IA está planificando del {fmt.date(plan.weekStart, { day: "numeric", month: "short" })} al {fmt.date(addDays(plan.weekStart, 6), { day: "numeric", month: "short" })}… (~1 min)</p>
      </div>
    );
  if (plan.status === "error" || !c)
    return (
      <div className="card stack">
        <p className="error" style={{ margin: 0 }}>No se pudo preparar la propuesta: {plan.error ?? "error desconocido"}</p>
        <div className="row"><button onClick={() => again.mutate()} disabled={again.isPending}>Volver a intentarlo</button></div>
      </div>
    );
  const pending = plan.status === "proposed";
  const n = c.workouts.length - off.size;
  const replaces = plan.options.respectExisting === false;
  return (
    <>
      <div className="card ai-card stack" style={{ gap: 8 }}>
        <div className="row">
          <h3 className="ai-title">✦ {c.title}</h3>
          <div className="spacer" />
          {plan.status !== "proposed" && <span className="tag">{STATUS[plan.status]}</span>}
          {pending && <button className="ghost small" onClick={() => again.mutate()} disabled={again.isPending} title="Preparar otra">↻</button>}
        </div>
        <div className="md ai-body"><Markdown text={c.summary} /></div>
        <div className="kpis">
          <div><b>{c.totals.tss}</b><span>TSS semana</span></div>
          <div><b>{formatDuration(c.totals.durationS).replace(/:\d\d$/, "")}</b><span>Tiempo</span></div>
          {c.formAt && <div><b style={{ color: c.formAt.tsb >= 0 ? "#16a34a" : "#ea580c" }}>{c.formAt.tsb > 0 ? "+" : ""}{Math.round(c.formAt.tsb)}</b><span>Forma {c.formAt.event ? `el día de ${c.formAt.event}` : `el ${fmt.date(c.formAt.date, { weekday: "long" })}`}</span></div>}
        </div>
      </div>
      {c.review && (
        <details className="card">
          <summary><strong>Cierre de la semana anterior</strong></summary>
          <div className="md" style={{ marginTop: 8 }}><Markdown text={c.review} /></div>
        </details>
      )}
      <div className="card stack" style={{ gap: 0 }}>
        {c.workouts.length === 0 && <span className="muted">No propone entrenos nuevos para esa semana.</span>}
        {c.workouts.map((w, i) => (
          <div key={i} className="row" style={{ alignItems: "flex-start", padding: "10px 0", borderTop: i ? "1px solid var(--border)" : undefined, opacity: off.has(i) ? 0.45 : 1 }}>
            <div style={{ width: 70 }} className="muted small"><strong>{fmt.date(w.date, { weekday: "short", day: "numeric" })}</strong></div>
            <div className="stack" style={{ flex: 1, gap: 3 }}>
              <span className="row" style={{ gap: 6 }}><SportDot sport={w.sport} /><strong>{w.title}</strong></span>
              <span className="muted small">
                {SPORT_LABELS[w.sport]} · {w.plannedDurationS ? formatDuration(w.plannedDurationS).replace(/:\d\d$/, "") : "—"}
                {w.plannedDistanceM ? ` · ${(w.plannedDistanceM / 1000).toFixed(1).replace(".", ",")} km` : ""} · {w.plannedTss ?? "—"} TSS
              </span>
              {w.structure && me.data && <WorkoutProfile structure={w.structure} sport={w.sport} thresholds={me.data} />}
              {w.structure && <StepsText structure={w.structure} sport={w.sport} />}
              {w.description && <span className="small" style={{ whiteSpace: "pre-wrap" }}>{w.description}</span>}
            </div>
            {pending && (
              <input type="checkbox" checked={!off.has(i)} onChange={() => { const s = new Set(off); if (s.has(i)) s.delete(i); else s.add(i); setOff(s); }} title="Aplicar este entreno" />
            )}
          </div>
        ))}
      </div>
      {pending && canSave && (
        <label className="row small" style={{ gap: 8 }}>
          <input type="checkbox" checked={save} onChange={(e) => setSave(e.target.checked)} />
          <span>
            Guardar la semana en el cerebro{" "}
            {c.cerebro!.kind === "trainiq" ? <>(<code>{c.cerebro!.path}</code>)</> : <>(PR con <code>{c.cerebro!.path}</code>)</>}
          </span>
        </label>
      )}
      {pending && (
        <div className="row">
          <button className="primary" disabled={!n || apply.isPending} onClick={() => apply.mutate()}>
            Aplicar {n} entreno{n === 1 ? "" : "s"} al calendario{replaces ? " (y quitar lo pendiente)" : ""}
          </button>
          <button className="ghost" disabled={discard.isPending} onClick={() => discard.mutate()}>Descartar</button>
        </div>
      )}
      {apply.data && <p className="small" style={{ color: "var(--ok)", margin: 0 }}>Añadidos {apply.data.created} entrenos{apply.data.removed ? ` y quitados ${apply.data.removed}` : ""}. <Link to={`/calendario?d=${plan.weekStart}`}>Ver en el calendario</Link></p>}
      {plan.status === "applied" && !apply.data && <p className="muted small" style={{ margin: 0 }}><Link to={`/calendario?d=${plan.weekStart}`}>Ver en el calendario</Link></p>}
      {(apply.data?.cerebro ?? c.cerebro)?.saved && !(apply.data?.cerebro ?? c.cerebro)?.prUrl && (
        <p className="small" style={{ margin: 0 }}>Semana guardada en tu cerebro: <Link to="/coach">{(apply.data?.cerebro ?? c.cerebro)!.path}</Link></p>
      )}
      {(apply.data?.cerebro ?? c.cerebro)?.prUrl && (
        <p className="small" style={{ margin: 0 }}>Semana guardada en el cerebro: <a href={(apply.data?.cerebro ?? c.cerebro)!.prUrl!} target="_blank" rel="noreferrer">ver el PR</a></p>
      )}
      {(apply.data?.cerebro ?? c.cerebro)?.error && <p className="error small" style={{ margin: 0 }}>No se pudo guardar en el cerebro: {(apply.data?.cerebro ?? c.cerebro)!.error}</p>}
      <ErrorText error={apply.error ?? discard.error ?? again.error} />
    </>
  );
}

function StepsText({ structure, sport }: { structure: WorkoutStructure; sport: string }) {
  const line = (s: { duration: Parameters<typeof describeDuration>[0]; target?: Parameters<typeof describeTarget>[0]; name?: string }) =>
    [s.name, describeDuration(s.duration), s.target ? describeTarget(s.target, sport) : null].filter(Boolean).join(" · ");
  return (
    <ol className="small muted" style={{ margin: "2px 0 0", paddingLeft: 18 }}>
      {structure.items.map((it, i) => (
        <li key={i}>{it.type === "repeat" ? `${it.count} × (${it.steps.map(line).join(" + ")})` : line(it)}</li>
      ))}
    </ol>
  );
}
