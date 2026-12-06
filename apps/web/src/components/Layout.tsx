import { useQueryClient } from "@tanstack/react-query";
import { useEffect, type ReactNode } from "react";
import { NavLink, Outlet, useNavigate } from "react-router";
import { api, tokenStore } from "../api";

/** Iconos de línea (24 px) para la barra inferior del móvil. */
const icon = (d: ReactNode) => (
  <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    {d}
  </svg>
);

const LINKS = [
  { to: "/", label: "Inicio", end: true, icon: icon(<><path d="M3 11.5 12 4l9 7.5" /><path d="M5.5 10v9.5h13V10" /></>) },
  { to: "/calendario", label: "Calendario", icon: icon(<><rect x="3.5" y="5" width="17" height="15" rx="2" /><path d="M3.5 10h17M8 3v4M16 3v4" /></>) },
  { to: "/actividades", label: "Actividades", icon: icon(<path d="M3 12h4l3-7 4 14 3-7h4" />) },
  { to: "/rendimiento", label: "Rendimiento", icon: icon(<><path d="M3 17l6-6 4 4 8-8" /><path d="M15 7h6v6" /></>) },
  { to: "/coach", label: "Coach", icon: icon(<><path d="M4 5h16v11H9l-5 4z" /><path d="M8 9.5h8M8 12.5h5" /></>) },
  { to: "/ejercicios", label: "Ejercicios", icon: icon(<><path d="M6.5 6.5v11M17.5 6.5v11M3.5 9v6M20.5 9v6M6.5 12h11" /></>) },
  { to: "/ajustes", label: "Ajustes", icon: icon(<><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></>) },
];

export function logout(navigate: (to: string) => void) {
  tokenStore.clear();
  navigate("/login");
}

/**
 * Al cargar la web y al volver a la pestaña pide a la API que mire Garmin (solo lo hace si
 * la última vez fue hace más de 2 min); si entra algo nuevo, refresca las vistas.
 */
function useGarminAutoSync() {
  const qc = useQueryClient();
  useEffect(() => {
    const run = () => {
      api.garmin
        .autoSync()
        .then((r) => {
          if (!r.ran) return;
          void qc.invalidateQueries({ queryKey: ["garmin"] });
          if (r.imported) for (const k of ["calendar", "dashboard", "activities", "workout", "activity"]) void qc.invalidateQueries({ queryKey: [k] });
        })
        .catch(() => {});
    };
    run();
    const onVisible = () => document.visibilityState === "visible" && run();
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [qc]);
}

export function Layout() {
  const navigate = useNavigate();
  useGarminAutoSync();
  return (
    <div className="app">
      <nav className="sidebar">
        <div className="brand">
          Train<span>iq</span>
        </div>
        {LINKS.map((l) => (
          <NavLink key={l.to} to={l.to} end={l.end} className={({ isActive }) => `nav-link${isActive ? " active" : ""}`}>
            <span className="nav-icon">{l.icon}</span>
            <span className="nav-label">{l.label}</span>
          </NavLink>
        ))}
        <div className="spacer" />
        <button className="ghost nav-link logout" style={{ textAlign: "left" }} onClick={() => logout(navigate)}>
          Salir
        </button>
      </nav>
      <main className="main">
        <Outlet />
      </main>
    </div>
  );
}
