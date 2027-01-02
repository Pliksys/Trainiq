import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  SPORTS,
  SPORT_LABELS,
  estimateStructure,
  isEndurance,
  summarizeStrength,
  type Sport,
  type StrengthWorkout,
  type WorkoutStructure,
} from "@trainiq/core";
import type { Workout } from "@trainiq/client";
import { useState } from "react";
import { Link } from "react-router";
import { api } from "../api";
import { DurationInput, NumberInput } from "./inputs";
import { StrengthBuilder } from "./StrengthBuilder";
import { StructureBuilder, defaultStructure } from "./StructureBuilder";
import { ErrorText, Field, Modal, SportDot, fmt, speedLabel } from "./ui";

interface Props {
  /** Entreno existente o datos iniciales de uno nuevo. */
  workout?: Workout;
  date: string;
  sport?: Sport;
  onClose: () => void;
  /** Tras borrar el entreno (por defecto, `onClose`). */
  onDeleted?: () => void;
}

/** Editor de entrenos (resistencia por pasos o fuerza por bloques) con feedback. */
export function WorkoutEditor({ workout, date: initialDate, sport: initialSport, onClose, onDeleted }: Props) {
  const qc = useQueryClient();
  const me = useQuery({ queryKey: ["me"], queryFn: api.me.get });
  const [sport, setSport] = useState<Sport>(workout?.sport ?? initialSport ?? "run");
  const [date, setDate] = useState(workout?.date ?? initialDate);
  const [title, setTitle] = useState(workout?.title ?? "");
  const [description, setDescription] = useState(workout?.description ?? "");
  const [videoUrl, setVideoUrl] = useState(workout?.videoUrl ?? "");
  const [structure, setStructure] = useState<WorkoutStructure>(workout?.structure ?? defaultStructure(sport));
  const [strength, setStrength] = useState<StrengthWorkout>(workout?.strength ?? { blocks: [] });
  const [manualDuration, setManualDuration] = useState<number | null>(workout?.structure || workout?.strength ? null : (workout?.plannedDurationS ?? null));
  // Sin pasos ni ejercicios, el TSS guardado sale en su campo si no es el que se calcula por el tiempo.
  const plain = !workout?.structure && !workout?.strength;
  const [manualTss, setManualTss] = useState<number | null>(() => {
    const tss = workout?.plannedTss;
    if (!plain || tss == null) return null;
    const auto = workout?.plannedDurationS ? Math.round((workout.plannedDurationS / 3600) * 500) / 10 : null;
    return tss === auto ? null : tss;
  });
  const [rpe, setRpe] = useState<number | null>(workout?.rpe ?? null);
  const [feel, setFeel] = useState<number | null>(workout?.feel ?? null);
  const [athleteNotes, setAthleteNotes] = useState(workout?.athleteNotes ?? "");
  const [copyDate, setCopyDate] = useState("");

  const linked = useQuery({
    queryKey: ["activity", workout?.activityId],
    queryFn: () => api.activities.get(workout!.activityId!),
    enabled: !!workout?.activityId,
  });

  const thresholds = me.data ?? {};
  const isStrength = sport === "strength";
  const endurance = isEndurance(sport);
  const estimate = endurance && structure.items.length ? estimateStructure(structure, sport, thresholds) : null;
  const strengthSummary = isStrength && strength.blocks.length ? summarizeStrength(strength) : null;

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ["calendar"] });
    void qc.invalidateQueries({ queryKey: ["dashboard"] });
  };

  const save = useMutation({
    mutationFn: async () => {
      const body = {
        date,
        sport,
        title: title.trim() || SPORT_LABELS[sport],
        description: description || undefined,
        videoUrl: videoUrl.trim() || null,
        structure: endurance && structure.items.length ? structure : null,
        strength: isStrength && strength.blocks.length ? strength : null,
        plannedDurationS: manualDuration ?? undefined,
        plannedTss: manualTss ?? undefined,
      };
      if (!workout) return api.workouts.create(body);
      // Con pasos o ejercicios, si no han cambiado se conserva el TSS que tenía (quizá puesto a mano).
      const same = !plain && sport === workout.sport && manualDuration == null && JSON.stringify([body.structure, body.strength]) === JSON.stringify([workout.structure ?? null, workout.strength ?? null]);
      return api.workouts.update(workout.id, {
        ...body,
        plannedDurationS: manualDuration,
        plannedTss: manualTss ?? (same ? workout.plannedTss : null),
        rpe,
        feel,
        athleteNotes: athleteNotes || null,
      });
    },
    onSuccess: () => {
      invalidate();
      onClose();
    },
  });

  const remove = useMutation({
    mutationFn: () => api.workouts.remove(workout!.id),
    onSuccess: () => {
      invalidate();
      (onDeleted ?? onClose)();
    },
  });

  const copy = useMutation({
    mutationFn: (to: string) => api.workouts.copy(workout!.id, to),
    onSuccess: () => {
      invalidate();
      setCopyDate("");
    },
  });

  const unlink = useMutation({
    mutationFn: () => api.workouts.update(workout!.id, { activityId: null }),
    onSuccess: () => {
      invalidate();
      onClose();
    },
  });

  return (
    <Modal title={workout ? "Editar entreno" : "Nuevo entreno"} back={workout ? "Entreno" : "Calendario"} onClose={onClose} wide={sport === "strength"}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <div className="pill-row">
          {SPORTS.map((s) => (
            <button
              type="button"
              key={s}
              className={`pill sport-${s}${s === sport ? " on" : ""}`}
              onClick={() => {
                setSport(s);
                if (!structure.items.length) setStructure(defaultStructure(s));
              }}
            >
              <SportDot sport={s} /> {SPORT_LABELS[s]}
            </button>
          ))}
        </div>
        <div className="row" style={{ alignItems: "flex-end" }}>
          <Field label="Título">
            <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={SPORT_LABELS[sport]} style={{ width: 320, maxWidth: "100%" }} />
          </Field>
          <Field label="Fecha">
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
          </Field>
          <Field label="Duración (manual)">
            <DurationInput value={manualDuration} onChange={setManualDuration} />
          </Field>
          <Field label="TSS (manual)">
            <NumberInput value={manualTss} onChange={setManualTss} />
          </Field>
        </div>
        <div className="row small">
          <strong>Previsto:</strong>
          <span>{fmt.dur(manualDuration ?? estimate?.durationS ?? strengthSummary?.durationS ?? workout?.plannedDurationS)}</span>
          {estimate && estimate.distanceM > 0 && <span>{fmt.dist(estimate.distanceM)}</span>}
          {/* Con otra duración, el TSS que había ya no vale: lo calcula la API al guardar. */}
          {(manualTss == null || manualTss < 0) && !estimate && manualDuration != null && manualDuration !== workout?.plannedDurationS ? (
            <span>el TSS se calcula al guardar</span>
          ) : (
            <span>{fmt.tss(manualTss != null && manualTss >= 0 ? manualTss : estimate?.tss ?? workout?.plannedTss)} TSS</span>
          )}
          {estimate && <span>IF {estimate.intensityFactor.toFixed(2)}</span>}
          {manualDuration != null && manualDuration > 0 && manualDuration < 300 && (
            <span className="muted small" role="status">Son {Math.floor(manualDuration / 60)} min {manualDuration % 60} s. Para hora y media, escribe 1:30:00.</span>
          )}
        </div>
        <Field label="Descripción">
          <textarea value={description} onChange={(e) => setDescription(e.target.value)} />
        </Field>
        <Field label="Vídeo (YouTube, TikTok, Instagram u otro enlace)">
          <input type="url" value={videoUrl} onChange={(e) => setVideoUrl(e.target.value)} placeholder="https://…" />
        </Field>

        {endurance && (
          <div className="card">
            <h3>Estructura</h3>
            <StructureBuilder sport={sport} value={structure} onChange={setStructure} thresholds={thresholds} />
          </div>
        )}
        {isStrength && (
          <div className="card">
            <h3>Constructor de fuerza</h3>
            <StrengthBuilder value={strength} onChange={setStrength} />
          </div>
        )}

        {workout && (
          <div className="card stack">
            <h3 style={{ margin: 0 }}>Realizado</h3>
            {linked.data ? (
              <div className="row">
                <SportDot sport={linked.data.sport} />
                <Link to={`/actividades/${linked.data.id}`}>{linked.data.title ?? "Actividad"}</Link>
                <span>{fmt.dur(linked.data.movingTimeS ?? linked.data.durationS)}</span>
                <span>{fmt.dist(linked.data.distanceM)}</span>
                <span>{fmt.tss(linked.data.tss)} TSS</span>
                <span>{speedLabel(linked.data.sport, linked.data.avgSpeed)}</span>
                <div className="spacer" />
                <button type="button" className="ghost" onClick={() => unlink.mutate()}>Desvincular</button>
              </div>
            ) : (
              <span className="muted small">Sin actividad vinculada. Se vincula sola al importar una actividad del mismo día y deporte.</span>
            )}
            <div className="row" style={{ alignItems: "flex-end" }}>
              <Field label="RPE (1-10)">
                <NumberInput value={rpe} min={1} onChange={setRpe} />
              </Field>
              <Field label="Sensaciones (1-5)">
                <NumberInput value={feel} min={1} onChange={setFeel} />
              </Field>
            </div>
            <Field label="Comentarios del atleta">
              <textarea value={athleteNotes} onChange={(e) => setAthleteNotes(e.target.value)} />
            </Field>
          </div>
        )}

        <ErrorText error={save.error ?? remove.error ?? copy.error} />
        <div className="row">
          <button className="primary" disabled={save.isPending}>Guardar</button>
          <button type="button" onClick={onClose}>Cancelar</button>
          <div className="spacer" />
          {workout && (
            <>
              {copy.isSuccess && !copyDate && <span className="small" role="status" style={{ color: "var(--ok)" }}>Copiado al {fmt.date(copy.variables)}</span>}
              <input type="date" aria-label="Copiar al día" value={copyDate} onChange={(e) => setCopyDate(e.target.value)} />
              <button type="button" disabled={!copyDate || copy.isPending} onClick={() => copy.mutate(copyDate)}>Copiar a…</button>
              <button type="button" className="danger" onClick={() => confirm("¿Borrar este entreno?") && remove.mutate()}>Borrar</button>
            </>
          )}
        </div>
      </form>
    </Modal>
  );
}
