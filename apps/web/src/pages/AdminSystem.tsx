import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { AdminConnection, AdminJob, AdminSummary, ConnectionService, ConnectionState } from "@trainiq/client";
import { Fragment, useState } from "react";
import { api } from "../api";
import { agoLabel, bytesLabel, whenLabel } from "../components/adminFormat";
import { Icon } from "../components/Icon";
import { ErrorText, Loading } from "../components/ui";

/** Admin › Conexiones, Sistema y Registro (ver Admin.tsx). */

const SERVICE_LABELS: Record<ConnectionService, string> = { garmin: "Garmin", trainerplan: "TrainerPlan", strava: "Strava", mapride: "MapRide" };
const STATE_LABELS: Record<ConnectionState, string> = { ok: "Al día", stale: "Atrasada", reauth: "Sesión caducada", error: "Error" };

function Dot({ tone, children }: { tone: "ok" | "warn" | "error" | "muted"; children: React.ReactNode }) {
  return (
    <span className={`st st-${tone}`}>
      <i />
      {children}
    </span>
  );
}
const toneOf = (s: ConnectionState) => (s === "ok" ? "ok" : s === "error" ? "error" : "warn") as "ok" | "warn" | "error";

// --- Conexiones --------------------------------------------------------------

type Filter = "all" | "problems" | ConnectionService;

export function ConnectionsTab() {
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ["admin", "connections"], queryFn: api.admin.connections });
  const summary = useQuery({ queryKey: ["admin", "summary"], queryFn: api.admin.summary });
  const [filter, setFilter] = useState<Filter | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ key: string; text: string; ok: boolean } | null>(null);
  const keyOf = (c: AdminConnection) => `${c.userId}:${c.service}`;
  const retry = useMutation({
    mutationFn: (c: AdminConnection) => api.admin.retrySync(c.userId, c.service as "garmin" | "trainerplan"),
    onSuccess: (r, c) => {
      setNotice({ key: keyOf(c), text: r.summary, ok: r.ok });
      void qc.invalidateQueries({ queryKey: ["admin"] });
    },
  });
  const notify = useMutation({
    mutationFn: (c: AdminConnection) => api.admin.notifyReconnect(c.userId, c.service as "garmin" | "trainerplan"),
    onSuccess: (r, c) => setNotice({ key: keyOf(c), text: `Aviso enviado a ${r.to}.`, ok: true }),
  });
  if (list.isPending) return <Loading />;
  if (!list.data) return <ErrorText error={list.error} />;
  const rows = list.data;
  const problems = rows.filter((r) => r.problem).length;
  const current: Filter = filter ?? (problems ? "problems" : "all");
  const shown = rows.filter((r) => current === "all" || (current === "problems" ? r.problem : r.service === current));
  const services = (["garmin", "trainerplan", "strava", "mapride"] as const).map((s) => ({ s, all: rows.filter((r) => r.service === s) }));

  return (
    <div className="stack">
      <div className="admin-sums">
        {services.map(({ s, all }) => {
          const bad = all.filter((r) => r.problem);
          return (
            <button key={s} type="button" className={`admin-sum${current === s ? " on" : ""}`} onClick={() => setFilter(current === s ? "all" : s)}>
              <span className="muted small">{SERVICE_LABELS[s]}</span>
              <b>{all.length}</b>
              {all.length === 0 ? <span className="muted small">nadie conectado</span> : bad.length ? <Dot tone="warn">{bad.length} con problemas</Dot> : <Dot tone="ok">todo bien</Dot>}
            </button>
          );
        })}
      </div>
      <div className="row">
        <div className="segmented">
          <button type="button" className={current === "problems" ? "on" : ""} onClick={() => setFilter("problems")}>Con problemas · {problems}</button>
          <button type="button" className={current === "all" ? "on" : ""} onClick={() => setFilter("all")}>Todas · {rows.length}</button>
        </div>
      </div>
      <ErrorText error={retry.error ?? notify.error} />
      <div className="card" style={{ padding: 0 }}>
        {shown.length === 0 ? (
          <p className="muted" style={{ padding: 16, margin: 0 }}>{current === "problems" ? "Ninguna conexión con problemas: todo se está sincronizando bien." : "Nadie tiene conectado este servicio."}</p>
        ) : (
          <div className="table-scroll">
            <table className="admin-table users">
              <thead><tr><th>Usuario</th><th>Servicio</th><th>Estado</th><th className="hide-sm">Última sincronización</th><th className="hide-sm">Detalle</th><th /></tr></thead>
              <tbody>
                {shown.map((c) => {
                  const k = keyOf(c);
                  const canNotify = (c.state === "reauth" || c.state === "error") && (c.service === "garmin" || c.service === "trainerplan") && summary.data?.mail;
                  return (
                    <Fragment key={k}>
                      <tr>
                        <td><b>{c.userName}</b>{c.account && <div className="muted small">{c.account}</div>}</td>
                        <td>{SERVICE_LABELS[c.service]}</td>
                        <td><Dot tone={toneOf(c.state)}>{STATE_LABELS[c.state]}</Dot></td>
                        <td className="hide-sm">{agoLabel(c.lastSyncAt)}</td>
                        <td className="hide-sm admin-detail">
                          {c.lastError ? <span className="error">{c.lastError}</span> : <span className="muted">{c.detail}</span>}
                          {c.state === "reauth" && <div className="muted small">Reintentar no lo arregla: tiene que volver a conectarlo en Configuración.</div>}
                          {notice?.key === k && <div className={`small ${notice.ok ? "admin-ok" : "error"}`}>{notice.text}</div>}
                        </td>
                        <td className="admin-actions">
                          {c.retry && <button type="button" className="small" onClick={() => setOpen(open === k ? null : k)}>{open === k ? "Ocultar registro" : "Ver registro"}</button>}
                          {canNotify && <button type="button" className="small" disabled={notify.isPending} onClick={() => notify.mutate(c)}><Icon name="mail" />Avisar</button>}
                          {c.retry && (
                            <button type="button" className="small" disabled={retry.isPending} onClick={() => retry.mutate(c)}>
                              <Icon name="sync" />
                              {retry.isPending && retry.variables && keyOf(retry.variables) === k ? "Sincronizando…" : "Reintentar"}
                            </button>
                          )}
                        </td>
                      </tr>
                      {open === k && (
                        <tr className="admin-sub">
                          <td colSpan={6}><SyncHistory userId={c.userId} service={c.service as "garmin" | "trainerplan"} /></td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <p className="muted small" style={{ margin: 0 }}>
        Atrasada: más de 24 h sin sincronizar. «Reintentar» lanza la misma sincronización que el botón del usuario. Strava solo avisa de actividades nuevas y MapRide lee los entrenos: no se reintentan.
      </p>
    </div>
  );
}

function SyncHistory({ userId, service }: { userId: string; service: "garmin" | "trainerplan" }) {
  const runs = useQuery({ queryKey: ["admin", "sync-runs", userId, service], queryFn: () => api.admin.syncRuns(userId, service) });
  if (runs.isPending) return <Loading />;
  if (!runs.data?.length) return <span className="muted small">Aún no hay sincronizaciones guardadas (se guardan desde la 0.44.0).</span>;
  return (
    <div className="admin-runs">
      {runs.data.map((r) => (
        <div key={r.id} className="admin-run">
          <Dot tone={r.ok ? "ok" : "error"}>{whenLabel(r.at)}</Dot>
          <span className={r.ok ? "" : "error"}>{r.ok ? r.summary : (r.error ?? "Error")}</span>
          {r.durationMs != null && <span className="muted small">{(r.durationMs / 1000).toLocaleString("es-ES", { maximumFractionDigits: 1 })} s</span>}
        </div>
      ))}
    </div>
  );
}

// --- Sistema -----------------------------------------------------------------

const DAY = 86_400_000;

function jobTone(j: AdminJob): { tone: "ok" | "warn" | "error" | "muted"; label: string } {
  if (j.lastErrorAt && Date.now() - new Date(j.lastErrorAt).getTime() < DAY) return { tone: "error", label: "Con errores" };
  if (!j.lastRunAt) return { tone: "muted", label: "Aún no ha pasado" };
  return { tone: "ok", label: "Bien" };
}

export function SystemTab() {
  const s = useQuery({ queryKey: ["admin", "summary"], queryFn: api.admin.summary });
  const sys = useQuery({ queryKey: ["admin", "system"], queryFn: api.admin.system });
  if (sys.isPending || s.isPending) return <Loading />;
  if (!sys.data || !s.data) return <ErrorText error={sys.error ?? s.error} />;
  const { jobs, backups, activity, tests } = sys.data;
  const started = jobs[0]?.startedAt;
  const weeks = lastWeeks(activity.weeks, 8);
  const maxWeek = Math.max(1, ...weeks.map((w) => w.n));
  return (
    <div className="admin-sys">
      <div className="admin-col">
        <div className="card admin-jobs">
          <h2 style={{ marginBottom: 2 }}>Tareas programadas</h2>
          <p className="muted small" style={{ margin: "0 0 6px" }}>{started ? `Desde el último arranque del servidor (${whenLabel(started)}).` : "Ninguna tarea programada en este servidor."}</p>
          {jobs.map((j) => {
            const t = jobTone(j);
            return (
              <div key={j.id} className="admin-job">
                <div><b>{j.label}</b><div className="muted small">{j.every}</div></div>
                <Dot tone={t.tone}>{t.label}</Dot>
                <div className="muted small" style={{ textAlign: "right" }}>
                  {j.lastRunAt ? agoLabel(j.lastRunAt) : "—"}
                  {j.lastResult && <div>{j.lastResult}</div>}
                  {(j.id === "email" || j.id === "push") && j.todayCount > 0 && <div>{j.todayCount} hoy</div>}
                </div>
                {t.tone === "error" && <div className="error small admin-job-err">{agoLabel(j.lastErrorAt)}: {j.lastError}</div>}
              </div>
            );
          })}
        </div>

        <TestsCard mail={tests.mail} push={tests.push} devices={tests.pushDevices} email={tests.email} />
        <MovekitCard />
        <StatusCard summary={s.data} push={tests.push} />
      </div>
      <div className="admin-col">
        <div className="card">
          <h2>Copia de seguridad</h2>
          {backups.late && (
            <div className="admin-warn small">
              {backups.lastOk ? `La última copia buena es de ${whenLabel(backups.lastOk.at)}: más de un día sin copia.` : "Aún no se ha apuntado ninguna copia buena."}
            </div>
          )}
          {backups.lastOk ? (
            <dl className="admin-kv">
              <dt>Última buena</dt><dd>{whenLabel(backups.lastOk.at)}</dd>
              <dt>Tamaño</dt><dd>{bytesLabel(backups.lastOk.sizeBytes)}</dd>
              <dt>Duración</dt><dd>{backups.lastOk.durationS != null ? `${backups.lastOk.durationS} s` : "—"}</dd>
              {backups.last && !backups.last.ok && (<><dt>Último intento</dt><dd className="error">{whenLabel(backups.last.at)}: {backups.last.error ?? "falló"}</dd></>)}
            </dl>
          ) : (
            <p className="muted small" style={{ margin: 0 }}>Las copias las apunta la tarea de copia del clúster al terminar cada noche.</p>
          )}
          {backups.recent.length > 0 && (
            <>
              <div className="admin-bars small-bars" aria-label="Últimas copias">
                {[...backups.recent].reverse().map((b) => (
                  <div key={b.id} title={`${whenLabel(b.at)} · ${b.ok ? bytesLabel(b.sizeBytes) : (b.error ?? "falló")}`} className={b.ok ? "" : "bad"} style={{ height: b.ok ? "100%" : "35%" }} />
                ))}
              </div>
              <p className="muted small" style={{ margin: "4px 0 0" }}>Últimas {backups.recent.length} copias; en rojo, las que fallaron. Restaurar sigue siendo a mano.</p>
            </>
          )}
        </div>

        <div className="card">
          <h2>Actividad</h2>
          <div className="admin-sums" style={{ marginBottom: 8 }}>
            <div className="admin-sum"><span className="muted small">Activos 7 días</span><b>{activity.active7}</b></div>
            <div className="admin-sum"><span className="muted small">Activos 30 días</span><b>{activity.active30}</b></div>
            <div className="admin-sum"><span className="muted small">Actividades esta semana</span><b>{weeks.at(-1)?.n ?? 0}</b></div>
          </div>
          {(
            <>
              <div className="admin-bars">
                {weeks.map((w) => <div key={w.week} title={`Semana del ${whenLabel(w.week, false)}: ${w.n}`} style={{ height: `${(w.n / maxWeek) * 100}%` }} />)}
              </div>
              <div className="admin-bars-labels">{weeks.map((w) => <span key={w.week}>{new Date(`${w.week}T12:00:00`).toLocaleDateString("es-ES", { day: "numeric", month: "short" })}</span>)}</div>
            </>
          )}
          <p className="muted small" style={{ margin: "6px 0 0" }}>Usuarios que han entrado y actividades subidas por semana, entre todos. Solo recuentos.</p>
        </div>

      </div>
    </div>
  );
}

function StatusCard({ summary, push }: { summary: AdminSummary; push: boolean }) {
  return (
      <div className="card">
        <h2>Estado</h2>
        <dl className="admin-kv">
          <dt>Registro</dt>
          <dd>{summary.signup === "invite" ? <span className="tag prio-A">Solo por invitación</span> : <span className="tag t-warn">Abierto a cualquiera</span>}</dd>
          <dt>Envío de correos</dt>
          <dd>{summary.mail ? <span className="tag t-ok">Configurado</span> : <span className="tag t-warn">Sin configurar</span>}</dd>
          <dt>Avisos push</dt>
          <dd>{push ? <span className="tag t-ok">Activos</span> : <span className="tag t-warn">Desactivados</span>}</dd>
          <dt>Versión</dt>
          <dd>{__APP_VERSION__}</dd>
          <dt>Usuarios</dt>
          <dd>{summary.users}</dd>
          <dt>Invitaciones pendientes</dt>
          <dd>{summary.pendingInvitations}{summary.expiredInvitations > 0 && <span className="muted"> · {summary.expiredInvitations} caducadas</span>}</dd>
        </dl>
      </div>
  );
}

/** Las últimas `n` semanas (lunes a lunes) hasta la actual, con 0 en las que no hubo nada. */
function lastWeeks(rows: { week: string; n: number }[], n: number) {
  const by = new Map(rows.map((r) => [r.week, r.n]));
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  const out: { week: string; n: number }[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const w = new Date(d.getTime() - i * 7 * DAY);
    const key = `${w.getFullYear()}-${String(w.getMonth() + 1).padStart(2, "0")}-${String(w.getDate()).padStart(2, "0")}`;
    out.push({ week: key, n: by.get(key) ?? 0 });
  }
  return out;
}

/** Prueba temporal de los vídeos 3D de MoveKit, solo para la cuenta que la activa. */
function MovekitCard() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["admin", "movekit-preview"], queryFn: api.admin.movekitPreview });
  const save = useMutation({
    mutationFn: (on: boolean) => api.admin.setMovekitPreview(on),
    onSuccess: (r) => {
      qc.setQueryData(["admin", "movekit-preview"], r);
      for (const k of ["exercises", "exercise", "exercise-catalog"]) void qc.invalidateQueries({ queryKey: [k] });
    },
  });
  return (
    <div className="card stack" style={{ gap: 10 }}>
      <h2 style={{ marginBottom: 0 }}>Vídeos 3D de MoveKit</h2>
      <label className="row small" style={{ gap: 8 }}>
        <input type="checkbox" checked={q.data?.enabled ?? false} disabled={!q.data || save.isPending} onChange={(e) => save.mutate(e.target.checked)} />
        Ver las vistas previas en la ficha de los ejercicios
      </label>
      <p className="muted small" style={{ margin: 0 }}>
        Solo las ves tú, para decidir si se compra el pack. Llevan marca de agua: su licencia no permite dejarlas puestas para los usuarios.
      </p>
      <ErrorText error={q.error ?? save.error} />
    </div>
  );
}

function TestsCard({ mail, push, devices, email }: { mail: boolean; push: boolean; devices: number; email: string | null }) {
  const qc = useQueryClient();
  const [to, setTo] = useState("");
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const done = (text: string) => {
    setResult({ ok: true, text });
    void qc.invalidateQueries({ queryKey: ["admin", "events"] });
  };
  const fail = (e: unknown) => setResult({ ok: false, text: e instanceof Error ? e.message : String(e) });
  const testEmail = useMutation({ mutationFn: () => api.admin.testEmail(to || null), onSuccess: (r) => done(`Correo de prueba enviado a ${r.to}.`), onError: fail });
  const testPush = useMutation({
    mutationFn: api.admin.testPush,
    onSuccess: (r) => done(r.sent ? `Push enviado a ${r.sent} dispositivo${r.sent === 1 ? "" : "s"}.` : "No hay ningún iPhone tuyo registrado para avisos."),
    onError: fail,
  });
  return (
    <div className="card stack" style={{ gap: 10 }}>
      <div>
        <h2 style={{ marginBottom: 2 }}>Pruebas</h2>
        <p className="muted small" style={{ margin: 0 }}>Para comprobar el correo y los avisos sin esperar al día siguiente.</p>
      </div>
      <div className="row" style={{ gap: 8, flexWrap: "nowrap" }}>
        <input type="email" value={to} onChange={(e) => setTo(e.target.value)} placeholder={email ?? "correo"} style={{ flex: 1, minWidth: 0 }} disabled={!mail} />
        <button type="button" disabled={!mail || testEmail.isPending} onClick={() => testEmail.mutate()}>
          <Icon name="mail" />
          {testEmail.isPending ? "Enviando…" : "Enviar correo de prueba"}
        </button>
      </div>
      <div className="row" style={{ gap: 8 }}>
        <button type="button" disabled={!push || testPush.isPending} onClick={() => testPush.mutate()}>{testPush.isPending ? "Enviando…" : "Enviarme un push de prueba"}</button>
        <span className="muted small">{push ? `${devices} iPhone${devices === 1 ? "" : "s"} registrado${devices === 1 ? "" : "s"}` : "Avisos push desactivados"}</span>
      </div>
      {!mail && <span className="muted small">El servidor no tiene correo configurado.</span>}
      {result && <div className={`small ${result.ok ? "admin-ok" : "error"}`} role="status">{result.text}</div>}
    </div>
  );
}

// --- Registro ----------------------------------------------------------------

const ACTION_LABELS: Record<string, string> = {
  "invitation.create": "Invitación creada",
  "invitation.resend": "Invitación reenviada",
  "invitation.revoke": "Invitación anulada",
  "user.role": "Cambio de rol",
  "user.password_reset": "Enlace de contraseña",
  "user.delete": "Cuenta borrada",
  "sync.retry": "Sincronización reintentada",
  "sync.notify": "Aviso para volver a conectar",
  "test.email": "Correo de prueba",
  "test.push": "Push de prueba",
};

export function EventsTab() {
  const ev = useQuery({ queryKey: ["admin", "events"], queryFn: api.admin.events });
  if (ev.isPending) return <Loading />;
  if (!ev.data) return <ErrorText error={ev.error} />;
  return (
    <>
      <div className="card" style={{ padding: 0 }}>
        {ev.data.length === 0 ? (
          <p className="muted" style={{ padding: 16, margin: 0 }}>Aún no hay acciones de admin. Aquí saldrán las invitaciones, los cambios de rol, las cuentas borradas y las pruebas.</p>
        ) : (
          <div className="table-scroll">
            <table className="admin-table users">
              <thead><tr><th>Cuándo</th><th>Acción</th><th>A quién</th><th className="hide-sm">Detalle</th><th className="hide-sm">Admin</th></tr></thead>
              <tbody>
                {ev.data.map((e) => (
                  <tr key={e.id}>
                    <td style={{ whiteSpace: "nowrap" }}>{whenLabel(e.at)}</td>
                    <td className={e.action === "user.delete" ? "error" : ""}>{ACTION_LABELS[e.action] ?? e.action}</td>
                    <td>{e.target ?? <span className="muted">—</span>}</td>
                    <td className="hide-sm muted">{e.detail}</td>
                    <td className="hide-sm">{e.actorName}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <p className="muted small" style={{ margin: 0 }}>Las últimas 200 acciones, desde la 0.44.0.</p>
    </>
  );
}
