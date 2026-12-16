import { useRef, type ReactNode } from "react";
import { Animated, PanResponder, Pressable, View } from "react-native";
import { T } from "./ui";

export interface SwipeAction {
  label: string;
  color: string;
  onPress: () => void;
}

const ACTION_W = 76;

/**
 * Fila que se desliza para mostrar acciones (como en Mail de iOS). Deslizar a la derecha
 * enseña `left` y a la izquierda, `right`. Solo con PanResponder y Animated de React
 * Native (sin dependencias nativas): el desplazamiento vertical de la agenda no se ve
 * afectado porque solo se activa con gestos claramente horizontales.
 */
export function SwipeRow({ children, left = [], right = [] }: { children: ReactNode; left?: SwipeAction[]; right?: SwipeAction[] }) {
  const x = useRef(new Animated.Value(0)).current;
  const open = useRef(0);
  const leftW = left.length * ACTION_W;
  const rightW = right.length * ACTION_W;
  const snap = (to: number) => {
    open.current = to;
    Animated.spring(x, { toValue: to, useNativeDriver: true, bounciness: 0, speed: 20 }).start();
  };
  const pan = useRef(
    PanResponder.create({
      // En captura: el gesto horizontal es de la fila aunque empiece sobre la tarjeta (que
      // es pulsable); así no se abre el entreno al deslizar.
      onMoveShouldSetPanResponderCapture: (_, g) => Math.abs(g.dx) > 12 && Math.abs(g.dx) > Math.abs(g.dy) * 2,
      onPanResponderTerminationRequest: () => false,
      onPanResponderMove: (_, g) => {
        const v = Math.max(-rightW - 20, Math.min(leftW + 20, open.current + g.dx));
        x.setValue(v);
      },
      onPanResponderRelease: (_, g) => {
        const v = open.current + g.dx;
        if (v > leftW / 2 && leftW) snap(leftW);
        else if (v < -rightW / 2 && rightW) snap(-rightW);
        else snap(0);
      },
      onPanResponderTerminate: () => snap(0),
    }),
  ).current;

  const button = (a: SwipeAction) => (
    <Pressable
      key={a.label}
      onPress={() => {
        snap(0);
        a.onPress();
      }}
      style={{ width: ACTION_W, backgroundColor: a.color, alignItems: "center", justifyContent: "center" }}
      accessibilityRole="button"
      accessibilityLabel={a.label}
    >
      <T small style={{ color: "#fff", fontWeight: "700" }}>{a.label}</T>
    </Pressable>
  );

  return (
    <View style={{ borderRadius: 12, overflow: "hidden" }}>
      <View style={{ position: "absolute", top: 0, bottom: 0, left: 0, right: 0, flexDirection: "row", justifyContent: "space-between" }}>
        {/* Las acciones solo se ven al deslizar: si la tarjeta es translúcida o se atenúa al pulsarla, no asoman. */}
        <Animated.View style={{ flexDirection: "row", opacity: x.interpolate({ inputRange: [0, 1], outputRange: [0, 1], extrapolate: "clamp" }) }}>{left.map(button)}</Animated.View>
        <Animated.View style={{ flexDirection: "row", opacity: x.interpolate({ inputRange: [-1, 0], outputRange: [1, 0], extrapolate: "clamp" }) }}>{right.map(button)}</Animated.View>
      </View>
      <Animated.View style={{ transform: [{ translateX: x }] }} {...pan.panHandlers}>
        {children}
      </Animated.View>
    </View>
  );
}
