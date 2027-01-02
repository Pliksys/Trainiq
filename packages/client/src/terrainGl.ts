import { TERRAIN, TERRAIN_BG, pointDepth, projectPoint, terrainLight, terrainVertices, type Terrain, type Vec3 } from "@trainiq/core";

// El terreno y la ruta en WebGL 2. Lo comparten la web (un canvas) y la app (`expo-gl`): las dos dan el
// mismo contexto, así que se ven igual.

const VERTEX = `#version 300 es
in vec3 p;in vec3 n;uniform mat4 M;out vec3 P;out vec3 N;
void main(){P=p;N=n;gl_Position=M*vec4(p,1.);}`;

// El mismo color que `terrainColor` y `contourLine` de @trainiq/core (la imagen que pinta el servidor
// para las pantallas quietas de la app): si cambia uno, cambia el otro.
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

function programOf(gl: WebGL2RenderingContext, vertex: string, fragment: string): WebGLProgram | null {
  const program = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    gl.attachShader(program, s);
  }
  gl.linkProgram(program);
  return gl.getProgramParameter(program, gl.LINK_STATUS) ? program : null;
}

/** Sube la malla a la GPU y devuelve cómo pintar un fotograma (null si los shaders no compilan). */
export function terrainScene(gl: WebGL2RenderingContext, terrain: Terrain) {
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
  const program = programOf(gl, VERTEX, FRAGMENT);
  if (!program) return null;
  const mesh = gl.createVertexArray();
  gl.bindVertexArray(mesh);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, terrainVertices(terrain), gl.STATIC_DRAW);
  for (const [name, offset] of [["p", 0], ["n", 12]] as const) {
    const at = gl.getAttribLocation(program, name);
    gl.enableVertexAttribArray(at);
    gl.vertexAttribPointer(at, 3, gl.FLOAT, false, 24, offset);
  }
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW);
  const at = (n: string) => gl.getUniformLocation(program, n);
  const [M, L, bg, dark] = [at("M"), at("L"), at("bg"), at("dark")];
  return (matrix: number[], time: number, isDark: boolean) => {
    const back = TERRAIN_BG[isDark ? "dark" : "light"];
    gl.useProgram(program);
    gl.bindVertexArray(mesh);
    gl.enable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.clearColor(back[0], back[1], back[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.uniformMatrix4fv(M, false, matrix);
    gl.uniform3fv(L, terrainLight(time));
    gl.uniform3fv(bg, [...back]);
    gl.uniform1f(dark, isDark ? 1 : 0);
    gl.drawElements(gl.TRIANGLES, index.length, gl.UNSIGNED_INT, 0);
  };
}

// ── La ruta encima ──────────────────────────────────────────────────────────────

// Trazos y puntos con el grosor en puntos de pantalla: `o`, lo que se aparta cada vértice del centro;
// `r`, el medio grosor; `s`, si el borde se difumina (el halo de la ruta en modo oscuro).
const INK_VERTEX = `#version 300 es
in vec2 p;in vec2 o;in vec2 k;in vec4 c;out vec2 O;out vec2 K;out vec4 C;
void main(){O=o;K=k;C=c;gl_Position=vec4(p,0.,1.);}`;
const INK_FRAGMENT = `#version 300 es
precision highp float;
in vec2 O;in vec2 K;in vec4 C;uniform float px;out vec4 f;
void main(){
  float d=length(O);
  float hard=clamp((K.x-d)*px+.5,0.,1.),soft=pow(max(1.-d/K.x,0.),2.);
  f=vec4(C.rgb,C.a*mix(hard,soft,K.y));
}`;

type Rgb = readonly [number, number, number];
const hex = (v: string): Rgb => [1, 3, 5].map((i) => parseInt(v.slice(i, i + 2), 16) / 255) as unknown as Rgb;
const INK = {
  dark: { line: hex("#22d3ee"), fast: hex("#f97316"), edge: hex("#0b1424"), end: hex("#8a9ab5"), dot: hex("#ffffff") },
  light: { line: hex("#0891b2"), fast: hex("#f97316"), edge: hex("#ffffff"), end: hex("#5f6f84"), dot: hex("#0f1b2d") },
};
const START = hex("#16a34a");
const QUIET = { dark: hex("#22d3ee"), light: hex("#0e7490") };

/** Pinta la ruta, sus series, la salida, la llegada y el punto que la recorre. */
export function routeInk(gl: WebGL2RenderingContext) {
  const program = programOf(gl, INK_VERTEX, INK_FRAGMENT);
  if (!program) return null;
  const vao = gl.createVertexArray();
  const buffer = gl.createBuffer();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  for (const [name, size, offset] of [["p", 2, 0], ["o", 2, 8], ["k", 2, 16], ["c", 4, 24]] as const) {
    const at = gl.getAttribLocation(program, name);
    gl.enableVertexAttribArray(at);
    gl.vertexAttribPointer(at, size, gl.FLOAT, false, 40, offset);
  }
  const px = gl.getUniformLocation(program, "px");
  /** `w` y `h`: la vista en puntos. `moving`: dónde está el punto. `alpha`: 0 a 1. */
  return (m: number[], route: Vec3[], fast: (0 | 1)[], moving: Vec3, o: { w: number; h: number; dark: boolean; alpha: number; quiet?: boolean }) => {
    if (o.alpha <= 0) return;
    const base = INK[o.dark ? "dark" : "light"];
    // En Inicio hay un solo color de acento: la ruta en neutro y las series, en él.
    const ink = o.quiet ? { ...base, line: base.end, fast: QUIET[o.dark ? "dark" : "light"] } : base;
    const out: number[] = [];
    const seen = (p: Vec3) => pointDepth(m, p) > 0.06;
    const at = (p: Vec3) => {
      const [x, y] = projectPoint(m, p);
      return [x * o.w, y * o.h] as const;
    };
    const vertex = (x: number, y: number, ox: number, oy: number, r: number, soft: number, c: Rgb, a: number) =>
      out.push((x / o.w) * 2 - 1, 1 - (y / o.h) * 2, ox, oy, r, soft, c[0], c[1], c[2], a * o.alpha);
    const dot = (p: Vec3, r: number, c: Rgb) => {
      if (!seen(p)) return;
      const [x, y] = at(p);
      const s = r + 1;
      for (const [i, j] of [[-s, -s], [s, -s], [-s, s], [-s, s], [s, -s], [s, s]] as const) vertex(x + i, y + j, i, j, r, 0, c, 1);
    };
    const pts = route.map((p) => (seen(p) ? at(p) : null));
    // Perpendicular en cada punto: la media de sus dos tramos, para que no se abra en las curvas.
    const side = pts.map((p, i) => {
      const [a, b] = [pts[i - 1] ?? p, pts[i + 1] ?? p];
      if (!a || !b) return [0, 0] as const;
      const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
      const l = Math.hypot(dx, dy) || 1;
      return [-dy / l, dx / l] as const;
    });
    const stroke = (width: number, soft: number, a: number, color: (i: number) => Rgb | null) => {
      const r = width / 2;
      const s = r + 1;
      for (let i = 0; i < pts.length - 1; i++) {
        const [p, q, c] = [pts[i], pts[i + 1], color(i)];
        if (!p || !q || !c) continue;
        const [n, t] = [side[i]!, side[i + 1]!];
        const corner = (v: readonly [number, number], k: readonly [number, number], d: number) => vertex(v[0] + k[0] * d, v[1] + k[1] * d, d, 0, r, soft, c, a);
        corner(p, n, -s);
        corner(p, n, s);
        corner(q, t, -s);
        corner(q, t, -s);
        corner(p, n, s);
        corner(q, t, s);
      }
    };
    // Halo que la separa del terreno: luz en oscuro, borde blanco en claro.
    if (o.dark && !o.quiet) stroke(24, 1, 0.5, () => ink.line);
    else stroke(8, 0, 1, () => ink.edge);
    stroke(4.5, 0, 1, () => ink.line);
    stroke(4.5, 0, 1, (i) => (fast[i] ? ink.fast : null));
    const ball = (p: Vec3, r: number, c: Rgb) => {
      dot(p, r + 2, ink.edge);
      dot(p, r, c);
    };
    ball(route[0]!, 5, o.quiet ? ink.dot : START);
    ball(route[route.length - 1]!, 5, ink.end);
    ball(moving, 7, ink.dot);

    gl.useProgram(program);
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(out), gl.DYNAMIC_DRAW);
    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.uniform1f(px, gl.drawingBufferWidth / o.w);
    gl.drawArrays(gl.TRIANGLES, 0, out.length / 10);
  };
}
