import type { Sport } from "./sports.js";
import {
  CUSTOM_BASIS,
  computeZones,
  defaultMethod,
  modelsFor,
  resolveThresholds,
  zoneModel,
  type AnyZoneSet,
  type ComputedZone,
  type ZoneBand,
  type ZoneBasis,
  type ZoneKind,
  type ZoneModel,
  type ZoneSettings,
  type ZoneSport,
} from "./zones.js";

/**
 * Lógica del editor de umbrales y zonas, compartida por la web y la app: borrador a
 * partir del perfil, lo que se envía a la API y las zonas que resultan de cada disciplina.
 */

export interface ZoneDraftBase {
  ftp?: number | null;
  lthr?: number | null;
  maxHr?: number | null;
  restHr?: number | null;
  thresholdPace?: number | null;
  css?: number | null;
  weightKg?: number | null;
}

export interface ZoneDraft<B extends ZoneDraftBase = ZoneDraftBase> {
  base: B;
  zones: ZoneSettings;
}

/** Disciplinas que se pueden añadir en cada tipo de zona. */
export const ZONE_ADDABLE: Record<ZoneKind, Sport[]> = {
  hr: ["run", "bike", "swim", "mtb", "row", "ski", "walk", "hike", "other"],
  power: ["bike", "run", "mtb", "row", "ski", "other"],
  pace: ["swim", "walk", "hike"],
};

/** Conjunto con umbral propio (potencia/ritmo) o pulsos propios (FC). */
export type EditableZoneSet = AnyZoneSet & { threshold?: number | null; lthr?: number | null; maxHr?: number | null; restHr?: number | null };

function ensureDefault<T extends AnyZoneSet>(sets: T[] | undefined, kind: ZoneKind): T[] {
  const list = sets ?? [];
  return list.some((s) => s.sport === "default") ? list : [{ sport: "default", method: defaultMethod(kind, "default") } as T, ...list];
}

/** Borrador editable: siempre con «por defecto» y con la CSS como disciplina Natación. */
export function zoneDraft<B extends ZoneDraftBase>(base: B, zones: ZoneSettings | null | undefined): ZoneDraft<B> {
  let pace = ensureDefault(zones?.pace, "pace");
  if (base.css && !pace.some((s) => s.sport === "swim")) pace = [...pace, { sport: "swim", method: "css", threshold: base.css }];
  return { base: { ...base }, zones: { hr: ensureDefault(zones?.hr, "hr"), power: ensureDefault(zones?.power, "power"), pace } };
}

/** Lo que se envía a `PATCH /api/me`: los umbrales por defecto van al perfil. */
export function zoneDraftPatch<B extends ZoneDraftBase>(d: ZoneDraft<B>): B & { css: number | null; zones: ZoneSettings } {
  const strip = (s: AnyZoneSet) => (s.sport === "default" ? { sport: s.sport, method: s.method, custom: s.custom ?? null } : s);
  const swim = d.zones.pace.find((s) => s.sport === "swim") as EditableZoneSet | undefined;
  return {
    ...d.base,
    css: swim?.threshold ?? null,
    zones: { hr: d.zones.hr.map(strip), power: d.zones.power.map(strip), pace: d.zones.pace.map(strip) } as ZoneSettings,
  };
}

/** Nueva disciplina para un tipo (natación en ritmo parte de la CSS que hubiera). */
export function newZoneSet(kind: ZoneKind, sport: Sport, draft: ZoneDraft): AnyZoneSet {
  const fresh: EditableZoneSet = { sport, method: defaultMethod(kind, sport) };
  if (kind === "pace" && sport === "swim") fresh.threshold = draft.base.css;
  return fresh;
}

/** Modelos que tienen sentido para una disciplina (la natación usa los de CSS). */
export function zoneModelsFor(kind: ZoneKind, sport: ZoneSport): ZoneModel[] {
  const swim = sport === "swim";
  return modelsFor(kind).filter((m) => (kind !== "pace" ? true : swim ? m.basis === "css_offset" : m.basis !== "css_offset"));
}

export interface ZoneSetView {
  model: ZoneModel | null;
  basis: ZoneBasis;
  bands: ZoneBand[];
  /** Umbral efectivo de potencia/ritmo (null en FC o si falta). */
  threshold: number | null;
  lthr: number | null;
  maxHr: number | null;
  restHr: number | null;
  zones: ComputedZone[] | null;
}

/** Zonas resultantes de una disciplina del borrador (hereda de «por defecto» lo que no fije). */
export function zoneSetView(kind: ZoneKind, set: AnyZoneSet, draft: ZoneDraft): ZoneSetView {
  const isDefault = set.sport === "default";
  const sport = set.sport as Sport;
  let eff: ZoneDraftBase;
  if (isDefault) eff = draft.base;
  else {
    const sets = (draft.zones[kind] as AnyZoneSet[]).map((x) => (x.sport === set.sport ? set : x));
    eff = resolveThresholds(draft.base, { ...draft.zones, [kind]: sets } as ZoneSettings, sport);
  }
  const threshold =
    kind === "power"
      ? (eff.ftp ?? null)
      : kind === "pace"
        ? set.sport === "swim"
          ? (eff.css ?? null)
          : (eff.thresholdPace ?? null)
        : null;
  const model = set.method === "custom" ? null : (zoneModel(set.method) ?? null);
  const basis = model?.basis ?? CUSTOM_BASIS[kind];
  const bands = model?.zones ?? set.custom ?? [];
  const t = { threshold, lthr: eff.lthr ?? null, maxHr: eff.maxHr ?? null, restHr: eff.restHr ?? null };
  return { model, basis, bands: [...bands], ...t, zones: computeZones(basis, bands, t) };
}

/** Cambiar el modelo; «custom» parte de las bandas del modelo actual (o del de por defecto). */
export function withZoneMethod(kind: ZoneKind, set: AnyZoneSet, method: string): AnyZoneSet {
  if (method !== "custom") return { ...set, method, custom: null };
  const current = set.method === "custom" ? null : zoneModel(set.method);
  const sport = set.sport === "swim" ? "run" : set.sport;
  const from = current && current.basis === CUSTOM_BASIS[kind] ? current : zoneModel(defaultMethod(kind, sport))!;
  return { ...set, method, custom: from.zones.map((z) => ({ ...z })) };
}

/** Color de cada zona (Z1 gris … Z7 morado), igual en la web y la app. */
export const ZONE_COLORS = ["#94a3b8", "#3b82f6", "#22c55e", "#eab308", "#f97316", "#ef4444", "#a855f7", "#7c3aed", "#6d28d9", "#4c1d95"];
