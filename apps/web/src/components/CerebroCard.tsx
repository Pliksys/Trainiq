import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../api";
import { downloadCerebro } from "./CerebroLocal";
import { ErrorText } from "./ui";
import { Icon } from "./Icon";

/**
 * Conexión con el «cerebro»: un repo de GitHub con la wiki y las operaciones del atleta en
 * Markdown. Solo lectura, con un token fine-grained de ese repo (Contents: read).
 */
export function CerebroCard() {
  const qc = useQueryClient();
  const status = useQuery({ queryKey: ["cerebro"], queryFn: api.cerebro.status });
  const [repo, setRepo] = useState("");
  const [branch, setBranch] = useState("");
  const [token, setToken] = useState("");
  const done = () => {
    setToken("");
    void qc.invalidateQueries({ queryKey: ["cerebro"] });
    void qc.invalidateQueries({ queryKey: ["cerebro-overview"] });
  };
  const connect = useMutation({ mutationFn: () => api.cerebro.connect({ repo, branch: branch || null, token }), onSuccess: done });
  const disconnect = useMutation({ mutationFn: api.cerebro.disconnect, onSuccess: done });
  const importGh = useMutation({ mutationFn: api.cerebro.importFromGithub, onSuccess: done });
  const download = useMutation({ mutationFn: downloadCerebro });
  const imported = importGh.data;
  const s = status.data;
  if (s && !s.available) return null;
  const c = s?.connection;
  return (
    <div className="card stack">
      <h2 style={{ margin: 0 }}>Cerebro (repositorio de GitHub)</h2>
      <p className="muted small" style={{ margin: 0 }}>
        Si llevas tu planificación en un repo de Markdown (wiki, bloque actual, decisiones, revisiones semanales), Trainiq lo
        muestra en Coach → Seguimiento y Claude lo puede leer con el conector de Trainiq. Solo lectura: nunca escribe en él. No se leen{" "}
        <code>raw/</code> ni archivos que no sean Markdown.
      </p>
      {imported && (
        <div className="notice small">
          <Icon name="check" /> Importados {imported.imported} archivos de {imported.repo} ({imported.branch}). Ya está en Trainiq: edítalo en Coach → Seguimiento.
          {imported.skipped.length > 0 && (
            <>
              {" "}Sin copiar:
              <ul style={{ margin: "4px 0 0" }}>
                {imported.skipped.map((s) => (
                  <li key={s.path}>
                    <code>{s.path}</code> — {s.reason}
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
      {c?.kind === "trainiq" ? (
        <div className="row">
          <span><Icon name="check" /> Tu cerebro está guardado en Trainiq.</span>
          <div className="spacer" />
          <button className="ghost" disabled={download.isPending} onClick={() => download.mutate()}>
            {download.isPending ? "Preparando…" : "Descargar (.zip)"}
          </button>
        </div>
      ) : c ? (
        <>
        <div className="row" style={{ flexWrap: "wrap", gap: 8 }}>
          <span><Icon name="check" /> {c.repo} <span className="muted">({c.branch})</span></span>
          <div className="spacer" />
          <button className="danger" onClick={() => confirm("¿Desconectar el cerebro? Se borra el token guardado.") && disconnect.mutate()}>
            Desconectar
          </button>
        </div>
        <div className="row" style={{ flexWrap: "wrap", gap: 8 }}>
          <button
            className="primary"
            disabled={importGh.isPending}
            onClick={() =>
              confirm(
                "¿Importar el cerebro a Trainiq?\n\n• Se copian todos los archivos Markdown (.md) del repo, salvo raw/ y .github/ (máx. 500 archivos de 200 KB).\n• El repositorio de GitHub no se toca: queda como copia.\n• Se desconecta GitHub y a partir de ahí el cerebro vive en Trainiq: lo editas en la app, lo actualiza el planificador y Claude lo cambia con el conector.",
              ) && importGh.mutate()
            }
          >
            {importGh.isPending ? "Importando…" : "Importar a Trainiq"}
          </button>
          <button className="ghost" disabled={download.isPending} onClick={() => download.mutate()}>
            {download.isPending ? "Preparando…" : "Descargar (.zip)"}
          </button>
        </div>
        </>
      ) : (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            connect.mutate();
          }}
        >
          <div className="row" style={{ alignItems: "flex-end" }}>
            <label className="field" style={{ flex: 2, minWidth: 200 }}>
              Repositorio
              <input value={repo} onChange={(e) => setRepo(e.target.value)} placeholder="propietario/cerebro-triatlon" required />
            </label>
            <label className="field" style={{ flex: 1, minWidth: 120 }}>
              Rama
              <input value={branch} onChange={(e) => setBranch(e.target.value)} placeholder="la principal" />
            </label>
          </div>
          <label className="field">
            Token de GitHub
            <input type="password" value={token} onChange={(e) => setToken(e.target.value)} autoComplete="off" required />
          </label>
          <p className="muted small" style={{ margin: 0 }}>
            Créalo en GitHub → Settings → Developer settings → Fine-grained tokens: solo ese repositorio y permiso
            «Contents: Read-only». Se guarda cifrado.
          </p>
          <div>
            <button className="primary" disabled={connect.isPending || !repo || !token}>
              {connect.isPending ? "Comprobando…" : "Conectar"}
            </button>
          </div>
        </form>
      )}
      <ErrorText error={connect.error ?? disconnect.error ?? importGh.error ?? download.error} />
    </div>
  );
}
