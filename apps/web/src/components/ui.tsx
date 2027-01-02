import { createPortal } from "react-dom";
import { SPORT_LABELS, activityLabel, decimal, formatDistance, formatDuration, type Sport } from "@trainiq/core";
import { useEffect, useState, type ReactNode } from "react";
import { useLocation } from "react-router";
import { Icon } from "./Icon";

const openModals: symbol[] = [];

/** Registra una ventana abierta: Esc cierra solo la de arriba. */
export function useModalKeys(onClose: () => void) {
  // Con ventanas apiladas (p. ej. la ficha de un ejercicio sobre el entreno), Esc cierra solo la de arriba.
  const [token] = useState(() => Symbol("modal"));
  useEffect(() => {
    openModals.push(token);
    return () => {
      const i = openModals.lastIndexOf(token);
      if (i >= 0) openModals.splice(i, 1);
    };
  }, [token]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && openModals.at(-1) === token) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, token]);
}

/**
 * Ventana flotante. Se adapta al contenido: `narrow` (formularios), normal o `wide` (análisis).
 * Va en `body`: dentro de una tarjeta de cristal (`backdrop-filter`) se quedaría encerrada. `sheet`: ficha de cristal (sheet.css).
 * `back` pone a la izquierda del título un botón «← …» (p. ej. «Calendario») que también cierra.
 */
export function Modal({
  title,
  onClose,
  children,
  narrow,
  wide,
  back,
  onBack,
  actions,
  sheet,
}: {
  title: ReactNode;
  onClose: () => void;
  children: ReactNode;
  narrow?: boolean;
  wide?: boolean;
  back?: string;
  onBack?: () => void;
  actions?: ReactNode;
  sheet?: boolean;
}) {
  useModalKeys(onClose);
  return createPortal(
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal${narrow ? " narrow" : ""}${wide ? " wide" : ""}${sheet ? " sheet" : ""}`} role="dialog" aria-label={typeof title === "string" ? title : undefined}>
        <div className="row modal-head" style={{ marginBottom: 14 }}>
          {back && <BackButton label={back} onClick={onBack ?? onClose} />}
          <h2 style={{ margin: 0, minWidth: 0 }}>{title}</h2>
          <div className="spacer" />
          {actions}
          <button className="ghost" onClick={onClose} aria-label="Cerrar">
            <Icon name="x" />
          </button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}

/** De dónde se abrió una ficha, para el botón de volver: «← Inicio», «← Calendario»… */
export function useBackLabel() {
  const from = (useLocation().state as { background?: { pathname: string } } | null)?.background?.pathname;
  return from === "/" ? "Inicio" : from === "/peso" ? "Peso" : "Calendario";
}

/** Botón «← Calendario», «← Ejercicios»… para volver atrás. */
export function BackButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" className="back-btn" onClick={onClick}>
      <Icon name="left" /> {label}
    </button>
  );
}

export function SportDot({ sport }: { sport: Sport }) {
  return <span className={`sport-dot sport-${sport}`} title={SPORT_LABELS[sport]} />;
}

export function SportLabel({ sport, virtual }: { sport: Sport; virtual?: boolean }) {
  return (
    <span className={`row sport-${sport}`} style={{ gap: 6, display: "inline-flex" }}>
      <SportDot sport={sport} />
      {activityLabel({ sport, virtual })}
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
  return `${decimal(metersPerSecond * 3.6, 1)} km/h`;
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
