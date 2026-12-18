import type { ReactNode } from "react";
import { Link, useLocation, useNavigate } from "react-router";

/**
 * Configuración se abre en una ventana flotante sobre la página en la que estás
 * (`state.background`), como los entrenos sobre el calendario.
 */
export function SettingsLink({ section, children }: { section?: string; children: ReactNode }) {
  const location = useLocation();
  return (
    <Link to={settingsPath(section)} state={{ background: location }}>
      {children}
    </Link>
  );
}

/** Abre Configuración sobre la página actual (si ya está abierta, solo cambia de sección). */
export function useOpenSettings() {
  const navigate = useNavigate();
  const location = useLocation();
  return (section?: string) => {
    if (location.pathname === "/ajustes") navigate(settingsPath(section), { replace: true, state: location.state });
    else navigate(settingsPath(section), { state: { background: location } });
  };
}

function settingsPath(section?: string) {
  return section ? `/ajustes?s=${section}` : "/ajustes";
}
