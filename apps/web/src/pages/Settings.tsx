import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { User } from "@trainiq/client";
import { useEffect, useState } from "react";
import { api } from "../api";
import { GarminCard } from "../components/GarminCard";
import { NumberInput, PaceInput } from "../components/inputs";
import { ErrorText, Field, Loading, fmt } from "../components/ui";

export function SettingsPage() {
  const me = useQuery({ queryKey: ["me"], queryFn: api.me.get });
  if (me.isLoading) return <Loading />;
  if (!me.data) return <ErrorText error={me.error} />;
  return (
    <div className="stack" style={{ gap: 18, maxWidth: 900 }}>
      <h1>Ajustes</h1>
      <ProfileForm user={me.data} />
      <GarminCard />
      <TokensCard />
    </div>
  );
}

function ProfileForm({ user }: { user: User }) {
  const qc = useQueryClient();
  const [f, setF] = useState(user);
  const [recompute, setRecompute] = useState(true);
  useEffect(() => setF(user), [user]);
  const set = (p: Partial<User>) => setF((x) => ({ ...x, ...p }));
  const save = useMutation({
    mutationFn: async () => {
      const u = await api.me.update({
        name: f.name,
        timeZone: f.timeZone,
        ftp: f.ftp,
        lthr: f.lthr,
        maxHr: f.maxHr,
        restHr: f.restHr,
        thresholdPace: f.thresholdPace,
        css: f.css,
        weightKg: f.weightKg,
      });
      const r = recompute ? await api.me.recomputeTss() : null;
      return { u, r };
    },
    onSuccess: ({ u }) => {
      qc.setQueryData(["me"], u);
      for (const k of ["dashboard", "calendar", "activities"]) void qc.invalidateQueries({ queryKey: [k] });
    },
  });

  return (
    <form className="card stack" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      <h2 style={{ margin: 0 }}>Perfil y umbrales</h2>
      <div className="row">
        <Field label="Nombre"><input value={f.name} onChange={(e) => set({ name: e.target.value })} /></Field>
        <Field label="Zona horaria"><input value={f.timeZone} onChange={(e) => set({ timeZone: e.target.value })} /></Field>
        <Field label="Peso (kg)"><NumberInput step={0.1} value={f.weightKg} onChange={(v) => set({ weightKg: v })} /></Field>
      </div>
      <div className="row">
        <Field label="FTP (W)"><NumberInput value={f.ftp} onChange={(v) => set({ ftp: v })} /></Field>
        <Field label="FC umbral (lpm)"><NumberInput value={f.lthr} onChange={(v) => set({ lthr: v })} /></Field>
        <Field label="FC máx (lpm)"><NumberInput value={f.maxHr} onChange={(v) => set({ maxHr: v })} /></Field>
        <Field label="FC reposo (lpm)"><NumberInput value={f.restHr} onChange={(v) => set({ restHr: v })} /></Field>
        <Field label="Ritmo umbral (/km)"><PaceInput value={f.thresholdPace} onChange={(v) => set({ thresholdPace: v })} /></Field>
        <Field label="CSS natación (/100 m)"><PaceInput value={f.css} onChange={(v) => set({ css: v })} /></Field>
      </div>
      {f.ftp && f.weightKg ? <span className="muted small">{(f.ftp / f.weightKg).toFixed(2)} W/kg</span> : null}
      <label className="row small"><input type="checkbox" checked={recompute} onChange={(e) => setRecompute(e.target.checked)} /> Recalcular el TSS de todas las actividades con los nuevos umbrales</label>
      <ErrorText error={save.error} />
      {save.isSuccess && <span className="small" style={{ color: "var(--ok)" }}>Guardado{save.data.r ? ` · ${save.data.r.updated} actividades recalculadas` : ""}</span>}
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
      <h2 style={{ margin: 0 }}>Conectar con la IA (MCP)</h2>
      <p className="muted" style={{ margin: 0 }}>
        Crea un token personal para que un asistente (Claude Code, Claude Desktop…) lea tus datos y cree entrenos a través del
        servidor MCP de Trainiq. Trátalo como una contraseña.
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
