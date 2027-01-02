import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ATHLETE_TYPE_LABELS, LOCALE_LABELS, LOCALES } from "@trainiq/core";
import type { User } from "@trainiq/client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router";
import { PageCredit, PageTerrain } from "./home/Terrain";
import { useOpenSettings } from "./SettingsLink";
import { api, tokenStore } from "../api";
import { runGarminAutoSync } from "../autoSync";
import { Icon } from "./Icon";

/** Iconos de línea (24 px) para el menú del perfil. */
const icon = (d: ReactNode) => (
  <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    {d}
  </svg>
);

const LINKS = [
  { to: "/", label: "Inicio", end: true },
  { to: "/calendario", label: "Calendario" },
  { to: "/actividades", label: "Actividades" },
  { to: "/nutricion", label: "Nutrición" },
  { to: "/rendimiento", label: "Rendimiento" },
  { to: "/coach", label: "Coach" },
  { to: "/ejercicios", label: "Ejercicios" },
];

export function logout(navigate: (to: string) => void) {
  tokenStore.clear();
  navigate("/login");
}

/**
 * Al cargar la web y al volver a la pestaña pide a la API que mire Garmin (ver
 * `runGarminAutoSync`).
 */
function useGarminAutoSync() {
  const qc = useQueryClient();
  useEffect(() => {
    const run = () => runGarminAutoSync(qc);
    run();
    const onVisible = () => document.visibilityState === "visible" && run();
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [qc]);
}

const Brand = () => (
  <div className="brand">
    <img src="/logo-q.png" alt="" width={28} height={28} />
    <span className="brand-name">
      Train<span>iq</span>
    </span>
  </div>
);

export function Layout() {
  const navigate = useNavigate();
  const openSettings = useOpenSettings();
  useGarminAutoSync();
  const me = useQuery({ queryKey: ["me"], queryFn: api.me.get });
  const adminSummary = useQuery({ queryKey: ["admin", "summary"], queryFn: api.admin.summary, enabled: me.data?.role === "admin" });
  const [open, setOpen] = useState(false);
  const [langs, setLangs] = useState(false);
  const location = useLocation();
  // Inicio y las fichas abiertas como página llevan sus propios estilos.
  const page = location.pathname !== "/" && !/^\/(actividades|entrenos|metricas)\/./.test(location.pathname);
  // Calendario, Forma, Semana y Coach ponen el suyo.
  const terrain = page && !/^\/(calendario|forma|semana|coach)/.test(location.pathname);
  useEffect(() => {
    setOpen(false);
    setLangs(false);
  }, [location.pathname, location.search]);
  // En el móvil las secciones no caben y se deslizan: la abierta, siempre a la vista.
  const links = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const row = links.current;
    const on = row?.querySelector<HTMLElement>(".active");
    if (row && on) row.scrollTo({ left: on.offsetLeft - (row.clientWidth - on.offsetWidth) / 2 });
  }, [location.pathname]);
  const u = me.data;
  const first = u?.name.split(" ")[0] ?? "";
  const sub = [u?.athleteType ? ATHLETE_TYPE_LABELS[u.athleteType] : null, u?.age != null ? `${u.age} años` : null].filter(Boolean).join(" · ");
  return (
    <div className="app">
      <header className="topbar">
        {/* Inicio pone aquí el saludo y el tiempo. */}
        <div id="topbar-slot" className="topbar-slot" />
      </header>
      <main className={`main${page ? " pg" : ""}`}>
        {terrain && <PageTerrain />}
        <Outlet />
        {terrain && <PageCredit />}
      </main>
      {open && <div className="dock-shade" onClick={() => setOpen(false)} />}
      <nav className="dock" aria-label="Menú">
        <Brand />
        <div className="dock-links" ref={links}>
          {LINKS.map((l) => (
            <NavLink key={l.to} to={l.to} end={l.end} className={({ isActive }) => `dock-link${isActive ? " active" : ""}`}>
              {l.label}
            </NavLink>
          ))}
        </div>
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
