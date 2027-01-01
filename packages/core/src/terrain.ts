/**
 * El terreno en 3D de Inicio: de coordenadas al «mundo» de la escena, la malla, la cámara y la luz.
 * Es puro para que la web (WebGL) y el servidor (la imagen que usa la app) pinten lo mismo y el
 * recorrido caiga siempre en su sitio.
 *
 * Mundo: 4 de ancho (x, oeste a este) por 3 de fondo (z, norte a sur), con la altura en y.
 */

export const TERRAIN = { width: 4, depth: 3, height: 0.42, contours: 34 } as const;

/** Zona del mapa, en Mercator normalizado (0 a 1): el centro y cuánto miden los 4 de ancho. */
export interface TerrainArea {
  cx: number;
  cy: number;
  span: number;
}

/** Relieve de una zona. `heights`: w × h alturas de 0 a 1 en 16 bits (big endian), en base64. */
export interface Relief extends TerrainArea {
  w: number;
  h: number;
  heights: string;
}

/** Mundo: posición de un punto o vector. */
export type Vec3 = [number, number, number];

const EARTH_M = 40_075_016;
/** Ancho mínimo de la zona: una pista de atletismo no llena la pantalla. */
const MIN_WIDTH_M = 4_000;

export function mercator(lat: number, lng: number): [number, number] {
  const s = Math.sin((Math.max(-85, Math.min(85, lat)) * Math.PI) / 180);
  return [lng / 360 + 0.5, 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)];
}

/** Zona que rodea un recorrido: él ocupa el centro y alrededor se ve el paisaje. */
export function terrainArea(lat: number[], lng: number[]): TerrainArea | null {
  if (!lat.length || lat.length !== lng.length) return null;
  let x0 = 1, x1 = 0, y0 = 1, y1 = 0;
  for (let i = 0; i < lat.length; i++) {
    const [x, y] = mercator(lat[i]!, lng[i]!);
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    y0 = Math.min(y0, y);
    y1 = Math.max(y1, y);
  }
  const cy = (y0 + y1) / 2;
  const mid = lat.reduce((a, b) => a + b, 0) / lat.length;
  const min = MIN_WIDTH_M / (EARTH_M * Math.cos((mid * Math.PI) / 180));
  return { cx: (x0 + x1) / 2, cy, span: Math.max(min, ((x1 - x0) / 0.95) * TERRAIN.width, ((y1 - y0) / 0.72) * TERRAIN.width) };
}

/** Punto del mundo (x, z) de unas coordenadas. */
export function toWorld(a: TerrainArea, lat: number, lng: number): [number, number] {
  const [x, y] = mercator(lat, lng);
  return [((x - a.cx) / a.span) * TERRAIN.width, ((y - a.cy) / a.span) * TERRAIN.width];
}

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const B64_INDEX = new Map([...B64].map((c, i) => [c, i]));

/** Alturas (0 a 1) → base64 de 16 bits. */
export function encodeHeights(h: ArrayLike<number>): string {
  const bytes = new Uint8Array(h.length * 2);
  for (let i = 0; i < h.length; i++) {
    const v = Math.round(Math.max(0, Math.min(1, h[i]!)) * 65535);
    bytes[i * 2] = v >> 8;
    bytes[i * 2 + 1] = v & 255;
  }
  const out: string[] = [];
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i]! << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    const left = bytes.length - i;
    out.push(B64[n >> 18]! + B64[(n >> 12) & 63]! + (left > 1 ? B64[(n >> 6) & 63]! : "=") + (left > 2 ? B64[n & 63]! : "="));
  }
  return out.join("");
}

export function decodeHeights(b64: string): Float32Array {
  const bytes: number[] = [];
  for (let i = 0; i + 3 < b64.length; i += 4) {
    const [a, b, c, d] = [0, 1, 2, 3].map((k) => B64_INDEX.get(b64[i + k]!));
    bytes.push((a! << 2) | (b! >> 4));
    if (c != null) bytes.push(((b! & 15) << 4) | (c >> 2));
    if (d != null) bytes.push(((c! & 3) << 6) | d);
  }
  const out = new Float32Array(bytes.length >> 1);
  for (let i = 0; i < out.length; i++) out[i] = ((bytes[i * 2]! << 8) | bytes[i * 2 + 1]!) / 65535;
  return out;
}

/** Malla de alturas lista para pintar. */
export interface Terrain {
  w: number;
  h: number;
  /** 0 a 1, por filas de norte a sur. */
  heights: Float32Array;
}

const cubic = (a: number, b: number, c: number, d: number, t: number) => b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));

/** Relieve con más muestras (bicúbica): de cerca no se ven las facetas. */
export function terrainOf(r: Pick<Relief, "w" | "h" | "heights">, w = 512, h = 384): Terrain {
  const src = decodeHeights(r.heights);
  const at = (i: number, j: number) => src[Math.max(0, Math.min(r.h - 1, j)) * r.w + Math.max(0, Math.min(r.w - 1, i))]!;
  const heights = new Float32Array(w * h);
  for (let j = 0; j < h; j++) {
    const v = (j / (h - 1)) * (r.h - 1);
    const y = Math.floor(v);
    for (let i = 0; i < w; i++) {
      const u = (i / (w - 1)) * (r.w - 1);
      const x = Math.floor(u);
      const row = (k: number) => cubic(at(x - 1, y + k), at(x, y + k), at(x + 1, y + k), at(x + 2, y + k), u - x);
      heights[j * w + i] = Math.max(0, Math.min(1, cubic(row(-1), row(0), row(1), row(2), v - y)));
    }
  }
  return { w, h, heights };
}

/** Altura (y del mundo) en un punto. */
export function heightAt(t: Terrain, x: number, z: number): number {
  const u = Math.max(0, Math.min(t.w - 1.001, (x / TERRAIN.width + 0.5) * (t.w - 1)));
  const v = Math.max(0, Math.min(t.h - 1.001, (z / TERRAIN.depth + 0.5) * (t.h - 1)));
  const i = Math.floor(u);
  const j = Math.floor(v);
  const a = u - i;
  const b = v - j;
  const at = (k: number, l: number) => t.heights[l * t.w + k]!;
  return TERRAIN.height * ((at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b);
}

/** Vértices de la malla: posición y normal, seis números cada uno. */
export function terrainVertices(t: Terrain): Float32Array {
  const { w, h } = t;
  const out = new Float32Array(w * h * 6);
  const at = (i: number, j: number) => t.heights[Math.max(0, Math.min(h - 1, j)) * w + Math.max(0, Math.min(w - 1, i))]! * TERRAIN.height;
  const sx = TERRAIN.width / (w - 1);
  const sz = TERRAIN.depth / (h - 1);
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const nx = (at(i - 1, j) - at(i + 1, j)) / (2 * sx);
      const nz = (at(i, j - 1) - at(i, j + 1)) / (2 * sz);
      const l = Math.hypot(nx, 1, nz);
      out.set([i * sx - TERRAIN.width / 2, at(i, j), j * sz - TERRAIN.depth / 2, nx / l, 1 / l, nz / l], (j * w + i) * 6);
    }
  }
  return out;
}

/** El recorrido apoyado en el terreno, un poco por encima y sin los saltos de la malla. */
export function routeOnTerrain(t: Terrain, area: TerrainArea, lat: number[], lng: number[]): Vec3[] {
  const flat = lat.map((la, i) => toWorld(area, la, lng[i]!));
  const y = flat.map(([x, z]) => heightAt(t, x, z));
  return flat.map(([x, z], i) => {
    const near = y.slice(Math.max(0, i - 4), i + 5);
    return [x, Math.max(y[i]!, near.reduce((a, b) => a + b, 0) / near.length) + 0.014, z];
  });
}

// ── Cámara ──────────────────────────────────────────────────────────────────────

export interface CameraOptions {
  /** Segundos de animación: la cámara se mece muy despacio. 0 = quieta. */
  time: number;
  /** Ancho / alto de lo que se ve. */
  aspect: number;
  /** Campo de visión vertical, en radianes. */
  fov: number;
  /** Dónde cae el centro del recorrido en la pantalla (0 a 1, desde arriba a la izquierda). */
  center: [number, number];
}

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a: Vec3): Vec3 => {
  const l = Math.hypot(...a);
  return [a[0] / l, a[1] / l, a[2] / l];
};

/** Matriz de vista y proyección (por columnas, como la quiere WebGL) desde `eye`, mirando a `target`. */
function cameraMatrix(eye: Vec3, target: Vec3, o: Pick<CameraOptions, "aspect" | "fov" | "center">): number[] {
  const z = unit(sub(eye, target));
  const x = unit(cross([0, 1, 0], z));
  const y = cross(z, x);
  const f = 1 / Math.tan(o.fov / 2);
  const near = 0.05;
  const far = 10;
  const ox = o.center[0] * 2 - 1;
  const oy = 1 - o.center[1] * 2;
  const view = [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, eye), -dot(y, eye), -dot(z, eye), 1];
  const proj = [f / o.aspect, 0, 0, 0, 0, f, 0, 0, -ox, -oy, (far + near) / (near - far), -1, 0, 0, (2 * far * near) / (near - far), 0];
  const m: number[] = [];
  for (let i = 0; i < 4; i++) {
    for (let j = 0; j < 4; j++) {
      let s = 0;
      for (let k = 0; k < 4; k++) s += proj[k * 4 + j]! * view[i * 4 + k]!;
      m.push(s);
    }
  }
  return m;
}

/** La cámara del paisaje sin ruta, que se mece muy despacio. */
export function terrainCamera(o: CameraOptions): number[] {
  const yaw = Math.sin(o.time / 17) * 0.13;
  const r = 1.62 * 0.72;
  return cameraMatrix([Math.sin(yaw) * r, 1.5 + Math.sin(o.time / 11) * 0.05, Math.cos(yaw) * r], [0, 0.12, 0], o);
}

/** Desde dónde se mira el mapa de la ruta: gira alrededor de un punto del terreno. */
export interface OrbitPose {
  /** Giro alrededor de la vertical, en radianes. 0 = desde el sur. */
  yaw: number;
  /** Inclinación: 0 a ras de suelo, π/2 desde arriba. */
  pitch: number;
  /** Distancia al punto que se mira. */
  dist: number;
  /** El punto que se mira. */
  x: number;
  y: number;
  z: number;
}

/** La vista de salida: la misma que `terrainCamera` en reposo. */
export const ORBIT_HOME: OrbitPose = { yaw: 0, pitch: 0.869, dist: 1.807, x: 0, y: 0.12, z: 0 };

export function orbitCamera(p: OrbitPose, o: Pick<CameraOptions, "aspect" | "fov" | "center">, ground?: Terrain): number[] {
  const flat = Math.cos(p.pitch) * p.dist;
  const eye: Vec3 = [p.x + Math.sin(p.yaw) * flat, p.y + Math.sin(p.pitch) * p.dist, p.z + Math.cos(p.yaw) * flat];
  // Sin meterse dentro de una ladera.
  if (ground) eye[1] = Math.max(eye[1], heightAt(ground, eye[0], eye[2]) + 0.1);
  return cameraMatrix(eye, [p.x, p.y, p.z], o);
}

/** Distancia de un punto a la cámara, hacia delante: si no es positiva, queda detrás y no se ve. */
export const pointDepth = (m: number[], p: Vec3) => m[3]! * p[0] + m[7]! * p[1] + m[11]! * p[2] + m[15]!;

/** Punto del mundo → pantalla (0 a 1, desde arriba a la izquierda). */
export function projectPoint(m: number[], p: Vec3): [number, number] {
  const row = (i: number) => m[i]! * p[0] + m[i + 4]! * p[1] + m[i + 8]! * p[2] + m[i + 12]!;
  const w = row(3);
  return [(row(0) / w) * 0.5 + 0.5, 0.5 - (row(1) / w) * 0.5];
}

// ── Luz y color ─────────────────────────────────────────────────────────────────

/** Dirección de la luz, que va girando. */
export function terrainLight(time: number): Vec3 {
  const az = -2.2 + Math.sin(time / 9);
  return unit([Math.cos(az), 0.62 + 0.12 * Math.sin(time / 7), Math.sin(az)]);
}

/** Fondo de la pantalla en cada tema (`--bg`), al que se funden los bordes. */
export const TERRAIN_BG = { dark: [0.043, 0.078, 0.141], light: [0.957, 0.965, 0.976] } as const satisfies Record<string, Vec3>;

const smooth = (a: number, b: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/**
 * Color de un punto del terreno (0 a 1). Es el mismo cálculo que el shader de la web
 * (`packages/client/src/terrainGl.ts`): si cambia uno, cambia el otro.
 * `line`: cuánto pinta la curva de nivel en ese punto.
 */
export function terrainColor(dark: boolean, p: Vec3, normal: Vec3, light: Vec3, line: number): Vec3 {
  const n = unit(normal);
  const d = Math.max(0, dot(n, light));
  const slope = 1 - n[1];
  const bg = TERRAIN_BG[dark ? "dark" : "light"];
  let c: Vec3;
  if (dark) {
    const k = smooth(0, 0.9, d);
    const crest = d ** 5 * smooth(0.06, 0.42, slope) * 1.7;
    const spark = d ** 14 * smooth(0.25, 0.6, slope) * 0.8;
    const ln = line * (0.16 + 0.34 * d);
    c = [
      mix(0.018, 0.02, k) + 0.01 * crest + 0.1 * spark + 0.05 * ln,
      mix(0.036, 0.15, k) + 0.4 * crest + 0.75 * spark + 0.42 * ln,
      mix(0.075, 0.32, k) + 0.66 * crest + 0.85 * spark + 0.58 * ln,
    ];
  } else {
    const k = smooth(0.15, 0.85, d);
    const ln = line * 0.38;
    c = [mix(mix(0.79, 0.985, k), 0.45, ln), mix(mix(0.855, 0.99, k), 0.66, ln), mix(mix(0.9, 1, k), 0.76, ln)];
  }
  const edge = Math.min(1, smooth(1.25, 1.95, Math.abs(p[0])) + smooth(0.95, 1.45, Math.abs(p[2])));
  return [mix(Math.min(1, c[0]), bg[0], edge), mix(Math.min(1, c[1]), bg[1], edge), mix(Math.min(1, c[2]), bg[2], edge)];
}

/**
 * Cuánto pinta la curva de nivel a esa altura; `width`: cuánto cambia el nivel en un píxel. Lo que
 * está a la altura mínima (el mar, un lago) se tiñe entero, para que se distinga la costa.
 */
export function contourLine(y: number, width: number): number {
  const lv = (y / TERRAIN.height) * TERRAIN.contours;
  const near = lv < 0.5 ? 1 : Math.abs(lv - Math.round(lv));
  const line = (1 - smooth(0, 1.3, near / Math.max(width, 1e-4))) * (1 - smooth(0.25, 0.75, width));
  return Math.max(line, 0.55 * (1 - smooth(0, 0.15, lv)));
}

// ── La imagen de la app ─────────────────────────────────────────────────────────

/**
 * Las pantallas de la app sin ruta no gastan en 3D: el servidor pinta el terreno en una imagen.
 * Medidas en anchos de pantalla: la imagen mide `height` de alto.
 */
export const PHONE_TERRAIN = { height: 2.4, fov: 1.3, center: [0.5, 0.95 / 2.4] as [number, number] };

export const phoneCamera = () =>
  terrainCamera({ time: 0, aspect: 1 / PHONE_TERRAIN.height, fov: PHONE_TERRAIN.fov, center: PHONE_TERRAIN.center });

/** Las dos luces entre las que la app funde la imagen, para que parezca que la luz se mueve. */
export const PHONE_LIGHTS = [-10, 12] as const;
