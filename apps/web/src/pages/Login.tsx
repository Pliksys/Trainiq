import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { api, tokenStore } from "../api";
import { ErrorText, Field } from "../components/ui";

export function LoginPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  // Solo rutas propias: nada de redirigir a otro dominio.
  const nextParam = params.get("next") ?? "/";
  const next = nextParam.startsWith("/") && !nextParam.startsWith("//") ? nextParam : "/";
  const status = useQuery({ queryKey: ["auth-status"], queryFn: api.auth.status });
  const [mode, setMode] = useState<"login" | "register">("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  const submit = useMutation({
    mutationFn: () => (mode === "login" ? api.auth.login(email, password) : api.auth.register(name, email, password)),
    onSuccess: ({ token }) => {
      tokenStore.set(token);
      navigate(next, { replace: true });
    },
  });

  return (
    <div style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 16 }}>
      <form
        className="card stack"
        style={{ width: "min(380px, 100%)" }}
        onSubmit={(e) => {
          e.preventDefault();
          submit.mutate();
        }}
      >
        <img className="login-logo" src="/logo.png" alt="Trainiq" width={120} height={120} />
        <h1 style={{ textAlign: "center", margin: "0 0 4px" }}>
          Train<span className="brand-iq">iq</span>
        </h1>
        {mode === "register" && (
          <Field label="Nombre">
            <input value={name} onChange={(e) => setName(e.target.value)} required />
          </Field>
        )}
        <Field label="Email">
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" />
        </Field>
        <Field label="Contraseña">
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            minLength={8}
            autoComplete={mode === "login" ? "current-password" : "new-password"}
          />
        </Field>
        <ErrorText error={submit.error} />
        <button className="primary" disabled={submit.isPending}>
          {mode === "login" ? "Entrar" : "Crear cuenta"}
        </button>
        {status.data && !status.data.signupOpen && (
          <p className="muted small" style={{ margin: 0, textAlign: "center" }}>Trainiq es solo por invitación. Si no tienes cuenta, pide una invitación al administrador.</p>
        )}
        {status.data?.signupOpen && (
          <button type="button" className="ghost" onClick={() => setMode(mode === "login" ? "register" : "login")}>
            {mode === "login" ? "Crear una cuenta" : "Ya tengo cuenta"}
          </button>
        )}
      </form>
    </div>
  );
}
