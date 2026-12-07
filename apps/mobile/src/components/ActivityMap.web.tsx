/** En la web (vista previa de Expo) no hay mapa nativo: el mapa está en la web de Trainiq. */
export function trackOf(lat?: (number | null)[], lng?: (number | null)[]): { latitude: number; longitude: number }[] {
  if (!lat || !lng) return [];
  return lat.flatMap((a, i) => (a != null && lng[i] != null ? [{ latitude: a, longitude: lng[i]! }] : []));
}

export function ActivityMap(_: { track: { latitude: number; longitude: number }[]; height?: number }) {
  return null;
}
