import { TERRAIN, TERRAIN_BG, projectPoint, routeOnTerrain, terrainCamera, terrainLight, terrainOf, terrainVertices, type HomeTrack, type Relief, type Vec3 } from "@trainiq/core";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, type RefObject } from "react";
import { api } from "../../api";
import { useResolvedTheme } from "../../theme";

/** Vuelta del punto que recorre la ruta, en segundos. */
const LAP_S = 36;

const VERTEX = `#version 300 es
in vec3 p;in vec3 n;uniform mat4 M;out vec3 P;out vec3 N;
void main(){P=p;N=n;gl_Position=M*vec4(p,1.);}`;

// El mismo color que `terrainColor` y `contourLine` de @trainiq/core (la imagen de la app): si cambia
// uno, cambia el otro.
const FRAGMENT = `#version 300 es
precision highp float;
in vec3 P;in vec3 N;uniform vec3 L,bg;uniform float dark;out vec4 f;
void main(){
  vec3 n=normalize(N);float d=max(dot(n,L),0.);float slope=1.-n.y;
  float lv=P.y/${TERRAIN.height}*${TERRAIN.contours}.,w=fwidth(lv);
  float near=lv<.5?1.:abs(lv-floor(lv+.5));
  float line=(1.-smoothstep(0.,1.3,near/max(w,1e-4)))*(1.-smoothstep(.25,.75,w));
  line=max(line,.55*(1.-smoothstep(0.,.15,lv)));
  vec3 c;
  if(dark>.5){
    c=mix(vec3(.018,.036,.075),vec3(.02,.15,.32),smoothstep(0.,.9,d));
    c+=vec3(.01,.40,.66)*pow(d,5.)*smoothstep(.06,.42,slope)*1.7;
    c+=vec3(.10,.75,.85)*pow(d,14.)*smoothstep(.25,.6,slope)*.8;
    c+=vec3(.05,.42,.58)*line*(.16+.34*d);
  }else{
    c=mix(vec3(.79,.855,.90),vec3(.985,.99,1.),smoothstep(.15,.85,d));
    c=mix(c,vec3(.45,.66,.76),line*.38);
  }
  float e=smoothstep(1.25,1.95,abs(P.x))+smoothstep(.95,1.45,abs(P.z));
  f=vec4(mix(min(c,1.),bg,min(e,1.)),1.);
}`;

/** Programa y malla en la GPU. Devuelve cómo pintar un fotograma, o null si no hay WebGL 2. */
function scene(canvas: HTMLCanvasElement, relief: Relief) {
  const gl = canvas.getContext("webgl2", { antialias: true });
  if (!gl) return null;
  const terrain = terrainOf(relief);
  const { w, h } = terrain;
  const index = new Uint32Array((w - 1) * (h - 1) * 6);
  let k = 0;
  for (let j = 0; j < h - 1; j++) {
    for (let i = 0; i < w - 1; i++) {
      const a = j * w + i;
      index.set([a, a + w, a + 1, a + 1, a + w, a + w + 1], k);
      k += 6;
    }
  }
  const program = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    gl.attachShader(program, s);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, terrainVertices(terrain), gl.STATIC_DRAW);
  for (const [name, offset] of [["p", 0], ["n", 12]] as const) {
    const at = gl.getAttribLocation(program, name);
    gl.enableVertexAttribArray(at);
    gl.vertexAttribPointer(at, 3, gl.FLOAT, false, 24, offset);
  }
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW);
  gl.enable(gl.DEPTH_TEST);
  const at = (n: string) => gl.getUniformLocation(program, n);
  const [M, L, bg, dark] = [at("M"), at("L"), at("bg"), at("dark")];
  return {
    terrain,
    draw(matrix: number[], time: number, isDark: boolean) {
      const back = TERRAIN_BG[isDark ? "dark" : "light"];
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(back[0], back[1], back[2], 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.uniformMatrix4fv(M, false, matrix);
      gl.uniform3fv(L, terrainLight(time));
      gl.uniform3fv(bg, back);
      gl.uniform1f(dark, isDark ? 1 : 0);
      gl.drawElements(gl.TRIANGLES, index.length, gl.UNSIGNED_INT, 0);
    },
    free: () => gl.getExtension("WEBGL_lose_context")?.loseContext(),
  };
}

/** El relieve de la última salida con GPS (la de hoy, si la hay): el mismo fondo para Inicio y Calendario. */
export function useTerrain() {
  // Cuelga de «dashboard»: lo que refresca la portada refresca también esto.
  const home = useQuery({ queryKey: ["dashboard", "home"], queryFn: api.home });
  const id = home.data?.terrain ?? null;
  const relief = useQuery({ queryKey: ["relief", id], queryFn: () => api.activities.relief(id!), enabled: !!id, staleTime: (q) => (q.state.data ? Infinity : 0), retry: false });
  return { home, terrain: id, relief: relief.data ?? null };
}

/** El relieve detrás de una pantalla entera, sin ruta (Forma, Semana, Coach). */
export function PageTerrain() {
  const { relief } = useTerrain();
  return relief && <TerrainBackground relief={relief} />;
}

/** La cita de las fuentes en las pantallas con `PageTerrain`, si hay relieve. */
export function PageCredit() {
  return useTerrain().relief && <TerrainCredit />;
}

/** De dónde salen los datos del relieve. */
export const TerrainCredit = () => (
  <p className="home-credit">
    Relieve: <a href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md" target="_blank" rel="noreferrer">Mapzen, Copernicus EU-DEM, NASA SRTM y otros</a>
  </p>
);

export interface TerrainProps {
  relief: Relief;
  /** Recorrido de hoy encima del terreno (null: solo el paisaje). */
  track?: HomeTrack | null;
  /** Hueco donde se encuadra el recorrido; sin él, el paisaje se centra en la pantalla. */
  anchor?: RefObject<HTMLElement | null>;
  /** Posición (0 a 1) que señala el ratón en el perfil; null: el punto va solo. */
  hover?: RefObject<number | null>;
  /** Línea del perfil que acompaña al punto. */
  cursor?: RefObject<SVGLineElement | null>;
  /** Texto junto al punto. */
  tip?: (i: number) => string;
  /** Dentro de su contenedor (la ficha en ventana flotante) en vez de detrás de toda la página. */
  inside?: boolean;
}

/**
 * Fondo de Inicio: el relieve de donde se entrenó, en 3D, con la luz moviéndose por las laderas y un
 * punto que recorre la ruta. Se queda quieto con «reducir movimiento», y parado si no se ve.
 */
export function TerrainBackground(props: TerrainProps) {
  const { relief, track, inside } = props;
  const host = useRef<HTMLDivElement>(null);
  const tipEl = useRef<HTMLDivElement>(null);
  const dark = useResolvedTheme() === "dark";
  const live = useRef({ ...props, dark });
  live.current = { ...props, dark };

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    // Los lienzos se crean aquí: uno con el contexto ya liberado no se puede volver a usar.
    const land = document.createElement("canvas");
    const over = document.createElement("canvas");
    el.prepend(land, over);
    const s = scene(land, relief);
    const ctx = over.getContext("2d");
    if (!s || !ctx) {
      land.remove();
      over.remove();
      return;
    }
    const route = track?.lat && track.lng ? routeOnTerrain(s.terrain, relief, track.lat, track.lng) : null;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)");
    let raf = 0;
    let last = -100;
    let drawn = "";
    let fitted = "";
    let view: View = { fov: 0.8, center: [0.5, 0.4] };
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      if (document.hidden || now - last < 30) return;
      last = now;
      const { anchor, hover, cursor, tip, dark } = live.current;
      const w = el.clientWidth;
      const h = el.clientHeight;
      const y = inside ? 0 : window.scrollY;
      const at = anchor?.current?.getBoundingClientRect();
      const own = inside ? el.getBoundingClientRect() : { left: 0, top: 0 };
      if (anchor && !at) return;
      const box = at ? { left: at.left - own.left, top: at.top - own.top, width: at.width, height: at.height } : { left: 0, top: -y, width: w, height: h * 0.9 };
      if (!w || !h || !box.width) return;
      const still = calm.matches;
      // Quieto: solo se repinta si algo ha cambiado.
      const key = still ? [w, h, y, box.top, box.left, box.width, hover?.current, dark].join() : "";
      if (still && key === drawn) return;
      drawn = key;
      const dpr = Math.min(1.5, window.devicePixelRatio || 1);
      if (land.width !== Math.round(w * dpr) || land.height !== Math.round(h * dpr)) {
        for (const c of [land, over]) {
          c.width = Math.round(w * dpr);
          c.height = Math.round(h * dpr);
        }
      }
      const time = still ? 9 : now / 1000 + 6;
      const narrow = w < 760;
      const size = [w, h, box.top + y, box.left, box.width, box.height].join();
      if (size !== fitted) {
        fitted = size;
        view = fit(route, { x: box.left, y: box.top + y, w: box.width, h: box.height }, w, h, narrow ? 1.15 : 0.8);
      }
      const m = terrainCamera({ time, aspect: w / h, ...view });
      s.draw(m, time, dark);

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      // Al bajar por la página, la ruta se desvanece y queda el paisaje.
      const alpha = Math.max(0, 1 - y / 260);
      const u = hover?.current ?? (still ? 0.42 : (time / LAP_S) % 1);
      if (route) drawRoute(ctx, route.map((p) => screen(m, p, w, h)), track!.fast, { dark, alpha, u, width: narrow ? 4 : 5, scale: dpr });
      const line = cursor?.current;
      line?.setAttribute("x1", String(u * 1000));
      line?.setAttribute("x2", String(u * 1000));
      const t = tipEl.current;
      if (t && route) {
        const i = Math.round(u * (route.length - 1));
        const [px, py] = screen(m, route[i]!, w, h);
        // Encima del punto, o debajo si taparía los datos de arriba.
        t.style.opacity = String(alpha);
        t.style.transform = `translate(${Math.max(122, box.left + (narrow ? 0 : 116), Math.min(box.left + box.width - (narrow ? 122 : 116), px))}px, ${py}px) translate(-50%, ${py - 46 < box.top ? 14 : -42}px)`;
        t.textContent = tip?.(i) ?? "";
      }
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      s.free();
      land.remove();
      over.remove();
    };
  }, [relief, track, inside]);

  return (
    <div ref={host} className={`terrain${inside ? " inside" : ""}`} aria-hidden>
      {track?.lat && <div ref={tipEl} className="terrain-tip" style={{ opacity: 0 }} />}
    </div>
  );
}

interface View { fov: number; center: [number, number] }

/** Encuadre para que la ruta quepa en el hueco que dejan los textos, sin alejar tanto que se vea el borde. */
function fit(route: Vec3[] | null, box: { x: number; y: number; w: number; h: number }, w: number, h: number, fov: number): View {
  const middle: [number, number] = [(box.x + box.w / 2) / w, (box.y + box.h / 2) / h];
  if (!route) return { fov, center: middle };
  const bounds = (view: View) => {
    const m = terrainCamera({ time: 9, aspect: w / h, ...view });
    const pts = route.map((p) => screen(m, p, w, h));
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
  };
  const b = bounds({ fov, center: middle });
  const zoom = Math.max(0.6, Math.min(1.2, (box.w * 0.88) / b.w, (box.h * 0.9) / b.h));
  const wide = 2 * Math.atan(Math.tan(fov / 2) / zoom);
  const c = bounds({ fov: wide, center: middle });
  return { fov: wide, center: [middle[0] + (box.x + box.w / 2 - c.x - c.w / 2) / w, middle[1] + (box.y + box.h / 2 - c.y - c.h / 2) / h] };
}

const screen = (m: number[], p: Vec3, w: number, h: number): [number, number] => {
  const [x, y] = projectPoint(m, p);
  return [x * w, y * h];
};

function drawRoute(ctx: CanvasRenderingContext2D, pts: [number, number][], fast: (0 | 1)[], o: { dark: boolean; alpha: number; u: number; width: number; scale: number }) {
  if (!o.alpha) return;
  const line = (from: number, to: number) => {
    ctx.beginPath();
    for (let i = from; i <= to; i++) ctx[i === from ? "moveTo" : "lineTo"](...pts[i]!);
    ctx.stroke();
  };
  const dot = (p: [number, number], r: number, color: string) => {
    ctx.beginPath();
    ctx.arc(p[0], p[1], r, 0, 7);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = o.dark ? "#0b1424" : "#ffffff";
    ctx.stroke();
  };
  const end = pts.length - 1;
  ctx.globalAlpha = o.alpha;
  ctx.lineCap = ctx.lineJoin = "round";
  // Halo que la separa del terreno: luz en oscuro, borde blanco en claro.
  ctx.lineWidth = o.width + (o.dark ? 1 : 4);
  ctx.strokeStyle = o.dark ? "rgba(34, 211, 238, 0.55)" : "#ffffff";
  ctx.shadowColor = "#22d3ee";
  ctx.shadowBlur = o.dark ? 16 * o.scale : 0;
  line(0, end);
  ctx.shadowBlur = 0;
  ctx.lineWidth = o.width;
  for (const kind of [0, 1] as const) {
    ctx.strokeStyle = kind ? "#f97316" : o.dark ? "#22d3ee" : "#0891b2";
    for (let i = 0; i < end; ) {
      let j = i;
      while (j < end && fast[j] === fast[i]) j++;
      if (fast[i] === kind) line(i, j);
      i = j;
    }
  }
  dot(pts[0]!, 6, "#16a34a");
  dot(pts[end]!, 6, o.dark ? "#8a9ab5" : "#5f6f84");
  const at = o.u * end;
  const i = Math.min(end - 1, Math.floor(at));
  const [a, b] = [pts[i]!, pts[i + 1]!];
  dot([a[0] + (b[0] - a[0]) * (at - i), a[1] + (b[1] - a[1]) * (at - i)], 8, o.dark ? "#ffffff" : "#0f1b2d");
}
