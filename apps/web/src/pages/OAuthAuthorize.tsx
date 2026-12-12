import { useMutation, useQuery } from "@tanstack/react-query";
import type { OAuthAuthorizeParams } from "@trainiq/client";
import { useSearchParams } from "react-router";
import { api } from "../api";
import { ErrorText, Loading } from "../components/ui";

/**
 * Pantalla de consentimiento de OAuth: una app (el conector de claude.ai, Claude
 * Desktop...) pide acceso a Trainiq a través del MCP.
 */
export function OAuthAuthorizePage() {
  const [p] = useSearchParams();
  const params: OAuthAuthorizeParams = {
    client_id: p.get("client_id") ?? "",
    redirect_uri: p.get("redirect_uri") ?? "",
    response_type: "code",
    code_challenge: p.get("code_challenge") ?? "",
    code_challenge_method: "S256",
    state: p.get("state") ?? undefined,
    scope: p.get("scope") ?? undefined,
    resource: p.get("resource") ?? undefined,
  };
  const valid =
    params.client_id && params.redirect_uri && params.code_challenge && p.get("response_type") === "code" && p.get("code_challenge_method") === "S256";
  const me = useQuery({ queryKey: ["me"], queryFn: api.me.get });
  const client = useQuery({
    queryKey: ["oauth-client", params.client_id, params.redirect_uri],
    queryFn: () => api.oauth.client(params.client_id, params.redirect_uri),
    enabled: !!valid,
    retry: false,
  });
  const decide = useMutation({
    mutationFn: (approve: boolean) => api.oauth.authorize(params, approve),
    onSuccess: ({ redirect }) => window.location.assign(redirect),
  });

  return (
    <div style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 16 }}>
      <div className="card stack" style={{ width: "min(440px, 100%)", gap: 14 }}>
        <h1 style={{ margin: 0 }}>
          Train<span style={{ color: "var(--accent)" }}>iq</span>
        </h1>
        {!valid && <p className="error">Petición de autorización incompleta (falta client_id, redirect_uri o PKCE S256).</p>}
        {valid && client.isLoading && <Loading />}
        <ErrorText error={client.error} />
        {client.data && (
          <>
            <h2 style={{ margin: 0 }}>
              <strong>{client.data.name}</strong> quiere acceder a tu cuenta
            </h2>
            {me.data && <span className="muted small">Has entrado como {me.data.name} ({me.data.email})</span>}
            <div className="stack" style={{ gap: 6 }}>
              <span>Podrá, con la API y el servidor MCP de Trainiq:</span>
              <ul style={{ margin: 0, paddingLeft: 20, lineHeight: 1.6 }}>
                <li>Ver tu perfil, zonas, calendario, actividades, forma y fatiga.</li>
                <li>Crear, mover y borrar entrenos y eventos (te pedirá confirmación).</li>
                <li>Cambiar tus umbrales y sincronizar Garmin.</li>
              </ul>
            </div>
            <span className="muted small">
              Al permitirlo volverás a <strong>{client.data.redirectHost}</strong>. Puedes revocar el acceso cuando quieras en Configuración → IA (MCP).
            </span>
            <ErrorText error={decide.error} />
            <div className="row">
              <button className="primary" disabled={decide.isPending} onClick={() => decide.mutate(true)}>Permitir</button>
              <button disabled={decide.isPending} onClick={() => decide.mutate(false)}>Cancelar</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
