import type { User } from "@trainiq/client";
import { SPORT_LABELS, zoneDraft, type Sport, type ZoneKind } from "@trainiq/core";
import type { SFSymbol } from "expo-symbols";

/** Tipos de zona con el color e icono de TrainingPeaks. */
export const ZONE_KINDS: { kind: ZoneKind; label: string; color: string; symbol: SFSymbol; glyph: string }[] = [
  { kind: "hr", label: "Frecuencia cardíaca", color: "#db2777", symbol: "heart", glyph: "♡" },
  { kind: "power", label: "Potencia", color: "#9333ea", symbol: "bolt", glyph: "ϟ" },
  { kind: "pace", label: "Velocidad/ritmo", color: "#2563eb", symbol: "gauge.with.dots.needle.bottom.50percent", glyph: "◔" },
];

export const zoneSetTitle = (sport: string) => (sport === "default" ? "Por defecto" : SPORT_LABELS[sport as Sport]);

export type ProfileBase = Pick<User, "ftp" | "lthr" | "maxHr" | "restHr" | "thresholdPace" | "css" | "weightKg">;

export function draftOf(u: User) {
  return zoneDraft<ProfileBase>(
    { ftp: u.ftp, lthr: u.lthr, maxHr: u.maxHr, restHr: u.restHr, thresholdPace: u.thresholdPace, css: u.css, weightKg: u.weightKg },
    u.zones,
  );
}
