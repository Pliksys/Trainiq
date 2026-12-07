import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { useEffect, useRef } from "react";

/** Puntos [lat, lng] de las series (sin huecos). */
export function trackOf(lat?: (number | null)[], lng?: (number | null)[]): [number, number][] {
  if (!lat || !lng) return [];
  const pts: [number, number][] = [];
  for (let i = 0; i < lat.length; i++) {
    const a = lat[i];
    const b = lng[i];
    if (a != null && b != null && (a !== 0 || b !== 0)) pts.push([a, b]);
  }
  return pts;
}

/** Recorrido de la actividad sobre OpenStreetMap, con la salida y la llegada. */
export function ActivityMap({ track, height = 320 }: { track: [number, number][]; height?: number }) {
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!el.current || track.length < 2) return;
    const map = L.map(el.current, { scrollWheelZoom: false, attributionControl: true });
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(map);
    const line = L.polyline(track, { color: "#2563eb", weight: 4, opacity: 0.9 }).addTo(map);
    const dot = (p: [number, number], color: string, title: string) =>
      L.circleMarker(p, { radius: 7, color: "#fff", weight: 2, fillColor: color, fillOpacity: 1 }).bindTooltip(title).addTo(map);
    dot(track[0]!, "#16a34a", "Salida");
    dot(track[track.length - 1]!, "#dc2626", "Llegada");
    map.fitBounds(line.getBounds(), { padding: [20, 20] });
    return () => {
      map.remove();
    };
  }, [track]);
  if (track.length < 2) return null;
  return <div ref={el} className="activity-map" style={{ height }} />;
}
