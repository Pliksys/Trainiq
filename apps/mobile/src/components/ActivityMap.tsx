import { useRef, useState } from "react";
import { Modal, Pressable, View } from "react-native";
import MapView, { Marker, Polyline, type LatLng } from "react-native-maps";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useColors } from "../lib/theme";
import { T } from "./ui";

/** Puntos del recorrido a partir de las series (sin huecos). */
export function trackOf(lat?: (number | null)[], lng?: (number | null)[]): LatLng[] {
  if (!lat || !lng) return [];
  const pts: LatLng[] = [];
  for (let i = 0; i < lat.length; i++) {
    const a = lat[i];
    const b = lng[i];
    if (a != null && b != null && (a !== 0 || b !== 0)) pts.push({ latitude: a, longitude: b });
  }
  return pts;
}

const PADDING = { top: 30, right: 30, bottom: 30, left: 30 };

function RouteMap({ track, interactive }: { track: LatLng[]; interactive: boolean }) {
  const ref = useRef<MapView>(null);
  return (
    <MapView
      ref={ref}
      style={{ flex: 1 }}
      scrollEnabled={interactive}
      zoomEnabled={interactive}
      rotateEnabled={false}
      pitchEnabled={false}
      toolbarEnabled={false}
      onMapReady={() => ref.current?.fitToCoordinates(track, { edgePadding: PADDING, animated: false })}
      onLayout={() => ref.current?.fitToCoordinates(track, { edgePadding: PADDING, animated: false })}
    >
      <Polyline coordinates={track} strokeColor="#0891b2" strokeWidth={4} />
      <Marker coordinate={track[0]!} pinColor="green" title="Salida" />
      <Marker coordinate={track[track.length - 1]!} pinColor="red" title="Llegada" />
    </MapView>
  );
}

/** Recorrido en Apple Maps; al tocarlo se abre a pantalla completa para moverlo y ampliarlo. */
export function ActivityMap({ track, height = 220 }: { track: LatLng[]; height?: number }) {
  const c = useColors();
  const [full, setFull] = useState(false);
  const insets = useSafeAreaInsets();
  if (track.length < 2) return null;
  return (
    <>
      <Pressable onPress={() => setFull(true)} style={{ height, borderRadius: 12, overflow: "hidden" }}>
        <View pointerEvents="none" style={{ flex: 1 }}>
          <RouteMap track={track} interactive={false} />
        </View>
      </Pressable>
      <Modal visible={full} animationType="slide" onRequestClose={() => setFull(false)}>
        <View style={{ flex: 1 }}>
          <RouteMap track={track} interactive />
          <Pressable
            onPress={() => setFull(false)}
            style={{ position: "absolute", top: insets.top + 8, right: 16, backgroundColor: c.panel, opacity: 0.94, borderRadius: 20, paddingHorizontal: 14, paddingVertical: 8 }}
          >
            <T bold>Cerrar</T>
          </Pressable>
        </View>
      </Modal>
    </>
  );
}
