import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AI_MONTHLY_USAGE,
  COACH_TASKS,
  PLAN_SPORTS,
  SPORT_LABELS,
  addDays,
  aiModelLabel,
  coachInstruction,
  describeDuration,
  describeTarget,
  formatDuration,
  isoWeekLabel,
  type PlanContent,
  type Sport,
  type StrengthWorkout,
  type WorkoutStructure,
} from "@trainiq/core";
import type { AiPlan } from "@trainiq/client";
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { SettingsLink } from "./SettingsLink";
import { api } from "../api";
import { ago } from "./AiCard";
import { ClaudeButton } from "./ClaudeProject";
import { Markdown } from "./Markdown";
import { WorkoutProfile } from "./StructureBuilder";
import { ErrorText, Loading, SportDot, fmt } from "./ui";
import { Icon } from "./Icon";

/** Minutos por día: sin límite → descanso → 30' → … → 3 h → sin límite. */
const CYCLE: (number | null)[] = [null, 0, 30, 45, 60, 90, 120, 180];
const minLabel = (m: number | null) => (m == null ? "libre" : m === 0 ? "—" : m < 60 ? `${m}'` : `${Math.floor(m / 60)}h${m % 60 ? String(m % 60).padStart(2, "0") : ""}`);
const STATUS: Record<AiPlan["status"], string> = { waiting: "esperando a TrainerPlan", generating: "preparándose…", proposed: "pendiente", applied: "aplicada", discarded: "descartada", error: "error" };

/** Coach › Planificar: Atleta IA propone la semana; se revisa y se aplica lo que se quiera. */
export function PlanTab() {
  const qc = useQueryClient();
  const status = useQuery({ queryKey: ["ai-status"], queryFn: api.ai.status });
  const list = useQuery({ queryKey: ["ai-plans"], queryFn: api.ai.plans.list });
  const [openId, setOpenId] = useState<string | null>(null);
  // «← Volver al planificador»: se ve el formulario aunque haya una propuesta pendiente.
  const [formMode, setFormMode] = useState(false);
  const latest = list.data?.plans[0];
  const current = formMode
    ? undefined
    : (list.data?.plans.find((p) => p.id === openId) ?? (latest && (latest.status === "waiting" || latest.status === "generating" || latest.status === "proposed") ? latest : undefined));
  // Mientras se prepara, se consulta cada 3 s.
  // Mientras espera a TrainerPlan, cada minuto.
  const polling = list.data?.plans.some((p) => p.status === "generating") ? 3000 : list.data?.plans.some((p) => p.status === "waiting") ? 60_000 : 0;
  useEffect(() => {
    if (!polling) return;
    const t = setInterval(() => void qc.invalidateQueries({ queryKey: ["ai-plans"] }), polling);
    return () => clearInterval(t);
  }, [polling, qc]);

  if (status.isLoading || list.isLoading) return <Loading />;
  if (!status.data?.available) return <p className="muted">El servidor todavía no tiene configurada la IA.</p>;
  if (!status.data.enabled) return <p className="muted">Atleta IA está desactivado. <SettingsLink section="ia">Actívalo en Configuración</SettingsLink>.</p>;
  if (!list.data) return <ErrorText error={list.error} />;

  return (
    <div className="grid grid-2" style={{ alignItems: "start" }}>
      <div className="stack">
        {current ? (
          <PlanView plan={current} onClose={() => setOpenId(null)} onBack={() => (setOpenId(null), setFormMode(true))} />
        ) : (
          <PlanForm weekStart={list.data.defaultWeekStart ?? list.data.nextWeekStart} onStarted={() => setFormMode(false)} />
        )}
      </div>
      <div className="stack">
        {current && current.status !== "generating" && current.status !== "waiting" && <PlanForm weekStart={list.data.defaultWeekStart ?? list.data.nextWeekStart} compact onStarted={() => setFormMode(false)} />}
        <div className="card stack" style={{ gap: 6 }}>
          <h2 style={{ margin: 0 }}>Propuestas anteriores</h2>
          {list.data.plans.length === 0 && <span className="muted small">Aún no hay ninguna.</span>}
          {list.data.plans.map((p) => (
            <button key={p.id} className="ghost row" style={{ justifyContent: "space-between", textAlign: "left", padding: "6px 0" }} onClick={() => (setFormMode(false), setOpenId(p.id))}>
              <span>{fmt.date(p.weekStart, { day: "numeric", month: "short" })} – {fmt.date(addDays(p.weekStart, 6), { day: "numeric", month: "short" })}{p.content ? ` · ${(p.content as PlanContent).title}` : ""}</span>
              <span className="muted small">{STATUS[p.status]}{p.status === "applied" && p.appliedWorkoutIds ? ` · ${p.appliedWorkoutIds.length}` : ""} · {ago(p.createdAt)}</span>
            </button>
          ))}
        </div>
        <div className="card muted small">
          Con Claude (tu suscripción), «Afinar la propuesta» discute la propuesta pendiente y guarda los cambios en ella (la aplicas tú aquí); «Ajustar la semana», los cambios cuando ya está en el calendario.
        </div>
      </div>
    </div>
  );
}

function PlanForm({ weekStart: initialWeek, compact, onStarted }: { weekStart: string; compact?: boolean; onStarted?: () => void }) {
  const ai = useQuery({ queryKey: ["ai-status"], queryFn: api.ai.status }).data;
  const planCost = ai ? ` · unos ${(ai.estimate.plans / AI_MONTHLY_USAGE.plans.calls).toFixed(2).replace(".", ",")} $ con ${aiModelLabel(ai.planModel)}` : "";
  const qc = useQueryClient();
  const [weekStart, setWeekStart] = useState(initialWeek);
  const prep = useQuery({ queryKey: ["ai-plan-prep", weekStart], queryFn: () => api.ai.plans.prep(weekStart) });
  const week = useQuery({ queryKey: ["week", weekStart], queryFn: () => api.week(weekStart) });
  const [sports, setSports] = useState<Sport[] | null>(null);
  const chosenSports = sports ?? prep.data?.sports ?? [];
  const [mins, setMins] = useState<Record<string, number | null>>({});
  const [note, setNote] = useState("");
  const [open, setOpen] = useState(!compact);
  const start = useMutation({
    mutationFn: (waitForTrainerplan: boolean) =>
      api.ai.plans.start({
        weekStart,
        availability: Object.entries(mins).map(([date, minutes]) => ({ date, minutes })),
        note: note.trim() || undefined,
        respectExisting: true,
        sports: chosenSports,
        ...(waitForTrainerplan ? { waitForTrainerplan } : {}),
      }),
    onSuccess: () => (onStarted?.(), void qc.invalidateQueries({ queryKey: ["ai-plans"] })),
  });
  // La entrenadora aún no ha publicado esa semana: se puede dejar preparada para cuando llegue.
  const canWait = prep.data?.trainerplan?.published === 0;
  const today = week.data?.today ?? "";
  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  const events = week.data?.days.flatMap((d) => d.events.map((e) => ({ ...e, date: d.date }))) ?? [];
  const planned = week.data?.days.flatMap((d) => d.workouts) ?? [];
  if (compact && !open)
    return (
      <button className="primary ai" onClick={() => setOpen(true)}><Icon name="spark" /> Preparar otra propuesta</button>
    );
  return (
    <div className="card ai-card stack" style={{ gap: 12 }}>
      <div className="row">
        <h3 className="ai-title"><Icon name="spark" /> Proponer la semana</h3>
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
        <span className="small" style={{ color: prep.data.trainerplan.published > 0 ? "var(--ok)" : "var(--warn)" }}>
          {prep.data.trainerplan.published > 0
            ? `Tiene en cuenta los ${prep.data.trainerplan.published} entrenos de tu entrenador/a en TrainerPlan.`
            : prep.data.trainerplan.published === 0
              ? "Tu entrenador/a aún no ha publicado esta semana en TrainerPlan. Deja tus indicaciones y Atleta IA preparará la propuesta en cuanto la publique (te avisa en el móvil), o prepárala ya sin su plan."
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
                <span>{ev ? <Icon name="flag" /> : minLabel(m)}</span>
              </button>
            );
          })}
        </div>
      </div>
      <label className="stack small" style={{ gap: 4 }}>
        <strong>Para el coach</strong>
        <textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="P. ej. llegar fresco a la carrera sin perder la natación del jueves" />
      </label>
      {planned.length > 0 && (
        <span className="muted small">
          Ya hay {planned.length} entreno{planned.length === 1 ? "" : "s"} esa semana: se quedan salvo lo que la propuesta proponga quitar o cambiar, que decides tú uno a uno.
        </span>
      )}
      {canWait ? (
        <div className="row" style={{ gap: 8 }}>
          <button className="primary ai" style={{ flex: 1 }} disabled={start.isPending || !chosenSports.length} onClick={() => start.mutate(true)}><Icon name="spark" /> Preparar al llegar TrainerPlan</button>
          <button className="ghost" disabled={start.isPending || !chosenSports.length} onClick={() => start.mutate(false)} title="Sin esperar al plan de tu entrenador/a">Preparar ya</button>
        </div>
      ) : (
        <button className="primary ai" disabled={start.isPending || !chosenSports.length} onClick={() => start.mutate(false)}><Icon name="spark" /> Preparar propuesta</button>
      )}
      <span className="muted small" style={{ textAlign: "center" }}>Tarda 1-2 min{planCost}</span>
      <ErrorText error={start.error} />
    </div>
  );
}

function PlanView({ plan, onClose, onBack }: { plan: AiPlan; onClose: () => void; onBack: () => void }) {
  const qc = useQueryClient();
  const me = useQuery({ queryKey: ["me"], queryFn: api.me.get });
  const c = plan.content as PlanContent | null;
  const [off, setOff] = useState<Set<number>>(new Set());
  const [offR, setOffR] = useState<Set<number>>(new Set());
  const [msg, setMsg] = useState("");
  const files = c?.files ?? null;
  const canSave = !!c?.cerebro && (!!files || !!c.weekFile);
  const [save, setSave] = useState(true);
  const refresh = () => {
    for (const k of ["ai-plans", "calendar", "dashboard", "week", "form", "cerebro-overview"]) void qc.invalidateQueries({ queryKey: [k] });
  };
  const removals = c?.removals ?? [];
  const apply = useMutation({
    mutationFn: () =>
      api.ai.plans.apply(
        plan.id,
        (c?.workouts ?? []).map((_, i) => i).filter((i) => !off.has(i)),
        canSave && save,
        removals.map((_, i) => i).filter((i) => !offR.has(i)),
      ),
    onSuccess: refresh,
  });
  const discard = useMutation({ mutationFn: () => api.ai.plans.discard(plan.id), onSuccess: () => (refresh(), onClose()) });
  const again = useMutation({ mutationFn: () => api.ai.plans.start({ ...plan.options, waitForTrainerplan: undefined }), onSuccess: refresh });
  const revise = useMutation({ mutationFn: () => api.ai.plans.revise(plan.id, msg.trim()), onSuccess: () => (setMsg(""), refresh()) });
  const back = (
    <button className="ghost small" style={{ alignSelf: "flex-start" }} onClick={onBack}><Icon name="left" /> Volver al planificador</button>
  );
  const revisions = plan.options.revisions ?? [];

  if (plan.status === "waiting") {
    const o = plan.options;
    const days = (o.availability ?? []).filter((a) => a.minutes != null);
    return (
      <>
        {back}
        <div className="card ai-card stack">
          <h3 className="ai-title"><Icon name="clock" /> Esperando a TrainerPlan</h3>
          <p style={{ margin: 0 }}>
            Atleta IA preparará la semana del {fmt.date(plan.weekStart, { day: "numeric", month: "short" })} al {fmt.date(addDays(plan.weekStart, 6), { day: "numeric", month: "short" })} en cuanto tu entrenador/a la publique en TrainerPlan. Se mira cada media hora y te avisa en el móvil cuando esté lista.
          </p>
          {o.note && <p className="small" style={{ margin: 0 }}><strong>Para el coach:</strong> {o.note}</p>}
          {days.length > 0 && (
            <p className="small muted" style={{ margin: 0 }}>
              Disponibilidad: {days.map((a) => `${fmt.date(a.date, { weekday: "short" })} ${minLabel(a.minutes)}`).join(" · ")}
            </p>
          )}
          <p className="small muted" style={{ margin: 0 }}>También tiene en cuenta el esbozo de la semana que haya en tu bloque actual del cerebro.</p>
          <div className="row">
            <button className="primary ai" onClick={() => again.mutate()} disabled={again.isPending || discard.isPending}><Icon name="spark" /> Preparar ya</button>
            <button className="ghost" onClick={() => discard.mutate()} disabled={again.isPending || discard.isPending}>Cancelar</button>
          </div>
          <ErrorText error={again.error ?? discard.error} />
        </div>
      </>
    );
  }
  if (plan.status === "generating")
    return (
      <>
        {back}
        <div className="card ai-card stack">
          <h3 className="ai-title"><Icon name="spark" /> {revisions.length && c ? "Ajustando la propuesta" : "Preparando la semana"}</h3>
          <p className="ai-thinking">
            Atleta IA está {revisions.length && c ? "ajustando" : "planificando"} del {fmt.date(plan.weekStart, { day: "numeric", month: "short" })} al {fmt.date(addDays(plan.weekStart, 6), { day: "numeric", month: "short" })}… (1-2 min)
          </p>
          {revisions.length > 0 && <p className="small" style={{ margin: 0 }}><strong>Tú:</strong> {revisions.at(-1)!.message}</p>}
        </div>
      </>
    );
  if (plan.status === "error" || !c)
    return (
      <>
        {back}
        <div className="card stack">
          <p className="error" style={{ margin: 0 }}>No se pudo preparar la propuesta: {plan.error ?? "error desconocido"}</p>
          <div className="row"><button onClick={() => again.mutate()} disabled={again.isPending}>Volver a intentarlo</button></div>
        </div>
      </>
    );
  const pending = plan.status === "proposed";
  const n = c.workouts.length - off.size;
  const nr = removals.length - offR.size;
  const replaces = plan.options.respectExisting === false;
  const afinar = COACH_TASKS.find((t) => t.name === "afinar_propuesta")!;
  const claudeText = `${coachInstruction(afinar, isoWeekLabel(plan.weekStart))}\n\nId de la propuesta: ${plan.id}`;
  const applyLabel = [n ? `${n} entreno${n === 1 ? "" : "s"}` : null, nr ? `quitar ${nr}` : null].filter(Boolean).join(" y ");
  return (
    <>
      {back}
      <div className="card ai-card stack" style={{ gap: 8 }}>
        <div className="row">
          <h3 className="ai-title"><Icon name="spark" /> {c.title}</h3>
          <div className="spacer" />
          {plan.status !== "proposed" && <span className="tag">{STATUS[plan.status]}</span>}
          {pending && <button className="ghost small" onClick={() => again.mutate()} disabled={again.isPending} title="Preparar otra desde cero"><Icon name="sync" /></button>}
        </div>
        {pending && plan.error && <p className="error small" style={{ margin: 0 }}>No se pudo ajustar: {plan.error}</p>}
        {c.reply && (
          <div className="notice small">
            <strong>Coach:</strong>
            <div className="md"><Markdown text={c.reply} /></div>
          </div>
        )}
        <div className="md ai-body"><Markdown text={c.summary} /></div>
        <div className="kpis">
          <div><b>{c.totals.tss}</b><span>TSS nuevo</span></div>
          <div><b>{formatDuration(c.totals.durationS).replace(/:\d\d$/, "")}</b><span>Tiempo nuevo</span></div>
          {c.formAt && <div><b style={{ color: c.formAt.tsb >= 0 ? "var(--ok)" : "var(--warn)" }}>{c.formAt.tsb > 0 ? "+" : ""}{Math.round(c.formAt.tsb)}</b><span>Forma {c.formAt.event ? `el día de ${c.formAt.event}` : `el ${fmt.date(c.formAt.date, { weekday: "long" })}`}</span></div>}
        </div>
      </div>
      {c.review && (
        <details className="card">
          <summary><strong>Cierre de la semana anterior</strong></summary>
          <div className="md" style={{ marginTop: 8 }}><Markdown text={c.review} /></div>
        </details>
      )}
      {removals.length > 0 && (
        <div className="card stack" style={{ gap: 0 }}>
          <strong style={{ marginBottom: 6 }}>Quitar de lo ya planificado</strong>
          {removals.map((r, i) => (
            <div key={r.workoutId} className="row" style={{ alignItems: "flex-start", padding: "8px 0", borderTop: i ? "1px solid var(--border)" : undefined, opacity: offR.has(i) ? 0.45 : 1 }}>
              <div style={{ width: 70 }} className="muted small"><strong>{fmt.date(r.date, { weekday: "short", day: "numeric" })}</strong></div>
              <div className="stack" style={{ flex: 1, gap: 2 }}>
                <span className="row" style={{ gap: 6 }}><SportDot sport={r.sport} /><s>{r.title}</s></span>
                {r.reason && <span className="small muted">{r.reason}</span>}
              </div>
              {pending && (
                <input type="checkbox" checked={!offR.has(i)} onChange={() => { const s = new Set(offR); if (s.has(i)) s.delete(i); else s.add(i); setOffR(s); }} title="Quitarlo" />
              )}
            </div>
          ))}
        </div>
      )}
      <div className="card stack" style={{ gap: 0 }}>
        {c.workouts.length === 0 && <span className="muted">No propone entrenos nuevos para esa semana.</span>}
        {c.workouts.map((w, i) => (
          <div key={i} className="row" style={{ alignItems: "flex-start", padding: "10px 0", borderTop: i ? "1px solid var(--border)" : undefined, opacity: off.has(i) ? 0.45 : 1 }}>
            <div style={{ width: 70 }} className="muted small"><strong>{fmt.date(w.date, { weekday: "short", day: "numeric" })}</strong></div>
            <div className="stack" style={{ flex: 1, gap: 3 }}>
              <span className="row" style={{ gap: 6 }}><SportDot sport={w.sport} /><strong>{w.title}</strong></span>
              {w.replaces && <span className="small" style={{ color: "var(--ai-title)" }}>Sustituye a «{w.replaces.title}»</span>}
              <span className="muted small">
                {SPORT_LABELS[w.sport]} · {w.plannedDurationS ? formatDuration(w.plannedDurationS).replace(/:\d\d$/, "") : "—"}
                {w.plannedDistanceM ? ` · ${(w.plannedDistanceM / 1000).toFixed(1).replace(".", ",")} km` : ""} · {w.plannedTss ?? "—"} TSS
              </span>
              {w.structure && me.data && <WorkoutProfile structure={w.structure} sport={w.sport} thresholds={me.data} />}
              {w.structure && <StepsText structure={w.structure} sport={w.sport} />}
              {w.strength && <StrengthLines strength={w.strength} />}
              {w.description && <span className="small" style={{ whiteSpace: "pre-wrap" }}>{w.description}</span>}
            </div>
            {pending && (
              <input type="checkbox" checked={!off.has(i)} onChange={() => { const s = new Set(off); if (s.has(i)) s.delete(i); else s.add(i); setOff(s); }} title="Aplicar este entreno" />
            )}
          </div>
        ))}
      </div>
      {pending && (
        <div className="card stack" style={{ gap: 8 }}>
          <strong>¿Algo que cambiar?</strong>
          {revisions.length > 0 && (
            <details className="small">
              <summary className="muted">Lo hablado ({revisions.length})</summary>
              {revisions.map((r, i) => (
                <div key={i} className="stack" style={{ gap: 2, marginTop: 6 }}>
                  <span><strong>Tú:</strong> {r.message}</span>
                  {r.reply && <span className="muted">Coach: {r.reply}</span>}
                </div>
              ))}
            </details>
          )}
          <textarea rows={3} value={msg} onChange={(e) => setMsg(e.target.value)} placeholder="P. ej. ¿por qué no natación el lunes, que es suave y sin impacto? La bici del miércoles prefiero por la calle. ¿Un rodaje suave el martes?" />
          <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
            <button className="primary ai" disabled={msg.trim().length < 2 || revise.isPending} onClick={() => revise.mutate()}><Icon name="spark" /> Ajustar propuesta</button>
            <ClaudeButton text={claudeText} label="Afinar con Claude" />
          </div>
          <span className="muted small">«Ajustar» lo rehace Atleta IA con lo que le digas (1-2 min, unos 0,30 $). Con Claude lo discutes en el chat con tu suscripción; guarda los cambios en esta propuesta y la aplicas aquí.</span>
          <ErrorText error={revise.error} />
        </div>
      )}
      {pending && canSave && (
        <label className="row small" style={{ gap: 8, alignItems: "flex-start" }}>
          <input type="checkbox" checked={save} onChange={(e) => setSave(e.target.checked)} />
          <span>
            Guardar en el cerebro{c.cerebro!.kind === "github" ? " (con un PR)" : ""}:{" "}
            {files
              ? [
                  files.weekReview ? <span key="r">cierre en <code>{files.weekReview.path}</code></span> : null,
                  files.block ? <span key="b">bloque actual{files.archivePath ? <> (el anterior se archiva en <code>{files.archivePath}</code>)</> : null}</span> : null,
                  files.logEntry ? <span key="l">entrada en <code>log.md</code></span> : null,
                ]
                  .filter(Boolean)
                  .flatMap((x, i) => (i ? [", ", x] : [x]))
              : <code>{c.cerebro!.path}</code>}
          </span>
        </label>
      )}
      {pending && (
        <div className="row">
          <button className="primary" disabled={(!n && !nr) || apply.isPending} onClick={() => apply.mutate()}>
            Aplicar {applyLabel || "nada"}{replaces ? " (y quitar lo pendiente)" : ""}
          </button>
          <button className="ghost" disabled={discard.isPending} onClick={() => discard.mutate()}>Descartar</button>
        </div>
      )}
      {apply.data && (
        <p className="small" style={{ color: "var(--ok)", margin: 0 }}>
          Añadidos {apply.data.created}{apply.data.replaced ? `, cambiados ${apply.data.replaced}` : ""}{apply.data.removed ? ` y quitados ${apply.data.removed}` : ""}. <Link to={`/calendario?d=${plan.weekStart}`}>Ver en el calendario</Link>
        </p>
      )}
      {plan.status === "applied" && !apply.data && <p className="muted small" style={{ margin: 0 }}><Link to={`/calendario?d=${plan.weekStart}`}>Ver en el calendario</Link></p>}
      {(apply.data?.cerebro ?? c.cerebro)?.saved && !(apply.data?.cerebro ?? c.cerebro)?.prUrl && (
        <p className="small" style={{ margin: 0 }}>
          Guardado en tu cerebro: <Link to="/coach">{((apply.data?.cerebro ?? c.cerebro)!.written ?? [(apply.data?.cerebro ?? c.cerebro)!.path]).join(", ")}</Link>
        </p>
      )}
      {(apply.data?.cerebro ?? c.cerebro)?.prUrl && (
        <p className="small" style={{ margin: 0 }}>Guardado en el cerebro: <a href={(apply.data?.cerebro ?? c.cerebro)!.prUrl!} target="_blank" rel="noreferrer">ver el PR</a></p>
      )}
      {(apply.data?.cerebro ?? c.cerebro)?.error && <p className="error small" style={{ margin: 0 }}>No se pudo guardar en el cerebro: {(apply.data?.cerebro ?? c.cerebro)!.error}</p>}
      <ErrorText error={apply.error ?? discard.error ?? again.error} />
    </>
  );
}

/** Ejercicios de una sesión de fuerza o movilidad: «A · Sentadilla búlgara · 2 × 8 · 20 kg». */
function StrengthLines({ strength }: { strength: StrengthWorkout }) {
  const rows = strength.blocks.flatMap((b) => b.exercises.map((e) => ({ e, block: b })));
  const sets = (s: StrengthWorkout["blocks"][number]["exercises"][number]["sets"]) => {
    const first = s[0]!;
    const what = first.reps ? `${first.reps}` : first.durationS ? `${first.durationS}"` : "";
    const load = first.load?.type === "kg" ? ` · ${first.load.value} kg` : first.load?.type === "rir" ? ` · RIR ${first.load.value}` : "";
    return `${s.length} × ${what}${load}`;
  };
  return (
    <ol className="small muted" style={{ margin: "2px 0 0", paddingLeft: 18, listStyleType: "upper-alpha" }}>
      {rows.map(({ e }, i) => (
        <li key={i}>
          {e.name ?? e.exerciseId} · {sets(e.sets)}
          {e.notes ? <span> — {e.notes}</span> : null}
        </li>
      ))}
    </ol>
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
