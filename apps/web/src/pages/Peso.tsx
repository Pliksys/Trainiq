import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { kg1, today as todayIn, type WeightRange } from "@trainiq/core";
import type { WeighIn } from "@trainiq/client";
import { useState } from "react";
import { Link } from "react-router";
import { api } from "../api";
import { Icon } from "../components/Icon";
import { SettingsLink } from "../components/SettingsLink";
import { ErrorText, Loading } from "../components/ui";
import { RangePicker, WeighInModal, WeightChart, WeightLegend, rangeFrom, weighedAt, type BodyKey } from "../components/Weight";

const MISSING = { heightCm: "la altura", birthDate: "la fecha de nacimiento", gender: "el sexo" } as const;
const PAGE = 15;

/** Pantalla «Peso»: evolución del peso y la composición, y los pesajes. */
export function PesoPage() {
  const [range, setRange] = useState<WeightRange>("90");
  const [editing, setEditing] = useState<WeighIn | "new" | null>(null);
  const [shown, setShown] = useState(PAGE);
  const from = rangeFrom(range, todayIn());
  const q = useQuery({ queryKey: ["weight", range, from], queryFn: () => api.weight.report(from), placeholderData: keepPreviousData });
  if (q.isLoading) return <Loading />;
  const r = q.data;
  if (!r) return <ErrorText error={q.error} />;
  const e = r.latest;
  const series = (k: BodyKey) => r.entries.map((x) => ({ date: x.date, value: x[k], avg: x.avg7[k] }));
  const has = (k: BodyKey) => r.entries.some((x) => x[k] != null);
  const list = [...r.entries].reverse();

  return (
    <div className="stack" style={{ gap: 16 }}>
      <div className="row">
        <Link to="/rendimiento" className="muted"><Icon name="left" /> Rendimiento</Link>
      </div>
      <div className="row">
        <h1 style={{ margin: 0 }}>Peso</h1>
        {e && <span className="muted">Último pesaje {weighedAt(e, r.today)}</span>}
        <div className="spacer" />
        {e && <RangePicker value={range} onChange={(v) => { setRange(v); setShown(PAGE); }} />}
        <button type="button" className={e ? undefined : "primary"} onClick={() => setEditing("new")}>Añadir peso</button>
      </div>

      {!e && (
        <div className="card">
          <p style={{ margin: 0 }}>Aún no hay pesajes. Pésate con la báscula Xiaomi desde la app (Rendimiento → Peso → Pesarme) o añade tu peso a mano.</p>
        </div>
      )}
      {r.missing.length > 0 && (
        <div className="banner">
          Para estimar grasa, músculo y agua falta {r.missing.map((m) => MISSING[m]).join(", ").replace(/, ([^,]*)$/, " y $1")}. Ponlo en{" "}
          {r.missing.includes("heightCm") && <SettingsLink section="metricas">Métricas</SettingsLink>}
          {r.missing.includes("heightCm") && r.missing.length > 1 && " y "}
          {r.missing.some((m) => m !== "heightCm") && <SettingsLink section="cuenta">Cuenta</SettingsLink>}.
        </div>
      )}

      {e && (
        <>
          <div className="weight-kpis">
            <Kpi label="Peso" value={kg1(e.weightKg)} unit="kg" hint={`Media de 7 días ${kg1(e.avg7.weightKg)}`} />
            {e.fatPct != null && <Kpi label="Grasa" value={kg1(e.fatPct)} unit="%" hint="Estimada" />}
            {e.muscleKg != null && <Kpi label="Músculo" value={kg1(e.muscleKg)} unit="kg" hint="Estimado" />}
            {e.waterPct != null && <Kpi label="Agua" value={kg1(e.waterPct)} unit="%" hint="Estimada" />}
            {e.boneKg != null && <Kpi label="Hueso" value={kg1(e.boneKg)} unit="kg" hint="Estimado" />}
            {e.bmi != null && <Kpi label="IMC" value={kg1(e.bmi)} hint={`${Math.round(r.heightCm!)} cm`} />}
            {r.ftp != null && <Kpi label="FTP" value={(r.ftp / e.weightKg).toFixed(2).replace(".", ",")} unit="W/kg" hint={`${Math.round(r.ftp)} W`} />}
          </div>

          {r.entries.length === 0 ? (
            <div className="card muted">Sin pesajes en este periodo.</div>
          ) : (
            <>
              <div className="card">
                <h2>Peso (kg)</h2>
                <WeightLegend />
                <WeightChart rows={series("weightKg")} unit="kg" height={260} />
              </div>
              {has("fatPct") && (
                <div className="grid grid-2">
                  <div className="card"><h2>Grasa (%)</h2><WeightChart rows={series("fatPct")} unit="%" height={180} /></div>
                  <div className="card"><h2>Músculo (kg)</h2><WeightChart rows={series("muscleKg")} unit="kg" height={180} /></div>
                </div>
              )}
              <div className="card">
                <h2>Pesajes</h2>
                <div style={{ overflowX: "auto" }}>
                  <table>
                    <thead><tr><th>Fecha</th><th>Peso</th><th>Grasa</th><th>Músculo</th><th>Agua</th><th>Origen</th><th /></tr></thead>
                    <tbody>
                      {list.slice(0, shown).map((x) => (
                        <tr key={x.id}>
                          <td>{weighedAt(x, r.today)}</td>
                          <td><strong>{kg1(x.weightKg)} kg</strong></td>
                          <td>{x.fatPct != null ? `${kg1(x.fatPct)} %` : "—"}</td>
                          <td>{x.muscleKg != null ? `${kg1(x.muscleKg)} kg` : "—"}</td>
                          <td>{x.waterPct != null ? `${kg1(x.waterPct)} %` : "—"}</td>
                          <td className="muted">{x.source === "scale" ? "Báscula" : "A mano"}</td>
                          <td style={{ textAlign: "right" }}><button type="button" className="ghost" onClick={() => setEditing(x)}>Editar</button></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {list.length > shown && <button type="button" className="ghost" onClick={() => setShown(shown + 50)}>Ver más</button>}
              </div>
            </>
          )}
          <p className="muted small" style={{ margin: 0, maxWidth: "75ch" }}>
            La báscula mide el peso y la impedancia. Grasa, músculo, agua y hueso son estimaciones con tu altura, edad y sexo: sirven para ver la tendencia, no como medida exacta.
          </p>
        </>
      )}
      {editing && <WeighInModal entry={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function Kpi({ label, value, unit, hint }: { label: string; value: string; unit?: string; hint: string }) {
  return (
    <div className="card">
      <span className="muted small">{label}</span>
      <b>{value} {unit && <small>{unit}</small>}</b>
      <span className="muted small">{hint}</span>
    </div>
  );
}
