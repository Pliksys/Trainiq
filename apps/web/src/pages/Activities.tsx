import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SPORT_LABELS } from "@trainiq/core";
import type { UploadResult } from "@trainiq/client";
import { useRef, useState } from "react";
import { Link } from "react-router";
import { api } from "../api";
import { ErrorText, Loading, SportDot, fmt, speedLabel } from "../components/ui";

export function ActivitiesPage() {
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ["activities"], queryFn: () => api.activities.list({ limit: 300 }) });
  const [over, setOver] = useState(false);
  const [result, setResult] = useState<UploadResult | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const upload = useMutation({
    mutationFn: (files: File[]) => api.activities.upload(files),
    onSuccess: (r) => {
      setResult(r);
      for (const k of ["activities", "calendar", "dashboard"]) void qc.invalidateQueries({ queryKey: [k] });
    },
  });
  const send = (files: FileList | null) => {
    const fit = [...(files ?? [])].filter((f) => f.name.toLowerCase().endsWith(".fit"));
    if (fit.length) upload.mutate(fit);
  };

  return (
    <div className="stack">
      <h1>Actividades</h1>
      <div
        className={`dropzone${over ? " over" : ""}`}
        onClick={() => input.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          send(e.dataTransfer.files);
        }}
      >
        {upload.isPending ? "Importando…" : "Arrastra aquí ficheros .fit (Garmin, Wahoo, Coros, Zwift…) o haz clic para elegirlos"}
        <input ref={input} type="file" accept=".fit" multiple hidden onChange={(e) => send(e.target.files)} />
      </div>
      <ErrorText error={upload.error} />
      {result && (
        <div className="card small">
          {result.results.map((r) => (
            <div key={r.file}>
              {r.error ? <span className="error">✕ {r.file}: {r.error}</span> : r.duplicate ? <span className="muted">= {r.file}: ya estaba importada</span> : <span>✓ {r.file}{r.matchedWorkoutId ? " · vinculada al entreno planificado" : ""}</span>}
            </div>
          ))}
        </div>
      )}
      <p className="muted small">La sincronización automática con Garmin Connect llegará en la siguiente fase; mientras tanto, exporta el .fit desde Garmin Connect y súbelo aquí.</p>
      {list.isLoading && <Loading />}
      <div className="card" style={{ padding: 0 }}>
        <table>
          <thead>
            <tr><th /><th>Actividad</th><th>Fecha</th><th>Tiempo</th><th>Distancia</th><th>Ritmo / vel.</th><th>FC</th><th>Potencia</th><th>TSS</th></tr>
          </thead>
          <tbody>
            {list.data?.map((a) => (
              <tr key={a.id}>
                <td><SportDot sport={a.sport} /></td>
                <td><Link to={`/actividades/${a.id}`}>{a.title ?? SPORT_LABELS[a.sport]}</Link></td>
                <td>{fmt.date(a.date)}</td>
                <td>{fmt.dur(a.movingTimeS ?? a.durationS)}</td>
                <td>{fmt.dist(a.distanceM)}</td>
                <td>{speedLabel(a.sport, a.avgSpeed)}</td>
                <td>{a.avgHr ? Math.round(a.avgHr) : "—"}</td>
                <td>{a.normalizedPower ? `${Math.round(a.normalizedPower)} NP` : a.avgPower ? Math.round(a.avgPower) : "—"}</td>
                <td>{fmt.tss(a.tss)}</td>
              </tr>
            ))}
            {list.data?.length === 0 && <tr><td colSpan={9} className="muted">Sin actividades todavía.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
