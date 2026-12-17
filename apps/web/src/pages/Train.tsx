import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Exercise } from "@trainiq/client";
import {
  addLiveExercises,
  addLiveSet,
  describeSet,
  entryDefaults,
  formatDuration,
  isGrouped,
  isLivePr,
  liveCounts,
  liveFromPlan,
  liveOrder,
  liveSetAt,
  liveToResult,
  liveToWorkout,
  liveVolume,
  mergeLiveBlocks,
  moveLiveBlock,
  nextPending,
  removeLiveExercise,
  removeLiveSet,
  splitLiveBlock,
  updateLiveSet,
  type AddWhere,
  type DoneSet,
  type ExerciseHistory,
  type LiveBlock,
  type LiveExercise,
  type LivePos,
  type LiveSession,
  type LiveSet,
  type NewExercise,
} from "@trainiq/core";
import { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router";
import { api } from "../api";
import { ExerciseSheet } from "../components/ExerciseSheet";
import { ExerciseThumb } from "../components/ExerciseThumb";
import { useExerciseCatalog } from "../components/useExerciseCatalog";
import { ErrorText, Loading, Modal } from "../components/ui";
import { EQUIPMENT_LABELS, MUSCLE_LABELS } from "../labels";

interface Progress {
  startedAt: string;
  /** Milisegundos en pausa acumulados y, si está en pausa, desde cuándo. */
  pausedMs: number;
  pausedAt: number | null;
  /** La sesión (estructura y lo apuntado). */
  live: LiveSession;
  /** Descanso en curso: fin (epoch ms) y duración total (s). */
  rest: { until: number; total: number } | null;
  /** Series saltadas en la vista Tarjeta (claves). */
  skipped: string[];
  view: "list" | "card";
  finished: boolean;
}

const FEEL = ["😫 Muy débil", "🙁 Débil", "😐 Normal", "🙂 Fuerte", "😄 Muy fuerte"];
// v2: la sesión en curso como LiveSession (lo guardado con el formato anterior se descarta).
const key = (id: string) => `trainiq:entreno2:${id}`;

function useNow(active: boolean) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [active]);
  return now;
}

interface PrevInfo {
  sets: DoneSet[];
  records: { weightKg: number | null; e1rmKg: number | null };
}

function prevInfo(h: ExerciseHistory | undefined, workoutId: string): PrevInfo | undefined {
  if (!h) return undefined;
  const last = h.sessions.find((s) => s.workoutId !== workoutId && s.source === "result") ?? h.sessions.find((s) => s.workoutId !== workoutId);
  return { sets: last?.sets ?? [], records: { weightKg: h.records.weight?.valueKg ?? null, e1rmKg: h.records.e1rm?.valueKg ?? null } };
}

const num = (n: number) => String(Math.round(n * 100) / 100).replace(".", ",");
const kg = (n: number) => `${String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ".")} kg`;

/** «20 × 10», «45 s», «12»: una serie, en corto (kg tal como se apuntan). */
function shortSet(s: { reps?: number | null; loadKg?: number | null; durationS?: number | null } | undefined): string {
  if (!s) return "—";
  const work = s.reps != null ? String(s.reps) : s.durationS != null ? `${Math.round(s.durationS)} s` : null;
  if (s.loadKg) return work ? `${num(s.loadKg)} × ${work}` : `${num(s.loadKg)} kg`;
  return work ?? "—";
}

const isTimed = (ex: LiveExercise) => ex.sets.every((s) => s.set.durationS != null && s.set.reps == null);
function setLabels(ex: LiveExercise): string[] {
  let n = 0;
  return ex.sets.map((s) => (s.set.setType === "warmup" ? "C" : String(++n)));
}
const fallbackOf = (s: LiveSet, prev: DoneSet | undefined) => ({
  reps: s.reps ?? prev?.reps ?? null,
  loadKg: s.loadKg ?? prev?.loadKg ?? null,
  durationS: s.durationS ?? prev?.durationS ?? null,
});

/** Letra y color (variable CSS --ss-N) de cada superserie, por orden en la sesión. */
function supersetStyles(blocks: readonly LiveBlock[]) {
  const out = new Map<string, { color: string; letter: string }>();
  let n = 0;
  for (const b of blocks) {
    if (!isGrouped(b)) continue;
    out.set(b.key, { color: `var(--ss-${n % 6})`, letter: String.fromCharCode(65 + (n % 26)) });
    n++;
  }
  return out;
}

/**
 * Modo «Iniciar entrenamiento» (fuerza y movilidad), como en la app: vista «Lista» con una
 * tabla de series por ejercicio (lo de la última vez, kg, reps y ✓) y vista «Tarjeta» (una
 * serie cada vez). Al marcar una serie empieza el descanso. Se pueden añadir o quitar series
 * y ejercicios, hacer superseries y ordenar. La sesión en curso se guarda en el navegador.
 */
export function TrainPage() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const w = useQuery({ queryKey: ["workout", id], queryFn: () => api.workouts.get(id) });

  const [p, setP] = useState<Progress | null>(() => {
    const saved = localStorage.getItem(key(id));
    try {
      const x = saved ? (JSON.parse(saved) as Progress) : null;
      return x?.live?.blocks ? x : null;
    } catch {
      return null;
    }
  });
  useEffect(() => {
    if (p) localStorage.setItem(key(id), JSON.stringify(p));
  }, [id, p]);
  const now = useNow(!!p && !p.finished);

  // Antes de empezar se enseña lo planificado.
  const plan = useMemo(() => (w.data?.strength ? liveFromPlan(w.data.strength) : null), [w.data]);
  const live = p?.live ?? plan;
  const performed = useMemo(() => (live ? liveToWorkout(live) : null), [live]);
  const catalog = useExerciseCatalog(performed);
  const ids = useMemo(() => [...new Set((live?.blocks ?? []).flatMap((b) => b.exercises.map((e) => e.exerciseId)))], [live]);
  const histories = useQueries({ queries: ids.map((x) => ({ queryKey: ["exercise-history", x], queryFn: () => api.exercises.history(x), staleTime: 5 * 60_000 })) });
  const prevById = useMemo(() => {
    const m = new Map<string, PrevInfo>();
    ids.forEach((x, i) => {
      const info = prevInfo(histories[i]?.data, id);
      if (info) m.set(x, info);
    });
    return m;
  }, [ids, histories, id]);
  const ss = useMemo(() => supersetStyles(live?.blocks ?? []), [live]);

  const [rpe, setRpe] = useState<number | null>(null);
  const [feel, setFeel] = useState<number | null>(null);
  const [notes, setNotes] = useState("");
  const [sheet, setSheet] = useState<null | "add" | "reorder">(null);
  const [exSheet, setExSheet] = useState<Exercise | null>(null);
  const [menuKey, setMenuKey] = useState<string | null>(null);
  const [undo, setUndo] = useState<{ prev: LiveSession; text: string } | null>(null);
  useEffect(() => {
    if (!undo) return;
    const t = setTimeout(() => setUndo(null), 6000);
    return () => clearTimeout(t);
  }, [undo]);

  const save = useMutation({
    mutationFn: () => {
      const elapsed = Math.round((Date.now() - Date.parse(p!.startedAt) - p!.pausedMs) / 1000);
      const result = liveToResult(p!.live, { startedAt: p!.startedAt, finishedAt: new Date().toISOString(), durationS: Math.max(1, elapsed) });
      return api.workouts.complete(id, { result, rpe, feel, athleteNotes: notes || null });
    },
    onSuccess: () => {
      localStorage.removeItem(key(id));
      for (const k of ["calendar", "dashboard", "workout", "activity", "activities", "exercise-history"]) void qc.invalidateQueries({ queryKey: [k] });
      navigate(`/entrenos/${id}`);
    },
  });

  if (w.isLoading) return <Loading />;
  if (!w.data) return <ErrorText error={w.error} />;
  if (!live || !w.data.strength?.blocks.length) return <p className="muted">Este entreno no tiene ejercicios de fuerza o movilidad.</p>;

  const title = w.data.title;
  const counts = liveCounts(live);
  if (!p) {
    return (
      <div className="stack train" style={{ maxWidth: 720 }}>
        <h1 style={{ margin: 0 }}>{title}</h1>
        <p className="muted">
          {counts.total} series · {ids.length} ejercicios. Marca cada serie con ✓ y descansa con la cuenta atrás. Puedes añadir o quitar series y ejercicios sobre la
          marcha. Al terminar se guarda y el entreno queda hecho.
        </p>
        <div className="row">
          <button
            className="primary big"
            onClick={() => setP({ startedAt: new Date().toISOString(), pausedMs: 0, pausedAt: null, live: plan!, rest: null, skipped: [], view: "list", finished: false })}
          >
            ▶ Empezar
          </button>
          <button onClick={() => navigate(`/entrenos/${id}`)}>Volver</button>
        </div>
      </div>
    );
  }

  const update = (fn: (p: Progress) => Progress) => setP((x) => (x ? fn(x) : x));
  const setLive = (fn: (s: LiveSession) => LiveSession) => update((x) => ({ ...x, live: fn(x.live) }));
  const edit = (fn: (s: LiveSession) => LiveSession, undoText?: string) => {
    if (undoText) setUndo({ prev: p.live, text: undoText });
    setLive(fn);
  };
  const paused = p.pausedAt != null;
  const elapsed = Math.max(0, ((paused ? p.pausedAt! : now) - Date.parse(p.startedAt) - p.pausedMs) / 1000);
  const resting = p.rest != null && p.rest.until > now && !paused;
  const volume = liveVolume(live);
  const order = liveOrder(live);
  const pending = nextPending(live);
  const focus = order.find((x) => !liveSetAt(live, x)!.done && !p.skipped.includes(liveSetAt(live, x)!.key)) ?? pending;
  const exAt = (x: { b: number; e: number }) => live.blocks[x.b]!.exercises[x.e]!;
  const prevOf = (x: LivePos) => prevById.get(exAt(x).exerciseId)?.sets[x.s];

  const markDone = (x: LivePos) => {
    const set = liveSetAt(live, x);
    if (!set) return;
    if (set.done) return setLive((s) => updateLiveSet(s, x, { done: false }));
    const next = updateLiveSet(live, x, { ...fallbackOf(set, prevOf(x)), done: true });
    const step = liveOrder(next).find((o) => o.b === x.b && o.e === x.e && o.s === x.s);
    const finished = !nextPending(next);
    update((q) => ({
      ...q,
      live: next,
      finished,
      rest: !finished && step && step.restAfterS > 0 ? { until: Date.now() + step.restAfterS * 1000, total: step.restAfterS } : null,
    }));
  };
  const togglePause = () =>
    update((x) =>
      x.pausedAt != null
        ? { ...x, pausedMs: x.pausedMs + (Date.now() - x.pausedAt), pausedAt: null, rest: x.rest ? { ...x.rest, until: x.rest.until + (Date.now() - x.pausedAt) } : null }
        : { ...x, pausedAt: Date.now() },
    );
  const openEx = (exerciseId: string) => {
    const e = catalog.get(exerciseId);
    if (e) setExSheet(e);
  };

  const nextText = pending ? `${exAt(pending).name} · ${shortSet(fallbackOf(exAt(pending).sets[pending.s]!, prevOf(pending)))}` : null;
  const records = live.blocks.flatMap((b) =>
    b.exercises.flatMap((e) => {
      const pr = e.sets.filter((s) => s.done && isLivePr(s, prevById.get(e.exerciseId)?.records)).sort((a, z) => (z.loadKg ?? 0) - (a.loadKg ?? 0))[0];
      return pr ? [{ key: e.key, name: e.name, text: `${e.perDumbbell ? "2 × " : ""}${num(pr.loadKg ?? 0)} kg × ${pr.reps ?? "—"}` }] : [];
    }),
  );

  const card = (ex: LiveExercise, b: number, e: number) => (
    <ExerciseCard
      key={ex.key}
      ex={ex}
      b={b}
      e={e}
      exercise={catalog.get(ex.exerciseId)}
      prev={prevById.get(ex.exerciseId)}
      current={pending}
      menuOpen={menuKey === ex.key}
      onMenu={() => setMenuKey(menuKey === ex.key ? null : ex.key)}
      onSet={(x, patch) => setLive((s) => updateLiveSet(s, x, patch))}
      onToggleDone={markDone}
      onRemoveSet={(x) => edit((s) => removeLiveSet(s, x), `Serie eliminada de ${ex.name}`)}
      onAddSet={() => edit((s) => addLiveSet(s, b, e))}
      onOpen={() => openEx(ex.exerciseId)}
      actions={[
        { label: "Añadir serie", onClick: () => edit((s) => addLiveSet(s, b, e)) },
        isGrouped(live.blocks[b]!)
          ? { label: "Separar superserie", onClick: () => edit((s) => splitLiveBlock(s, b)) }
          : { label: "Hacer superserie con…", onClick: () => setSheet("reorder") },
        { label: "Ordenar ejercicios", onClick: () => setSheet("reorder") },
        { label: "Quitar ejercicio", danger: true, onClick: () => edit((s) => removeLiveExercise(s, b, e), `${ex.name} quitado`) },
      ]}
      closeMenu={() => setMenuKey(null)}
    />
  );

  return (
    <div className="train2">
      <div className="train2-top card">
        <div className="row">
          <span className="train-clock">{formatDuration(Math.round(elapsed))}</span>
          <div className="spacer" />
          {!p.finished && (
            <>
              <div className="seg">
                <button className={p.view === "list" ? "on" : ""} onClick={() => update((x) => ({ ...x, view: "list" }))}>Lista</button>
                <button className={p.view === "card" ? "on" : ""} onClick={() => update((x) => ({ ...x, view: "card" }))}>Tarjeta</button>
              </div>
              <button onClick={togglePause} title={paused ? "Seguir" : "Pausa"}>{paused ? "▶" : "⏸"}<span className="train2-wide">{paused ? " Seguir" : " Pausa"}</span></button>
              <button className="primary" onClick={() => update((x) => ({ ...x, finished: true, rest: null }))}>Terminar</button>
            </>
          )}
        </div>
        <div className="train-bar">
          <span style={{ width: `${counts.total ? (counts.done / counts.total) * 100 : 0}%` }} />
        </div>
        <div className="row small muted" style={{ justifyContent: "space-between" }}>
          <span className="grow-text" style={{ whiteSpace: "nowrap" }}>{title} · <strong>{counts.done}</strong> de {counts.total} series</span>
          {volume > 0 && <span>Volumen <strong>{kg(volume)}</strong></span>}
        </div>
      </div>

      {p.finished ? (
        <div className="stack" style={{ gap: 14 }}>
          <div className="train2-hero">
            <span style={{ fontSize: 40 }}>💪</span>
            <h2 style={{ margin: 0 }}>¡Sesión hecha!</h2>
          </div>
          <div className="kpis">
            <div className="kpi"><span className="label">Duración</span><span className="value">{formatDuration(Math.round(elapsed))}</span></div>
            <div className="kpi"><span className="label">Volumen</span><span className="value">{volume ? kg(volume) : "—"}</span></div>
            <div className="kpi"><span className="label">Series</span><span className="value">{counts.done}/{counts.total}</span></div>
          </div>
          {records.length > 0 && (
            <div className="card stack" style={{ gap: 6 }}>
              <strong>🏆 Récords de hoy</strong>
              {records.map((r) => (
                <div key={r.key} className="row" style={{ justifyContent: "space-between" }}>
                  <span>{r.name}</span>
                  <span className="muted">{r.text}</span>
                </div>
              ))}
            </div>
          )}
          <div className="card stack">
            <span className="muted small">RPE (esfuerzo percibido)</span>
            <div className="pill-row">
              {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
                <button key={n} type="button" className={`pill${rpe === n ? " on" : ""}`} onClick={() => setRpe(rpe === n ? null : n)}>{n}</button>
              ))}
            </div>
            <span className="muted small">Sensaciones</span>
            <div className="pill-row">
              {FEEL.map((f, i) => (
                <button key={f} type="button" className={`pill${feel === i + 1 ? " on" : ""}`} onClick={() => setFeel(feel === i + 1 ? null : i + 1)}>{f}</button>
              ))}
            </div>
            <textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Notas (opcional)" />
          </div>
          <ErrorText error={save.error} />
          <div className="row">
            <button className="primary big" onClick={() => save.mutate()} disabled={save.isPending}>{save.isPending ? "Guardando…" : "Guardar entreno"}</button>
            <button onClick={() => update((x) => ({ ...x, finished: false }))}>Volver a las series</button>
          </div>
        </div>
      ) : p.view === "card" && focus ? (
        <FocusCard
          ex={exAt(focus)}
          pos={focus}
          exercise={catalog.get(exAt(focus).exerciseId)}
          prev={prevById.get(exAt(focus).exerciseId)}
          next={(() => {
            const i = order.findIndex((o) => o.b === focus.b && o.e === focus.e && o.s === focus.s);
            const n = order.slice(i + 1).find((o) => !liveSetAt(live, o)!.done && (o.b !== focus.b || o.e !== focus.e));
            return n ? { ex: exAt(n), s: n.s, exercise: catalog.get(exAt(n).exerciseId) } : undefined;
          })()}
          onSet={(patch) => setLive((s) => updateLiveSet(s, focus, patch))}
          onDone={() => markDone(focus)}
          onSkip={() => update((x) => ({ ...x, skipped: [...x.skipped, liveSetAt(live, focus)!.key] }))}
          onOpen={() => openEx(exAt(focus).exerciseId)}
          onAdd={() => setSheet("add")}
        />
      ) : (
        <div className="stack" style={{ gap: 12 }}>
          {live.blocks.map((block, b) => {
            const cards = block.exercises.map((ex, e) => card(ex, b, e));
            if (!isGrouped(block)) return cards;
            const st = ss.get(block.key)!;
            const rounds = Math.max(...block.exercises.map((x) => x.sets.length));
            return (
              <div key={block.key} className="train2-ss" style={{ borderLeftColor: st.color }}>
                <span className="train2-ss-head" style={{ color: st.color }}>
                  {block.type === "circuit" ? "CIRCUITO" : "SUPERSERIE"} {st.letter} · {rounds} {rounds === 1 ? "VUELTA" : "VUELTAS"}
                </span>
                {cards}
              </div>
            );
          })}
          <button className="train2-add" onClick={() => setSheet("add")}>+ Añadir ejercicio</button>
          {live.blocks.length > 1 && (
            <button className="ghost" style={{ alignSelf: "center", color: "var(--accent)" }} onClick={() => setSheet("reorder")}>Ordenar ejercicios</button>
          )}
          <div className="row">
            <div className="spacer" />
            <button
              className="ghost small danger"
              onClick={() => {
                if (!confirm("¿Descartar el entreno en curso?")) return;
                localStorage.removeItem(key(id));
                navigate(`/entrenos/${id}`);
              }}
            >
              Descartar entreno
            </button>
          </div>
        </div>
      )}

      {resting && !p.finished && (
        <RestBar
          left={Math.ceil((p.rest!.until - now) / 1000)}
          total={p.rest!.total}
          next={nextText}
          onAdd={(s) => update((x) => (x.rest ? { ...x, rest: { until: Math.max(Date.now() + 1000, x.rest.until + s * 1000), total: Math.max(1, x.rest.total + s) } } : x))}
          onSkip={() => update((x) => ({ ...x, rest: null }))}
        />
      )}
      {undo && (
        <div className={`train2-toast${resting && !p.finished ? " up" : ""}`}>
          <span>{undo.text}</span>
          <button className="ghost" onClick={() => { setP((x) => (x ? { ...x, live: undo.prev } : x)); setUndo(null); }}>Deshacer</button>
        </div>
      )}

      {sheet === "add" && (
        <AddExerciseModal
          session={live}
          currentBlock={(p.view === "card" ? focus : pending)?.b ?? null}
          onClose={() => setSheet(null)}
          onAdd={(list, where) => {
            edit((s) => addLiveExercises(s, list, where));
            setSheet(null);
          }}
        />
      )}
      {sheet === "reorder" && (
        <ReorderModal
          session={live}
          catalog={catalog}
          onClose={() => setSheet(null)}
          onApply={(s) => {
            setLive(() => s);
            setSheet(null);
          }}
        />
      )}
      {exSheet && <ExerciseSheet exercise={exSheet} back="Entrenamiento" onClose={() => setExSheet(null)} />}
    </div>
  );
}

type Patch = Partial<Pick<LiveSet, "reps" | "loadKg" | "durationS">>;

function ExerciseCard(props: {
  ex: LiveExercise;
  b: number;
  e: number;
  exercise?: Exercise;
  prev?: PrevInfo;
  current: LivePos | null;
  menuOpen: boolean;
  onMenu: () => void;
  closeMenu: () => void;
  actions: { label: string; danger?: boolean; onClick: () => void }[];
  onSet: (p: LivePos, patch: Patch) => void;
  onToggleDone: (p: LivePos) => void;
  onRemoveSet: (p: LivePos) => void;
  onAddSet: () => void;
  onOpen: () => void;
}) {
  const { ex, b, e, prev } = props;
  const timed = isTimed(ex);
  const labels = setLabels(ex);
  const isCurrent = props.current?.b === b && props.current.e === e;
  return (
    <div className={`card train2-card${isCurrent ? " current" : ""}`}>
      <div className="row" style={{ flexWrap: "nowrap" }}>
        <ExerciseThumb exercise={props.exercise} name={ex.name} size={46} onClick={props.exercise ? props.onOpen : undefined} />
        <div className="grow-text">
          <strong className="train2-name" onClick={props.onOpen}>{ex.name}</strong>
          {ex.added && <span className="train2-badge warn">AÑADIDO</span>}
          <div className="small muted">
            {ex.perDumbbell && <span className="tag db">×2 mancuernas</span>} {ex.perSide && <span className="tag db">por lado</span>}
          </div>
        </div>
        <div style={{ position: "relative" }}>
          <button className="ghost" onClick={props.onMenu} aria-label="Opciones del ejercicio">⋯</button>
          {props.menuOpen && (
            <div className="train2-menu" onMouseLeave={props.closeMenu}>
              {props.actions.map((a) => (
                <button key={a.label} className={`ghost${a.danger ? " danger" : ""}`} onClick={() => { props.closeMenu(); a.onClick(); }}>{a.label}</button>
              ))}
            </div>
          )}
        </div>
      </div>
      {ex.notes && <div className="muted small">{ex.notes}</div>}
      <table className="train2-sets">
        <thead>
          <tr>
            <th>Serie</th>
            <th className="left">Anterior</th>
            <th>{ex.perDumbbell ? "kg ×2" : "kg"}</th>
            <th>{timed ? "seg" : ex.perSide ? "reps/lado" : "reps"}</th>
            <th>✓</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {ex.sets.map((s, si) => {
            const pos = { b, e, s: si };
            const now = isCurrent && props.current!.s === si;
            const pv = prev?.sets[si];
            const fb = fallbackOf(s, pv);
            const pr = s.done && isLivePr(s, prev?.records);
            return (
              <tr key={s.key} className={s.done ? "done" : now ? "now" : ""}>
                <td className={labels[si] === "C" ? "warm" : ""}>{labels[si]}</td>
                <td className="left muted">{shortSet(pv)} {pr && <span className="train2-badge warn">PR</span>}</td>
                <td><NumCell value={s.loadKg} placeholder={fb.loadKg} decimal onChange={(v) => props.onSet(pos, { loadKg: v })} /></td>
                <td>
                  {timed ? (
                    <NumCell value={s.durationS} placeholder={fb.durationS} onChange={(v) => props.onSet(pos, { durationS: v })} />
                  ) : (
                    <NumCell value={s.reps} placeholder={fb.reps} onChange={(v) => props.onSet(pos, { reps: v == null ? null : Math.round(v) })} />
                  )}
                </td>
                <td>
                  <button className={`train2-check${s.done ? " on" : ""}`} aria-pressed={s.done} onClick={() => props.onToggleDone(pos)}>✓</button>
                </td>
                <td>
                  <button className="ghost small train2-del" title="Eliminar serie" onClick={() => props.onRemoveSet(pos)}>✕</button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="row" style={{ justifyContent: "center" }}>
        <button className="train2-pill" onClick={props.onAddSet}>+ Añadir serie</button>
      </div>
    </div>
  );
}

const show = (v: number | null | undefined) => (v == null ? "" : String(Math.round(v * 100) / 100).replace(".", ","));

function NumCell(props: { value: number | null; placeholder: number | null; decimal?: boolean; onChange: (v: number | null) => void }) {
  const [text, setText] = useState(show(props.value));
  useEffect(() => setText(show(props.value)), [props.value]);
  const commit = () => {
    const t = text.trim();
    if (!t) return props.onChange(null);
    const v = Number(t.replace(",", "."));
    if (Number.isFinite(v) && v >= 0) props.onChange(v);
    else setText(show(props.value));
  };
  return (
    <input
      className="train2-num"
      inputMode={props.decimal ? "decimal" : "numeric"}
      value={text}
      placeholder={show(props.placeholder) || "—"}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
      onFocus={(e) => e.target.select()}
    />
  );
}

function FocusCard(props: {
  ex: LiveExercise;
  pos: LivePos;
  exercise?: Exercise;
  prev?: PrevInfo;
  next?: { ex: LiveExercise; s: number; exercise?: Exercise };
  onSet: (patch: Patch) => void;
  onDone: () => void;
  onSkip: () => void;
  onOpen: () => void;
  onAdd: () => void;
}) {
  const { ex, pos } = props;
  const set = ex.sets[pos.s]!;
  const prev = props.prev?.sets[pos.s];
  const fb = fallbackOf(set, prev);
  const timed = isTimed(ex);
  const labels = setLabels(ex);
  const kgStep = ex.perDumbbell ? 1 : 2.5;
  const step = (v: number | null, d: number) => Math.max(0, Math.round(((v ?? 0) + d) * 100) / 100);
  const stepper = (label: string, value: number | null, minus: () => void, plus: () => void, hint?: string, fmt?: (v: number) => string) => (
    <div className="train2-stepper">
      <span className="muted small">{label}</span>
      <div className="row" style={{ justifyContent: "space-between", flexWrap: "nowrap" }}>
        <button onClick={minus}>−</button>
        <strong>{value == null ? "—" : fmt ? fmt(value) : num(value)}</strong>
        <button onClick={plus}>+</button>
      </div>
      {hint && <span className="muted small">{hint}</span>}
    </div>
  );
  return (
    <div className="card stack train2-focus">
      <div className="row" style={{ flexWrap: "nowrap", alignItems: "center" }}>
        <ExerciseThumb exercise={props.exercise} name={ex.name} size={140} onClick={props.exercise ? props.onOpen : undefined} />
        <div className="stack" style={{ gap: 6 }}>
          <h2 style={{ margin: 0, fontSize: 26 }}>{ex.name}</h2>
          <div className="row" style={{ gap: 6 }}>
            {ex.sets.map((s, i) => <span key={s.key} className="train2-dot" style={{ background: s.done ? "var(--progress, #18e88f)" : i === pos.s ? "var(--accent)" : "var(--border)" }} />)}
            <span className="muted small">{labels[pos.s] === "C" ? "Calentamiento" : `Serie ${labels[pos.s]} de ${labels.filter((l) => l !== "C").length}`}</span>
          </div>
        </div>
      </div>
      <div className="row train2-prev">
        <div><span className="muted small">La última vez</span><br /><strong>{shortSet(prev)}</strong></div>
        <div><span className="muted small">Previsto</span><br /><strong>{describeSet(set.set)}</strong></div>
      </div>
      <div className="train2-steppers">
        {stepper(ex.perDumbbell ? "kg por mancuerna" : "kg", fb.loadKg, () => props.onSet({ loadKg: step(fb.loadKg, -kgStep) }), () => props.onSet({ loadKg: step(fb.loadKg, kgStep) }), `de ${num(kgStep)} en ${num(kgStep)}`)}
        {timed
          ? stepper(ex.perSide ? "tiempo por lado" : "tiempo", fb.durationS, () => props.onSet({ durationS: step(fb.durationS, -5) }), () => props.onSet({ durationS: step(fb.durationS, 5) }), undefined, (v) => formatDuration(v))
          : stepper(ex.perSide ? "reps por lado" : "reps", fb.reps, () => props.onSet({ reps: step(fb.reps, -1) }), () => props.onSet({ reps: step(fb.reps, 1) }))}
      </div>
      <button className="primary big" onClick={props.onDone}>✓ Serie hecha</button>
      <div className="row" style={{ justifyContent: "center" }}>
        <button className="ghost" style={{ color: "var(--accent)" }} onClick={props.onSkip}>Saltar serie</button>
        <button className="ghost" style={{ color: "var(--accent)" }} onClick={props.onAdd}>+ Añadir ejercicio</button>
      </div>
      {props.next && (
        <div className="row train2-prev" style={{ flexWrap: "nowrap" }}>
          <ExerciseThumb exercise={props.next.exercise} name={props.next.ex.name} size={36} />
          <span><span className="muted small">DESPUÉS · </span><strong>{props.next.ex.name}</strong> · {describeSet(props.next.ex.sets[props.next.s]!.set)}</span>
        </div>
      )}
    </div>
  );
}

function RestBar(props: { left: number; total: number; next: string | null; onAdd: (s: number) => void; onSkip: () => void }) {
  const r = 15.5;
  const len = 2 * Math.PI * r;
  const frac = props.total > 0 ? Math.max(0, Math.min(1, props.left / props.total)) : 0;
  return (
    <div className="train2-rest">
      <div className="row" style={{ flexWrap: "nowrap" }}>
        <svg width="54" height="54" viewBox="0 0 36 36">
          <circle cx="18" cy="18" r={r} fill="none" stroke="rgba(255,255,255,.12)" strokeWidth="3.5" />
          <circle cx="18" cy="18" r={r} fill="none" stroke="#18e88f" strokeWidth="3.5" strokeLinecap="round" strokeDasharray={len} strokeDashoffset={len * (1 - frac)} transform="rotate(-90 18 18)" />
        </svg>
        <div>
          <div className="lbl">Descanso</div>
          <div className="t">{formatDuration(Math.max(0, props.left))}</div>
        </div>
        <div className="spacer" />
        <button onClick={() => props.onAdd(-15)}>−15</button>
        <button onClick={() => props.onAdd(15)}>+15</button>
        <button className="go" onClick={props.onSkip}>Saltar</button>
      </div>
      {props.next && <div className="next">Siguiente: <strong>{props.next}</strong></div>}
    </div>
  );
}

const EQUIPMENT = ["bodyweight", "dumbbell", "barbell", "kettlebell", "machine", "cable", "band"] as const;

function AddExerciseModal(props: { session: LiveSession; currentBlock: number | null; onClose: () => void; onAdd: (list: NewExercise[], where: AddWhere) => void }) {
  const [q, setQ] = useState("");
  const [equipment, setEquipment] = useState<string | null>(null);
  const [picked, setPicked] = useState<Exercise[]>([]);
  const [whereKind, setWhereKind] = useState<AddWhere["kind"]>("end");
  const [ssBlock, setSsBlock] = useState<number | null>(null);
  const res = useQuery({ queryKey: ["exercises", q, equipment], queryFn: () => api.exercises.search({ q: q || undefined, equipment: equipment ?? undefined, limit: 60 }) });
  const isPicked = (x: string) => picked.some((e) => e.id === x);
  const toggle = (e: Exercise) => setPicked((x) => (isPicked(e.id) ? x.filter((y) => y.id !== e.id) : [...x, e]));
  const where: AddWhere | null =
    whereKind === "end" ? { kind: "end" } : whereKind === "after" ? (props.currentBlock != null ? { kind: "after", b: props.currentBlock } : { kind: "end" }) : ssBlock != null ? { kind: "superset", b: ssBlock } : null;
  const toNew = (e: Exercise): NewExercise => ({ exerciseId: e.id, name: e.name, ...entryDefaults(e), timed: e.defaultMeasure === "time" });
  return (
    <Modal title="Añadir ejercicio" onClose={props.onClose} narrow>
      <div className="stack">
        <input autoFocus placeholder="Buscar ejercicio" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="pill-row">
          <button className={`pill${equipment == null ? " on" : ""}`} onClick={() => setEquipment(null)}>Todos</button>
          {EQUIPMENT.map((x) => (
            <button key={x} className={`pill${equipment === x ? " on" : ""}`} onClick={() => setEquipment(equipment === x ? null : x)}>{EQUIPMENT_LABELS[x] ?? x}</button>
          ))}
        </div>
        <div style={{ maxHeight: 320, overflowY: "auto" }}>
          <table>
            <tbody>
              {res.data?.map((e) => (
                <tr key={e.id} className={`clickable${isPicked(e.id) ? " picked" : ""}`} onClick={() => toggle(e)}>
                  <td style={{ width: 52 }}><ExerciseThumb exercise={e} size={40} /></td>
                  <td>
                    <strong>{e.name}</strong>
                    <div className="muted small">{[e.primaryMuscles.slice(0, 2).map((m) => MUSCLE_LABELS[m] ?? m).join(", "), e.equipment.slice(0, 2).map((m) => EQUIPMENT_LABELS[m] ?? m).join(", ")].filter(Boolean).join(" · ")}</div>
                  </td>
                  <td style={{ width: 36 }}><span className={`train2-check${isPicked(e.id) ? " on" : ""}`}>{isPicked(e.id) ? "✓" : "+"}</span></td>
                </tr>
              ))}
              {res.data?.length === 0 && <tr><td className="muted">Sin resultados. Puedes crearlo en Ejercicios.</td></tr>}
            </tbody>
          </table>
        </div>
        <span className="muted small"><strong>DÓNDE</strong></span>
        <div className="seg" style={{ alignSelf: "flex-start" }}>
          <button className={whereKind === "end" ? "on" : ""} onClick={() => setWhereKind("end")}>Al final</button>
          <button className={whereKind === "after" ? "on" : ""} onClick={() => setWhereKind("after")}>Después del actual</button>
          <button className={whereKind === "superset" ? "on" : ""} onClick={() => setWhereKind("superset")}>En superserie con…</button>
        </div>
        {whereKind === "superset" && (
          <div className="train2-pick">
            {props.session.blocks.map((b, i) => {
              const grouped = isGrouped(b);
              return (
                <label key={b.key} className={grouped ? "off" : ""}>
                  <input type="radio" name="ss" disabled={grouped} checked={ssBlock === i} onChange={() => setSsBlock(i)} />
                  <span className="grow-text">{b.exercises.map((e) => e.name).join(" + ")}</span>
                  {grouped && <span className="muted small">ya en superserie</span>}
                </label>
              );
            })}
          </div>
        )}
        <button className="primary" disabled={!picked.length || !where} onClick={() => where && props.onAdd(picked.map(toNew), where)}>
          {picked.length > 1 ? `Añadir ${picked.length} ejercicios` : "Añadir ejercicio"}
        </button>
      </div>
    </Modal>
  );
}

function ReorderModal(props: { session: LiveSession; catalog: Map<string, Exercise>; onClose: () => void; onApply: (s: LiveSession) => void }) {
  const [draft, setDraft] = useState(props.session);
  const [selKey, setSelKey] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);
  const ss = supersetStyles(draft.blocks);
  const sel = selKey ? draft.blocks.findIndex((b) => b.key === selKey) : -1;
  const selBlock = sel >= 0 ? draft.blocks[sel] : undefined;
  const others = draft.blocks.map((b, i) => ({ b, i })).filter(({ b, i }) => i !== sel && !isGrouped(b));
  return (
    <Modal
      title="Ordenar ejercicios"
      onClose={props.onClose}
      narrow
      actions={<button className="primary" onClick={() => props.onApply(draft)}>Hecho</button>}
    >
      <div className="stack">
        <span className="muted small">Elige un ejercicio o una superserie y muévelo con ▲ ▼.</span>
        <div className="stack" style={{ gap: 8, maxHeight: 420, overflowY: "auto" }}>
          {draft.blocks.map((b, i) => {
            const st = ss.get(b.key);
            return (
              <button
                key={b.key}
                className={`train2-ro${i === sel ? " on" : ""}`}
                style={st ? { borderLeft: `4px solid ${st.color}` } : undefined}
                onClick={() => { setSelKey(i === sel ? null : b.key); setJoining(false); }}
              >
                {st && <span className="train2-ss-head" style={{ color: st.color }}>SUPERSERIE {st.letter}</span>}
                {b.exercises.map((e) => (
                  <span key={e.key} className="row" style={{ flexWrap: "nowrap" }}>
                    <ExerciseThumb exercise={props.catalog.get(e.exerciseId)} name={e.name} size={32} />
                    <span className="grow-text"><strong>{e.name}</strong> {e.added && <span className="train2-badge warn">AÑADIDO</span>}<br /><span className="muted small">{e.sets.length} series{e.sets.some((s) => s.done) ? ` · ${e.sets.filter((s) => s.done).length} hechas` : ""}</span></span>
                  </span>
                ))}
              </button>
            );
          })}
        </div>
        {selBlock ? (
          <div className="stack" style={{ gap: 8 }}>
            <div className="row">
              <button disabled={sel <= 0} onClick={() => setDraft((s) => moveLiveBlock(s, sel, sel - 1))}>▲ Subir</button>
              <button disabled={sel >= draft.blocks.length - 1} onClick={() => setDraft((s) => moveLiveBlock(s, sel, sel + 1))}>▼ Bajar</button>
              {isGrouped(selBlock) ? (
                <button onClick={() => setDraft((s) => splitLiveBlock(s, sel))}>Separar superserie</button>
              ) : (
                <button disabled={!others.length} onClick={() => setJoining((x) => !x)}>Superserie con…</button>
              )}
            </div>
            {joining && !isGrouped(selBlock) && (
              <div className="pill-row">
                {others.map(({ b, i }) => (
                  <button
                    key={b.key}
                    className="pill"
                    onClick={() => {
                      const into = selBlock.key;
                      setDraft((s) => mergeLiveBlocks(s, i, s.blocks.findIndex((x) => x.key === into)));
                      setJoining(false);
                    }}
                  >
                    {b.exercises[0]!.name}
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : null}
      </div>
    </Modal>
  );
}
