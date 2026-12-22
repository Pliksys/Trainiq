import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SPORT_LABELS, type ActivityPatch } from "@trainiq/core";
import type { Activity, Workout } from "@trainiq/client";
import { useState } from "react";
import { Link } from "react-router";
import { api } from "../api";
import { DurationInput, NumberInput } from "./inputs";
import { ErrorText, Field, Modal, SportDot, fmt } from "./ui";

/** Tras cambiar actividades o vínculos, todo lo que muestra lo hecho. */
export function useInvalidateDone() {
  const qc = useQueryClient();
  return () => {
    for (const k of ["activity", "activities", "workout", "calendar", "dashboard", "streams", "peaks", "performance"]) void qc.invalidateQueries({ queryKey: [k] });
  };
}

const time = (iso: string) => new Date(iso).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });

/**
 * Actividades vinculadas a un entreno (una o varias partes) y, para vincular, las sueltas
 * del mismo día. Cada parte se puede ver, editar sus datos o desvincular.
 */
export function LinkedActivities({ workout: w, parts }: { workout: Workout; parts: Activity[] }) {
  const invalidate = useInvalidateDone();
  const day = useQuery({ queryKey: ["calendar", w.date, w.date], queryFn: () => api.calendar(w.date, w.date) });
  const loose = day.data?.days[0]?.activities ?? [];
  const [edit, setEdit] = useState<Activity | null>(null);
  const del = useMutation({ mutationFn: (id: string) => api.activities.remove(id), onSuccess: invalidate });
  const op = useMutation({
    mutationFn: (p: { add?: string; remove?: string }) => api.workouts.update(w.id, { addActivityId: p.add, removeActivityId: p.remove }),
    onSuccess: invalidate,
  });
  return (
    <div className="card stack">
      <h2 style={{ margin: 0 }}>{parts.length > 1 ? `Hecho en ${parts.length} partes` : "Actividad vinculada"}</h2>
      {parts.length === 0 && <span className="muted small">Sin actividad vinculada. Se vincula sola al importar una del mismo día y deporte, o vincula aquí una suelta.</span>}
      {parts.map((a, i) => (
        <div key={a.id} className="linked-part">
          <div className="row" style={{ gap: 10 }}>
            <SportDot sport={a.sport} />
            <strong>{parts.length > 1 ? `Parte ${i + 1}` : time(a.startTime)}</strong>
            {parts.length > 1 && <span className="muted">{time(a.startTime)}</span>}
            <span>{fmt.dur(a.movingTimeS ?? a.durationS)}</span>
            <span>{a.distanceM ? fmt.dist(a.distanceM) : ""}</span>
            <span>{fmt.tss(a.tss)} TSS{a.tssMethod === "manual" ? " (a mano)" : ""}</span>
          </div>
          <div className="row" style={{ gap: 8 }}>
            <button type="button" className="small" onClick={() => setEdit(a)}>Editar datos</button>
            <button type="button" className="small ghost" onClick={() => op.mutate({ remove: a.id })} disabled={op.isPending}>Desvincular</button>
            <button
              type="button"
              className="small ghost danger"
              onClick={() => confirm("¿Eliminar esta actividad? Si vino de Garmin, no se volverá a importar.") && del.mutate(a.id)}
              disabled={del.isPending}
            >
              Eliminar
            </button>
          </div>
        </div>
      ))}
      {loose.length > 0 && (
        <div className="stack" style={{ gap: 6 }}>
          <span className="muted small">Sueltas de este día{parts.length ? " (p. ej. otra parte del mismo entreno)" : ""}:</span>
          {loose.map((a) => (
            <div key={a.id} className="row" style={{ gap: 10, flexWrap: "wrap" }}>
              <SportDot sport={a.sport} />
              <Link to={`/actividades/${a.id}`}>{a.title ?? SPORT_LABELS[a.sport]}</Link>
              <span>{time(a.startTime)}</span>
              <span>{fmt.dur(a.durationS)}</span>
              <span>{a.distanceM ? fmt.dist(a.distanceM) : ""}</span>
              <div className="spacer" />
              <button type="button" className="small primary" onClick={() => op.mutate({ add: a.id })} disabled={op.isPending}>
                {parts.length ? "Añadir como parte" : "Vincular"}
              </button>
            </div>
          ))}
        </div>
      )}
      <ErrorText error={op.error ?? del.error} />
      {edit && <EditCompletedData activity={edit} onClose={() => setEdit(null)} />}
    </div>
  );
}

/**
 * Datos de lo hecho, editables como el «Completado» de TrainingPeaks (si el reloj no contó
 * bien). El TSS vacío es el calculado; con valor, queda fijado a mano.
 */
export function EditCompletedData({ activity: a, onClose }: { activity: Activity; onClose: () => void }) {
  const invalidate = useInvalidateDone();
  const [initial] = useState({
    durationS: a.durationS as number | null,
    movingTimeS: a.movingTimeS,
    distanceKm: a.distanceM != null ? Math.round(a.distanceM / 10) / 100 : null,
    elevationGainM: a.elevationGainM,
    calories: a.calories != null ? Math.round(a.calories) : null,
    avgHr: a.avgHr != null ? Math.round(a.avgHr) : null,
    maxHr: a.maxHr != null ? Math.round(a.maxHr) : null,
    avgPower: a.avgPower != null ? Math.round(a.avgPower) : null,
    normalizedPower: a.normalizedPower != null ? Math.round(a.normalizedPower) : null,
    tss: a.tssMethod === "manual" ? a.tss : null,
  });
  const [v, setV] = useState(initial);
  const set = (k: keyof typeof v) => (x: number | null) => setV((o) => ({ ...o, [k]: x }));
  const save = useMutation({
    mutationFn: () => {
      // Solo lo que se ha cambiado: aquí se ve redondeado y reenviarlo tocaría el ritmo y el TSS.
      const changed = (k: keyof typeof v) => v[k] !== initial[k];
      const patch: ActivityPatch = {
        ...(v.durationS && changed("durationS") ? { durationS: v.durationS } : {}),
        ...(changed("movingTimeS") ? { movingTimeS: v.movingTimeS } : {}),
        ...(changed("distanceKm") ? { distanceM: v.distanceKm != null ? Math.round(v.distanceKm * 1000) : null } : {}),
        ...(changed("elevationGainM") ? { elevationGainM: v.elevationGainM } : {}),
        ...(changed("calories") ? { calories: v.calories } : {}),
        ...(changed("avgHr") ? { avgHr: v.avgHr } : {}),
        ...(changed("maxHr") ? { maxHr: v.maxHr } : {}),
        ...(changed("avgPower") ? { avgPower: v.avgPower } : {}),
        ...(changed("normalizedPower") ? { normalizedPower: v.normalizedPower } : {}),
        // Vacío: el calculado (si estaba a mano, vuelve al calculado).
        ...(v.tss != null ? { tss: v.tss } : a.tssMethod === "manual" ? { tss: null } : {}),
      };
      return api.activities.update(a.id, patch);
    },
    onSuccess: () => {
      invalidate();
      onClose();
    },
  });
  return (
    <Modal title="Datos de lo hecho" onClose={onClose} narrow>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <span className="muted small">Corrige lo que el reloj no contó bien. Cambiar la distancia o el tiempo recalcula el ritmo medio y el TSS; el pulso y la potencia, solo el TSS (salvo que lo fijes a mano).</span>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px 16px" }}>
          <Field label="Tiempo total"><DurationInput value={v.durationS} onChange={set("durationS")} width={110} /></Field>
          <Field label="En movimiento"><DurationInput value={v.movingTimeS} onChange={set("movingTimeS")} width={110} /></Field>
          <Field label="Distancia (km)"><NumberInput value={v.distanceKm} step={0.01} onChange={set("distanceKm")} width={110} /></Field>
          <Field label="Desnivel + (m)"><NumberInput value={v.elevationGainM} onChange={set("elevationGainM")} width={110} /></Field>
          <Field label="FC media (ppm)"><NumberInput value={v.avgHr} onChange={set("avgHr")} width={110} /></Field>
          <Field label="FC máx (ppm)"><NumberInput value={v.maxHr} onChange={set("maxHr")} width={110} /></Field>
          <Field label="Potencia media (W)"><NumberInput value={v.avgPower} onChange={set("avgPower")} width={110} /></Field>
          <Field label="PN (W)"><NumberInput value={v.normalizedPower} onChange={set("normalizedPower")} width={110} /></Field>
          <Field label="Calorías (kcal)"><NumberInput value={v.calories} onChange={set("calories")} width={110} /></Field>
          <Field label="TSS (vacío = calculado)">
            <NumberInput value={v.tss} step={0.1} onChange={set("tss")} width={110} placeholder={a.tss != null && a.tssMethod !== "manual" ? String(Math.round(a.tss)) : ""} />
          </Field>
        </div>
        <ErrorText error={save.error} />
        <div className="row">
          <button className="primary" disabled={save.isPending}>Guardar</button>
          <button type="button" onClick={onClose}>Cancelar</button>
        </div>
      </form>
    </Modal>
  );
}
