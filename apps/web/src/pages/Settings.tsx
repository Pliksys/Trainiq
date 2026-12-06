import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { User } from "@trainiq/client";
import type { ProfilePatch, ZoneKind } from "@trainiq/core";
import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { api } from "../api";
import { CerebroCard } from "../components/CerebroCard";
import { GarminCard } from "../components/GarminCard";
import { StravaCard } from "../components/StravaCard";
import { TrainerPlanCard } from "../components/TrainerPlanCard";
import { logout } from "../components/Layout";
import { ListField, ListGroup, ListRow } from "../components/List";
import { NumberInput } from "../components/inputs";
import { ZoneSetEditor, ZonesOverview } from "../components/ZonesSettings";
import { ErrorText, Loading, fmt } from "../components/ui";

const SECTIONS = [
  { id: "cuenta", label: "Cuenta" },
  { id: "metricas", label: "Métricas" },
  { id: "zonas", label: "Zonas" },
  { id: "garmin", label: "Conexiones" },
  { id: "ia", label: "IA (MCP)" },
] as const;
type Section = (typeof SECTIONS)[number]["id"];

/** Ajustes con la misma estructura que la app: Cuenta, Métricas, Zonas y conexiones. */
export function SettingsPage() {
  const me = useQuery({ queryKey: ["me"], queryFn: api.me.get });
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const section: Section = SECTIONS.some((x) => x.id === params.get("s")) ? (params.get("s") as Section) : "cuenta";
  const kind = params.get("k") as ZoneKind | null;
  const sport = params.get("d");
  if (me.isLoading) return <Loading />;
  if (!me.data) return <ErrorText error={me.error} />;
  return (
    <div className="stack" style={{ gap: 18 }}>
      <h1 style={{ marginBottom: 0 }}>Ajustes</h1>
      <div className="settings">
        <nav className="settings-nav" aria-label="Secciones de ajustes">
          {SECTIONS.map((x) => (
            <button key={x.id} className={section === x.id ? "active" : ""} aria-current={section === x.id ? "page" : undefined} onClick={() => setParams({ s: x.id })}>
              {x.label}
            </button>
          ))}
          <span className="muted small version">Trainiq {__APP_VERSION__}</span>
        </nav>
        <div className="stack" style={{ gap: 22, minWidth: 0 }}>
          {section === "cuenta" && (
            <>
              <AccountForm user={me.data} />
              <ListGroup>
                <ListRow label="Cerrar sesión" tone="danger" onClick={() => logout(navigate)} />
              </ListGroup>
            </>
          )}
          {section === "metricas" && <MetricsForm user={me.data} />}
          {section === "zonas" &&
            (kind && sport ? (
              <ZoneSetEditor key={`${kind}-${sport}`} user={me.data} kind={kind} sport={sport} onClose={() => setParams({ s: "zonas" })} />
            ) : (
              <ZonesOverview user={me.data} onOpen={(k, d) => setParams({ s: "zonas", k, d })} />
            ))}
          {section === "garmin" && (
            <>
              <GarminCard />
              <StravaCard />
              <TrainerPlanCard />
              <CerebroCard />
            </>
          )}
          {section === "ia" && (
            <>
              <ConnectorCard />
              <TokensCard />
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function useSaveProfile() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (patch: ProfilePatch) => api.me.update(patch),
    onSuccess: (u) => {
      qc.setQueryData(["me"], u);
      for (const k of ["dashboard", "calendar", "workout", "activity"]) void qc.invalidateQueries({ queryKey: [k] });
    },
  });
}

function AccountForm({ user }: { user: User }) {
  const [name, setName] = useState(user.name);
  const [timeZone, setTimeZone] = useState(user.timeZone);
  useEffect(() => {
    setName(user.name);
    setTimeZone(user.timeZone);
  }, [user]);
  const save = useSaveProfile();
  const dirty = name !== user.name || timeZone !== user.timeZone;
  return (
    <form className="stack" style={{ gap: 22 }} onSubmit={(e) => { e.preventDefault(); save.mutate({ name, timeZone }); }}>
      <ListGroup title="Perfil">
        <ListField label="Nombre"><input value={name} onChange={(e) => setName(e.target.value)} /></ListField>
        <ListRow label="Correo electrónico" value={user.email} />
        <ListField label="Zona horaria"><input value={timeZone} onChange={(e) => setTimeZone(e.target.value)} /></ListField>
      </ListGroup>
      <ListGroup title="Ajustes" footer="Las fechas del calendario usan tu zona horaria.">
        <ListRow label="Unidades" value="Métrica" />
      </ListGroup>
      <SaveBar dirty={dirty} save={save} />
    </form>
  );
}

/** Métricas corporales: peso y pulsos de reposo y máximo (los umbrales están en Zonas). */
function MetricsForm({ user }: { user: User }) {
  const pick = (u: User) => ({ weightKg: u.weightKg, restHr: u.restHr, maxHr: u.maxHr });
  const [f, setF] = useState(pick(user));
  useEffect(() => setF(pick(user)), [user]);
  const save = useSaveProfile();
  const dirty = JSON.stringify(f) !== JSON.stringify(pick(user));
  return (
    <form className="stack" style={{ gap: 22 }} onSubmit={(e) => { e.preventDefault(); save.mutate(f); }}>
      <ListGroup title="Cuerpo" footer="El peso se usa para los W/kg.">
        <ListField label="Peso" suffix="kg"><NumberInput step={0.1} value={f.weightKg} onChange={(v) => setF({ ...f, weightKg: v })} /></ListField>
      </ListGroup>
      <ListGroup title="Frecuencia cardíaca" footer={<>La FC umbral y los umbrales de potencia y ritmo están en <Link to="?s=zonas">Zonas</Link>.</>}>
        <ListField label="FC en reposo" suffix="ppm"><NumberInput value={f.restHr} onChange={(v) => setF({ ...f, restHr: v })} /></ListField>
        <ListField label="FC máxima" suffix="ppm"><NumberInput value={f.maxHr} onChange={(v) => setF({ ...f, maxHr: v })} /></ListField>
      </ListGroup>
      <SaveBar dirty={dirty} save={save} />
    </form>
  );
}

function SaveBar({ dirty, save }: { dirty: boolean; save: { isPending: boolean; isSuccess: boolean; error: unknown } }) {
  return (
    <div className="row">
      <button className="primary" disabled={!dirty || save.isPending}>Guardar</button>
      {save.isSuccess && !dirty && <span className="small" style={{ color: "var(--ok)" }}>Guardado</span>}
      <ErrorText error={save.error} />
    </div>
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
