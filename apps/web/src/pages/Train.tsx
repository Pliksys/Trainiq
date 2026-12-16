import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Exercise } from "@trainiq/client";
import { ExerciseSheet } from "../components/ExerciseSheet";
import { ExerciseThumb } from "../components/ExerciseThumb";
import { useExerciseCatalog } from "../components/useExerciseCatalog";
import { describeSet, formatDuration, strengthSequence, volumeFactor, type StrengthResult } from "@trainiq/core";
import { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router";
import { api } from "../api";
import { VideoButton } from "../components/Video";
import { ErrorText, Loading } from "../components/ui";

type SetLog = StrengthResult["sets"][number];

interface Progress {
  startedAt: string;
  /** Milisegundos en pausa acumulados y, si está en pausa, desde cuándo. */
  pausedMs: number;
  pausedAt: number | null;
  current: number;
  logs: Record<number, SetLog>;
  /** Fin del descanso en curso (epoch ms). */
  restUntil: number | null;
  finished: boolean;
}

const FEEL = ["😫 Muy débil", "🙁 Débil", "😐 Normal", "🙂 Fuerte", "😄 Muy fuerte"];
const key = (id: string) => `trainiq:entreno:${id}`;

function useNow(active: boolean) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [active]);
  return now;
}

/**
 * Modo «Iniciar entrenamiento» (fuerza y movilidad): serie a serie, con temporizador,
 * descanso y lo hecho (repeticiones y carga). Al terminar se guarda y queda «hecho».
 */
export function TrainPage() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const w = useQuery({ queryKey: ["workout", id], queryFn: () => api.workouts.get(id) });
  const steps = useMemo(() => (w.data?.strength ? strengthSequence(w.data.strength) : []), [w.data]);
  const catalog = useExerciseCatalog(w.data?.strength);
  const ids = useMemo(() => [...new Set(steps.map((s) => s.exerciseId))], [steps]);
  const videos = useQuery({ queryKey: ["exercise-videos", ids], queryFn: () => api.exercises.videos(ids), enabled: ids.length > 0 });

  const [p, setP] = useState<Progress | null>(() => {
    const saved = localStorage.getItem(key(id));
    return saved ? (JSON.parse(saved) as Progress) : null;
  });
  useEffect(() => {
    if (p) localStorage.setItem(key(id), JSON.stringify(p));
  }, [id, p]);
  const now = useNow(!!p && !p.finished);

  const [rpe, setRpe] = useState<number | null>(null);
  const [feel, setFeel] = useState<number | null>(null);
  const [notes, setNotes] = useState("");
  const save = useMutation({
    mutationFn: () => {
      const elapsed = Math.round((Date.parse(new Date().toISOString()) - Date.parse(p!.startedAt) - p!.pausedMs) / 1000);
      const result: StrengthResult = {
        startedAt: p!.startedAt,
        finishedAt: new Date().toISOString(),
        durationS: Math.max(1, elapsed),
        sets: steps.map((s, i) => p!.logs[i] ?? { blockIdx: s.blockIdx, exIdx: s.exIdx, setIdx: s.setIdx, done: false }),
      };
      return api.workouts.complete(id, { result, rpe, feel, athleteNotes: notes || null });
    },
    onSuccess: () => {
      localStorage.removeItem(key(id));
      for (const k of ["calendar", "dashboard", "workout", "activity", "activities"]) void qc.invalidateQueries({ queryKey: [k] });
      navigate(`/entrenos/${id}`);
    },
  });

  if (w.isLoading) return <Loading />;
  if (!w.data) return <ErrorText error={w.error} />;
  if (!steps.length) return <p className="muted">Este entreno no tiene ejercicios de fuerza o movilidad.</p>;

  const title = w.data.title;
  if (!p) {
    return (
      <div className="stack train" style={{ maxWidth: 720 }}>
        <h1 style={{ margin: 0 }}>{title}</h1>
        <p className="muted">
          {steps.length} series · {ids.length} ejercicios. Irás serie a serie: apunta lo que haces y descansa con la cuenta atrás. Al terminar se guarda y el entreno
          queda hecho.
        </p>
        <div className="row">
          <button
            className="primary big"
            onClick={() => setP({ startedAt: new Date().toISOString(), pausedMs: 0, pausedAt: null, current: 0, logs: {}, restUntil: null, finished: false })}
          >
            ▶ Empezar
          </button>
          <button onClick={() => navigate(`/entrenos/${id}`)}>Volver</button>
        </div>
      </div>
    );
  }

  const paused = p.pausedAt != null;
  const elapsed = Math.max(0, ((paused ? p.pausedAt! : now) - Date.parse(p.startedAt) - p.pausedMs) / 1000);
  const step = steps[p.current];
  const resting = p.restUntil != null && p.restUntil > now && !paused;
  const restLeft = resting ? Math.ceil((p.restUntil! - now) / 1000) : 0;
  const doneCount = Object.values(p.logs).filter((l) => l.done).length;
  const entryOf = (l: { blockIdx: number; exIdx: number }) => w.data?.strength?.blocks[l.blockIdx]?.exercises[l.exIdx];
  // Volumen como en el análisis: ×2 si es por mancuerna y ×2 si las repeticiones son por lado.
  const volume = Object.values(p.logs).reduce((t, l) => t + (l.done && l.reps && l.loadKg ? l.reps * l.loadKg * volumeFactor(entryOf(l) ?? {}) : 0), 0);

  const update = (fn: (p: Progress) => Progress) => setP((x) => (x ? fn(x) : x));
  const logOf = (i: number): SetLog => {
    const s = steps[i]!;
    return (
      p.logs[i] ?? {
        blockIdx: s.blockIdx,
        exIdx: s.exIdx,
        setIdx: s.setIdx,
        done: false,
        reps: s.set.reps ?? null,
        loadKg: s.set.load?.type === "kg" ? s.set.load.value : null,
        durationS: s.set.durationS ?? null,
      }
    );
  };
  const setLog = (i: number, patch: Partial<SetLog>) => update((x) => ({ ...x, logs: { ...x.logs, [i]: { ...logOf(i), ...patch } } }));
  const next = (i: number) => {
    const s = steps[i]!;
    const last = i >= steps.length - 1;
    update((x) => ({
      ...x,
      logs: { ...x.logs, [i]: { ...logOf(i), done: true } },
      current: last ? i : i + 1,
      restUntil: !last && s.restAfterS > 0 ? Date.now() + s.restAfterS * 1000 : null,
      finished: last,
    }));
  };
  const togglePause = () =>
    update((x) => (x.pausedAt != null ? { ...x, pausedMs: x.pausedMs + (Date.now() - x.pausedAt), pausedAt: null, restUntil: x.restUntil ? x.restUntil + (Date.now() - x.pausedAt) : null } : { ...x, pausedAt: Date.now() }));

  return (
    <div className="train-grid">
      <div className="stack" style={{ gap: 14 }}>
        <div className="row">
          <h1 style={{ margin: 0 }}>{title}</h1>
          <div className="spacer" />
          <span className="train-clock">{formatDuration(Math.round(elapsed))}</span>
          {!p.finished && <button onClick={togglePause}>{paused ? "▶ Seguir" : "⏸ Pausa"}</button>}
        </div>
        <div className="train-bar">
          <span style={{ width: `${(doneCount / steps.length) * 100}%` }} />
        </div>
        <span className="muted small">
          {doneCount} de {steps.length} series{volume > 0 ? ` · ${Math.round(volume)} kg levantados` : ""}
        </span>

        {p.finished ? (
          <div className="card stack">
            <h2 style={{ margin: 0 }}>¡Hecho! {formatDuration(Math.round(elapsed))}</h2>
            <span className="muted">
              {doneCount} de {steps.length} series{volume > 0 ? ` · ${Math.round(volume)} kg` : ""}. ¿Cómo ha ido?
            </span>
            <div className="pill-row">
              {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
                <button key={n} type="button" className={`pill${rpe === n ? " on" : ""}`} onClick={() => setRpe(rpe === n ? null : n)}>
                  {n}
                </button>
              ))}
            </div>
            <span className="muted small">RPE (esfuerzo percibido)</span>
            <div className="pill-row">
              {FEEL.map((f, i) => (
                <button key={f} type="button" className={`pill${feel === i + 1 ? " on" : ""}`} onClick={() => setFeel(feel === i + 1 ? null : i + 1)}>
                  {f}
                </button>
              ))}
            </div>
            <textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Notas (opcional)" />
            <ErrorText error={save.error} />
            <div className="row">
              <button className="primary big" onClick={() => save.mutate()} disabled={save.isPending}>
                {save.isPending ? "Guardando…" : "Guardar entreno"}
              </button>
              <button onClick={() => update((x) => ({ ...x, finished: false }))}>Volver a las series</button>
            </div>
          </div>
        ) : resting ? (
          <div className="card stack train-rest">
            <span className="muted">Descanso</span>
            <span className="train-countdown">{formatDuration(restLeft)}</span>
            <div className="row" style={{ justifyContent: "center" }}>
              <button onClick={() => update((x) => ({ ...x, restUntil: (x.restUntil ?? Date.now()) + 30_000 }))}>+30 s</button>
              <button className="primary" onClick={() => update((x) => ({ ...x, restUntil: null }))}>Saltar descanso</button>
            </div>
            {step && (
              <span className="muted">
                Siguiente: <strong>{step.name}</strong> · {step.label} · {describeSet(step.set)}
              </span>
            )}
          </div>
        ) : step ? (
          <StepCard
            name={step.name}
            label={step.label}
            target={describeSet(step.set)}
            exercise={catalog.get(step.exerciseId)}
            perDumbbell={!!entryOf(step)?.perDumbbell}
            perSide={!!entryOf(step)?.perSide}
            video={videos.data?.[step.exerciseId]}
            log={logOf(p.current)}
            onLog={(patch) => setLog(p.current, patch)}
            onDone={() => next(p.current)}
            onSkip={() => update((x) => ({ ...x, current: Math.min(steps.length - 1, x.current + 1), finished: x.current >= steps.length - 1 }))}
          />
        ) : null}
        {!p.finished && (
          <div className="row">
            <div className="spacer" />
            <button className="ghost small" onClick={() => update((x) => ({ ...x, finished: true }))}>Terminar ya</button>
            <button
              className="ghost small danger"
              onClick={() => {
                if (!confirm("¿Descartar el entreno en curso?")) return;
                localStorage.removeItem(key(id));
                navigate(`/entrenos/${id}`);
              }}
            >
              Descartar
            </button>
          </div>
        )}
      </div>

      <ol className="train-list">
        {steps.map((s, i) => {
          const l = p.logs[i];
          return (
            <li key={i} className={`${i === p.current && !p.finished ? "current" : ""}${l?.done ? " done" : ""}`}>
              <button className="ghost" onClick={() => update((x) => ({ ...x, current: i, restUntil: null, finished: false }))}>
                <span className="grow">
                  <strong>{s.name}</strong> <span className="muted small">· {s.label}</span>
                </span>
                <span className="small">{l?.done ? `✓ ${[l.reps != null && `${l.reps}×`, l.loadKg != null && `${l.loadKg} kg`].filter(Boolean).join(" ")}` : describeSet(s.set)}</span>
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function StepCard(props: {
  name: string;
  label: string;
  target: string;
  video?: string;
  log: SetLog;
  exercise?: Exercise;
  perDumbbell?: boolean;
  perSide?: boolean;
  onLog: (p: Partial<SetLog>) => void;
  onDone: () => void;
  onSkip: () => void;
}) {
  const num = (v: string) => (v === "" ? null : Number(v.replace(",", ".")));
  const [sheet, setSheet] = useState(false);
  return (
    <div className="card stack train-step">
      <div className="row">
        <span className="muted">{props.label}</span>
        <div className="spacer" />
        {props.video && <VideoButton url={props.video} title={props.name} />}
      </div>
      <div className="ex-row" style={{ alignItems: "center" }}>
        <ExerciseThumb exercise={props.exercise} name={props.name} size={96} onClick={props.exercise ? () => setSheet(true) : undefined} />
        <h2 style={{ margin: 0, fontSize: 28 }}>{props.name}</h2>
      </div>
      {sheet && props.exercise && <ExerciseSheet exercise={props.exercise} back="Entrenamiento" onClose={() => setSheet(false)} />}
      <span className="muted">Previsto: {props.target}</span>
      <div className="row" style={{ alignItems: "flex-end" }}>
        <label className="field">
          {props.perSide ? "Reps por lado" : "Repeticiones"}
          <input type="number" min={0} value={props.log.reps ?? ""} onChange={(e) => props.onLog({ reps: num(e.target.value) })} style={{ width: 110 }} />
        </label>
        <label className="field">
          {props.perDumbbell ? "kg por mancuerna (×2)" : "Carga (kg)"}
          <input type="number" min={0} step={0.5} value={props.log.loadKg ?? ""} onChange={(e) => props.onLog({ loadKg: num(e.target.value) })} style={{ width: 110 }} />
        </label>
        {props.log.durationS != null && (
          <label className="field">
            Tiempo (s)
            <input type="number" min={0} value={props.log.durationS ?? ""} onChange={(e) => props.onLog({ durationS: num(e.target.value) })} style={{ width: 110 }} />
          </label>
        )}
      </div>
      <div className="row">
        <button className="primary big" onClick={props.onDone}>✓ Serie hecha</button>
        <button onClick={props.onSkip}>Saltar</button>
      </div>
    </div>
  );
}
