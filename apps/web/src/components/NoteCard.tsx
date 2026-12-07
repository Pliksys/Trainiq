import type { CalendarNote } from "@trainiq/client";

/** Nota del día (para la entrenadora o la IA): tarjeta tipo pósit. */
export function NoteCard({ n, onOpen }: { n: CalendarNote; onOpen: () => void }) {
  return (
    <div className="note-card" onClick={onOpen} role="button" title={n.body ?? n.title}>
      <strong>📝 {n.title}</strong>
      {n.body && <span>{n.body}</span>}
    </div>
  );
}
