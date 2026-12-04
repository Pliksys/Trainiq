import { SPORT_LABELS, formatDistance, formatDuration, type Sport } from "@trainiq/core";
import { useEffect, type ReactNode } from "react";

export function Modal({ title, onClose, children, narrow }: { title: string; onClose: () => void; children: ReactNode; narrow?: boolean }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal${narrow ? " narrow" : ""}`} role="dialog" aria-label={title}>
        <div className="row" style={{ marginBottom: 14 }}>
          <h2 style={{ margin: 0 }}>{title}</h2>
          <div className="spacer" />
          <button className="ghost" onClick={onClose} aria-label="Cerrar">
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function SportDot({ sport }: { sport: Sport }) {
  return <span className={`sport-dot sport-${sport}`} title={SPORT_LABELS[sport]} />;
}

export function SportLabel({ sport }: { sport: Sport }) {
  return (
    <span className={`row sport-${sport}`} style={{ gap: 6, display: "inline-flex" }}>
      <SportDot sport={sport} />
      {SPORT_LABELS[sport]}
    </span>
  );
}

export function Stat({ label, value, hint, color }: { label: string; value: ReactNode; hint?: ReactNode; color?: string }) {
  return (
    <div className="card stat">
      <span className="label">{label}</span>
      <span className="value" style={color ? { color } : undefined}>
        {value}
      </span>
      {hint && <span className="hint">{hint}</span>}
    </div>
  );
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="field">
      {label}
      {children}
    </label>
  );
}

export const fmt = {
  dur: formatDuration,
  dist: formatDistance,
  tss: (n: number | null | undefined) => (n == null ? "—" : Math.round(n).toString()),
  date: (d: string, opts: Intl.DateTimeFormatOptions = { weekday: "short", day: "numeric", month: "short" }) =>
    new Date(`${d}T12:00:00`).toLocaleDateString("es-ES", opts),
};

/** Ritmo/velocidad legible según el deporte. */
export function speedLabel(sport: Sport, metersPerSecond: number | null | undefined): string {
  if (!metersPerSecond) return "—";
  if (sport === "swim") return `${formatDuration(100 / metersPerSecond)} /100m`;
  if (sport === "run" || sport === "walk" || sport === "hike") return `${formatDuration(1000 / metersPerSecond)} /km`;
  return `${(metersPerSecond * 3.6).toFixed(1)} km/h`;
}

export function Loading() {
  return <p className="muted">Cargando…</p>;
}

export function ErrorText({ error }: { error: unknown }) {
  if (!error) return null;
  return <p className="error">{error instanceof Error ? error.message : String(error)}</p>;
}

/** Clases del estado del entreno: `completed c-green|c-yellow|c-orange`, `missed` o `planned`. */
export function statusClass(w: { status: string; compliance?: { color: string } | null }) {
  return w.compliance ? `${w.status} c-${w.compliance.color}` : w.status;
}
