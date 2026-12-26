import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { activityLabel, isVirtualRide } from "@trainiq/core";
import type { UploadResult } from "@trainiq/client";
import { useRef, useState } from "react";
import { Link } from "react-router";
import { SettingsLink } from "../components/SettingsLink";
import { api } from "../api";
import { ErrorText, Loading, SportDot, fmt, speedLabel } from "../components/ui";
import { Icon } from "../components/Icon";

export function ActivitiesPage() {
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ["activities"], queryFn: () => api.activities.list({ limit: 300 }) });
  const garmin = useQuery({ queryKey: ["garmin"], queryFn: api.garmin.status });
  const sync = useMutation({
    mutationFn: () => api.garmin.sync(),
    onSettled: () => {
      for (const k of ["activities", "calendar", "dashboard", "garmin"]) void qc.invalidateQueries({ queryKey: [k] });
    },
  });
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
      <div className="row">
        <h1 style={{ margin: 0 }}>Actividades</h1>
        <div className="spacer" />
        {garmin.data?.connected && garmin.data.status === "connected" ? (
          <>
            {sync.data && <span className="small muted">{sync.data.imported} nuevas de Garmin</span>}
            <button className="primary" disabled={sync.isPending} onClick={() => sync.mutate()}>
              {sync.isPending ? "Sincronizando…" : "Sincronizar Garmin"}
            </button>
          </>
        ) : garmin.data?.available ? (
          <SettingsLink section="garmin">Conectar Garmin</SettingsLink>
        ) : null}
      </div>
      <ErrorText error={sync.error} />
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
              {r.error ? <span className="error"><Icon name="x" /> {r.file}: {r.error}</span> : r.duplicate ? <span className="muted">= {r.file}: ya estaba importada</span> : <span><Icon name="check" /> {r.file}{r.matchedWorkoutId ? " · vinculada al entreno planificado" : ""}</span>}
            </div>
          ))}
        </div>
      )}
      {list.isLoading && <Loading />}
      <div className="card" style={{ padding: 0 }}>
        <table>
          <thead>
            <tr><th /><th>Actividad</th><th className="hide-sm">Fecha</th><th>Tiempo</th><th>Distancia</th><th className="hide-sm">Ritmo / vel.</th><th className="hide-sm">FC</th><th className="hide-sm">Potencia</th><th>TSS</th></tr>
          </thead>
          <tbody>
            {list.data?.map((a) => (
              <tr key={a.id}>
                <td><SportDot sport={a.sport} /></td>
                <td>
                  <Link to={`/actividades/${a.id}`}>{a.title ?? activityLabel(a)}</Link>
                  {isVirtualRide(a) && <span className="tag" style={{ marginLeft: 8 }}>Virtual</span>}
                  <div className="small muted show-sm">{fmt.date(a.date)}</div>
                </td>
                <td className="hide-sm">{fmt.date(a.date)}</td>
                <td>{fmt.dur(a.movingTimeS ?? a.durationS)}</td>
                <td>{fmt.dist(a.distanceM)}</td>
                <td className="hide-sm">{speedLabel(a.sport, a.avgSpeed)}</td>
                <td className="hide-sm">{a.avgHr ? Math.round(a.avgHr) : "—"}</td>
                <td className="hide-sm">{a.normalizedPower ? `${Math.round(a.normalizedPower)} NP` : a.avgPower ? Math.round(a.avgPower) : "—"}</td>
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
