import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { AdminUser, Invitation, InvitationStatus } from "@trainiq/client";
import { useEffect, useRef, useState } from "react";
import { Navigate, useSearchParams } from "react-router";
import { api } from "../api";
import { Avatar } from "../components/Layout";
import { Icon } from "../components/Icon";
import { ErrorText, Field, Loading, Modal } from "../components/ui";

/**
 * Panel de admin (solo rol admin): invitaciones (Trainiq es cerrado), usuarios y sistema.
 * La API comprueba el rol; aquí solo se esconde.
 */
const TABS = [
  { id: "invitaciones", label: "Invitaciones" },
  { id: "usuarios", label: "Usuarios" },
  { id: "sistema", label: "Sistema" },
] as const;
type Tab = (typeof TABS)[number]["id"];

export function AdminPage() {
  const me = useQuery({ queryKey: ["me"], queryFn: api.me.get });
  const [params, setParams] = useSearchParams();
  const tab: Tab = TABS.some((t) => t.id === params.get("tab")) ? (params.get("tab") as Tab) : "invitaciones";
  if (me.isPending) return <Loading />;
  if (me.data?.role !== "admin") return <Navigate to="/" replace />;
  return (
    <div className="stack admin">
      <div className="row">
        <h1 style={{ margin: 0 }}>Admin</h1>
        <div className="segmented" role="tablist">
          {TABS.map((t) => (
            <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className={tab === t.id ? "on" : ""} onClick={() => setParams(t.id === "invitaciones" ? {} : { tab: t.id }, { replace: true })}>
              {t.label}
            </button>
          ))}
        </div>
      </div>
      {tab === "invitaciones" && <InvitationsTab />}
      {tab === "usuarios" && <UsersTab />}
      {tab === "sistema" && <SystemTab />}
    </div>
  );
}

// --- Fechas ------------------------------------------------------------------

const DAY = 86_400_000;
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

/** «hoy, 14:32», «ayer», «12 dic». */
export function whenLabel(iso: string, withTime = true): string {
  const d = new Date(iso);
  const days = Math.round((startOfDay(new Date()) - startOfDay(d)) / DAY);
  const time = d.toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });
  if (days === 0) return withTime ? `hoy, ${time}` : "hoy";
  if (days === 1) return "ayer";
  return d.toLocaleDateString("es-ES", { day: "numeric", month: "short", ...(d.getFullYear() !== new Date().getFullYear() ? { year: "numeric" } : {}) });
}

/** Último acceso: «ahora», «hace 3 h», «ayer», «hace 40 días». */
export function seenLabel(iso: string | null): string {
  if (!iso) return "nunca";
  const ms = Date.now() - new Date(iso).getTime();
  if (ms < 15 * 60_000) return "ahora";
  if (ms < 12 * 3_600_000) return `hace ${Math.max(1, Math.round(ms / 3_600_000))} h`;
  const days = Math.round((startOfDay(new Date()) - startOfDay(new Date(iso))) / DAY);
  if (days <= 0) return "hoy";
  if (days === 1) return "ayer";
  return `hace ${days} días`;
}

export const daysLeft = (iso: string) => Math.max(0, Math.ceil((new Date(iso).getTime() - Date.now()) / DAY));

function StatusTag({ inv }: { inv: Invitation }) {
  if (inv.status === "pending") {
    const d = daysLeft(inv.expiresAt);
    return <span className={`tag ${d <= 5 ? "t-warn" : ""}`}>{d <= 1 ? "caduca hoy" : `en ${d} días`}</span>;
  }
  const label: Record<Exclude<InvitationStatus, "pending">, string> = {
    accepted: `Aceptada${inv.acceptedAt ? ` · ${whenLabel(inv.acceptedAt, false)}` : ""}`,
    expired: "Caducada",
    revoked: "Anulada",
  };
  return <span className={`tag ${inv.status === "accepted" ? "t-ok" : ""}`}>{label[inv.status]}</span>;
}

function useCopy() {
  const [copied, setCopied] = useState<string | null>(null);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(null), 1800);
    return () => clearTimeout(t);
  }, [copied]);
  return {
    copied,
    copy: async (key: string, text: string) => {
      await navigator.clipboard.writeText(text);
      setCopied(key);
    },
  };
}

// --- Invitaciones ------------------------------------------------------------

function InvitationsTab() {
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ["admin", "invitations"], queryFn: api.admin.invitations });
  const summary = useQuery({ queryKey: ["admin", "summary"], queryFn: api.admin.summary });
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [message, setMessage] = useState("");
  const [notice, setNotice] = useState<{ text: string; url?: string } | null>(null);
  const { copied, copy } = useCopy();
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["admin"] });
  };
  const invite = useMutation({
    mutationFn: (send: boolean) => api.admin.invite({ email, name: name || null, message: message || null, send }),
    onSuccess: (r, send) => {
      setEmail("");
      setName("");
      setMessage("");
      setNotice(
        r.sent
          ? { text: `Invitación enviada a ${r.email}.` }
          : { text: send && r.sendError ? `Creada, pero el correo no salió (${r.sendError}). Pásale tú el enlace:` : `Invitación creada para ${r.email}. Pásale este enlace:`, url: r.url ?? undefined },
      );
      refresh();
    },
  });
  const resend = useMutation({ mutationFn: api.admin.resend, onSuccess: (r) => (setNotice({ text: `Invitación reenviada a ${r.email}.` }), refresh()) });
  const revoke = useMutation({ mutationFn: api.admin.revoke, onSuccess: refresh });
  const mail = summary.data?.mail ?? true;
  const pending = list.data?.filter((i) => i.status === "pending") ?? [];
  const rest = list.data?.filter((i) => i.status !== "pending") ?? [];

  return (
    <div className="admin-grid">
      <form
        className="card stack"
        onSubmit={(e) => {
          e.preventDefault();
          invite.mutate(mail);
        }}
      >
        <div>
          <h2 style={{ marginBottom: 4 }}>Invitar a alguien</h2>
          <p className="muted small" style={{ margin: 0 }}>
            {mail ? "Le llega un correo con un enlace para crear su cuenta." : "El servidor no tiene correo: se crea el enlace y se lo pasas tú."} Caduca a los 14 días y sirve una vez.
          </p>
        </div>
        <Field label="Correo">
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="off" placeholder="nombre@correo.com" />
        </Field>
        <Field label="Nombre (opcional, para el saludo)">
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={100} />
        </Field>
        {mail && (
          <Field label="Mensaje (opcional)">
            <textarea value={message} onChange={(e) => setMessage(e.target.value)} maxLength={1000} rows={2} />
          </Field>
        )}
        <ErrorText error={invite.error} />
        <div className="row" style={{ gap: 8 }}>
          {mail && (
            <button className="primary" disabled={invite.isPending}>
              <Icon name="mail" />
              {invite.isPending && invite.variables ? "Enviando…" : "Enviar invitación"}
            </button>
          )}
          <button type={mail ? "button" : "submit"} className={mail ? "" : "primary"} disabled={invite.isPending || (!email && mail)} onClick={mail ? () => invite.mutate(false) : undefined}>
            <Icon name="link" />
            {mail ? "Solo crear enlace" : "Crear enlace"}
          </button>
        </div>
        {mail && <p className="muted small" style={{ margin: 0 }}>«Solo crear enlace» la crea sin correo, para pasársela tú por WhatsApp.</p>}
        {notice && (
          <div className="admin-notice" role="status">
            <span>{notice.text}</span>
            {notice.url && (
              <div className="row" style={{ gap: 8, flexWrap: "nowrap" }}>
                <input readOnly value={notice.url} onFocus={(e) => e.target.select()} style={{ flex: 1, minWidth: 0, fontSize: 12 }} />
                <button type="button" className="small" onClick={() => void copy("notice", notice.url!)}>{copied === "notice" ? "Copiado" : "Copiar"}</button>
              </div>
            )}
          </div>
        )}
      </form>

      <div className="card">
        <h2>Invitaciones</h2>
        {list.isPending && <Loading />}
        <ErrorText error={list.error ?? resend.error ?? revoke.error} />
        {list.data?.length === 0 && <p className="muted">Aún no has invitado a nadie. Escribe un correo a la izquierda para mandar la primera invitación.</p>}
        {pending.length > 0 && (
          <>
            <div className="admin-group">Pendientes · {pending.length}</div>
            <div className="table-scroll">
              <table className="admin-table">
                <thead><tr><th>Correo</th><th className="hide-sm">Enviada</th><th>Caduca</th><th /></tr></thead>
                <tbody>
                  {pending.map((i) => (
                    <tr key={i.id}>
                      <td>
                        <b>{i.email}</b>
                        {i.name && <div className="muted small">{i.name}</div>}
                      </td>
                      <td className="hide-sm">{i.sentAt ? whenLabel(i.sentAt) : <span className="muted">solo enlace</span>}</td>
                      <td><StatusTag inv={i} /></td>
                      <td className="admin-actions">
                        <button type="button" className="small" onClick={() => void copy(i.id, i.url!)}>
                          <Icon name="link" />
                          {copied === i.id ? "Copiado" : "Copiar enlace"}
                        </button>
                        {mail && <button type="button" className="small" disabled={resend.isPending} onClick={() => resend.mutate(i.id)}>{i.sentAt ? "Reenviar" : "Enviar"}</button>}
                        <button type="button" className="small danger" disabled={revoke.isPending} onClick={() => confirm(`¿Anular la invitación de ${i.email}? El enlace dejará de valer.`) && revoke.mutate(i.id)}>Anular</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
        {rest.length > 0 && (
          <>
            <div className="admin-group">Aceptadas, caducadas y anuladas</div>
            <div className="table-scroll">
              <table className="admin-table">
                <tbody>
                  {rest.map((i) => (
                    <tr key={i.id}>
                      <td className={i.status === "accepted" ? "" : "muted"}>{i.status === "accepted" ? <b>{i.email}</b> : i.email}</td>
                      <td className="hide-sm muted">{whenLabel(i.createdAt, false)}</td>
                      <td><StatusTag inv={i} /></td>
                      <td className="admin-actions">
                        {i.status === "accepted" ? (
                          <span className="muted small">{i.acceptedUserName ?? "cuenta borrada"}</span>
                        ) : (
                          <button type="button" className="small" onClick={() => { setEmail(i.email); setName(i.name ?? ""); window.scrollTo({ top: 0, behavior: "smooth" }); }}>Invitar de nuevo</button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

// --- Usuarios ----------------------------------------------------------------

const CONNECTION_LABELS: Record<string, string> = { garmin: "Garmin", trainerplan: "TrainerPlan", strava: "Strava" };

function UsersTab() {
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ["admin", "users"], queryFn: api.admin.users });
  const [menu, setMenu] = useState<{ user: AdminUser; left: number; top: number } | null>(null);
  const [reset, setReset] = useState<AdminUser | null>(null);
  const [del, setDel] = useState<AdminUser | null>(null);
  const role = useMutation({
    mutationFn: (u: AdminUser) => api.admin.setRole(u.id, u.role === "admin" ? "athlete" : "admin"),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["admin"] }),
  });
  return (
    <>
      <div className="card" style={{ padding: 0 }}>
        {list.isPending && <div style={{ padding: 16 }}><Loading /></div>}
        <div style={{ padding: list.error || role.error ? "8px 16px 0" : 0 }}><ErrorText error={list.error ?? role.error} /></div>
        {list.data && (
          <div className="table-scroll">
            <table className="admin-table users">
              <thead>
                <tr><th>Usuario</th><th>Rol</th><th className="hide-sm">Alta</th><th>Último acceso</th><th className="hide-sm">Conexiones</th><th className="hide-sm num">Actividades</th><th /></tr>
              </thead>
              <tbody>
                {list.data.map((u) => (
                  <tr key={u.id}>
                    <td>
                      <div className="row" style={{ gap: 10, flexWrap: "nowrap" }}>
                        <Avatar user={u} size={30} />
                        <div style={{ minWidth: 0 }}>
                          <b>{u.name}</b>
                          <div className="muted small">{u.isYou ? "tú" : u.email}</div>
                        </div>
                      </div>
                    </td>
                    <td>{u.role === "admin" ? <span className="tag prio-A">Admin</span> : <span className="tag">Atleta</span>}</td>
                    <td className="hide-sm">{whenLabel(u.createdAt, false)}</td>
                    <td>{seenLabel(u.lastSeenAt)}</td>
                    <td className="hide-sm muted">{u.connections.map((c) => CONNECTION_LABELS[c] ?? c).join(" · ") || "—"}</td>
                    <td className="hide-sm num">{u.activities}</td>
                    <td className="admin-actions">
                      {!u.isYou && (
                        <button
                          type="button"
                          className={`ghost${menu?.user.id === u.id ? " on" : ""}`}
                          aria-label={`Acciones de ${u.name}`}
                          aria-haspopup="menu"
                          onClick={(e) => {
                            const r = e.currentTarget.getBoundingClientRect();
                            setMenu(menu?.user.id === u.id ? null : { user: u, left: Math.max(8, r.right - 260), top: r.bottom + 4 });
                          }}
                        >
                          <Icon name="more" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <p className="muted small" style={{ margin: 0 }}>Tu cuenta no se puede cambiar de rol ni borrar desde aquí, para que siempre quede un admin.</p>
      {menu && (
        <UserMenu
          {...menu}
          onClose={() => setMenu(null)}
          onRole={() => role.mutate(menu.user)}
          onReset={() => setReset(menu.user)}
          onDelete={() => setDel(menu.user)}
        />
      )}
      {reset && <ResetDialog user={reset} onClose={() => setReset(null)} />}
      {del && <DeleteDialog user={del} onClose={() => setDel(null)} />}
    </>
  );
}

function UserMenu({ user, left, top, onClose, onRole, onReset, onDelete }: { user: AdminUser; left: number; top: number; onClose: () => void; onRole: () => void; onReset: () => void; onDelete: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const down = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && onClose();
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    const t = setTimeout(() => document.addEventListener("mousedown", down));
    document.addEventListener("keydown", key);
    window.addEventListener("scroll", onClose, true);
    return () => {
      clearTimeout(t);
      document.removeEventListener("mousedown", down);
      document.removeEventListener("keydown", key);
      window.removeEventListener("scroll", onClose, true);
    };
  }, [onClose]);
  const act = (fn: () => void) => () => {
    onClose();
    fn();
  };
  return (
    <div ref={ref} className="ctx-menu admin-menu" style={{ left, top }} role="menu">
      <button type="button" role="menuitem" onClick={act(onRole)}>
        <Icon name="shield" />
        {user.role === "admin" ? "Quitar admin" : "Hacer admin"}
      </button>
      <button type="button" role="menuitem" onClick={act(onReset)}>
        <Icon name="key" />
        Enlace para cambiar la contraseña
      </button>
      <hr />
      <button type="button" role="menuitem" className="danger" onClick={act(onDelete)}>
        <Icon name="trash" />
        Borrar la cuenta y sus datos…
      </button>
    </div>
  );
}

function ResetDialog({ user, onClose }: { user: AdminUser; onClose: () => void }) {
  const summary = useQuery({ queryKey: ["admin", "summary"], queryFn: api.admin.summary });
  const create = useMutation({ mutationFn: (send: boolean) => api.admin.passwordReset(user.id, send) });
  const { copied, copy } = useCopy();
  return (
    <Modal title="Cambiar la contraseña" onClose={onClose} narrow>
      <div className="stack">
        <p style={{ margin: 0 }}>
          Crea un enlace para que <b>{user.name}</b> elija una contraseña nueva. Caduca a los 3 días, sirve una vez y anula los enlaces anteriores.
        </p>
        <ErrorText error={create.error} />
        {create.data ? (
          <div className="admin-notice">
            <span>{create.data.sent ? `Enviado a ${create.data.email}. También puedes copiarlo:` : "Pásale este enlace:"}</span>
            <div className="row" style={{ gap: 8, flexWrap: "nowrap" }}>
              <input readOnly value={create.data.url} onFocus={(e) => e.target.select()} style={{ flex: 1, minWidth: 0, fontSize: 12 }} />
              <button type="button" className="small" onClick={() => void copy("reset", create.data.url)}>{copied === "reset" ? "Copiado" : "Copiar"}</button>
            </div>
          </div>
        ) : (
          <div className="row" style={{ gap: 8 }}>
            {summary.data?.mail && (
              <button className="primary" disabled={create.isPending} onClick={() => create.mutate(true)}>
                <Icon name="mail" />
                Enviar por correo
              </button>
            )}
            <button className={summary.data?.mail ? "" : "primary"} disabled={create.isPending} onClick={() => create.mutate(false)}>
              <Icon name="link" />
              Solo crear enlace
            </button>
          </div>
        )}
      </div>
    </Modal>
  );
}

function DeleteDialog({ user, onClose }: { user: AdminUser; onClose: () => void }) {
  const qc = useQueryClient();
  const [confirmEmail, setConfirmEmail] = useState("");
  const del = useMutation({
    mutationFn: () => api.admin.deleteUser(user.id, confirmEmail),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["admin"] });
      onClose();
    },
  });
  const ok = confirmEmail.trim().toLowerCase() === user.email;
  return (
    <Modal title={`Borrar la cuenta de ${user.name}`} onClose={onClose} narrow>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          if (ok) del.mutate();
        }}
      >
        <p style={{ margin: 0 }}>
          Se borran su cuenta y todos sus datos: entrenos, actividades, conexiones y ajustes. <b>No se puede deshacer.</b>
        </p>
        <Field label={`Escribe ${user.email} para confirmar`}>
          <input value={confirmEmail} onChange={(e) => setConfirmEmail(e.target.value)} autoComplete="off" autoFocus />
        </Field>
        <ErrorText error={del.error} />
        <div className="row" style={{ justifyContent: "flex-end", gap: 8 }}>
          <button type="button" onClick={onClose}>Cancelar</button>
          <button className="danger-solid" disabled={!ok || del.isPending}>{del.isPending ? "Borrando…" : "Borrar la cuenta"}</button>
        </div>
      </form>
    </Modal>
  );
}

// --- Sistema -----------------------------------------------------------------

function SystemTab() {
  const s = useQuery({ queryKey: ["admin", "summary"], queryFn: api.admin.summary });
  if (s.isPending) return <Loading />;
  if (!s.data) return <ErrorText error={s.error} />;
  return (
    <div className="card" style={{ maxWidth: 720 }}>
      <h2>Estado</h2>
      <dl className="admin-kv">
        <dt>Registro</dt>
        <dd>{s.data.signup === "invite" ? <span className="tag prio-A">Solo por invitación</span> : <span className="tag t-warn">Abierto a cualquiera</span>}</dd>
        <dt>Envío de correos</dt>
        <dd>{s.data.mail ? <span className="tag t-ok">Configurado</span> : <span className="tag t-warn">Sin configurar</span>}</dd>
        <dt>Versión</dt>
        <dd>{__APP_VERSION__}</dd>
        <dt>Usuarios</dt>
        <dd>{s.data.users}</dd>
        <dt>Invitaciones pendientes</dt>
        <dd>
          {s.data.pendingInvitations}
          {s.data.expiredInvitations > 0 && <span className="muted"> · {s.data.expiredInvitations} caducadas</span>}
        </dd>
      </dl>
    </div>
  );
}
