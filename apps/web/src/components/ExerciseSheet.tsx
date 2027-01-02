import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { describeDoneSet, exerciseMuscleLevels, type ExerciseHistory, type MuscleGroup } from "@trainiq/core";
import type { Exercise } from "@trainiq/client";
import { useState } from "react";
import { useNavigate } from "react-router";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { api } from "../api";
import { CATEGORY_LABELS, EQUIPMENT_LABELS, MUSCLE_LABELS } from "../labels";
import { BodyMap, sexOf } from "./BodyMap";
import { ErrorText, Loading, Modal } from "./ui";
import { VideoEmbed } from "./Video";
import { Icon } from "./Icon";

const muscles = (ms: readonly string[]) => ms.map((m) => MUSCLE_LABELS[m] ?? m).join(", ");

/**
 * Ficha de un ejercicio: su vídeo (el del usuario o el del catálogo), el mapa muscular con los
 * músculos principales y secundarios, y los detalles. Se abre desde la biblioteca y desde los entrenos.
 */
export function ExerciseSheet({ exercise, exerciseId, back = "Ejercicios", onClose }: { exercise?: Exercise; exerciseId?: string; back?: string; onClose: () => void }) {
  const q = useQuery({ queryKey: ["exercise", exerciseId], queryFn: () => api.exercises.byIds([exerciseId!]), enabled: !exercise && !!exerciseId });
  const e = exercise ?? q.data?.[0];
  const [tab, setTab] = useState<Tab>("about");
  return (
    <Modal title={e?.name ?? "Ejercicio"} back={back} onClose={onClose} sheet>
      <div className="tabs" role="tablist" style={{ marginBottom: 16 }}>
        {TABS.map(([k, l]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? "active" : ""} onClick={() => setTab(k)}>{l}</button>
        ))}
      </div>
      {!e ? (
        q.isLoading ? <Loading /> : <p className="muted">No se encuentra el ejercicio.</p>
      ) : tab === "about" ? (
        <ExerciseSheetBody exercise={e} onDeleted={onClose} />
      ) : (
        <ExerciseHistoryTabs exercise={e} tab={tab} onClose={onClose} />
      )}
    </Modal>
  );
}

type Tab = "about" | "history" | "progress" | "records";
const TABS: [Tab, string][] = [
  ["about", "Acerca de"],
  ["history", "Historial"],
  ["progress", "Progreso"],
  ["records", "Récords"],
];

const fmtDate = (d: string, opts: Intl.DateTimeFormatOptions = { weekday: "short", day: "numeric", month: "short", year: "numeric" }) =>
  new Date(`${d}T12:00:00`).toLocaleDateString("es-ES", opts);
const kgs = (n: number) => `${String(Math.round(n * 10) / 10).replace(".", ",")} kg`;

function ExerciseHistoryTabs({ exercise: e, tab, onClose }: { exercise: Exercise; tab: Exclude<Tab, "about">; onClose: () => void }) {
  const q = useQuery({ queryKey: ["exercise-history", e.id], queryFn: () => api.exercises.history(e.id) });
  const navigate = useNavigate();
  const open = (workoutId: string) => {
    onClose();
    navigate(`/entrenos/${workoutId}`);
  };
  if (q.isLoading) return <Loading />;
  if (!q.data) return <ErrorText error={q.error} />;
  const h = q.data;
  if (!h.sessions.length) return <p className="muted">Aún no has hecho este ejercicio en un entreno de fuerza completado.</p>;
  if (tab === "history") return <HistoryList history={h} onOpen={open} />;
  if (tab === "progress") return <ProgressChart history={h} />;
  return <RecordCards history={h} onOpen={open} />;
}

function HistoryList({ history: h, onOpen }: { history: ExerciseHistory; onOpen: (id: string) => void }) {
  return (
    <div>
      {h.sessions.map((s) => (
        <div key={s.workoutId} className="hist-session">
          <div className="row" style={{ gap: 8 }}>
            <button type="button" className="link" style={{ fontWeight: 600 }} onClick={() => onOpen(s.workoutId)}>{fmtDate(s.date)}</button>
            <span className="muted small">{s.title}</span>
            <span className="spacer" />
            <span className="small">{s.sets.length} series{s.volumeKg ? ` · ${kgs(s.volumeKg)}` : ""}</span>
          </div>
          <div className="sa-sets">
            {s.sets.map((x, i) => (
              <div key={i} style={{ display: "contents" }}>
                <span className="n">{x.setType === "warmup" ? "C" : s.sets.slice(0, i + 1).filter((y) => y.setType !== "warmup").length}</span>
                <span className={x.setType === "warmup" ? "warm" : ""}>{describeDoneSet(x, s)}</span>
              </div>
            ))}
          </div>
          {s.source === "planned" && <span className="muted small">Sin series apuntadas: lo planificado.</span>}
        </div>
      ))}
    </div>
  );
}

type Metric = "e1rm" | "weight" | "volume" | "reps";
const METRICS: Record<Metric, string> = { e1rm: "1RM est.", weight: "Peso máx.", volume: "Volumen", reps: "Reps máx." };

function ProgressChart({ history: h }: { history: ExerciseHistory }) {
  const loaded = h.sessions.some((s) => s.bests.weightKg > 0);
  const [metric, setMetric] = useState<Metric>(loaded ? "e1rm" : "reps");
  const data = [...h.sessions].reverse().map((s) => ({
    date: fmtDate(s.date, { day: "numeric", month: "short" }),
    value: metric === "e1rm" ? s.bests.e1rmKg : metric === "weight" ? s.bests.weightKg : metric === "volume" ? s.volumeKg : s.bests.maxReps,
  }));
  const options = (loaded ? (["e1rm", "weight", "volume", "reps"] as Metric[]) : (["reps"] as Metric[]));
  return (
    <div className="stack">
      <div className="seg" style={{ alignSelf: "flex-start" }}>
        {options.map((m) => (
          <button key={m} type="button" className={metric === m ? "on" : ""} onClick={() => setMetric(m)}>{METRICS[m]}</button>
        ))}
      </div>
      {data.length < 2 ? (
        <p className="muted">Con una sola sesión aún no hay progreso que ver.</p>
      ) : (
        <ResponsiveContainer width="100%" height={260}>
          <LineChart data={data} margin={{ top: 10, right: 16, left: 0, bottom: 0 }}>
            <CartesianGrid stroke="var(--border)" vertical={false} />
            <XAxis dataKey="date" tick={{ fontSize: 12 }} />
            <YAxis tick={{ fontSize: 12 }} width={44} domain={["auto", "auto"]} />
            <Tooltip formatter={(v) => [metric === "reps" ? `${v} reps` : kgs(Number(v)), METRICS[metric]]} />
            <Line type="monotone" dataKey="value" stroke="var(--accent-strong, #04c8f8)" strokeWidth={2.5} dot={{ r: 4 }} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      )}
    </div>
  );
}

function RecordCards({ history: h, onOpen }: { history: ExerciseHistory; onOpen: (id: string) => void }) {
  const r = h.records;
  const card = (label: string, value: string | null, date?: string, workoutId?: string) =>
    value && (
      <button type="button" key={label} className="kpi" style={{ textAlign: "left", cursor: "pointer" }} onClick={() => workoutId && onOpen(workoutId)}>
        <span className="label"><Icon name="medal" /> {label}</span>
        <span className="value">{value}</span>
        {date && <span className="muted small">{fmtDate(date)}</span>}
      </button>
    );
  return (
    <div className="rec-cards">
      {card("Peso máximo", r.weight ? `${kgs(r.weight.valueKg)}${r.weight.reps ? ` × ${r.weight.reps}` : ""}` : null, r.weight?.date, r.weight?.workoutId)}
      {card("1RM estimado", r.e1rm ? kgs(r.e1rm.valueKg) : null, r.e1rm?.date, r.e1rm?.workoutId)}
      {card("Mejor serie", r.setVolume ? kgs(r.setVolume.valueKg) : null, r.setVolume?.date, r.setVolume?.workoutId)}
      {card("Volumen en una sesión", r.sessionVolume ? kgs(r.sessionVolume.valueKg) : null, r.sessionVolume?.date, r.sessionVolume?.workoutId)}
      {card("Más repeticiones", r.maxReps ? `${r.maxReps.reps} reps` : null, r.maxReps?.date, r.maxReps?.workoutId)}
    </div>
  );
}

function ExerciseSheetBody({ exercise: e, onDeleted }: { exercise: Exercise; onDeleted: () => void }) {
  const qc = useQueryClient();
  const me = useQuery({ queryKey: ["me"], queryFn: api.me.get });
  const remove = useMutation({
    mutationFn: () => api.exercises.remove(e.id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["exercises"] });
      onDeleted();
    },
  });
  const levels = exerciseMuscleLevels({ primaryMuscles: e.primaryMuscles as MuscleGroup[], secondaryMuscles: e.secondaryMuscles as MuscleGroup[] });
  const measure = e.defaultMeasure === "time" ? "tiempo" : e.defaultMeasure === "distance" ? "distancia" : "repeticiones";
  const dumbbells = e.equipment.includes("dumbbell") && !e.equipment.includes("barbell");
  return (
    <div className="ex-sheet">
      <div className="stack">
        <ExerciseImage exercise={e} />
        <ExerciseVideo exercise={e} compact={e.images.length > 0} />
        {e.id.startsWith("mk-") && (
          <span className="muted small">
            Datos de <a href="https://movekit.com" target="_blank" rel="noreferrer">MoveKit</a>, adaptados (
            <a href="https://creativecommons.org/licenses/by/4.0/deed.es" target="_blank" rel="noreferrer">CC BY 4.0</a>)
          </span>
        )}
        {e.instructions && <p className="pre" style={{ margin: 0 }}>{e.instructions}</p>}
      </div>
      <div className="stack">
        <BodyMap levels={levels} sex={sexOf(me.data)} height={250} />
        <table className="kv">
          <tbody>
            <tr><th>Categoría</th><td>{CATEGORY_LABELS[e.category] ?? e.category}</td></tr>
            <tr><th>Material</th><td>{e.equipment.map((m) => EQUIPMENT_LABELS[m] ?? m).join(" · ")}</td></tr>
            <tr><th>Músculos principales</th><td>{muscles(e.primaryMuscles)}</td></tr>
            {e.secondaryMuscles.length > 0 && <tr><th>Secundarios</th><td>{muscles(e.secondaryMuscles)}</td></tr>}
            <tr>
              <th>Tipo</th>
              <td>
                {e.unilateral ? "Unilateral (repeticiones por lado)" : "Bilateral"} · por {measure}
                {dumbbells && !e.unilateral ? " · kg de cada mancuerna (×2)" : ""}
              </td>
            </tr>
          </tbody>
        </table>
        <ErrorText error={remove.error} />
        <div className="row">
          {e.ownerId && <button className="danger" onClick={() => confirm("¿Borrar este ejercicio propio?") && remove.mutate()}>Borrar ejercicio propio</button>}
          <span className="spacer" />
          <span className="muted small">Id: {e.id}</span>
        </div>
      </div>
    </div>
  );
}

const EXERCISEDB = "static.exercisedb.dev";

/** Imagen o GIF del ejercicio; se puede elegir una animación de ExerciseDB o pegar una URL. */
function ExerciseImage({ exercise: e }: { exercise: Exercise }) {
  const qc = useQueryClient();
  const [mode, setMode] = useState<"none" | "url" | "search">("none");
  const [url, setUrl] = useState("");
  const [view, setView] = useState<"3d" | "image">("3d");
  const save = useMutation({
    mutationFn: (v: string | null) => api.exercises.setImage(e.id, v),
    onSuccess: () => {
      setMode("none");
      for (const k of ["exercises", "exercise", "exercise-catalog"]) void qc.invalidateQueries({ queryKey: [k] });
    },
  });
  const imgs = save.data ? save.data.images : e.images;
  const fromDb = imgs.some((i) => i.includes(EXERCISEDB));
  // Prueba de MoveKit: el vídeo 3D junto a la animación de siempre, para compararlos.
  const show3d = !!e.movekit && (view === "3d" || !imgs.length);
  return (
    <div className="stack" style={{ gap: 8 }}>
      {e.movekit && imgs.length > 0 && (
        <div className="seg" style={{ alignSelf: "flex-start" }}>
          <button type="button" className={show3d ? "on" : ""} onClick={() => setView("3d")}>Vídeo 3D</button>
          <button type="button" className={show3d ? "" : "on"} onClick={() => setView("image")}>Animación actual</button>
        </div>
      )}
      {show3d && <MovekitVideo key={e.id} preview={e.movekit!} name={e.name} />}
      {!show3d && imgs.length > 0 && (
        <div className={`ex-hero${imgs.length > 1 ? " anim" : ""}`}>
          <img src={imgs[0]} alt={e.name} />
          {imgs[1] && <img src={imgs[1]} alt="" className="b" />}
        </div>
      )}
      {!show3d && fromDb && (
        <span className="muted small">
          Animación de <a href="https://ascendapi.com" target="_blank" rel="noreferrer">ExerciseDB · AscendAPI</a>
        </span>
      )}
      {mode === "url" ? (
        <form className="row" onSubmit={(ev) => { ev.preventDefault(); save.mutate(url.trim() || null); }}>
          <input type="url" value={url} onChange={(ev) => setUrl(ev.target.value)} placeholder="https://…/ejercicio.gif o .jpg" style={{ flex: 1 }} autoFocus />
          <button className="primary" disabled={save.isPending}>Guardar</button>
          <button type="button" onClick={() => setMode("none")}>Cancelar</button>
        </form>
      ) : mode === "search" ? (
        <GifSearch onPick={(g) => save.mutate(g)} onCancel={() => setMode("none")} />
      ) : (
        <div className="row">
          <button onClick={() => setMode("search")}>{imgs.length ? "Cambiar animación" : "+ Animación"}</button>
          <button className="ghost" onClick={() => setMode("url")}>Pegar URL</button>
          {imgs.length > 0 && e.ownerId && (
            <button className="ghost danger" onClick={() => save.mutate(null)} disabled={save.isPending}>Quitar</button>
          )}
          {imgs.length > 0 && !e.ownerId && (
            <button className="ghost" onClick={() => save.mutate(null)} disabled={save.isPending} title="Vuelve a la del catálogo">Restablecer</button>
          )}
        </div>
      )}
      <ErrorText error={save.error} />
    </div>
  );
}

/** Vista previa 3D de MoveKit, con su marca de agua (prueba de admin). */
function MovekitVideo({ preview, name }: { preview: NonNullable<Exercise["movekit"]>; name: string }) {
  const [failed, setFailed] = useState(false);
  return (
    <>
      {failed ? (
        <p className="muted small" style={{ margin: 0 }}>MoveKit no ha devuelto el vídeo de este ejercicio.</p>
      ) : (
        <div className="ex-hero">
          <video src={preview.videoUrl} poster={preview.posterUrl} aria-label={name} autoPlay loop muted playsInline onError={() => setFailed(true)} />
        </div>
      )}
      <span className="muted small">
        Vista previa de <a href="https://movekit.com" target="_blank" rel="noreferrer">MoveKit</a>, solo para evaluarla
      </span>
    </>
  );
}

/** Buscador de animaciones de ExerciseDB (nombres en inglés). */
function GifSearch({ onPick, onCancel }: { onPick: (url: string) => void; onCancel: () => void }) {
  const [q, setQ] = useState("");
  const [term, setTerm] = useState("");
  const res = useQuery({ queryKey: ["gif-search", term], queryFn: () => api.exercises.gifSearch(term), enabled: term.length >= 2 });
  return (
    <div className="card-inset stack" style={{ gap: 8 }}>
      <form className="row" onSubmit={(ev) => { ev.preventDefault(); setTerm(q.trim()); }}>
        <input value={q} onChange={(ev) => setQ(ev.target.value)} placeholder="Face pull, remo en polea, sentadilla búlgara…" style={{ flex: 1 }} autoFocus />
        <button className="primary">Buscar</button>
        <button type="button" onClick={onCancel}>Cancelar</button>
      </form>
      {res.isLoading && <Loading />}
      <ErrorText error={res.error} />
      {res.data && res.data.length === 0 && <span className="muted small">Sin resultados. Prueba con otras palabras (mejor en inglés: «calf raise», «cable row»…).</span>}
      {res.data && res.data.length > 0 && (
        <div className="gif-grid">
          {res.data.map((g) => (
            <button key={g.gifUrl} type="button" className="gif-pick" onClick={() => onPick(g.gifUrl)} title={g.name}>
              <img src={g.gifUrl} alt="" loading="lazy" />
              <span>{g.name}</span>
            </button>
          ))}
        </div>
      )}
      <span className="muted small">Animaciones de <a href="https://ascendapi.com" target="_blank" rel="noreferrer">ExerciseDB · AscendAPI</a></span>
    </div>
  );
}

/** Vídeo del ejercicio: se ve aquí y en los entrenos; vale también en los del catálogo. */
export function ExerciseVideo({ exercise: e, compact }: { exercise: Exercise; compact?: boolean }) {
  const qc = useQueryClient();
  const [url, setUrl] = useState(e.videoUrl ?? "");
  const [editing, setEditing] = useState(false);
  const save = useMutation({
    mutationFn: (v: string | null) => api.exercises.setVideo(e.id, v),
    onSuccess: (x) => {
      setUrl(x.videoUrl ?? "");
      setEditing(false);
      void qc.invalidateQueries({ queryKey: ["exercises"] });
      void qc.invalidateQueries({ queryKey: ["exercise"] });
      void qc.invalidateQueries({ queryKey: ["exercise-videos"] });
    },
  });
  const current = save.data ? save.data.videoUrl : e.videoUrl;
  return (
    <div className="stack" style={{ gap: 8 }}>
      {current && !editing ? (
        <VideoEmbed url={current} />
      ) : (
        !editing && !compact && (
          <div className="ex-video-empty">
            <strong>▶ Tu vídeo o GIF</strong>
            <span className="small">YouTube, TikTok, Instagram o un enlace. Se verá aquí y en los entrenos.</span>
          </div>
        )
      )}
      {editing ? (
        <form className="row" onSubmit={(ev) => { ev.preventDefault(); save.mutate(url.trim() || null); }}>
          <input type="url" value={url} onChange={(ev) => setUrl(ev.target.value)} placeholder="https://youtu.be/…, TikTok o Instagram" style={{ flex: 1 }} autoFocus />
          <button className="primary" disabled={save.isPending}>Guardar</button>
          <button type="button" onClick={() => setEditing(false)}>Cancelar</button>
        </form>
      ) : (
        <div className="row">
          <button onClick={() => setEditing(true)}>{current ? "Cambiar vídeo" : "+ Añadir vídeo"}</button>
          {current && <button className="ghost danger" onClick={() => save.mutate(null)} disabled={save.isPending}>Quitar vídeo</button>}
        </div>
      )}
      <ErrorText error={save.error} />
    </div>
  );
}
