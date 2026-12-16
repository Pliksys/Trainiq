import { MUSCLE_LEVEL_COLORS, MUSCLE_LEVEL_LABELS, bodyPaths, type BodyPathFill, type MuscleGroup } from "@trainiq/core";
import { useQuery } from "@tanstack/react-query";
import { View } from "react-native";
import Svg, { G, Path } from "react-native-svg";
import { api } from "../lib/api";
import { useColors, useScheme } from "../lib/theme";
import { Row, T } from "./ui";

type Sex = "male" | "female";
export type MuscleLevels = Partial<Record<MuscleGroup, number>>;

/** Rellenos del cuerpo que no dependen del trabajo (sin trabajar, piel y pelo), por tema. */
const NEUTRAL = {
  light: { 0: "#dde3ea", skin: "#eef1f5", hair: "#94a0b0", stroke: "#94a3b8" },
  dark: { 0: "#2a3a56", skin: "#34455f", hair: "#111b2e", stroke: "#5b6d8c" },
} as const;

/** Sexo del dibujo según el perfil: `female` → mujer; el resto, hombre. */
export function useBodySex(): Sex {
  const me = useQuery({ queryKey: ["me"], queryFn: api.me.get });
  return me.data?.gender === "female" ? "female" : "male";
}

function Side({ levels, side, sex, height }: { levels: MuscleLevels; side: "front" | "back"; sex: Sex; height: number }) {
  const scheme = useScheme();
  const n = NEUTRAL[scheme];
  const { viewBox, outline, paths } = bodyPaths(levels, side, sex);
  const [, , vw, vh] = viewBox.split(/\s+/).map(Number) as [number, number, number, number];
  const fill = (level: BodyPathFill["level"]) => (level === 1 || level === 2 || level === 3 ? MUSCLE_LEVEL_COLORS[level] : n[level]);
  return (
    <Svg width={(height * vw) / vh} height={height} viewBox={viewBox}>
      <G>
        {paths.map((p, i) => (
          <Path key={i} d={p.d} fill={fill(p.level)} />
        ))}
        <Path d={outline} fill="none" stroke={n.stroke} strokeWidth={3} strokeLinejoin="round" />
      </G>
    </Svg>
  );
}

/**
 * Mapa muscular: frente y espalda lado a lado, cada músculo con el color de su nivel
 * (3 directo mucho, 2 directo, 1 indirecto) y la leyenda debajo.
 */
export function BodyMap({ levels, height = 240, legend = true }: { levels: MuscleLevels; height?: number; legend?: boolean }) {
  const c = useColors();
  const sex = useBodySex();
  return (
    <View style={{ gap: 8, alignItems: "center" }}>
      <Row style={{ gap: 18, justifyContent: "center" }}>
        <View style={{ alignItems: "center", gap: 2 }}>
          <Side levels={levels} side="front" sex={sex} height={height} />
          <T muted small>Frente</T>
        </View>
        <View style={{ alignItems: "center", gap: 2 }}>
          <Side levels={levels} side="back" sex={sex} height={height} />
          <T muted small>Espalda</T>
        </View>
      </Row>
      {legend && (
        <Row style={{ gap: 12, flexWrap: "wrap", justifyContent: "center" }}>
          {([3, 2, 1] as const).map((l) => (
            <Row key={l} style={{ gap: 5 }}>
              <View style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: MUSCLE_LEVEL_COLORS[l] }} />
              <T small style={{ color: c.muted }}>{MUSCLE_LEVEL_LABELS[l]}</T>
            </Row>
          ))}
        </Row>
      )}
    </View>
  );
}
