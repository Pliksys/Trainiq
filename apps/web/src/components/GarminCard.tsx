import type { GarminStatus } from "@trainiq/client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../api";
import { NumberInput } from "./inputs";
import { ErrorText, Field } from "./ui";

const when = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString("es-ES", { dateStyle: "medium", timeStyle: "short" }) : "nunca";

/** Conexión con Garmin Connect: inicio de sesión (con código si Garmin lo pide) y sincronización. */
export function GarminCard() {
  const qc = useQueryClient();
  // Mientras se importa un histórico en segundo plano, se pregunta por el progreso.
  const status = useQuery({
    queryKey: ["garmin"],
    queryFn: api.garmin.status,
    refetchInterval: (q) => (q.state.data?.backfill?.running ? 4000 : false),
  });
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [mfaSession, setMfaSession] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [days, setDays] = useState<number | null>(null);

  const refresh = () => {
    for (const k of ["garmin", "activities", "calendar", "dashboard"]) void qc.invalidateQueries({ queryKey: [k] });
  };
  const connect = useMutation({
    mutationFn: () => (mfaSession ? api.garmin.mfa(mfaSession, code) : api.garmin.connect(email, password)),
    onSuccess: (r) => {
      if (r.status === "mfa_required") {
        setMfaSession(r.mfaSession);
        return;
      }
      setMfaSession(null);
      setPassword("");
      setCode("");
      refresh();
      sync.mutate(undefined);
    },
  });
  const sync = useMutation({ mutationFn: (d?: number) => api.garmin.sync(d), onSettled: refresh });
  const backfill = useMutation({ mutationFn: (d: number) => api.garmin.backfill(d), onSettled: refresh });
  const disconnect = useMutation({ mutationFn: api.garmin.disconnect, onSuccess: refresh });

  const s = status.data;
  return (
    <div className="card stack">
      <h2 style={{ margin: 0 }}>Garmin Connect</h2>
      {s && !s.available && <p className="muted">La sincronización con Garmin no está configurada en este servidor.</p>}
      {s?.available && s.connected && s.status !== "reauth" && (
        <>
          <div className="row">
            <span>✓ Conectado{ s.displayName ? ` como ${s.displayName}` : ""}</span>
            <span className="muted small">Última sincronización: {when(s.lastSyncAt)} · {s.importedCount ?? 0} actividades importadas</span>
          </div>
          {s.lastError && <span className="small error">Último error: {s.lastError}</span>}
          <p className="muted small" style={{ margin: 0 }}>Las actividades nuevas se importan solas (cada 10 minutos, al abrir Trainiq y, con Strava, al momento) y se vinculan con lo planificado.</p>
          <div className="row" style={{ alignItems: "flex-end" }}>
            <button className="primary" disabled={sync.isPending} onClick={() => sync.mutate(undefined)}>
              {sync.isPending ? "Sincronizando…" : "Sincronizar ahora"}
            </button>
            <Field label="Importar histórico (días)">
              <NumberInput value={days} min={1} onChange={setDays} placeholder="90" />
            </Field>
            <button disabled={!days || !!s.backfill?.running || backfill.isPending} onClick={() => days && backfill.mutate(days)}>Importar</button>
            <div className="spacer" />
            <button className="danger" onClick={() => confirm("¿Desconectar Garmin? Las actividades ya importadas se conservan.") && disconnect.mutate()}>
              Desconectar
            </button>
          </div>
          {sync.data && (
            <span className="small">
              {sync.data.imported} importadas · {sync.data.skipped} ya estaban{sync.data.failed ? ` · ${sync.data.failed} con error` : ""} ({sync.data.from} → {sync.data.to})
            </span>
          )}
          {s.backfill && <BackfillProgress b={s.backfill} />}
          <ErrorText error={sync.error ?? backfill.error ?? disconnect.error} />
        </>
      )}
      {s?.available && (!s.connected || s.status === "reauth") && (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            connect.mutate();
          }}
        >
          {s.status === "reauth" && <span className="error small">La sesión de Garmin caducó: vuelve a conectar la cuenta.</span>}
          <p className="muted small" style={{ margin: 0 }}>
            Se usa tu usuario de Garmin Connect una sola vez para obtener la sesión. La contraseña no se guarda; la sesión se
            guarda cifrada. Es una conexión no oficial (la misma que usa MapRide).
          </p>
          {!mfaSession ? (
            <div className="row" style={{ alignItems: "flex-end" }}>
              <Field label="Email de Garmin"><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="off" /></Field>
              <Field label="Contraseña"><input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="off" /></Field>
              <button className="primary" disabled={connect.isPending}>{connect.isPending ? "Conectando…" : "Conectar"}</button>
            </div>
          ) : (
            <div className="row" style={{ alignItems: "flex-end" }}>
              <Field label="Código de verificación (email o app de Garmin)">
                <input value={code} onChange={(e) => setCode(e.target.value)} inputMode="numeric" autoFocus required />
              </Field>
              <button className="primary" disabled={connect.isPending}>Verificar</button>
              <button type="button" onClick={() => setMfaSession(null)}>Cancelar</button>
            </div>
          )}
          <ErrorText error={connect.error} />
        </form>
      )}
    </div>
  );
}

/** Progreso de la importación de histórico (se hace en segundo plano en el servidor). */
function BackfillProgress({ b }: { b: NonNullable<GarminStatus["backfill"]> }) {
  const pct = b.total ? Math.round((b.done / b.total) * 100) : null;
  if (b.running)
    return (
      <span className="small">
        Importando el histórico de {b.days} días en segundo plano{b.total != null ? `: ${b.done} de ${b.total} revisadas (${pct} %)` : "…"} · {b.imported} nuevas{b.refreshed ? ` · potencia recuperada en ${b.refreshed}` : ""}
        {b.failed ? ` · ${b.failed} con error` : ""}. Puedes cerrar la página.
      </span>
    );
  return (
    <span className={`small${b.error ? " error" : ""}`}>
      {b.error ? `La importación de ${b.days} días se cortó: ${b.error}. Vuelve a lanzarla: sigue donde iba.` : `Histórico de ${b.days} días importado: ${b.imported} nuevas${b.refreshed ? `, potencia de Stryd recuperada en ${b.refreshed} carreras` : ""}${b.failed ? `, ${b.failed} con error` : ""}.`}
    </span>
  );
}
