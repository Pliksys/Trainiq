import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { exerciseMuscleLevels, type MuscleGroup } from "@trainiq/core";
import type { Exercise } from "@trainiq/client";
import { useState } from "react";
import { api } from "../api";
import { CATEGORY_LABELS, EQUIPMENT_LABELS, MUSCLE_LABELS } from "../labels";
import { BodyMap, sexOf } from "./BodyMap";
import { ErrorText, Loading, Modal } from "./ui";
import { VideoEmbed } from "./Video";

const muscles = (ms: readonly string[]) => ms.map((m) => MUSCLE_LABELS[m] ?? m).join(", ");

/**
 * Ficha de un ejercicio: su vídeo (el del usuario o el del catálogo), el mapa muscular con los
 * músculos principales y secundarios, y los detalles. Se abre desde la biblioteca y desde los entrenos.
 */
export function ExerciseSheet({ exercise, exerciseId, back = "Ejercicios", onClose }: { exercise?: Exercise; exerciseId?: string; back?: string; onClose: () => void }) {
  const q = useQuery({ queryKey: ["exercise", exerciseId], queryFn: () => api.exercises.byIds([exerciseId!]), enabled: !exercise && !!exerciseId });
  const e = exercise ?? q.data?.[0];
  return (
    <Modal title={e?.name ?? "Ejercicio"} back={back} onClose={onClose}>
      {e ? <ExerciseSheetBody exercise={e} onDeleted={onClose} /> : q.isLoading ? <Loading /> : <p className="muted">No se encuentra el ejercicio.</p>}
    </Modal>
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
        <ExerciseVideo exercise={e} />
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

/** Vídeo del ejercicio: se ve aquí y en los entrenos; vale también en los del catálogo. */
export function ExerciseVideo({ exercise: e }: { exercise: Exercise }) {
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
    <div className="stack" style={{ gap: 6 }}>
      {current && !editing ? (
        <VideoEmbed url={current} />
      ) : (
        !editing && (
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
