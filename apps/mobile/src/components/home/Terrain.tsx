import { PHONE_TERRAIN, type HomeTrack, type Relief } from "@trainiq/core";
import { useQuery } from "@tanstack/react-query";
import { useIsFocused } from "expo-router";
import { useEffect, useMemo, useState, type ComponentProps } from "react";
import { Animated, Easing, Linking, Pressable, StyleSheet, useWindowDimensions } from "react-native";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import { api } from "../../lib/api";
import { useReduceMotion } from "../../lib/reduceMotion";
import { useColors, useScheme } from "../../lib/theme";
import { BEFORE_SCROLL, OnTerrain, Screen, T } from "../ui";
import { RouteLayer, type RouteControl } from "./RouteMap";

/** En la imagen, altura del centro de la escena (en anchos de pantalla). */
const CENTER = PHONE_TERRAIN.center[1] * PHONE_TERRAIN.height;

/** El relieve de la última salida con GPS (la de hoy, si la hay), que va de fondo. */
export function useTerrain() {
  // Cuelga de «dashboard»: lo que refresca Inicio refresca también esto.
  const home = useQuery({ queryKey: ["dashboard", "home"], queryFn: api.home });
  const id = home.data?.terrain ?? null;
  const relief = useQuery({ queryKey: ["relief", id], queryFn: () => api.activities.relief(id!), enabled: !!id, staleTime: (q) => (q.state.data ? Infinity : 0), retry: false });
  return { home, terrain: id, relief: relief.data ?? null };
}

/**
 * El relieve de fondo sin ruta, que pinta el servidor (con ruta, `RouteLayer`). Son dos imágenes del
 * mismo terreno con la luz en sitios distintos; al fundirse, la luz parece recorrer las laderas.
 * Va dentro del contenido del scroll: sube con él hasta la barra y ahí se queda quieto.
 */
export function TerrainLayer({ id, scroll, center }: {
  id: string;
  scroll: Animated.Value;
  /** Dónde queda el centro de la escena, en puntos desde el principio del contenido. */
  center: number;
}) {
  const c = useColors();
  const scheme = useScheme();
  const screen = useWindowDimensions();
  const focused = useIsFocused();
  const still = useReduceMotion();
  // Que llegue hasta abajo de la pantalla.
  const scale = Math.max(1, Math.min(1.4, (screen.height - center) / ((PHONE_TERRAIN.height - CENTER) * screen.width)));
  const w = screen.width * scale;
  const h = PHONE_TERRAIN.height * w;
  const top = center - CENTER * w;
  const [light] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (still || !focused) return;
    const half = (toValue: number) => Animated.timing(light, { toValue, duration: 7000, easing: Easing.inOut(Easing.sin), useNativeDriver: true });
    const loop = Animated.loop(Animated.sequence([half(1), half(0)]));
    loop.start();
    return () => loop.stop();
  }, [light, still, focused]);
  const [ready, setReady] = useState(false);
  const [shown] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (ready) Animated.timing(shown, { toValue: 1, duration: 500, useNativeDriver: true }).start();
  }, [ready, shown]);
  const sources = useMemo(() => ([0, 1] as const).map((l) => api.activities.reliefImage(id, scheme, l)), [id, scheme]);
  return (
    <Animated.View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ position: "absolute", left: (screen.width - w) / 2, top, width: w, height: h, transform: [{ translateY: scroll.interpolate({ inputRange: [0, 1], outputRange: [0, 1], extrapolateLeft: "clamp" }) }] }}
    >
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: shown }]}>
        <Animated.Image source={sources[0]} style={StyleSheet.absoluteFill} onLoad={() => setReady(true)} />
        <Animated.Image source={sources[1]} style={[StyleSheet.absoluteFill, { opacity: light }]} />
      </Animated.View>
      {/* Los bordes de la imagen se funden con el fondo. */}
      <Svg width={w} height={h} style={StyleSheet.absoluteFill}>
        <Defs>
          <LinearGradient id="relieve" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={c.bg} stopOpacity="1" />
            <Stop offset="0.24" stopColor={c.bg} stopOpacity="0.55" />
            <Stop offset="0.34" stopColor={c.bg} stopOpacity="0" />
            <Stop offset="0.9" stopColor={c.bg} stopOpacity="0" />
            <Stop offset="1" stopColor={c.bg} stopOpacity="1" />
          </LinearGradient>
        </Defs>
        <Rect width={w} height={h} fill="url(#relieve)" />
      </Svg>
    </Animated.View>
  );
}

/** La ruta de una sesión sobre su terreno; si el móvil no puede pintarla, el terreno solo. */
export function RouteScene({ id, scroll, center, ...route }: {
  id: string;
  relief: Relief;
  track: HomeTrack;
  control: RouteControl;
  scroll: Animated.Value;
  center: number;
}) {
  const [failed, setFailed] = useState(false);
  return failed ? <TerrainLayer id={id} scroll={scroll} center={center} /> : <RouteLayer {...route} scroll={scroll} center={center} onFail={() => setFailed(true)} />;
}

/** Pantalla sobre el relieve (Forma, Semana, Coach, sesiones): sin `scene`, el de Inicio, sin ruta. */
export function SceneScreen({ scene, children, ...screen }: Omit<ComponentProps<typeof Screen>, "background" | "scroll"> & {
  /** La ruta de esta actividad sobre su terreno, y dónde queda el centro de su hueco. */
  scene?: { id: string; center: number | null; relief: Relief; track: HomeTrack; control: RouteControl } | null;
}) {
  const { terrain, relief } = useTerrain();
  const { height } = useWindowDimensions();
  const [scroll] = useState(() => new Animated.Value(BEFORE_SCROLL));
  const background = scene
    ? scene.center != null && <RouteScene key={scene.id} {...scene} center={scene.center} scroll={scroll} />
    : terrain && relief && <TerrainLayer key={terrain} id={terrain} scroll={scroll} center={height * 0.32} />;
  return (
    <OnTerrain.Provider value>
      <Screen {...screen} scroll={scroll} background={background || null}>
        {children}
        {background ? <TerrainCredit /> : null}
      </Screen>
    </OnTerrain.Provider>
  );
}

/** De dónde salen los datos del relieve. */
export const TerrainCredit = () => (
  <Pressable accessibilityRole="link" hitSlop={8} onPress={() => void Linking.openURL("https://github.com/tilezen/joerd/blob/master/docs/attribution.md")}>
    <T muted small style={{ textAlign: "right", fontSize: 11 }}>Relieve: Mapzen, Copernicus EU-DEM, NASA SRTM y otros</T>
  </Pressable>
);
