import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { api, tokenStore } from "../api";
import { ErrorText, Field, Loading } from "../components/ui";

/** Páginas públicas de los enlaces que manda el admin: invitación y cambio de contraseña. */

function AuthCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="auth-page pg">
      <div className="card stack" style={{ width: "min(400px, 100%)" }}>
        <div className="row" style={{ gap: 8 }}>
          <img src="/logo-q.png" alt="" width={28} height={28} />
          <span className="brand-name" style={{ fontWeight: 700, fontSize: 18 }}>
            Train<span className="brand-iq">iq</span>
          </span>
        </div>
        <h1 style={{ margin: 0 }}>{title}</h1>
        {children}
      </div>
    </div>
  );
}

function Gone({ error }: { error: unknown }) {
  const msg = error instanceof Error ? error.message : String(error);
  return (
    <AuthCard title="Este enlace ya no vale">
      <p className="muted" style={{ margin: 0 }}>{msg}</p>
      <Link to="/login" className="btn" style={{ alignSelf: "flex-start" }}>Ir a iniciar sesión</Link>
    </AuthCard>
  );
}

export function InvitationPage() {
  const { token = "" } = useParams();
  const navigate = useNavigate();
  const info = useQuery({ queryKey: ["invitation", token], queryFn: () => api.auth.invitation(token), retry: false });
  const [name, setName] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const accept = useMutation({
    mutationFn: () => api.auth.acceptInvitation(token, (name ?? info.data?.name ?? "").trim(), password),
    onSuccess: ({ token: t }) => {
      tokenStore.set(t);
      navigate("/", { replace: true });
    },
  });
  if (info.isPending) return <AuthCard title="Invitación"><Loading /></AuthCard>;
  if (!info.data) return <Gone error={info.error} />;
  return (
    <AuthCard title="Te han invitado a Trainiq">
      <p className="muted" style={{ margin: 0 }}>
        {info.data.invitedBy ? `${info.data.invitedBy} te ha invitado.` : "Tienes una invitación."} Elige tu nombre y una contraseña.
      </p>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          accept.mutate();
        }}
      >
        <Field label="Correo">
          <input value={info.data.email} readOnly disabled autoComplete="username" />
        </Field>
        <Field label="Nombre">
          <input value={name ?? info.data.name ?? ""} onChange={(e) => setName(e.target.value)} required maxLength={200} autoComplete="name" />
        </Field>
        <Field label="Contraseña (mínimo 8 caracteres)">
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8} autoComplete="new-password" />
        </Field>
        <ErrorText error={accept.error} />
        <button className="primary" disabled={accept.isPending}>{accept.isPending ? "Creando…" : "Crear mi cuenta"}</button>
      </form>
      <p className="muted small" style={{ margin: 0 }}>Después puedes entrar también desde la app de iPhone con este correo y contraseña.</p>
    </AuthCard>
  );
}

export function ResetPasswordPage() {
  const { token = "" } = useParams();
  const navigate = useNavigate();
  const info = useQuery({ queryKey: ["password-reset", token], queryFn: () => api.auth.passwordReset(token), retry: false });
  const [password, setPassword] = useState("");
  const reset = useMutation({
    mutationFn: () => api.auth.resetPassword(token, password),
    onSuccess: ({ token: t }) => {
      tokenStore.set(t);
      navigate("/", { replace: true });
    },
  });
  if (info.isPending) return <AuthCard title="Cambiar la contraseña"><Loading /></AuthCard>;
  if (!info.data) return <Gone error={info.error} />;
  return (
    <AuthCard title="Cambia tu contraseña">
      <p className="muted" style={{ margin: 0 }}>Elige una contraseña nueva para {info.data.email}.</p>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          reset.mutate();
        }}
      >
        <input type="email" value={info.data.email} readOnly hidden autoComplete="username" />
        <Field label="Contraseña nueva (mínimo 8 caracteres)">
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8} autoComplete="new-password" autoFocus />
        </Field>
        <ErrorText error={reset.error} />
        <button className="primary" disabled={reset.isPending}>{reset.isPending ? "Guardando…" : "Guardar y entrar"}</button>
      </form>
    </AuthCard>
  );
}
