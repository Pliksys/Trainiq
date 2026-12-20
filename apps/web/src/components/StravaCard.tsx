import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "react-router";
import { api } from "../api";
import { ErrorText } from "./ui";
import { Icon } from "./Icon";

const when = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString("es-ES", { dateStyle: "medium", timeStyle: "short" }) : "todavía ninguno";

/**
 * Strava como aviso: cuando Garmin sube una actividad a Strava, Strava avisa al momento y
 * Trainiq sincroniza Garmin. Los datos siguen viniendo del .fit original de Garmin.
 */
export function StravaCard() {
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const status = useQuery({ queryKey: ["strava"], queryFn: api.strava.status });
  const connect = useMutation({
    mutationFn: () => api.strava.authorize(),
    onSuccess: ({ url }) => window.location.assign(url),
  });
  const disconnect = useMutation({ mutationFn: api.strava.disconnect, onSuccess: () => qc.invalidateQueries({ queryKey: ["strava"] }) });
  const result = params.get("strava");
  const dismiss = () => {
    params.delete("strava");
    params.delete("msg");
    setParams(params, { replace: true });
  };

  const s = status.data;
  if (s && !s.available) return null;
  return (
    <div className="card stack">
      <h2 style={{ margin: 0 }}>Strava (aviso de actividades nuevas)</h2>
      {result === "ok" && <span className="small" style={{ color: "var(--ok)" }} onClick={dismiss}>Strava conectado.</span>}
      {result === "error" && <span className="small error" onClick={dismiss}>{params.get("msg") ?? "No se pudo conectar Strava."}</span>}
      <p className="muted small" style={{ margin: 0 }}>
        Si Garmin sube tus actividades a Strava, Strava avisa a Trainiq en cuanto llegan y se importan de Garmin al momento,
        sin esperar a la sincronización periódica. De Strava no se guarda nada más que tu atleta: los datos siguen viniendo del
        fichero original de Garmin. Requiere la subida automática de Garmin Connect a Strava.
      </p>
      {s?.connected ? (
        <div className="row">
          <span><Icon name="check" /> Conectado{s.athleteName ? ` como ${s.athleteName}` : ""}</span>
          <span className="muted small">Último aviso: {when(s.lastEventAt)}</span>
          <div className="spacer" />
          <button className="danger" onClick={() => confirm("¿Dejar de usar Strava como aviso? Para quitar el permiso del todo: Strava → Ajustes → Mis aplicaciones.") && disconnect.mutate()}>
            Desconectar
          </button>
        </div>
      ) : (
        <div>
          <button className="primary" disabled={connect.isPending || !s} onClick={() => connect.mutate()}>Conectar Strava</button>
        </div>
      )}
      <ErrorText error={connect.error ?? disconnect.error} />
    </div>
  );
}
