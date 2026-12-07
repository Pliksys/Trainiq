import type { TrainingEvent } from "@trainiq/client";
import { eventCountdown, eventKindLabel } from "@trainiq/core";
import { fmt } from "./ui";

/**
 * Evento en el calendario: tarjeta azul con banderín (mes y día), cuenta atrás y título,
 * para que se distinga de un vistazo de los entrenos. `wide` = agenda del móvil.
 */
export function EventCard({ e, today, wide, onOpen }: { e: TrainingEvent; today: string; wide?: boolean; onOpen: () => void }) {
  const past = e.date < today;
  const meta = [eventKindLabel(e.sport, e.subtype), e.priority && `Prioridad ${e.priority}`, e.location].filter(Boolean).join(" · ");
  return (
    <div className={`ev-card${wide ? " wide" : ""}${past ? " past" : ""}`} onClick={onOpen} role="button" title={e.name}>
      <div className="ev-flag">
        <span>{fmt.date(e.date, { month: "short" }).replace(".", "").toUpperCase()}</span>
        <strong>{Number(e.date.slice(8))}</strong>
      </div>
      <div className="ev-body">
        <span className="ev-count">{eventCountdown(e.date, today)}</span>
        <strong className="ev-name">{e.name}</strong>
        {meta && <span className="ev-meta">{meta}</span>}
      </div>
      {e.priority && <span className={`ev-prio prio-${e.priority}`}>{e.priority}</span>}
    </div>
  );
}
