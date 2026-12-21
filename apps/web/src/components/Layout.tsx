import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ATHLETE_TYPE_LABELS, LOCALE_LABELS, LOCALES } from "@trainiq/core";
import type { User } from "@trainiq/client";
import { useEffect, useState, type ReactNode } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router";
import { useOpenSettings } from "./SettingsLink";
import { api, tokenStore } from "../api";
import { Icon } from "./Icon";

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
  const openSettings = useOpenSettings();
  useGarminAutoSync();
  const me = useQuery({ queryKey: ["me"], queryFn: api.me.get });
  const adminSummary = useQuery({ queryKey: ["admin", "summary"], queryFn: api.admin.summary, enabled: me.data?.role === "admin" });
  const [open, setOpen] = useState(false);
  const [langs, setLangs] = useState(false);
  const location = useLocation();
  useEffect(() => {
    setOpen(false);
    setLangs(false);
  }, [location.pathname, location.search]);
  const u = me.data;
  const first = u?.name.split(" ")[0] ?? "";
  const sub = [u?.athleteType ? ATHLETE_TYPE_LABELS[u.athleteType] : null, u?.age != null ? `${u.age} años` : null].filter(Boolean).join(" · ");
  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <img src="/logo-q.png" alt="" width={28} height={28} />
          <span className="brand-name">
            Train<span>iq</span>
          </span>
        </div>
      </header>
      <main className="main">
        <Outlet />
      </main>
      {open && <div className="dock-shade" onClick={() => setOpen(false)} />}
      <nav className="dock" aria-label="Menú">
        {LINKS.map((l) => (
          <NavLink key={l.to} to={l.to} end={l.end} className={({ isActive }) => `dock-link${isActive ? " active" : ""}`}>
            {l.icon}
            <span>{l.label}</span>
          </NavLink>
        ))}
        <span className="dock-sep" />
        <button type="button" className={`dock-me${open || location.pathname.startsWith("/ajustes") || location.pathname.startsWith("/admin") ? " active" : ""}`} onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-label="Tu perfil">
          <Avatar user={u} size={34} />
          <span>{first}</span>
        </button>
        {open && (
          <div className="profile-pop" role="menu">
            <div className="profile-head">
              <Avatar user={u} size={44} />
              <div>
                <strong>{u?.name}</strong>
                {sub && <div className="muted small">{sub}</div>}
              </div>
            </div>
            <button type="button" className="profile-item" role="menuitem" onClick={() => { setOpen(false); openSettings(); }}>
              <span className="pi" style={{ background: "#64748b" }}>{icon(<><circle cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1" /></>)}</span>
              Configuración<Icon name="right" className="chev" />
            </button>
            <button type="button" className="profile-item" role="menuitem" onClick={() => setLangs((x) => !x)}>
              <span className="pi" style={{ background: "#0891b2" }}>{icon(<><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c3 3.5 3 14.5 0 18M12 3c-3 3.5-3 14.5 0 18" /></>)}</span>
              Idioma<span className="chev">{LOCALE_LABELS[u?.locale ?? "es"]} <Icon name="right" /></span>
            </button>
            {langs && (
              <div className="profile-sub">
                {LOCALES.map((l) => (
                  <div key={l} className="row" style={{ justifyContent: "space-between" }}>
                    {LOCALE_LABELS[l]} {(u?.locale ?? "es") === l && <span style={{ color: "var(--accent-text)" }}><Icon name="check" /></span>}
                  </div>
                ))}
                <span className="muted small">Más idiomas, próximamente.</span>
              </div>
            )}
            {u?.role === "admin" && (
              <button type="button" className="profile-item" role="menuitem" onClick={() => { setOpen(false); navigate("/admin"); }}>
                <span className="pi" style={{ background: "#334155" }}><Icon name="shield" /></span>
                Admin
                <span className="chev">
                  {adminSummary.data?.connectionProblems ? (
                    <span className="tag t-warn">{adminSummary.data.connectionProblems} {adminSummary.data.connectionProblems === 1 ? "aviso" : "avisos"}</span>
                  ) : (
                    !!adminSummary.data?.pendingInvitations && <span className="tag">{adminSummary.data.pendingInvitations} {adminSummary.data.pendingInvitations === 1 ? "pendiente" : "pendientes"}</span>
                  )}
                  <Icon name="right" />
                </span>
              </button>
            )}
            <button type="button" className="profile-item danger" role="menuitem" onClick={() => logout(navigate)}>
              <span className="pi" style={{ background: "#dc2626" }}>{icon(<path d="M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10" />)}</span>
              Cerrar sesión
            </button>
          </div>
        )}
      </nav>
    </div>
  );
}

/** Foto de perfil en un círculo; sin foto, la inicial sobre un degradado. */
export function Avatar({ user, size = 36 }: { user?: Pick<User, "name" | "avatar"> | null; size?: number }) {
  return (
    <span className="avatar" style={{ width: size, height: size, fontSize: Math.round(size * 0.42) }}>
      {user?.avatar ? <img src={user.avatar} alt="" /> : (user?.name?.[0] ?? "·").toUpperCase()}
    </span>
  );
}
