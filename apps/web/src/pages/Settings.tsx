import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { AiStatus, User } from "@trainiq/client";
import { ATHLETE_TYPE_LABELS, ATHLETE_TYPES, GENDER_LABELS, GENDERS, ageOn, type AiLine, type AthleteType, type EmailDailyInput, type ProfilePatch, type ZoneKind } from "@trainiq/core";
import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router";
import { api } from "../api";
import { CalendarFeedCard } from "../components/CalendarFeedCard";
import { CerebroCard } from "../components/CerebroCard";
import { GarminCard } from "../components/GarminCard";
import { GearSettings } from "../components/GearSettings";
import { AlertSettingsForm, WeatherPlaceField } from "../components/Alerts";
import { FuelProductsSettings } from "../components/Fueling";
import { StravaCard } from "../components/StravaCard";
import { TrainerPlanCard } from "../components/TrainerPlanCard";
import { Avatar, logout } from "../components/Layout";
import { ListField, ListGroup, ListRow } from "../components/List";
import { NumberInput } from "../components/inputs";
import { ZoneSetEditor, ZonesOverview } from "../components/ZonesSettings";
import { ErrorText, Loading, Modal, fmt } from "../components/ui";
import { useResolvedTheme, useThemePref, type ThemePref } from "../theme";

const SECTIONS = [
  { id: "cuenta", label: "Cuenta" },
  { id: "metricas", label: "Métricas" },
  { id: "zonas", label: "Zonas" },
  { id: "material", label: "Material" },
  { id: "avituallamiento", label: "Avituallamiento" },
  { id: "garmin", label: "Conexiones" },
  { id: "avisos", label: "Avisos" },
  { id: "apariencia", label: "Apariencia" },
  { id: "ia", label: "IA" },
] as const;
type Section = (typeof SECTIONS)[number]["id"];

/**
 * Configuración en ventana flotante sobre la página en la que estabas (`state.background`).
 * Se cierra con ✕, Esc o pinchando fuera; si se entró por su URL, vuelve a Inicio.
 */
export function SettingsModal() {
  const navigate = useNavigate();
  const location = useLocation();
  const fromPage = !!(location.state as { background?: unknown } | null)?.background;
  return (
    <Modal title="Configuración" wide onClose={() => (fromPage ? navigate(-1) : navigate("/", { replace: true }))}>
      <SettingsPage />
    </Modal>
  );
}

/** Configuración con la misma estructura que la app: Cuenta, Métricas, Zonas, conexiones y avisos. */
function SettingsPage() {
  const me = useQuery({ queryKey: ["me"], queryFn: api.me.get });
  const [params, setSearchParams] = useSearchParams();
  const location = useLocation();
  // Cambiar de sección no apila historial ni pierde la página de debajo: ✕ vuelve a ella.
  const setParams = (p: Record<string, string>) => setSearchParams(p, { replace: true, state: location.state });
  const navigate = useNavigate();
  const section: Section = SECTIONS.some((x) => x.id === params.get("s")) ? (params.get("s") as Section) : "cuenta";
  const kind = params.get("k") as ZoneKind | null;
  const sport = params.get("d");
  if (me.isLoading) return <Loading />;
  if (!me.data) return <ErrorText error={me.error} />;
  return (
    <div className="stack" style={{ gap: 18 }}>
      <div className="settings">
        <nav className="settings-nav" aria-label="Secciones de configuración">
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
              <AvatarCard user={me.data} />
              <AccountForm user={me.data} />
              <ListGroup>
                <ListRow label="Cerrar sesión" tone="danger" onClick={() => logout(navigate)} />
              </ListGroup>
            </>
          )}
          {section === "avisos" && (
            <>
              <EmailDailyForm />
              <AlertSettingsForm />
            </>
          )}
          {section === "avituallamiento" && <FuelProductsSettings />}
          {section === "apariencia" && <AppearanceForm />}
          {section === "metricas" && <MetricsForm user={me.data} />}
          {section === "zonas" &&
            (kind && sport ? (
              <ZoneSetEditor key={`${kind}-${sport}`} user={me.data} kind={kind} sport={sport} onClose={() => setParams({ s: "zonas" })} />
            ) : (
              <ZonesOverview user={me.data} onOpen={(k, d) => setParams({ s: "zonas", k, d })} />
            ))}
          {section === "material" && <GearSettings />}
          {section === "garmin" && (
            <>
              <GarminCard />
              <StravaCard />
              <TrainerPlanCard />
              <CerebroCard />
              <CalendarFeedCard />
            </>
          )}
          {section === "ia" && (
            <>
              <AiSettings />
              <ConnectorCard />
              <TokensCard />
            </>
          )}
        </div>
      </div>
    </div>
  );
}

const THEME_OPTIONS: { id: ThemePref; label: string }[] = [
  { id: "system", label: "Sistema" },
  { id: "light", label: "Claro" },
  { id: "dark", label: "Oscuro" },
];

/** Tema de la web: el del sistema o uno fijo. Se guarda en este navegador. */
function AppearanceForm() {
  const [pref, setPref] = useThemePref();
  const resolved = useResolvedTheme();
  return (
    <ListGroup
      title="Apariencia"
      footer={pref === "system" ? `Sigue el modo del sistema (ahora, ${resolved === "dark" ? "oscuro" : "claro"}). Se guarda en este navegador.` : "Se guarda en este navegador."}
    >
      <div className="list-row">
        <span className="label">Tema</span>
        <span className="value">
          <span className="segmented" role="radiogroup" aria-label="Tema">
            {THEME_OPTIONS.map((o) => (
              <button key={o.id} type="button" role="radio" aria-checked={pref === o.id} className={pref === o.id ? "on" : ""} onClick={() => setPref(o.id)}>
                {o.label}
              </button>
            ))}
          </span>
        </span>
      </div>
    </ListGroup>
  );
}

function useSaveProfile() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (patch: ProfilePatch) => api.me.update(patch),
    onSuccess: (u) => {
      qc.setQueryData(["me"], u);
      for (const k of ["dashboard", "calendar", "workout", "activity", "weight"]) void qc.invalidateQueries({ queryKey: [k] });
    },
  });
}

/** Foto de perfil: se recorta al centro y se reduce a 256 px en el navegador antes de subirla. */
function AvatarCard({ user }: { user: User }) {
  const qc = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const done = () => qc.invalidateQueries({ queryKey: ["me"] });
  const upload = useMutation({ mutationFn: async (f: File) => api.me.setAvatar(await squareJpeg(f, 256)), onSuccess: done });
  const remove = useMutation({ mutationFn: api.me.removeAvatar, onSuccess: done });
  return (
    <div className="card avatar-card">
      <Avatar user={user} size={72} />
      <div className="stack" style={{ gap: 8 }}>
        <strong>{user.name}</strong>
        <div className="row">
          <button type="button" className="primary" disabled={upload.isPending} onClick={() => input.current?.click()}>
            {upload.isPending ? "Subiendo…" : user.avatar ? "Cambiar foto" : "Añadir foto"}
          </button>
          {user.avatar && <button type="button" className="ghost danger" disabled={remove.isPending} onClick={() => remove.mutate()}>Quitar</button>}
        </div>
        <ErrorText error={upload.error ?? remove.error} />
      </div>
      <input
        ref={input}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) upload.mutate(f);
          e.target.value = "";
        }}
      />
    </div>
  );
}

/** Recorta la imagen al cuadrado central y la devuelve como JPEG en data URL. */
async function squareJpeg(file: File, size: number): Promise<string> {
  const bmp = await createImageBitmap(file);
  const side = Math.min(bmp.width, bmp.height);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const g = canvas.getContext("2d");
  if (!g) throw new Error("No se pudo procesar la imagen");
  g.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, size, size);
  bmp.close();
  return canvas.toDataURL("image/jpeg", 0.85);
}

function AccountForm({ user }: { user: User }) {
  const pick = (u: User) => ({ name: u.name, timeZone: u.timeZone, gender: u.gender, athleteType: u.athleteType, birthDate: u.birthDate });
  const [f, setF] = useState(pick(user));
  useEffect(() => setF(pick(user)), [user]);
  const save = useSaveProfile();
  const savePlace = useSaveProfile();
  const dirty = JSON.stringify(f) !== JSON.stringify(pick(user));
  const age = f.birthDate ? ageOn(f.birthDate, new Date().toISOString().slice(0, 10)) : null;
  return (
    <form className="stack" style={{ gap: 22 }} onSubmit={(e) => { e.preventDefault(); save.mutate(f); }}>
      <ListGroup title="Perfil">
        <ListField label="Nombre"><input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></ListField>
        <ListRow label="Correo electrónico" value={user.email} />
      </ListGroup>
      <ListGroup title="Atleta" footer="Lo usa el coach para ajustar los planes y las recomendaciones.">
        <div className="list-row">
          <span className="label">Género</span>
          <span className="value">
            <span className="segmented" role="radiogroup" aria-label="Género">
              {GENDERS.map((g) => (
                <button key={g} type="button" role="radio" aria-checked={f.gender === g} className={f.gender === g ? "on" : ""} onClick={() => setF({ ...f, gender: f.gender === g ? null : g })}>
                  {GENDER_LABELS[g]}
                </button>
              ))}
            </span>
          </span>
        </div>
        <ListField label="Fecha de nacimiento">
          <input type="date" value={f.birthDate ?? ""} max={new Date().toISOString().slice(0, 10)} onChange={(e) => setF({ ...f, birthDate: e.target.value || null })} />
          {age != null && <span className="muted small" style={{ marginLeft: 8 }}>{age} años</span>}
        </ListField>
        <ListField label="Tipo de atleta">
          <select value={f.athleteType ?? ""} onChange={(e) => setF({ ...f, athleteType: (e.target.value || null) as AthleteType | null })}>
            <option value="">Sin indicar</option>
            {ATHLETE_TYPES.map((t) => <option key={t} value={t}>{ATHLETE_TYPE_LABELS[t]}</option>)}
          </select>
        </ListField>
      </ListGroup>
      <ListGroup title="Región" footer="Las fechas del calendario usan tu zona horaria.">
        <ListField label="Zona horaria"><input value={f.timeZone} onChange={(e) => setF({ ...f, timeZone: e.target.value })} /></ListField>
        <ListRow label="Unidades" value="Métrica" />
      </ListGroup>
      <WeatherPlaceField value={user.weatherPlace} onChange={(p) => savePlace.mutate({ weatherPlace: p })} />
      <ErrorText error={savePlace.error} />
      <SaveBar dirty={dirty} save={save} />
    </form>
  );
}

/** Avisos: el correo diario con el entreno del día (las notificaciones push están en la app). */
function EmailDailyForm() {
  const qc = useQueryClient();
  const st = useQuery({ queryKey: ["email-daily"], queryFn: api.emailDaily.get });
  const [f, setF] = useState<EmailDailyInput | null>(null);
  const base = st.data ? { enabled: st.data.enabled, time: st.data.time, address: st.data.address, includeYesterday: st.data.includeYesterday } : null;
  useEffect(() => {
    if (base) setF(base);
  }, [st.data]);
  const save = useMutation({ mutationFn: (v: EmailDailyInput) => api.emailDaily.update(v), onSuccess: (r) => qc.setQueryData(["email-daily"], r) });
  const test = useMutation({ mutationFn: api.emailDaily.test });
  if (st.isLoading || !f || !st.data) return st.error ? <ErrorText error={st.error} /> : <Loading />;
  const dirty = JSON.stringify(f) !== JSON.stringify(base);
  const off = !st.data.available;
  return (
    <form className="stack" style={{ gap: 22 }} onSubmit={(e) => { e.preventDefault(); save.mutate({ ...f, address: f.address?.trim() || null }); }}>
      <ListGroup
        title="Correo diario"
        footer={off ? "El servidor todavía no tiene configurado el envío de correo." : "Cada mañana te llega el entreno del día con sus series y objetivos, y un resumen de lo de ayer."}
      >
        <label className="list-row">
          <span className="label">Enviarme el entreno del día</span>
          <span className="value"><input type="checkbox" className="switch" checked={f.enabled} disabled={off} onChange={(e) => setF({ ...f, enabled: e.target.checked })} /></span>
        </label>
        {f.enabled && (
          <>
            <ListField label="Hora"><input type="time" value={f.time} onChange={(e) => setF({ ...f, time: e.target.value })} /></ListField>
            <ListField label="Enviar a"><input type="email" placeholder={st.data.accountEmail} value={f.address ?? ""} onChange={(e) => setF({ ...f, address: e.target.value || null })} /></ListField>
            <label className="list-row">
              <span className="label">Incluir el resumen de ayer</span>
              <span className="value"><input type="checkbox" className="switch" checked={f.includeYesterday} onChange={(e) => setF({ ...f, includeYesterday: e.target.checked })} /></span>
            </label>
          </>
        )}
      </ListGroup>
      <div className="row">
        <button className="primary" disabled={!dirty || save.isPending}>Guardar</button>
        <button type="button" className="ghost" disabled={off || test.isPending} onClick={() => test.mutate()}>Enviarme uno de prueba</button>
        {save.isSuccess && !dirty && <span className="small" style={{ color: "var(--ok)" }}>Guardado</span>}
        {test.data && <span className="small" style={{ color: "var(--ok)" }}>Enviado a {test.data.to}</span>}
        <ErrorText error={save.error ?? test.error} />
      </div>
      <ListGroup title="Notificaciones" footer="Los avisos en el móvil se activan desde la app de iOS, en Configuración › Avisos.">
        <ListRow label="Notificaciones push" value="En la app" />
      </ListGroup>
    </form>
  );
}

/** Métricas corporales: peso y pulsos de reposo y máximo (los umbrales están en Zonas). */
function MetricsForm({ user }: { user: User }) {
  const location = useLocation();
  const pick = (u: User) => ({ weightKg: u.weightKg, heightCm: u.heightCm ?? null, restHr: u.restHr, maxHr: u.maxHr });
  const [f, setF] = useState(pick(user));
  useEffect(() => setF(pick(user)), [user]);
  const save = useSaveProfile();
  const dirty = JSON.stringify(f) !== JSON.stringify(pick(user));
  return (
    <form className="stack" style={{ gap: 22 }} onSubmit={(e) => { e.preventDefault(); save.mutate(f); }}>
      <ListGroup title="Cuerpo" footer={<>El peso se usa para los W/kg y se actualiza con cada pesaje. La altura, para el IMC y la composición corporal.</>}>
        <ListField label="Peso" suffix="kg"><NumberInput step={0.01} value={f.weightKg} onChange={(v) => setF({ ...f, weightKg: v })} /></ListField>
        <ListField label="Altura" suffix="cm"><NumberInput min={100} max={230} value={f.heightCm} onChange={(v) => setF({ ...f, heightCm: v })} /></ListField>
      </ListGroup>
      <ListGroup title="Frecuencia cardíaca" footer={<>La FC umbral y los umbrales de potencia y ritmo están en <Link to="?s=zonas" replace state={location.state}>Zonas</Link>.</>}>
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

/** Atleta IA: interruptor, modelo para analizar y para planificar (con su coste), consumo y clave. */
function AiSettings() {
  const qc = useQueryClient();
  const st = useQuery({ queryKey: ["ai-status"], queryFn: api.ai.status });
  const set = (r: AiStatus) => qc.setQueryData(["ai-status"], r);
  const toggle = useMutation({ mutationFn: api.ai.setEnabled, onSuccess: set });
  const models = useMutation({ mutationFn: api.ai.setModels, onSuccess: set });
  const [key, setKey] = useState("");
  const saveKey = useMutation({ mutationFn: () => api.ai.setKey(key), onSuccess: (r) => (set(r), setKey("")) });
  const removeKey = useMutation({ mutationFn: api.ai.removeKey, onSuccess: set });
  if (!st.data) return st.error ? <ErrorText error={st.error} /> : <Loading />;
  const s = st.data;
  const usd = (n: number) => `${n.toFixed(2).replace(".", ",")} $`;
  const k = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(n >= 100_000 ? 0 : 1).replace(".", ",")} k` : String(n));
  const options = (task: "analyses" | "plans") =>
    s.models.map((m) => <option key={m.line} value={m.line}>{m.label} · ~{usd(m[task])}/mes · {m.hint}</option>);
  const priceUnknown = s.models.filter((m) => !m.priceKnown && (m.line === s.analysisLine || m.line === s.planLine)).map((m) => m.label);
  return (
    <div className="stack" style={{ gap: 22 }}>
      <ListGroup
        title="Atleta IA"
        footer="Analiza tu forma, tu semana y cada actividad, planifica la semana y añade un consejo al correo diario. Usa tus datos de Trainiq y tu cerebro."
      >
        <label className="list-row">
          <span className="label">Análisis con IA</span>
          <span className="value"><input type="checkbox" className="switch" checked={s.enabled} disabled={!s.available || toggle.isPending} onChange={(e) => toggle.mutate(e.target.checked)} /></span>
        </label>
        <ListRow label="Clave" value={s.keySource === "own" ? "La tuya" : s.keySource === "server" ? "La del servidor" : "Falta tu clave"} />
      </ListGroup>

      <ListGroup
        title="Modelos y coste"
        footer={`Estimación con un uso normal: una actividad, la forma y el consejo del correo al día, la semana y una propuesta por semana. Con estos modelos: ~${usd(s.estimate.total)} al mes. Cuando Anthropic saca un modelo nuevo de la familia que eliges, se usa solo.${priceUnknown.length ? ` ${priceUnknown.join(" y ")}: coste calculado con el precio del modelo anterior.` : ""}`}
      >
        <ListField label="Para analizar">
          <select value={s.analysisLine} disabled={models.isPending} onChange={(e) => models.mutate({ analysisModel: e.target.value as AiLine })}>{options("analyses")}</select>
        </ListField>
        <ListField label="Para planificar">
          <select value={s.planLine} disabled={models.isPending} onChange={(e) => models.mutate({ planModel: e.target.value as AiLine })}>{options("plans")}</select>
        </ListField>
        <ListRow label="Estimación al mes" value={<strong>~{usd(s.estimate.total)}</strong>} />
      </ListGroup>

      <ListGroup title="Este mes">
        <ListRow label="Gastado" value={`${usd(s.month.costUsd)} · ${s.month.calls} llamadas${s.month.plans ? ` · ${s.month.plans} propuestas` : ""}`} />
        <ListRow label="A este ritmo" value={`~${usd(s.month.projectedUsd)} a fin de mes`} />
        <ListRow label="Tokens" value={`${k(s.month.inputTokens + s.month.cacheReadTokens + s.month.cacheWriteTokens)} de entrada · ${k(s.month.outputTokens)} de salida`} />
        <ListRow label="Últimas 24 h" value={`${s.last24h} de ${s.dailyLimit}`} />
      </ListGroup>

      <ListGroup
        title="Tu clave de la API de Anthropic"
        footer={
          <>
            Cada atleta usa su propia clave y paga su consumo. Créala en <strong>platform.claude.com</strong>: Settings → Workspaces → un workspace → API
            Keys. Añade saldo y pon un límite mensual. Se guarda cifrada en Trainiq y nunca se muestra. Tu suscripción de Claude no sirve aquí; sí en «Con Claude».
          </>
        }
      >
        {s.hasOwnKey ? (
          <ListRow label="Clave guardada" value={<button className="ghost danger small" disabled={removeKey.isPending} onClick={() => removeKey.mutate()}>Quitar</button>} />
        ) : (
          <div className="list-row" style={{ gap: 8 }}>
            <input type="password" autoComplete="off" placeholder="sk-ant-…" value={key} onChange={(e) => setKey(e.target.value)} style={{ flex: 1, minWidth: 0 }} />
            <button className="primary small" disabled={key.length < 20 || saveKey.isPending} onClick={() => saveKey.mutate()}>
              {saveKey.isPending ? "Comprobando…" : "Guardar"}
            </button>
          </div>
        )}
      </ListGroup>
      <ErrorText error={toggle.error ?? models.error ?? saveKey.error ?? removeKey.error} />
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
