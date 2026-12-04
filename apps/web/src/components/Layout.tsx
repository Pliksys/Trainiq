import { NavLink, Outlet, useNavigate } from "react-router";
import { tokenStore } from "../api";

const LINKS = [
  { to: "/", label: "Inicio", end: true },
  { to: "/calendario", label: "Calendario" },
  { to: "/actividades", label: "Actividades" },
  { to: "/ejercicios", label: "Ejercicios" },
  { to: "/ajustes", label: "Ajustes" },
];

export function Layout() {
  const navigate = useNavigate();
  return (
    <div className="app">
      <nav className="sidebar">
        <div className="brand">
          Train<span>iq</span>
        </div>
        {LINKS.map((l) => (
          <NavLink key={l.to} to={l.to} end={l.end} className={({ isActive }) => `nav-link${isActive ? " active" : ""}`}>
            {l.label}
          </NavLink>
        ))}
        <div className="spacer" />
        <button
          className="ghost nav-link"
          style={{ textAlign: "left" }}
          onClick={() => {
            tokenStore.clear();
            navigate("/login");
          }}
        >
          Salir
        </button>
      </nav>
      <main className="main">
        <Outlet />
      </main>
    </div>
  );
}
