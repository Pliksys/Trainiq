import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../api";
import { ErrorText } from "./ui";
import { Icon } from "./Icon";

/**
 * Calendario suscribible (.ics): un enlace privado para ver los entrenos, competiciones y notas
 * en el Calendario de Apple, Google Calendar u Outlook. Se actualiza solo (cada hora más o menos,
 * según la app de calendario).
 */
export function CalendarFeedCard() {
  const qc = useQueryClient();
  const [copied, setCopied] = useState(false);
  const status = useQuery({ queryKey: ["calendar-feed"], queryFn: api.calendarFeed.get });
  const set = (data: { url: string | null }) => qc.setQueryData(["calendar-feed"], data);
  const rotate = useMutation({ mutationFn: api.calendarFeed.rotate, onSuccess: set });
  const disable = useMutation({ mutationFn: api.calendarFeed.disable, onSuccess: set });
  const url = status.data?.url ?? null;

  const copy = async () => {
    if (!url) return;
    await navigator.clipboard.writeText(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="card stack">
      <h2 style={{ margin: 0 }}>Calendario (Apple, Google, Outlook)</h2>
      <p className="muted small" style={{ margin: 0 }}>
        Un enlace privado para ver tus entrenos, competiciones y notas en la app de calendario, con la duración, el TSS y los
        pasos. Se actualiza solo. Cualquiera que tenga el enlace ve tu calendario: si lo compartes sin querer, cámbialo.
      </p>
      {url ? (
        <>
          <div className="row" style={{ flexWrap: "wrap" }}>
            <input readOnly value={url} onFocus={(e) => e.currentTarget.select()} style={{ flex: "1 1 320px", minWidth: 0 }} aria-label="Enlace del calendario" />
            <button onClick={() => void copy()}>{copied ? <><Icon name="check" /> Copiado</> : "Copiar"}</button>
          </div>
          <div className="row" style={{ flexWrap: "wrap" }}>
            <a className="btn primary" href={url.replace(/^https?:/, "webcal:")}>Añadir al Calendario de Apple</a>
            <a className="btn" href={`https://calendar.google.com/calendar/r?cid=${encodeURIComponent(url.replace(/^https?:/, "webcal:"))}`} target="_blank" rel="noreferrer">
              Añadir a Google Calendar
            </a>
            <div className="spacer" />
            <button disabled={rotate.isPending} onClick={() => confirm("¿Cambiar el enlace? El actual dejará de funcionar y tendrás que volver a suscribirte.") && rotate.mutate()}>
              Cambiar enlace
            </button>
            <button className="danger" disabled={disable.isPending} onClick={() => confirm("¿Desactivar el calendario? El enlace dejará de funcionar.") && disable.mutate()}>
              Desactivar
            </button>
          </div>
        </>
      ) : (
        <div>
          <button className="primary" disabled={rotate.isPending || status.isPending} onClick={() => rotate.mutate()}>
            Crear enlace del calendario
          </button>
        </div>
      )}
      <ErrorText error={status.error ?? rotate.error ?? disable.error} />
    </div>
  );
}
