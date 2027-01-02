import { routeInk, terrainScene, trackPoint } from "@trainiq/client";
import { RouteMapMotion, fitRoute, pointDepth, projectPoint, routeMarks, routeOnTerrain, terrainOf, type HomeTrack, type Relief, type Terrain } from "@trainiq/core";
import { GLView, type ExpoWebGLRenderingContext } from "expo-gl";
import { useIsFocused } from "expo-router";
import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { Animated, AppState, Modal, PanResponder, Pressable, StyleSheet, View, useWindowDimensions, type GestureResponderEvent } from "react-native";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useReduceMotion } from "../../lib/reduceMotion";
import { useColors, useScheme } from "../../lib/theme";
import { Icon } from "../Icon";
import { T } from "../ui";
import { TrackProfile } from "./Hero";

// El mapa de la ruta en 3D, que se gira y se acerca con el dedo: el mismo terreno, la misma cámara y la
// misma tinta que la web (`RouteMapMotion` y `terrainGl.ts`), pintados con `expo-gl`.

/** Lo que comparten el mapa, su hueco y el perfil. */
export interface RouteControl {
  motion: RefObject<RouteMapMotion | null>;
  /** Posición (0 a 1) que se señala en el perfil; null: el punto va solo. */
  scrub: RefObject<number | null>;
  /** Por dónde va el punto (0 a 1), para la línea del perfil. */
  at: Animated.Value;
  /** El mapa ampliado lo tapa: no hace falta pintarlo. */
  covered: RefObject<boolean>;
}

export function useRouteControl(): RouteControl {
  const motion = useRef<RouteMapMotion | null>(null);
  const scrub = useRef<number | null>(null);
  const covered = useRef(false);
  const [at] = useState(() => new Animated.Value(0));
  return useMemo(() => ({ motion, scrub, at, covered }), [at]);
}

/** Alto del hueco para la ruta, en puntos. */
export const routeSpace = (width: number) => Math.round(Math.min(340, width * 0.8));

/** La malla, guardada mientras viva el relieve: calcularla se nota en el móvil. */
const meshes = new WeakMap<Relief, Terrain>();
function meshOf(relief: Relief) {
  const saved = meshes.get(relief);
  if (saved) return saved;
  const mesh = terrainOf(relief, 320, 240);
  meshes.set(relief, mesh);
  return mesh;
}

interface CanvasProps {
  relief: Relief;
  track: HomeTrack;
  control: RouteControl;
  /** Medidas del lienzo y, dentro de él, el hueco donde se encuadra la ruta. */
  w: number;
  h: number;
  box: { y: number; h: number };
  /** Ampliado: con los kilómetros, y se queda donde se deja. */
  free?: boolean;
  /** Cuánto se ve la ruta (0 a 1): al bajar por la página se desvanece. */
  alpha?: RefObject<number>;
  run: boolean;
  onFail?: () => void;
}

function RouteCanvas(props: CanvasProps) {
  const { relief, track, control, w, h, free = false } = props;
  const c = useColors();
  const dark = useScheme() === "dark";
  const still = useReduceMotion();
  const live = useRef({ ...props, dark, still });
  live.current = { ...props, dark, still };
  const [gl, setGl] = useState<ExpoWebGLRenderingContext | null>(null);
  const [shown] = useState(() => new Animated.Value(0));
  const [i, setI] = useState(0);
  const tipWidth = useRef(0);
  const marks = useMemo(() => (free && track.axis === "km" ? routeMarks(track.x) : []), [free, track]);
  const [tip] = useState(() => ({ x: new Animated.Value(-999), y: new Animated.Value(0), opacity: new Animated.Value(0) }));
  const spots = useMemo(() => marks.map(() => ({ x: new Animated.Value(-99), y: new Animated.Value(0), opacity: new Animated.Value(0) })), [marks]);

  useEffect(() => {
    if (!gl || !track.lat || !track.lng) return;
    const mesh = meshOf(relief);
    const draw = terrainScene(gl, mesh);
    const ink = routeInk(gl);
    if (!draw || !ink) {
      live.current.onFail?.();
      return;
    }
    const route = routeOnTerrain(mesh, relief, track.lat, track.lng);
    const map = new RouteMapMotion(route, mesh, { still: live.current.still, free });
    control.motion.current = map;
    const end = route.length - 1;
    let raf = 0;
    let last = 0;
    let drawn = "";
    let fitted = "";
    let view = { fov: 1, center: [0.5, 0.5] as [number, number] };
    let said = -1;
    let saidAt = 0;
    // Lo que se espera entre fotogramas. `expo-gl` encola lo que se le pide y presenta la imagen al final
    // de la cola: si se pide más deprisa de lo que pinta (un simulador, un móvil caliente), la cola no
    // deja de crecer y no llega a verse nada. Si al ir a pintar aún no había acabado, se va más despacio.
    let pace = 30;
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const { run, box, alpha, dark, still, w, h } = live.current;
      const seen = alpha?.current ?? 1;
      // Con la ruta fuera de la vista basta con que se mueva la luz.
      if (now - last < Math.max(pace, seen > 0 ? 30 : 90)) return;
      if (!run || (control.covered.current && !free) || AppState.currentState !== "active") return;
      const dt = last ? Math.min(0.25, (now - last) / 1000) : 0;
      last = now;
      const scrub = control.scrub.current;
      map.step(dt, scrub);
      const size = [w, h, box.y, box.h].join();
      // Quieto: solo se repinta si algo ha cambiado.
      const key = still ? [size, seen, dark, map.u, ...Object.values(map.pose).map((v) => v.toFixed(4))].join() : "";
      if (still && key === drawn) return;
      drawn = key;
      if (size !== fitted) {
        fitted = size;
        view = fitRoute(route, { x: 0, y: box.y, w, h: box.h }, w, h, 2 * Math.atan(Math.tan(0.575) * (h / 844)));
      }
      const asked = performance.now();
      gl.flushEXP?.(); // espera a que acabe el fotograma anterior (en web no existe)
      const late = performance.now() - asked;
      pace = late > 6 ? Math.min(1500, pace * 1.3 + late) : Math.max(30, pace * 0.95);
      const m = map.camera({ aspect: w / h, ...view });
      const spot = map.at(map.u);
      draw(m, still ? 9 : now / 1000, dark);
      ink(m, route, track.fast, spot, { w, h, dark, alpha: seen });
      gl.endFrameEXP();

      control.at.setValue(map.u);
      const [x, y] = projectPoint(m, spot);
      tip.x.setValue(Math.max(8, Math.min(w - tipWidth.current - 8, x * w - tipWidth.current / 2)));
      tip.y.setValue(y * h - 46);
      tip.opacity.setValue(seen);
      spots.forEach((s, k) => {
        const p = route[marks[k]![1]]!;
        const [x, y] = projectPoint(m, p);
        s.x.setValue(x * w - 20);
        s.y.setValue(y * h - 12);
        s.opacity.setValue(pointDepth(m, p) > 0.06 ? 1 : 0);
      });
      const at = Math.round(map.u * end);
      if (at !== said && (scrub != null || now - saidAt > 400)) {
        said = at;
        saidAt = now;
        setI(at);
      }
    };
    raf = requestAnimationFrame(frame);
    Animated.timing(shown, { toValue: 1, duration: 500, useNativeDriver: true }).start();
    return () => {
      cancelAnimationFrame(raf);
      control.motion.current = null;
    };
  }, [gl, relief, track, control, free, marks, spots, tip, shown]);

  // «Reducir movimiento» se puede cambiar con la app abierta.
  useEffect(() => {
    const map = control.motion.current;
    if (!map) return;
    map.playing = !still;
    if (still) map.u = 0.42;
  }, [still, control]);

  return (
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ width: w, height: h, overflow: "hidden" }}>
      {/* A la mitad y ampliado al doble: 1,5 píxeles por punto bastan y gasta la cuarta parte. */}
      <Animated.View style={{ width: w / 2, height: h / 2, opacity: shown, transform: [{ translateX: w / 4 }, { translateY: h / 4 }, { scale: 2 }] }}>
        <GLView style={{ flex: 1 }} onContextCreate={setGl} />
      </Animated.View>
      {marks.map(([km], k) => (
        <Animated.View key={km} style={{ position: "absolute", left: 0, top: 0, width: 40, alignItems: "center", opacity: spots[k]!.opacity, transform: [{ translateX: spots[k]!.x }, { translateY: spots[k]!.y }] }}>
          <View style={{ minWidth: 24, height: 24, paddingHorizontal: 4, borderRadius: 12, borderWidth: 1.5, borderColor: c.accent, backgroundColor: c.panel, alignItems: "center", justifyContent: "center" }}>
            <T maxFontSizeMultiplier={1} style={{ fontSize: 12, fontWeight: "700" }}>{km}</T>
          </View>
        </Animated.View>
      ))}
      <Animated.View onLayout={(e) => { tipWidth.current = e.nativeEvent.layout.width; }} style={{ position: "absolute", left: 0, top: 0, opacity: tip.opacity, transform: [{ translateX: tip.x }, { translateY: tip.y }] }}>
        <View style={{ backgroundColor: `${c.panel}e6`, borderColor: c.border, borderWidth: 1, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4 }}>
          <T maxFontSizeMultiplier={1} numberOfLines={1} style={{ fontSize: 12, fontWeight: "600", fontVariant: ["tabular-nums"] }}>{trackPoint(track, i)}</T>
        </View>
      </Animated.View>
    </View>
  );
}

/** Lo que el lienzo sobresale por arriba del contenido: por detrás de la cabecera. */
const ABOVE = 180;

/**
 * El mapa de la ruta de fondo en una pantalla con scroll: sube con el contenido hasta que su hueco llega a
 * la barra y ahí se queda quieto mientras la ruta se desvanece. Se toca en su hueco (`RouteSpace`).
 */
export function RouteLayer({ relief, track, control, scroll, center, onFail }: {
  relief: Relief;
  track: HomeTrack;
  control: RouteControl;
  scroll: Animated.Value;
  /** Centro del hueco, en puntos desde el principio del contenido. */
  center: number;
  onFail: () => void;
}) {
  const { bg } = useColors();
  const { width: w, height } = useWindowDimensions();
  const focused = useIsFocused();
  const bar = useSafeAreaInsets().top + 48;
  const space = routeSpace(w);
  // Cuánto sube con el contenido, y dónde empieza el lienzo: más arriba el terreno ya se ha fundido del todo.
  const pin = Math.max(0, Math.round(center - space / 2 - bar));
  const top = Math.round(Math.max(-ABOVE, center - 0.95 * w));
  const h = Math.round(height + pin - top);
  const cy = center - top;
  const alpha = useRef(1);
  useEffect(() => {
    const id = scroll.addListener(({ value }) => (alpha.current = Math.max(0, Math.min(1, 1 - (value - pin) / 220))));
    return () => scroll.removeListener(id);
  }, [scroll, pin]);
  const stop = (fromCenter: number) => Math.max(0, Math.min(1, (cy + fromCenter * w) / h));
  return (
    <Animated.View
      pointerEvents="none"
      style={{ position: "absolute", left: 0, top, width: w, height: h, transform: [{ translateY: scroll.interpolate({ inputRange: [pin, pin + 1], outputRange: [0, 1], extrapolateLeft: "clamp" }) }] }}
    >
      <RouteCanvas relief={relief} track={track} control={control} w={w} h={h} box={{ y: cy - space / 2, h: space }} alpha={alpha} run={focused} onFail={onFail} />
      {/* Por arriba se funde con el fondo, para que se lean los textos. */}
      <Svg width={w} height={cy} style={{ position: "absolute", left: 0, top: 0 }}>
        <Defs>
          <LinearGradient id="ruta" x1="0" y1="0" x2="0" y2={h} gradientUnits="userSpaceOnUse">
            <Stop offset={stop(-0.95)} stopColor={bg} stopOpacity="1" />
            <Stop offset={stop(-0.42)} stopColor={bg} stopOpacity="0.55" />
            <Stop offset={stop(-0.2)} stopColor={bg} stopOpacity="0" />
          </LinearGradient>
        </Defs>
        <Rect width={w} height={cy} fill="url(#ruta)" />
      </Svg>
    </Animated.View>
  );
}

/**
 * Dedos sobre el mapa. En la página (`free` = false), de lado gira y hacia arriba o abajo se desplaza la
 * pantalla; ampliado, también se inclina y con dos dedos se arrastra.
 */
function useMapGestures(control: RouteControl, free: boolean, height: number) {
  return useMemo(() => {
    let before: { n: number; x: number; y: number; size: number; angle: number } | null = null;
    const read = (e: GestureResponderEvent) => {
      const t = [...e.nativeEvent.touches].sort((a, b) => Number(a.identifier) - Number(b.identifier)).slice(0, 2);
      const [a, b] = [t[0], t[1] ?? t[0]];
      if (!a || !b) return null;
      return { n: t.length, x: (a.pageX + b.pageX) / 2, y: (a.pageY + b.pageY) / 2, size: Math.hypot(b.pageX - a.pageX, b.pageY - a.pageY), angle: Math.atan2(b.pageY - a.pageY, b.pageX - a.pageX) };
    };
    const end = () => {
      before = null;
      control.motion.current?.hold(false);
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: (e) => free || e.nativeEvent.touches.length === 2,
      onMoveShouldSetPanResponder: (e, g) => free || e.nativeEvent.touches.length === 2 || (Math.abs(g.dx) > 6 && Math.abs(g.dx) > Math.abs(g.dy)),
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => {
        before = read(e);
        control.motion.current?.hold(true);
      },
      onPanResponderMove: (e) => {
        const now = read(e);
        const map = control.motion.current;
        // Al poner o quitar un dedo cambia el centro: se empieza a contar desde ahí.
        if (now && before && map && now.n === before.n) {
          const [dx, dy] = [now.x - before.x, now.y - before.y];
          if (now.n === 2) {
            map.pinch(now.size / Math.max(1, before.size), now.angle - before.angle);
            if (free) map.pan(dx, dy, height);
          } else map.drag(dx, free ? dy : 0);
        }
        before = now;
      },
      onPanResponderRelease: end,
      onPanResponderTerminate: end,
    }).panHandlers;
  }, [control, free, height]);
}

interface RouteProps {
  relief: Relief;
  track: HomeTrack;
  title: string;
  gain: number | null;
}

/** El hueco de la página donde se ve la ruta: aquí se gira el mapa, y el botón lo amplía. */
export function RouteSpace({ control, onCenter, ...route }: RouteProps & { control: RouteControl; onCenter: (y: number) => void }) {
  const c = useColors();
  const { width, height } = useWindowDimensions();
  const space = routeSpace(width);
  const handlers = useMapGestures(control, false, height);
  const [full, setFull] = useState(false);
  const show = (on: boolean) => {
    control.covered.current = on;
    setFull(on);
  };
  return (
    <View {...handlers} style={{ height: space, marginHorizontal: -16 }} onLayout={(e) => onCenter(e.nativeEvent.layout.y + space / 2)}>
      <Pressable
        onPress={() => show(true)}
        accessibilityRole="button"
        accessibilityLabel="Ampliar el mapa"
        style={({ pressed }) => ({ position: "absolute", right: 16, bottom: 4, width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", backgroundColor: `${c.panel}e6`, borderWidth: StyleSheet.hairlineWidth, borderColor: c.border, opacity: pressed ? 0.6 : 1 })}
      >
        <Icon name="arrow.up.left.and.arrow.down.right" glyph="⤢" size={18} color={c.text} />
      </Pressable>
      <Modal visible={full} animationType="fade" onRequestClose={() => show(false)}>
        {full && <RouteFull {...route} onClose={() => show(false)} />}
      </Modal>
    </View>
  );
}

/** El mapa de la ruta a pantalla completa: se gira, se inclina, se acerca y se arrastra. */
function RouteFull({ relief, track, title, gain, onClose }: RouteProps & { onClose: () => void }) {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const still = useReduceMotion();
  const control = useRouteControl();
  const handlers = useMapGestures(control, true, height);
  const [panel, setPanel] = useState(0);
  const [paused, setPaused] = useState<boolean | null>(null);
  const [following, setFollowing] = useState(false);
  const playing = paused == null ? !still : !paused;
  const [hint] = useState(() => new Animated.Value(1));
  useEffect(() => {
    Animated.timing(hint, { toValue: 0, delay: 6000, duration: 600, useNativeDriver: true }).start();
  }, [hint]);
  const act = (f: (m: RouteMapMotion) => void) => () => {
    const m = control.motion.current;
    if (!m) return;
    f(m);
    setPaused(!m.playing);
    setFollowing(m.following);
  };
  const top = insets.top + 60;
  const button = (label: string, icon: Parameters<typeof Icon>[0]["name"], glyph: string, onPress: () => void, on?: boolean) => (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={on == null ? undefined : { selected: on }}
      style={({ pressed }) => ({ flex: 1, minHeight: 46, borderRadius: 13, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, borderWidth: 1, borderColor: on ? c.accent : c.border, backgroundColor: on ? `${c.accent}38` : c.inputBg, opacity: pressed ? 0.6 : 1 })}
    >
      <Icon name={icon} glyph={glyph} size={16} color={c.text} />
      <T bold maxFontSizeMultiplier={1.2} numberOfLines={1} style={{ fontSize: 14 }}>{label}</T>
    </Pressable>
  );
  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      {panel > 0 && (
        <View style={StyleSheet.absoluteFill}>
          <RouteCanvas relief={relief} track={track} control={control} w={width} h={height} box={{ y: top, h: height - top - panel - insets.bottom - 50 }} free run />
        </View>
      )}
      <View
        {...handlers}
        style={StyleSheet.absoluteFill}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={`Mapa de ${title}`}
        accessibilityHint="Desliza hacia arriba o abajo para girarlo"
        accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
        onAccessibilityAction={(e) => control.motion.current?.drag(e.nativeEvent.actionName === "increment" ? -100 : 100)}
      />
      <View pointerEvents="box-none" style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingTop: insets.top + 8, paddingHorizontal: 16 }}>
        <View pointerEvents="none" style={{ flex: 1 }}><T numberOfLines={2} maxFontSizeMultiplier={1.3} style={{ fontSize: 20, fontWeight: "700" }}>{title}</T></View>
        <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Cerrar el mapa" style={({ pressed }) => ({ width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", backgroundColor: `${c.panel}e6`, borderWidth: StyleSheet.hairlineWidth, borderColor: c.border, opacity: pressed ? 0.6 : 1 })}>
          <Icon name="xmark" glyph="✕" size={17} color={c.text} />
        </Pressable>
      </View>
      <View pointerEvents="none" style={{ flex: 1 }} />
      <Animated.View pointerEvents="none" style={{ opacity: hint, alignItems: "center", marginBottom: 10 }}>
        <View style={{ backgroundColor: `${c.bg}b3`, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 4 }}><T maxFontSizeMultiplier={1.2} style={{ fontSize: 14, fontWeight: "600" }}>Un dedo gira · dos dedos acercan y mueven</T></View>
      </Animated.View>
      <View onLayout={(e) => setPanel(e.nativeEvent.layout.height)} style={{ marginHorizontal: 12, marginBottom: insets.bottom + 8, borderRadius: 22, borderWidth: 1, borderColor: c.border, backgroundColor: `${c.panel}eb`, padding: 14, gap: 8 }}>
        <TrackProfile track={track} gain={gain} control={control} direct />
        <View style={{ flexDirection: "row", gap: 8 }}>
          {button(playing ? "Pausa" : "Mover", playing ? "pause.fill" : "play.fill", playing ? "‖" : "▶", act((m) => void (m.playing = !m.playing)))}
          {button("Seguir", "location.north.fill", "▲", act((m) => (m.following ? m.recenter() : m.follow())), following)}
          {button("Centrar", "scope", "⌖", act((m) => m.recenter()))}
        </View>
      </View>
    </View>
  );
}
