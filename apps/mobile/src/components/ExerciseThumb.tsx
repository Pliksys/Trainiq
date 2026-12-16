import type { Exercise } from "@trainiq/client";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Animated, Image, Pressable, View, type StyleProp, type ViewStyle } from "react-native";
import { API_URL, api } from "../lib/api";
import { sportColor, useColors } from "../lib/theme";
import { T } from "./ui";

/** URL de una imagen de ejercicio: las del catálogo son rutas de la web («/exercises/…»). */
export const exerciseImageUrl = (src: string) => (src.startsWith("/") ? `${API_URL}${src}` : src);

/** Ejercicios de un entreno por id (catálogo y propios, con el vídeo e imagen del usuario). */
export function useExercises(ids: string[]) {
  const sorted = [...new Set(ids)].sort();
  const q = useQuery({ queryKey: ["exercises-by-ids", sorted], queryFn: () => api.exercises.byIds(sorted), enabled: sorted.length > 0 });
  const map = new Map<string, Exercise>((q.data ?? []).map((e) => [e.id, e]));
  return { ...q, map };
}

/**
 * Imágenes de un ejercicio que se alternan como un GIF (posición inicial y final, con
 * fundido). Con una sola imagen (o un GIF del usuario) se muestra tal cual.
 */
export function ExerciseImages({ images, style, resizeMode = "cover", interval = 800 }: { images: string[]; style?: StyleProp<ViewStyle>; resizeMode?: "cover" | "contain"; interval?: number }) {
  const urls = images.slice(0, 2).map(exerciseImageUrl);
  const second = useRef(new Animated.Value(0)).current;
  const [failed, setFailed] = useState(false);
  const animate = urls.length > 1;
  useEffect(() => {
    if (!animate) return;
    let on = false;
    const t = setInterval(() => {
      on = !on;
      Animated.timing(second, { toValue: on ? 1 : 0, duration: 220, useNativeDriver: true }).start();
    }, interval);
    return () => clearInterval(t);
  }, [animate, interval, second]);
  if (failed || !urls.length) return null;
  return (
    <View style={[{ overflow: "hidden" }, style]}>
      <Image source={{ uri: urls[0] }} style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }} resizeMode={resizeMode} onError={() => setFailed(true)} />
      {animate && (
        <Animated.Image source={{ uri: urls[1] }} style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, opacity: second }} resizeMode={resizeMode} />
      )}
    </View>
  );
}

/**
 * Miniatura cuadrada de un ejercicio (animada si tiene dos imágenes). Sin imágenes: la
 * inicial del ejercicio en el color de fuerza. Con `onPress`, se puede tocar.
 */
export function ExerciseThumb({ name, images, size = 44, onPress }: { name: string; images?: string[] | null; size?: number; onPress?: () => void }) {
  const c = useColors();
  const radius = Math.round(size * 0.22);
  const color = sportColor("strength");
  const box: ViewStyle = { width: size, height: size, borderRadius: radius, borderWidth: 1, borderColor: c.border };
  const body = images?.length ? (
    <View style={[box, { overflow: "hidden", backgroundColor: color + "22" }]}>
      <Fallback name={name} size={size} color={color} />
      <ExerciseImages images={images} style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }} />
    </View>
  ) : (
    <View style={[box, { backgroundColor: color + "22", borderColor: color + "55" }]}>
      <Fallback name={name} size={size} color={color} />
    </View>
  );
  if (!onPress) return body;
  return (
    <Pressable onPress={onPress} hitSlop={4} style={({ pressed }) => pressed && { opacity: 0.6 }}>
      {body}
    </Pressable>
  );
}

function Fallback({ name, size, color }: { name: string; size: number; color: string }) {
  return (
    <View style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, alignItems: "center", justifyContent: "center" }}>
      <T style={{ color, fontWeight: "700", fontSize: Math.round(size * 0.42) }}>{name.trim().slice(0, 1).toUpperCase() || "?"}</T>
    </View>
  );
}
