import {
  PHONE_LIGHTS,
  PHONE_TERRAIN,
  TERRAIN,
  TERRAIN_BG,
  contourLine,
  encodeHeights,
  phoneCamera,
  terrainArea,
  terrainColor,
  terrainLight,
  terrainOf,
  terrainVertices,
  type Relief,
  type TerrainArea,
  type Vec3,
} from "@trainiq/core";
import { getActivity, getActivityStreams } from "./activities.js";
import type { Ctx } from "./context.js";
import { decodePng, encodePng } from "./png.js";

/**
 * Relieve de la zona de un entreno, para el fondo de Inicio. Las alturas salen de las teselas
 * abiertas «Terrarium» (Terrain Tiles de Mapzen en AWS Open Data; ver docs/inicio.md). Las pide el
 * servidor, no el navegador: fuera solo se ve qué teselas (de varios km) hacen falta, sin usuario
 * ni recorrido. Se guarda en memoria lo último pedido.
 */

const DEFAULT_URL = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png";
const TILE = 256;
/** Muestras del relieve que se manda. */
const W = 256;
const H = 192;
/** Ancho de la imagen de la app, en píxeles. */
const IMAGE_W = 540;

let tileUrl: string | null = DEFAULT_URL;
let fetcher: typeof fetch = (...a) => fetch(...a);

/** Los últimos usados; las promesas evitan pedir dos veces lo mismo a la vez. */
class Recent<T> {
  private map = new Map<string, Promise<T>>();
  constructor(private max: number) {}
  get(key: string, make: () => Promise<T>): Promise<T> {
    const hit = this.map.get(key);
    const value = hit ?? make();
    this.map.delete(key);
    this.map.set(key, value);
    // Un fallo no se guarda: se vuelve a intentar la próxima vez.
    if (!hit) value.catch(() => this.map.delete(key));
    if (this.map.size > this.max) this.map.delete(this.map.keys().next().value!);
    return value;
  }
  clear() {
    this.map.clear();
  }
}
const reliefs = new Recent<Relief>(32);
const images = new Recent<Buffer>(24);

/** `url`: plantilla de las teselas («off»: sin relieve). `fetch`: para los tests. */
export function configureRelief(o: { url?: string; fetch?: typeof fetch }): void {
  tileUrl = o.url === "off" ? null : o.url || DEFAULT_URL;
  fetcher = o.fetch ?? ((...a) => fetch(...a));
  reliefs.clear();
  images.clear();
}

/** Alturas en metros de una tesela. */
async function tile(url: string, z: number, x: number, y: number): Promise<Float32Array> {
  const size = 2 ** z;
  if (y < 0 || y >= size) return new Float32Array(TILE * TILE);
  const res = await fetcher(url.replace("{z}", String(z)).replace("{x}", String(((x % size) + size) % size)).replace("{y}", String(y)), { signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`Relieve: ${res.status}`);
  const { width, height, channels, pixels } = decodePng(Buffer.from(await res.arrayBuffer()));
  if (width !== TILE || height !== TILE) throw new Error("Tesela de relieve no válida");
  const out = new Float32Array(TILE * TILE);
  // El fondo del mar (alturas negativas) se deja a cero: el agua es plana.
  for (let i = 0; i < out.length; i++) out[i] = Math.max(0, pixels[i * channels]! * 256 + pixels[i * channels + 1]! + pixels[i * channels + 2]! / 256 - 32768);
  return out;
}

async function buildRelief(url: string, a: TerrainArea): Promise<Relief> {
  const depth = (a.span * TERRAIN.depth) / TERRAIN.width;
  // El nivel con el que el ancho ocupa como mucho dos teselas: nueve en total, o menos.
  const z = Math.max(0, Math.min(13, Math.floor(Math.log2(1.9 / a.span))));
  const scale = 2 ** z * TILE;
  const x0 = (a.cx - a.span / 2) * scale;
  const y0 = (a.cy - depth / 2) * scale;
  const tx0 = Math.floor(x0 / TILE);
  const ty0 = Math.floor(y0 / TILE);
  const nx = Math.floor((x0 + a.span * scale) / TILE) - tx0 + 1;
  const ny = Math.floor((y0 + depth * scale) / TILE) - ty0 + 1;
  const tiles = await Promise.all(Array.from({ length: nx * ny }, (_, i) => tile(url, z, tx0 + (i % nx), ty0 + Math.floor(i / nx))));
  const px = (x: number, y: number) => {
    const u = Math.max(0, Math.min(nx * TILE - 1, x - tx0 * TILE));
    const v = Math.max(0, Math.min(ny * TILE - 1, y - ty0 * TILE));
    return tiles[Math.floor(v / TILE) * nx + Math.floor(u / TILE)]![(v % TILE) * TILE + (u % TILE)]!;
  };
  const m = new Float32Array(W * H);
  for (let j = 0; j < H; j++) {
    for (let i = 0; i < W; i++) {
      const x = x0 + (i / (W - 1)) * a.span * scale;
      const y = y0 + (j / (H - 1)) * depth * scale;
      const fx = Math.floor(x);
      const fy = Math.floor(y);
      const u = x - fx;
      const v = y - fy;
      m[j * W + i] = (px(fx, fy) * (1 - u) + px(fx + 1, fy) * u) * (1 - v) + (px(fx, fy + 1) * (1 - u) + px(fx + 1, fy + 1) * u) * v;
    }
  }
  const span = (v: Float32Array) => v.reduce(([a, b], x) => [Math.min(a, x), Math.max(b, x)] as [number, number], [Infinity, -Infinity] as [number, number]);
  const [low, high] = span(m);
  // En zonas llanas el ruido de los datos (casas, árboles) se notaría al exagerar las alturas.
  let s: Float32Array = m;
  for (let i = high - low < 300 ? 4 : 1; i > 0; i--) s = soften(s);
  const [min, max] = span(s);
  // Se exagera lo que haga falta para que se vea, sin convertir en montañas una zona llana. Lo
  // bajo se realza un poco: junto a una sierra, una loma también cuenta.
  const range = Math.max(60, max - min);
  return { ...a, w: W, h: H, heights: encodeHeights(s.map((v) => ((v - min) / range) * (1.4 - (0.4 * (v - min)) / range))) };
}

/** Media con los puntos de alrededor. */
function soften(m: Float32Array): Float32Array {
  const out = new Float32Array(m.length);
  const k = [1, 2, 1];
  for (let j = 0; j < H; j++) {
    for (let i = 0; i < W; i++) {
      let s = 0;
      for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) s += m[Math.max(0, Math.min(H - 1, j + b)) * W + Math.max(0, Math.min(W - 1, i + a))]! * k[a + 1]! * k[b + 1]!;
      out[j * W + i] = s / 16;
    }
  }
  return out;
}

/** Relieve de la zona de una actividad (null sin GPS, con el relieve apagado o si no se puede pedir). */
export async function activityRelief(ctx: Ctx, id: string): Promise<Relief | null> {
  await getActivity(ctx, id); // comprueba que es suya, también si ya está guardado
  const url = tileUrl;
  if (!url) return null;
  try {
    return await reliefs.get(id, async () => {
      const s = await getActivityStreams(ctx, id);
      const lat: number[] = [];
      const lng: number[] = [];
      s?.lat?.forEach((a, i) => {
        const b = s.lng?.[i];
        if (a != null && b != null && (a !== 0 || b !== 0)) {
          lat.push(a);
          lng.push(b);
        }
      });
      const area = lat.length >= 10 ? terrainArea(lat, lng) : null;
      if (!area) throw new Error("Sin GPS");
      return buildRelief(url, area);
    });
  } catch {
    return null;
  }
}

/** Imagen del terreno para la app (PNG), con el tema y una de las dos luces. */
export async function activityReliefImage(ctx: Ctx, id: string, dark: boolean, light: 0 | 1): Promise<Buffer | null> {
  const relief = await activityRelief(ctx, id);
  if (!relief) return null;
  return images.get(`${id}:${dark}:${light}`, async () => renderTerrain(relief, dark, light, IMAGE_W));
}

/** Pinta el terreno con la cámara de la app: triángulo a triángulo, con profundidad. */
export function renderTerrain(relief: Relief, dark: boolean, light: 0 | 1, width: number): Buffer {
  const height = Math.round(width * PHONE_TERRAIN.height);
  const t = terrainOf(relief, 384, 288);
  const v = terrainVertices(t);
  const m = phoneCamera();
  const L = terrainLight(PHONE_LIGHTS[light]);
  const n = t.w * t.h;
  // Cada vértice en pantalla: x, y y 1/w (para comparar profundidad e interpolar).
  const S = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const [x, y, z] = [v[i * 6]!, v[i * 6 + 1]!, v[i * 6 + 2]!];
    const w = m[3]! * x + m[7]! * y + m[11]! * z + m[15]!;
    S[i * 3] = ((m[0]! * x + m[4]! * y + m[8]! * z + m[12]!) / w * 0.5 + 0.5) * width;
    S[i * 3 + 1] = (0.5 - ((m[1]! * x + m[5]! * y + m[9]! * z + m[13]!) / w) * 0.5) * height;
    S[i * 3 + 2] = 1 / w;
  }
  const depth = new Float32Array(width * height);
  const out = new Uint8Array(width * height * 3);
  const bg = TERRAIN_BG[dark ? "dark" : "light"];
  for (let i = 0; i < out.length; i++) out[i] = Math.round(bg[i % 3]! * 255);

  const levels = TERRAIN.contours / TERRAIN.height;
  const triangle = (a: number, b: number, c: number) => {
    const [ax, ay, bx, by, cx, cy] = [S[a * 3]!, S[a * 3 + 1]!, S[b * 3]!, S[b * 3 + 1]!, S[c * 3]!, S[c * 3 + 1]!];
    const area = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
    if (Math.abs(area) < 1e-9) return;
    const x0 = Math.max(0, Math.ceil(Math.min(ax, bx, cx) - 0.5));
    const x1 = Math.min(width - 1, Math.floor(Math.max(ax, bx, cx) - 0.5));
    const y0 = Math.max(0, Math.ceil(Math.min(ay, by, cy) - 0.5));
    const y1 = Math.min(height - 1, Math.floor(Math.max(ay, by, cy) - 0.5));
    if (x0 > x1 || y0 > y1) return;
    const [wa, wb, wc] = [S[a * 3 + 2]!, S[b * 3 + 2]!, S[c * 3 + 2]!];
    if (wa <= 0 || wb <= 0 || wc <= 0) return;
    // Cuánto cambia el nivel de un píxel al siguiente (lo que `fwidth` da en el shader).
    const [ha, hb, hc] = [v[a * 6 + 1]! * levels, v[b * 6 + 1]! * levels, v[c * 6 + 1]! * levels];
    const step = (Math.abs((hb - ha) * (cy - ay) - (hc - ha) * (by - ay)) + Math.abs((hc - ha) * (bx - ax) - (hb - ha) * (cx - ax))) / Math.abs(area);
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const [px, py] = [x + 0.5, y + 0.5];
        const kb = ((px - ax) * (cy - ay) - (cx - ax) * (py - ay)) / area;
        const kc = ((bx - ax) * (py - ay) - (px - ax) * (by - ay)) / area;
        const ka = 1 - kb - kc;
        if (ka < 0 || kb < 0 || kc < 0) continue;
        const w = ka * wa + kb * wb + kc * wc;
        const o = y * width + x;
        if (w <= depth[o]!) continue;
        depth[o] = w;
        const at = (k: number) => (v[a * 6 + k]! * ka * wa + v[b * 6 + k]! * kb * wb + v[c * 6 + k]! * kc * wc) / w;
        const p: Vec3 = [at(0), at(1), at(2)];
        const rgb = terrainColor(dark, p, [at(3), at(4), at(5)], L, contourLine(p[1], step));
        for (let k = 0; k < 3; k++) out[o * 3 + k] = Math.round(rgb[k]! * 255);
      }
    }
  };
  for (let j = 0; j < t.h - 1; j++) {
    for (let i = 0; i < t.w - 1; i++) {
      const a = j * t.w + i;
      triangle(a, a + t.w, a + 1);
      triangle(a + 1, a + t.w, a + t.w + 1);
    }
  }
  return encodePng(width, height, out, 3);
}

