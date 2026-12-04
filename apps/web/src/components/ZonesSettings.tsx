import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  CUSTOM_BASIS,
  SPORT_LABELS,
  THRESHOLD_FORMULAS,
  computeZones,
  defaultMethod,
  formatPace,
  modelsFor,
  resolveThresholds,
  thresholdFamily,
  zoneModel,
  type AnyZoneSet,
  type ComputedZone,
  type Sport,
  type ThresholdFormula,
  type ZoneBand,
  type ZoneKind,
  type ZoneSettings,
  type ZoneSport,
} from "@trainiq/core";
import type { User } from "@trainiq/client";
import { useEffect, useMemo, useState } from "react";
import { api } from "../api";
import { DurationInput, NumberInput, PaceInput } from "./inputs";
import { ErrorText, Field, SportDot } from "./ui";

type Base = Pick<User, "ftp" | "lthr" | "maxHr" | "restHr" | "thresholdPace" | "css" | "weightKg">;
interface Draft {
  base: Base;
  zones: ZoneSettings;
}

const TABS: { kind: ZoneKind; label: string }[] = [
  { kind: "hr", label: "FC" },
  { kind: "power", label: "Potencia" },
  { kind: "pace", label: "Ritmo" },
];

/** Disciplinas que se pueden añadir en cada tipo. */
const ADDABLE: Record<ZoneKind, Sport[]> = {
  hr: ["run", "bike", "swim", "mtb", "row", "ski", "walk", "hike", "other"],
  power: ["bike", "run", "mtb", "row", "ski", "other"],
  pace: ["swim", "walk", "hike"],
};

const ZONE_COLORS = ["#94a3b8", "#3b82f6", "#22c55e", "#eab308", "#f97316", "#ef4444", "#a855f7", "#7c3aed", "#6d28d9", "#4c1d95"];

function ensureDefault<T extends AnyZoneSet>(sets: T[] | undefined, kind: ZoneKind): T[] {
  const list = sets ?? [];
  return list.some((s) => s.sport === "default") ? list : [{ sport: "default", method: defaultMethod(kind, "default") } as T, ...list];
}

function draftFrom(u: User): Draft {
  const z = u.zones;
  let pace = ensureDefault(z?.pace, "pace");
  // La CSS del perfil se muestra como la disciplina «Natación».
  if (u.css && !pace.some((s) => s.sport === "swim")) pace = [...pace, { sport: "swim", method: "css", threshold: u.css }];
  return {
    base: { ftp: u.ftp, lthr: u.lthr, maxHr: u.maxHr, restHr: u.restHr, thresholdPace: u.thresholdPace, css: u.css, weightKg: u.weightKg },
    zones: { hr: ensureDefault(z?.hr, "hr"), power: ensureDefault(z?.power, "power"), pace },
  };
}

/** Lo que se envía a la API: los umbrales por defecto van al perfil. */
function toPatch(d: Draft) {
  const strip = (s: AnyZoneSet) => (s.sport === "default" ? { sport: s.sport, method: s.method, custom: s.custom ?? null } : s);
  const swim = d.zones.pace.find((s) => s.sport === "swim");
  return {
    ...d.base,
    css: swim?.threshold ?? null,
    zones: { hr: d.zones.hr.map(strip), power: d.zones.power.map(strip), pace: d.zones.pace.map(strip) } as ZoneSettings,
  };
}

export function ZonesSettings({ user }: { user: User }) {
  const qc = useQueryClient();
  const [kind, setKind] = useState<ZoneKind>("hr");
  const [draft, setDraft] = useState(() => draftFrom(user));
  const [recompute, setRecompute] = useState(true);
  useEffect(() => setDraft(draftFrom(user)), [user]);

  const save = useMutation({
    mutationFn: async () => {
      const u = await api.me.update(toPatch(draft));
      const r = recompute ? await api.me.recomputeTss() : null;
      return { u, r };
    },
    onSuccess: ({ u }) => {
      qc.setQueryData(["me"], u);
      for (const k of ["dashboard", "calendar", "activities"]) void qc.invalidateQueries({ queryKey: [k] });
    },
  });

  const sets = draft.zones[kind] as AnyZoneSet[];
  const setSets = (next: AnyZoneSet[]) => setDraft((d) => ({ ...d, zones: { ...d.zones, [kind]: next } }));
  const update = (i: number, s: AnyZoneSet) => setSets(sets.map((x, j) => (j === i ? s : x)));
  const available = ADDABLE[kind].filter((sp) => !sets.some((s) => s.sport === sp));
  const dirty = JSON.stringify(toPatch(draft)) !== JSON.stringify(toPatch(draftFrom(user)));

  const addSport = (sport: Sport) => {
    const fresh: AnyZoneSet = { sport, method: defaultMethod(kind, sport) };
    // Natación en ritmo: se parte de la CSS que hubiera.
    if (kind === "pace" && sport === "swim") (fresh as { threshold?: number | null }).threshold = draft.base.css;
    setSets([...sets, fresh]);
  };

  return (
    <div className="stack" style={{ gap: 14 }}>
      <div className="card stack" style={{ gap: 10 }}>
        <div className="row">
          <h2 style={{ margin: 0 }}>Zonas</h2>
          <div className="tabs" role="tablist">
            {TABS.map((t) => (
              <button key={t.kind} role="tab" aria-selected={kind === t.kind} className={kind === t.kind ? "active" : ""} onClick={() => setKind(t.kind)}>
                {t.label}
              </button>
            ))}
          </div>
        </div>
        <p className="muted small" style={{ margin: 0 }}>
          {kind === "hr" && "La configuración por defecto vale para todos los deportes; añade una disciplina si tu FC de umbral cambia (en bici suele ser 5-10 lpm más baja que corriendo)."}
          {kind === "power" && "El umbral por defecto es el FTP de ciclismo. Para correr con potencia (Stryd) añade la disciplina Carrera con tu CP: así el TSS y los entrenos de carrera con vatios usan ese valor."}
          {kind === "pace" && "Por defecto, ritmo umbral de carrera (/km). La natación usa la CSS (/100 m)."}
        </p>
      </div>

      {sets.map((s, i) => (
        <ZoneSetCard
          key={`${kind}-${s.sport}`}
          kind={kind}
          set={s}
          draft={draft}
          onChange={(n) => update(i, n)}
          onBase={(b) => setDraft((d) => ({ ...d, base: { ...d.base, ...b } }))}
          onRemove={s.sport === "default" ? undefined : () => setSets(sets.filter((_, j) => j !== i))}
        />
      ))}

      <div className="row">
        {available.length > 0 && (
          <select value="" onChange={(e) => e.target.value && addSport(e.target.value as Sport)} aria-label="Añadir disciplina">
            <option value="">+ Añadir disciplina…</option>
            {available.map((sp) => <option key={sp} value={sp}>{SPORT_LABELS[sp]}</option>)}
          </select>
        )}
        <div className="spacer" />
        <label className="row small"><input type="checkbox" checked={recompute} onChange={(e) => setRecompute(e.target.checked)} /> Recalcular el TSS de las actividades</label>
        <button className="primary" disabled={save.isPending || !dirty} onClick={() => save.mutate()}>Guardar zonas</button>
      </div>
      <ErrorText error={save.error} />
      {save.isSuccess && !dirty && <span className="small" style={{ color: "var(--ok)" }}>Guardado{save.data.r ? ` · ${save.data.r.updated} actividades recalculadas` : ""}</span>}
    </div>
  );
}

function ZoneSetCard({
  kind,
  set,
  draft,
  onChange,
  onBase,
  onRemove,
}: {
  kind: ZoneKind;
  set: AnyZoneSet;
  draft: Draft;
  onChange: (s: AnyZoneSet) => void;
  onBase: (b: Partial<Base>) => void;
  onRemove?: () => void;
}) {
  const [calc, setCalc] = useState(false);
  const isDefault = set.sport === "default";
  const sport = set.sport as ZoneSport;
  const swim = sport === "swim";
  const s = set as AnyZoneSet & { threshold?: number | null; lthr?: number | null; maxHr?: number | null; restHr?: number | null };

  // Umbrales efectivos (una disciplina hereda de «por defecto» lo que no fije).
  const eff = useMemo(() => {
    if (isDefault) return { ...draft.base };
    const zonesNow = { ...draft.zones, [kind]: (draft.zones[kind] as AnyZoneSet[]).map((x) => (x.sport === sport ? set : x)) } as ZoneSettings;
    return resolveThresholds(draft.base, zonesNow, sport as Sport);
  }, [draft, set, isDefault, kind, sport]);
  const threshold =
    kind === "power" ? (isDefault ? draft.base.ftp : eff.ftp) : kind === "pace" ? (swim ? eff.css : isDefault ? draft.base.thresholdPace : eff.thresholdPace) : null;

  const model = set.method === "custom" ? null : zoneModel(set.method);
  const basis = model?.basis ?? CUSTOM_BASIS[kind];
  const bands: ZoneBand[] = model?.zones ?? set.custom ?? [];
  const zones = computeZones(basis, bands, { threshold, lthr: eff.lthr, maxHr: eff.maxHr, restHr: eff.restHr });
  const models = modelsFor(kind).filter((m) => (kind !== "pace" ? true : swim ? m.basis === "css_offset" : m.basis !== "css_offset"));

  const setMethod = (method: string) => {
    if (method !== "custom") return onChange({ ...set, method, custom: null });
    const from = model && model.basis === CUSTOM_BASIS[kind] ? model : zoneModel(defaultMethod(kind, sport === "swim" ? "run" : sport))!;
    onChange({ ...set, method, custom: from.zones.map((z) => ({ ...z })) });
  };

  const useFormula = (f: ThresholdFormula, v: number) => {
    const rounded = f.target === "pace" || f.target === "css" ? Math.round(v) : Math.round(v);
    if (f.target === "lthr") isDefault ? onBase({ lthr: rounded }) : onChange({ ...set, lthr: rounded } as AnyZoneSet);
    else if (f.target === "maxHr") isDefault ? onBase({ maxHr: rounded }) : onChange({ ...set, maxHr: rounded } as AnyZoneSet);
    else if (isDefault) onBase(kind === "power" ? { ftp: rounded } : { thresholdPace: rounded });
    else onChange({ ...set, threshold: rounded } as AnyZoneSet);
    setCalc(false);
  };

  const title = isDefault ? "Por defecto" : SPORT_LABELS[sport as Sport];
  const subtitle = isDefault
    ? kind === "power"
      ? "FTP de ciclismo (bici y BTT)"
      : kind === "pace"
        ? "Carrera (/km)"
        : "Todos los deportes sin disciplina propia"
    : null;

  return (
    <div className="card stack" style={{ gap: 12 }}>
      <div className="row">
        {!isDefault && <SportDot sport={sport as Sport} />}
        <h3 style={{ margin: 0 }}>{title}</h3>
        {subtitle && <span className="muted small">{subtitle}</span>}
        <div className="spacer" />
        <button className="ghost" onClick={() => setCalc((c) => !c)}>{calc ? "Cerrar calculadora" : "Calcular umbral"}</button>
        {onRemove && <button className="ghost danger" onClick={onRemove}>Quitar</button>}
      </div>

      <div className="row" style={{ alignItems: "flex-end" }}>
        {kind === "hr" && (
          <>
            <Field label="FC umbral (LTHR)">
              <NumberInput value={isDefault ? draft.base.lthr : s.lthr} placeholder={isDefault ? undefined : fmtOpt(draft.base.lthr)} onChange={(v) => (isDefault ? onBase({ lthr: v }) : onChange({ ...set, lthr: v } as AnyZoneSet))} />
            </Field>
            <Field label="FC máxima">
              <NumberInput value={isDefault ? draft.base.maxHr : s.maxHr} placeholder={isDefault ? undefined : fmtOpt(draft.base.maxHr)} onChange={(v) => (isDefault ? onBase({ maxHr: v }) : onChange({ ...set, maxHr: v } as AnyZoneSet))} />
            </Field>
            <Field label="FC reposo">
              <NumberInput value={isDefault ? draft.base.restHr : s.restHr} placeholder={isDefault ? undefined : fmtOpt(draft.base.restHr)} onChange={(v) => (isDefault ? onBase({ restHr: v }) : onChange({ ...set, restHr: v } as AnyZoneSet))} />
            </Field>
          </>
        )}
        {kind === "power" && (
          <Field label={sport === "run" ? "Potencia crítica (CP), W" : "FTP (W)"}>
            <NumberInput value={isDefault ? draft.base.ftp : s.threshold} onChange={(v) => (isDefault ? onBase({ ftp: v }) : onChange({ ...set, threshold: v } as AnyZoneSet))} />
          </Field>
        )}
        {kind === "pace" && (
          <Field label={swim ? "CSS (/100 m)" : "Ritmo umbral (/km)"}>
            <PaceInput value={isDefault ? draft.base.thresholdPace : s.threshold} onChange={(v) => (isDefault ? onBase({ thresholdPace: v }) : onChange({ ...set, threshold: v } as AnyZoneSet))} />
          </Field>
        )}
        <Field label="Modelo de zonas">
          <select value={set.method} onChange={(e) => setMethod(e.target.value)}>
            {models.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
            <option value="custom">Personalizado</option>
          </select>
        </Field>
        {kind === "power" && threshold && draft.base.weightKg ? <span className="muted small">{(threshold / draft.base.weightKg).toFixed(2)} W/kg</span> : null}
      </div>
      <span className="muted small">{model ? model.description : `Zonas propias como % de ${basisLabel(basis, swim)}.`}</span>

      {calc && <ThresholdCalculator kind={kind} sport={sport} onUse={useFormula} />}

      {set.method === "custom" ? (
        <CustomZonesEditor bands={set.custom ?? []} basis={basis} zones={zones} kind={kind} swim={swim} onChange={(custom) => onChange({ ...set, custom })} />
      ) : (
        <ZonesTable zones={zones} kind={kind} swim={swim} missing={missingLabel(kind, basis, swim)} />
      )}
    </div>
  );
}

const fmtOpt = (n: number | null | undefined) => (n ? String(Math.round(n)) : undefined);

function basisLabel(basis: string, swim: boolean) {
  return basis === "lthr" ? "la FC umbral" : basis === "threshold" ? "el umbral de potencia" : swim ? "la CSS (tiempo)" : "el ritmo umbral (tiempo)";
}

function missingLabel(kind: ZoneKind, basis: string, swim: boolean) {
  if (basis === "max_hr") return "Indica la FC máxima para ver las zonas.";
  if (basis === "hrr") return "Indica la FC máxima y la de reposo para ver las zonas.";
  if (kind === "hr") return "Indica la FC umbral para ver las zonas.";
  if (kind === "power") return "Indica el umbral de potencia para ver las zonas.";
  return swim ? "Indica la CSS para ver las zonas." : "Indica el ritmo umbral para ver las zonas.";
}

function fmtValue(kind: ZoneKind, v: number, swim: boolean) {
  if (kind === "hr") return `${v}`;
  if (kind === "power") return `${v}`;
  return formatPace(v);
}

function unitLabel(kind: ZoneKind, swim: boolean) {
  return kind === "hr" ? "lpm" : kind === "power" ? "W" : swim ? "/100 m" : "/km";
}

function rangeText(kind: ZoneKind, z: ComputedZone, swim: boolean) {
  const f = (v: number) => fmtValue(kind, v, swim);
  if (z.min == null && z.max == null) return "—";
  if (z.min == null) return `< ${f(z.max!)}`;
  if (z.max == null) return `> ${f(z.min)}`;
  return `${f(z.min)} – ${f(z.max)}`;
}

function ZonesTable({ zones, kind, swim, missing }: { zones: ComputedZone[] | null; kind: ZoneKind; swim: boolean; missing: string }) {
  if (!zones) return <p className="muted small" style={{ margin: 0 }}>{missing}</p>;
  return (
    <table className="zones">
      <thead><tr><th>Zona</th><th>Rango ({unitLabel(kind, swim)})</th></tr></thead>
      <tbody>
        {zones.map((z, i) => (
          <tr key={z.name}>
            <td><span className="zone-chip" style={{ background: ZONE_COLORS[i % ZONE_COLORS.length] }} />{z.name}</td>
            <td>{rangeText(kind, z, swim)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function CustomZonesEditor({
  bands,
  zones,
  kind,
  swim,
  onChange,
}: {
  bands: ZoneBand[];
  basis: string;
  zones: ComputedZone[] | null;
  kind: ZoneKind;
  swim: boolean;
  onChange: (b: ZoneBand[]) => void;
}) {
  const set = (i: number, p: Partial<ZoneBand>) => onChange(bands.map((b, j) => (j === i ? { ...b, ...p } : b)));
  const pct = (v: number | null) => (v == null ? null : Math.round(v * 1000) / 10);
  return (
    <table className="zones">
      <thead>
        <tr><th>Zona</th><th>Desde %</th><th>Hasta %</th><th>Rango ({unitLabel(kind, swim)})</th><th /></tr>
      </thead>
      <tbody>
        {bands.map((b, i) => (
          <tr key={i}>
            <td>
              <span className="zone-chip" style={{ background: ZONE_COLORS[i % ZONE_COLORS.length] }} />
              <input value={b.name} style={{ width: 170 }} onChange={(e) => set(i, { name: e.target.value })} aria-label="Nombre de la zona" />
            </td>
            <td><NumberInput width={84} step={0.5} value={pct(b.low)} placeholder="abierto" onChange={(v) => set(i, { low: v == null ? null : v / 100 })} /></td>
            <td><NumberInput width={84} step={0.5} value={pct(b.high)} placeholder="abierto" onChange={(v) => set(i, { high: v == null ? null : v / 100 })} /></td>
            <td className="muted">{zones?.[i] ? rangeText(kind, zones[i]!, swim) : "—"}</td>
            <td><button className="ghost danger" disabled={bands.length <= 1} onClick={() => onChange(bands.filter((_, j) => j !== i))} title="Quitar zona">✕</button></td>
          </tr>
        ))}
        {bands.length < 10 && (
          <tr>
            <td colSpan={5}>
              <button className="ghost" onClick={() => onChange([...bands, { name: `Z${bands.length + 1}`, low: bands.at(-1)?.high ?? null, high: null }])}>+ Añadir zona</button>
            </td>
          </tr>
        )}
      </tbody>
    </table>
  );
}

function ThresholdCalculator({ kind, sport, onUse }: { kind: ZoneKind; sport: ZoneSport; onUse: (f: ThresholdFormula, v: number) => void }) {
  const runLike = sport !== "default" && thresholdFamily(sport) === "run";
  const formulas = THRESHOLD_FORMULAS.filter((f) => {
    if (f.kind !== kind) return false;
    if (kind === "pace") return sport === "swim" ? f.target === "css" : f.target === "pace";
    return true;
  }).sort((a, b) => (runLike && kind === "power" ? Number(b.id.startsWith("stryd")) - Number(a.id.startsWith("stryd")) : 0));
  const [id, setId] = useState(formulas[0]?.id ?? "");
  const [values, setValues] = useState<Record<string, number | null>>({});
  const f = formulas.find((x) => x.id === id);
  if (!f) return null;
  const complete = f.inputs.every((i) => values[i.key] != null);
  const result = complete ? f.compute(values as Record<string, number>) : null;
  const shown =
    result == null ? "—" : f.target === "pace" ? `${formatPace(result)} /km` : f.target === "css" ? `${formatPace(result)} /100 m` : f.target === "power" ? `${Math.round(result)} W` : `${Math.round(result)} lpm`;

  return (
    <div className="calc stack" style={{ gap: 8 }}>
      <div className="row" style={{ alignItems: "flex-end" }}>
        <Field label="Fórmula">
          <select value={id} onChange={(e) => { setId(e.target.value); setValues({}); }}>
            {formulas.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
          </select>
        </Field>
        {f.inputs.map((i) => (
          <Field key={`${f.id}-${i.key}`} label={`${i.label}${i.unit === "s" ? " (mm:ss)" : i.unit === "s/km" ? " (/km)" : ` (${i.unit === "bpm" ? "lpm" : i.unit})`}`}>
            {i.unit === "s" ? (
              <DurationInput value={values[i.key]} onChange={(v) => setValues((x) => ({ ...x, [i.key]: v }))} />
            ) : i.unit === "s/km" ? (
              <PaceInput value={values[i.key]} onChange={(v) => setValues((x) => ({ ...x, [i.key]: v }))} />
            ) : (
              <NumberInput value={values[i.key]} onChange={(v) => setValues((x) => ({ ...x, [i.key]: v }))} />
            )}
          </Field>
        ))}
        <div className="stack" style={{ gap: 2 }}>
          <span className="muted small">Resultado</span>
          <strong>{shown}</strong>
        </div>
        <button className="primary" disabled={result == null} onClick={() => result != null && onUse(f, result)}>Usar</button>
      </div>
      <span className="muted small">{f.description}</span>
    </div>
  );
}
