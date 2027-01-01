import { trackPoint } from "@trainiq/client";
import { PHONE_TERRAIN, phoneCamera, projectPoint, routeOnTerrain, terrainOf, type HomeTrack, type Relief } from "@trainiq/core";
import { useQuery } from "@tanstack/react-query";
import { useIsFocused } from "expo-router";
import { useEffect, useMemo, useRef, useState, type ComponentProps } from "react";
import { Animated, Easing, Linking, Pressable, StyleSheet, View, useWindowDimensions } from "react-native";
import Svg, { Circle, Defs, LinearGradient, Polyline, Rect, Stop } from "react-native-svg";
import { api } from "../../lib/api";
import { useReduceMotion } from "../../lib/reduceMotion";
import { sportColor, useColors, useScheme } from "../../lib/theme";
import { BEFORE_SCROLL, OnTerrain, Screen, T } from "../ui";

/** Vuelta del punto que recorre la ruta. */
const LAP_MS = 36_000;
/** Puntos de la ruta por los que pasa la animación nativa. */
const STOPS = 80;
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

/** Ruta en anchos de pantalla, con el centro de la escena en (0, 0), y sus medidas. */
export interface PhoneRoute { points: [number, number][]; y: number; h: number }

export function useRoute(relief: Relief | null, track: HomeTrack | null): PhoneRoute | null {
  return useMemo(() => {
    if (!relief || !track?.lat || !track.lng) return null;
    const m = phoneCamera();
    const points = routeOnTerrain(terrainOf(relief), relief, track.lat, track.lng).map((p): [number, number] => {
      const [x, y] = projectPoint(m, p);
      return [x - 0.5, y * PHONE_TERRAIN.height - CENTER];
    });
    const ys = points.map((p) => p[1]);
    const [y0, y1] = [Math.min(...ys), Math.max(...ys)];
    return { points, y: (y0 + y1) / 2, h: y1 - y0 };
  }, [relief, track]);
}

/** Alto (en puntos) que necesita la ruta entre los textos y el perfil. */
export const routeSpace = (r: PhoneRoute, width: number) => Math.round(Math.max(170, Math.min(340, r.h * width * 1.15 + 56)));

/**
 * Fondo de Inicio y del calendario: el relieve en 3D que pinta el servidor. Son dos imágenes del
 * mismo terreno con la luz en sitios distintos; al fundirse, la luz parece recorrer las laderas.
 * Va dentro del contenido del scroll: sube con él hasta la barra y ahí se queda quieto.
 */
export function TerrainLayer({ id, scroll, center, route, track }: {
  id: string;
  scroll: Animated.Value;
  /** Dónde queda el centro de la escena, en puntos desde el principio del contenido. */
  center: number;
  route?: PhoneRoute | null;
  track?: HomeTrack | null;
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
  // La ruta, centrada en su hueco.
  const top = center - (CENTER + (route?.y ?? 0)) * w;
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
      {route && track && <RouteLine route={route} track={track} w={w} h={h} left={(w - screen.width) / 2} screenW={screen.width} scroll={scroll} run={focused && !still} />}
    </Animated.View>
  );
}

/** Pantalla sobre el relieve (Forma, Semana, Coach, sesiones): sin `scene`, el de Inicio, sin ruta. */
export function SceneScreen({ scene, children, ...screen }: Omit<ComponentProps<typeof Screen>, "background" | "scroll"> & {
  /** La ruta de esta actividad sobre su terreno, y dónde queda el centro de su hueco. */
  scene?: { id: string; center: number | null; route: PhoneRoute; track: HomeTrack } | null;
}) {
  const { terrain, relief } = useTerrain();
  const { height } = useWindowDimensions();
  const [scroll] = useState(() => new Animated.Value(BEFORE_SCROLL));
  const background = scene
    ? scene.center != null && <TerrainLayer key={scene.id} id={scene.id} scroll={scroll} center={scene.center} route={scene.route} track={scene.track} />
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

/** La ruta con sus series y el punto que la recorre, con lo que marcaba en cada sitio. */
function RouteLine({ route, track, w, h, left, screenW, scroll, run }: { route: PhoneRoute; track: HomeTrack; w: number; h: number; left: number; screenW: number; scroll: Animated.Value; run: boolean }) {
  const c = useColors();
  const dark = useScheme() === "dark";
  const pts = useMemo(() => route.points.map(([x, y]): [number, number] => [(x + 0.5) * w, (y + CENTER) * w]), [route, w]);
  const line = (from: number, to: number) => pts.slice(from, to + 1).map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(" ");
  const end = pts.length - 1;
  const fast: [number, number][] = [];
  for (let i = 0; i < end; i++) {
    if (!track.fast[i]) continue;
    let j = i;
    while (j < end && track.fast[j]) j++;
    fast.push([i, j]);
    i = j;
  }
  const [at] = useState(() => new Animated.Value(0));
  const [i, setI] = useState(Math.round(end * 0.42));
  const start = useRef(0);
  useEffect(() => {
    if (!run) {
      at.setValue(0.42);
      setI(Math.round(end * 0.42));
      return;
    }
    at.setValue(0);
    start.current = Date.now();
    const loop = Animated.loop(Animated.timing(at, { toValue: 1, duration: LAP_MS, easing: Easing.linear, useNativeDriver: true }));
    loop.start();
    // El texto, un par de veces por segundo: el punto lo mueve iOS.
    const timer = setInterval(() => setI(Math.round((((Date.now() - start.current) / LAP_MS) % 1) * end)), 450);
    return () => {
      loop.stop();
      clearInterval(timer);
    };
  }, [run, at, end]);
  const inputRange = Array.from({ length: STOPS + 1 }, (_, k) => k / STOPS);
  const stops = inputRange.map((u) => pts[Math.round(u * end)]!);
  const move = (f: (p: [number, number]) => number) => at.interpolate({ inputRange, outputRange: stops.map(f) });
  // La etiqueta no se sale de la pantalla.
  const TIP = 260;
  const tipX = (x: number) => Math.max(left + 8, Math.min(left + screenW - TIP - 8, x - TIP / 2));
  return (
    <Animated.View style={[StyleSheet.absoluteFill, { opacity: scroll.interpolate({ inputRange: [0, 220], outputRange: [1, 0], extrapolate: "clamp" }) }]}>
      <Svg width={w} height={h} style={StyleSheet.absoluteFill}>
        {/* Halo que la separa del terreno: luz en oscuro, borde blanco en claro. */}
        <Polyline points={line(0, end)} fill="none" stroke={dark ? c.accent : "#ffffff"} strokeOpacity={dark ? 0.28 : 1} strokeWidth={dark ? 11 : 8} strokeLinecap="round" strokeLinejoin="round" />
        <Polyline points={line(0, end)} fill="none" stroke={dark ? c.accent : "#0891b2"} strokeWidth={4} strokeLinecap="round" strokeLinejoin="round" />
        {fast.map(([a, b]) => <Polyline key={a} points={line(a, b)} fill="none" stroke={sportColor("run")} strokeWidth={4} strokeLinecap="round" strokeLinejoin="round" />)}
        <Circle cx={pts[0]![0]} cy={pts[0]![1]} r={5.5} fill="#16a34a" stroke={c.bg} strokeWidth={2.5} />
        <Circle cx={pts[end]![0]} cy={pts[end]![1]} r={5.5} fill={c.muted} stroke={c.bg} strokeWidth={2.5} />
      </Svg>
      <Animated.View style={{ position: "absolute", left: -8, top: -8, width: 16, height: 16, borderRadius: 8, borderWidth: 2.5, borderColor: c.bg, backgroundColor: c.text, transform: [{ translateX: move((p) => p[0]) }, { translateY: move((p) => p[1]) }] }} />
      <Animated.View style={{ position: "absolute", left: 0, top: -44, width: TIP, alignItems: "center", transform: [{ translateX: move((p) => tipX(p[0])) }, { translateY: move((p) => p[1]) }] }}>
        <View style={{ backgroundColor: `${c.panel}e6`, borderColor: c.border, borderWidth: 1, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4 }}>
          <T maxFontSizeMultiplier={1} numberOfLines={1} style={{ fontSize: 12, fontWeight: "600", fontVariant: ["tabular-nums"] }}>{trackPoint(track, i)}</T>
        </View>
      </Animated.View>
    </Animated.View>
  );
}

/** De dónde salen los datos del relieve. */
export const TerrainCredit = () => (
  <Pressable accessibilityRole="link" hitSlop={8} onPress={() => void Linking.openURL("https://github.com/tilezen/joerd/blob/master/docs/attribution.md")}>
    <T muted small style={{ textAlign: "right", fontSize: 11 }}>Relieve: Mapzen, Copernicus EU-DEM, NASA SRTM y otros</T>
  </Pressable>
);
