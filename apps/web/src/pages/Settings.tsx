import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { User } from "@trainiq/client";
import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { api } from "../api";
import { GarminCard } from "../components/GarminCard";
import { logout } from "../components/Layout";
import { NumberInput } from "../components/inputs";
import { ZonesSettings } from "../components/ZonesSettings";
import { ErrorText, Field, Loading, fmt } from "../components/ui";

const SECTIONS = [
  { id: "perfil", label: "Perfil" },
  { id: "zonas", label: "Zonas" },
  { id: "garmin", label: "Garmin" },
  { id: "ia", label: "IA (MCP)" },
] as const;
type Section = (typeof SECTIONS)[number]["id"];

export function SettingsPage() {
  const me = useQuery({ queryKey: ["me"], queryFn: api.me.get });
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const section: Section = SECTIONS.some((x) => x.id === params.get("s")) ? (params.get("s") as Section) : "perfil";
  if (me.isLoading) return <Loading />;
  if (!me.data) return <ErrorText error={me.error} />;
  return (
    <div className="stack" style={{ gap: 18, maxWidth: 900 }}>
      <h1 style={{ marginBottom: 0 }}>Ajustes</h1>
      <nav className="tabs big" role="tablist">
        {SECTIONS.map((x) => (
          <button key={x.id} role="tab" aria-selected={section === x.id} className={section === x.id ? "active" : ""} onClick={() => setParams({ s: x.id })}>
            {x.label}
          </button>
        ))}
      </nav>
      {section === "perfil" && (
        <>
          <ProfileForm user={me.data} />
          <div className="show-sm">
            <button className="danger" onClick={() => logout(navigate)}>Cerrar sesión</button>
          </div>
        </>
      )}
      {section === "zonas" && <ZonesSettings user={me.data} />}
      {section === "garmin" && <GarminCard />}
      {section === "ia" && (
        <>
          <ConnectorCard />
          <TokensCard />
        </>
      )}
    </div>
  );
}

function ProfileForm({ user }: { user: User }) {
  const qc = useQueryClient();
  const [f, setF] = useState(user);
  useEffect(() => setF(user), [user]);
  const set = (p: Partial<User>) => setF((x) => ({ ...x, ...p }));
  const save = useMutation({
    mutationFn: () => api.me.update({ name: f.name, timeZone: f.timeZone, weightKg: f.weightKg }),
    onSuccess: (u) => {
      qc.setQueryData(["me"], u);
      void qc.invalidateQueries({ queryKey: ["dashboard"] });
    },
  });

  return (
    <form className="card stack" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      <h2 style={{ margin: 0 }}>Perfil</h2>
      <div className="row">
        <Field label="Nombre"><input value={f.name} onChange={(e) => set({ name: e.target.value })} /></Field>
        <Field label="Zona horaria"><input value={f.timeZone} onChange={(e) => set({ timeZone: e.target.value })} /></Field>
        <Field label="Peso (kg)"><NumberInput step={0.1} value={f.weightKg} onChange={(v) => set({ weightKg: v })} /></Field>
      </div>
      <span className="muted small">
        FTP, FC umbral, ritmo umbral y CSS están en <Link to="?s=zonas">Zonas</Link>, por deporte.
      </span>
      <ErrorText error={save.error} />
      {save.isSuccess && <span className="small" style={{ color: "var(--ok)" }}>Guardado</span>}
      <div><button className="primary" disabled={save.isPending}>Guardar</button></div>
    </form>
  );
}

function TokensCard() {
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ["tokens"], queryFn: api.tokens.list });
  const [name, setName] = useState("Claude");
  const [created, setCreated] = useState<string | null>(null);
  const create = useMutation({
    mutationFn: () => api.tokens.create(name),
    onSuccess: (t) => {
      setCreated(t.token);
      void qc.invalidateQueries({ queryKey: ["tokens"] });
    },
  });
  const remove = useMutation({ mutationFn: api.tokens.remove, onSuccess: () => qc.invalidateQueries({ queryKey: ["tokens"] }) });
  const mcpUrl = `${window.location.origin}/mcp`;

  return (
    <div className="card stack">
      <h2 style={{ margin: 0 }}>Tokens personales</h2>
      <p className="muted" style={{ margin: 0 }}>
        Para clientes que no hacen OAuth (Claude Code con cabecera, scripts). Dan acceso completo a tus datos: trátalos como
        una contraseña.
      </p>
      <div className="row">
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nombre del token" />
        <button className="primary" onClick={() => create.mutate()} disabled={!name || create.isPending}>Crear token</button>
      </div>
      {created && (
        <div className="stack">
          <span className="small"><strong>Cópialo ahora:</strong> no se volverá a mostrar.</span>
          <code className="token">{created}</code>
          <span className="small">Claude Code:</span>
          <pre>{`claude mcp add --transport http trainiq ${mcpUrl} \\\n  --header "Authorization: Bearer ${created}"`}</pre>
        </div>
      )}
      <table>
        <thead><tr><th>Nombre</th><th>Token</th><th>Último uso</th><th /></tr></thead>
        <tbody>
          {list.data?.map((t) => (
            <tr key={t.id}>
              <td>{t.name}</td>
              <td className="muted">{t.prefix}…</td>
              <td className="muted">{t.lastUsedAt ? fmt.date(t.lastUsedAt.slice(0, 10)) : "nunca"}</td>
              <td><button className="ghost danger" onClick={() => remove.mutate(t.id)}>Revocar</button></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Conector de claude.ai / Claude Desktop (OAuth) y apps ya conectadas. */
function ConnectorCard() {
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ["oauth-connections"], queryFn: api.oauth.connections });
  const revoke = useMutation({ mutationFn: api.oauth.revoke, onSuccess: () => qc.invalidateQueries({ queryKey: ["oauth-connections"] }) });
  const mcpUrl = `${window.location.origin}/mcp`;
  return (
    <div className="card stack">
      <h2 style={{ margin: 0 }}>Conectar con Claude (MCP)</h2>
      <p className="muted" style={{ margin: 0 }}>
        En claude.ai o en la app de Claude: <strong>Ajustes → Conectores → Añadir conector personalizado</strong>, con esta URL.
        Te traerá aquí para que permitas el acceso; después funciona también desde el móvil.
      </p>
      <div className="row" style={{ flexWrap: "nowrap" }}>
        <code className="token" style={{ flex: 1 }}>{mcpUrl}</code>
        <button onClick={() => void navigator.clipboard?.writeText(mcpUrl)}>Copiar</button>
      </div>
      <h3 style={{ margin: "6px 0 0" }}>Aplicaciones conectadas</h3>
      <ErrorText error={list.error ?? revoke.error} />
      {list.data?.length === 0 && <span className="muted small">Ninguna todavía.</span>}
      {!!list.data?.length && (
        <table>
          <thead><tr><th>Aplicación</th><th className="hide-sm">Conectada</th><th>Último acceso</th><th /></tr></thead>
          <tbody>
            {list.data.map((c) => (
              <tr key={c.clientId}>
                <td>{c.name}</td>
                <td className="muted hide-sm">{fmt.date(c.connectedAt.slice(0, 10))}</td>
                <td className="muted">{c.lastUsedAt ? fmt.date(c.lastUsedAt.slice(0, 10)) : "—"}</td>
                <td><button className="ghost danger" onClick={() => confirm(`¿Quitar el acceso de ${c.name}?`) && revoke.mutate(c.clientId)}>Revocar</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
