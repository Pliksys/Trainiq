import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SPORT_LABELS, formatDuration } from "@trainiq/core";
import type { Activity, Streams } from "@trainiq/client";
import { useState } from "react";
import { useNavigate, useParams } from "react-router";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { api } from "../api";
import { NumberInput } from "../components/inputs";
import { ErrorText, Field, Loading, SportLabel, Stat, fmt, speedLabel } from "../components/ui";

const TSS_METHOD: Record<string, string> = {
  power: "por potencia",
  pace: "por ritmo (rTSS)",
  swim: "natación (sTSS)",
  heart_rate: "por pulso (hrTSS)",
  rpe: "por RPE",
  estimated: "estimado",
};

export function ActivityDetailPage() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const a = useQuery({ queryKey: ["activity", id], queryFn: () => api.activities.get(id) });
  const s = useQuery({ queryKey: ["streams", id], queryFn: () => api.activities.streams(id, 1200) });
  const remove = useMutation({
    mutationFn: () => api.activities.remove(id),
    onSuccess: () => {
      for (const k of ["activities", "calendar", "dashboard"]) void qc.invalidateQueries({ queryKey: [k] });
      navigate("/actividades");
    },
  });

  if (a.isLoading) return <Loading />;
  if (!a.data) return <ErrorText error={a.error} />;
  const act = a.data;

  return (
    <div className="stack" style={{ gap: 18 }}>
      <div className="row">
        <h1 style={{ margin: 0 }}>{act.title ?? SPORT_LABELS[act.sport]}</h1>
        <SportLabel sport={act.sport} />
        <span className="muted">{new Date(act.startTime).toLocaleString("es-ES", { dateStyle: "full", timeStyle: "short" })}</span>
        <div className="spacer" />
        <button className="danger" onClick={() => confirm("¿Borrar la actividad?") && remove.mutate()}>Borrar</button>
      </div>
      <div className="grid grid-4">
        <Stat label="Tiempo" value={fmt.dur(act.movingTimeS ?? act.durationS)} hint={act.movingTimeS ? `Total ${fmt.dur(act.durationS)}` : undefined} />
        <Stat label="Distancia" value={fmt.dist(act.distanceM)} hint={act.elevationGainM ? `+${Math.round(act.elevationGainM)} m` : undefined} />
        <Stat label="TSS" value={fmt.tss(act.tss)} hint={`IF ${act.intensityFactor?.toFixed(2) ?? "—"} · ${TSS_METHOD[act.tssMethod ?? ""] ?? ""}`} />
        <Stat label={act.sport === "bike" || act.sport === "mtb" ? "Velocidad" : "Ritmo"} value={speedLabel(act.sport, act.avgSpeed)} />
        <Stat label="FC media / máx" value={act.avgHr ? Math.round(act.avgHr) : "—"} hint={act.maxHr ? `máx ${Math.round(act.maxHr)}` : undefined} />
        {(act.avgPower || act.normalizedPower) && <Stat label="Potencia" value={`${Math.round(act.normalizedPower ?? act.avgPower ?? 0)} W`} hint={`NP · media ${Math.round(act.avgPower ?? 0)} W`} />}
        {act.avgCadence && <Stat label="Cadencia" value={Math.round(act.avgCadence)} />}
        {act.calories && <Stat label="Calorías" value={Math.round(act.calories)} />}
      </div>
      {s.data && <StreamCharts streams={s.data} sport={act.sport} />}
      {act.laps && act.laps.length > 1 && (
        <div className="card">
          <h2>Vueltas</h2>
          <div className="table-scroll">
          <table>
            <thead><tr><th>#</th><th>Tiempo</th><th>Distancia</th><th>Ritmo / vel.</th><th>FC</th><th>Potencia</th><th>Cadencia</th></tr></thead>
            <tbody>
              {act.laps.map((l, i) => (
                <tr key={i}>
                  <td>{i + 1}</td>
                  <td>{fmt.dur(l.durationS)}</td>
                  <td>{fmt.dist(l.distanceM)}</td>
                  <td>{speedLabel(act.sport, l.avgSpeed)}</td>
                  <td>{l.avgHr ? Math.round(l.avgHr) : "—"}</td>
                  <td>{l.avgPower ? Math.round(l.avgPower) : "—"}</td>
                  <td>{l.avgCadence ? Math.round(l.avgCadence) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        </div>
      )}
      <ActivityNotes act={act} />
    </div>
  );
}

const SERIES: { key: keyof Streams; label: string; color: string; unit: string }[] = [
  { key: "hr", label: "Frecuencia cardiaca", color: "#ef4444", unit: "lpm" },
  { key: "power", label: "Potencia", color: "#7c3aed", unit: "W" },
  { key: "speed", label: "Velocidad", color: "#0ea5e9", unit: "km/h" },
  { key: "cadence", label: "Cadencia", color: "#f59e0b", unit: "rpm" },
  { key: "altitude", label: "Altitud", color: "#64748b", unit: "m" },
];

function StreamCharts({ streams, sport }: { streams: Streams; sport: Activity["sport"] }) {
  const rows = streams.t.map((t, i) => {
    const r: Record<string, number | null> = { t };
    for (const s of SERIES) {
      const v = (streams[s.key] as (number | null)[] | undefined)?.[i] ?? null;
      r[s.key] = s.key === "speed" && v != null ? Math.round(v * 36) / 10 : v;
    }
    return r;
  });
  const present = SERIES.filter((s) => (streams[s.key] as unknown[] | undefined)?.some((v) => v != null));
  if (!present.length) return null;
  return (
    <div className="card stack">
      <h2 style={{ margin: 0 }}>Análisis</h2>
      {present.map((s) => (
        <div key={s.key}>
          <div className="small muted">{s.label} ({s.key === "speed" && sport === "run" ? "km/h" : s.unit})</div>
          <ResponsiveContainer width="100%" height={130}>
            <LineChart data={rows} syncId="activity" margin={{ top: 4, right: 10, left: -10, bottom: 0 }}>
              <CartesianGrid stroke="#eef2f7" vertical={false} />
              <XAxis dataKey="t" tickFormatter={(t: number) => formatDuration(t)} tick={{ fontSize: 10 }} minTickGap={60} />
              <YAxis tick={{ fontSize: 10 }} domain={["auto", "auto"]} />
              <Tooltip labelFormatter={(t) => formatDuration(Number(t))} formatter={(v) => (typeof v === "number" ? Math.round(v * 10) / 10 : v)} />
              <Line dataKey={s.key} stroke={s.color} dot={false} strokeWidth={1.3} isAnimationActive={false} connectNulls name={s.label} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      ))}
    </div>
  );
}

function ActivityNotes({ act }: { act: Activity }) {
  const qc = useQueryClient();
  const [title, setTitle] = useState(act.title ?? "");
  const [rpe, setRpe] = useState<number | null>(act.rpe);
  const [notes, setNotes] = useState(act.notes ?? "");
  const save = useMutation({
    mutationFn: () => api.activities.update(act.id, { title: title || null, rpe, notes: notes || null }),
    onSuccess: (a) => {
      qc.setQueryData(["activity", act.id], a);
      for (const k of ["activities", "calendar", "dashboard"]) void qc.invalidateQueries({ queryKey: [k] });
    },
  });
  return (
    <div className="card stack">
      <h2 style={{ margin: 0 }}>Comentarios</h2>
      <div className="row">
        <Field label="Título"><input value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
        <Field label="RPE (1-10)"><NumberInput value={rpe} min={1} onChange={setRpe} /></Field>
      </div>
      <Field label="Notas"><textarea value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
      <ErrorText error={save.error} />
      <div><button className="primary" onClick={() => save.mutate()} disabled={save.isPending}>Guardar</button></div>
    </div>
  );
}
