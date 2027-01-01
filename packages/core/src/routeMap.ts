import { ORBIT_HOME, orbitCamera, projectPoint, type CameraOptions, type OrbitPose, type Terrain, type Vec3 } from "./terrain.js";

/**
 * El mapa de la ruta que se mueve con el dedo y, si no se toca, gira solo. Es puro para que la web y la
 * app respondan igual: reciben los gestos en puntos de pantalla y, en cada fotograma, piden la cámara.
 */

/** Vuelta del punto que recorre la ruta, en segundos. */
const LAP_S = 36;
/** Giro de la cámara sola, en radianes por segundo: una vuelta en minuto y medio. */
const SPIN = 0.07;
/** Segundos sin tocar hasta que vuelve a girar sola. */
const REST_S = 3.5;
const PITCH = [0.38, 1.5] as const;
const DIST = [0.45, 2.6] as const;

const clamp = (v: number, [a, b]: readonly [number, number]) => Math.max(a, Math.min(b, v));
/** El mismo giro por el camino corto. */
const turn = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Lo que mueve el mapa en pantalla en cada gesto. */
export class RouteMapMotion {
  /** Posición del punto en la ruta (0 a 1). */
  u: number;
  /** El punto avanza y el mapa gira solo. */
  playing: boolean;
  /** La cámara va detrás del punto. */
  following = false;
  readonly pose: OrbitPose;
  private goal: OrbitPose;
  private heading = 0;
  private idle = REST_S;
  private held = false;

  constructor(
    private readonly route: Vec3[],
    private readonly ground: Terrain,
    options: {
      /** «Reducir movimiento»: empieza parado. */
      still: boolean;
      /** Ampliado: se queda donde se deja en vez de volver a la vista de salida. */
      free: boolean;
    },
  ) {
    this.free = options.free;
    this.playing = !options.still;
    this.u = options.still ? 0.42 : 0;
    this.pose = { ...ORBIT_HOME };
    this.goal = { ...ORBIT_HOME };
  }
  private readonly free: boolean;

  /** Hay (o ya no hay) dedos encima. */
  hold(on: boolean) {
    this.held = on;
    this.idle = 0;
  }

  /** Un dedo: a los lados gira; arriba y abajo inclina, si se puede sin estorbar al desplazamiento de la página. */
  drag(dx: number, dy = 0) {
    this.idle = 0;
    this.goal.yaw -= dx * 0.0075;
    this.goal.pitch = clamp(this.goal.pitch + dy * 0.005, PITCH);
  }

  /** Dos dedos: `scale` > 1 al separarlos, `twist` lo que gira la línea entre ellos. */
  pinch(scale: number, twist = 0) {
    this.idle = 0;
    this.goal.dist = clamp(this.goal.dist / Math.max(0.01, scale), DIST);
    this.goal.yaw += turn(twist);
  }

  /** Arrastra el terreno; `height`, el alto de la pantalla en los mismos puntos. Siguiendo al punto, no. */
  pan(dx: number, dy: number, height: number) {
    this.idle = 0;
    if (this.following) return;
    const s = (this.pose.dist / height) * 1.1;
    const [c, n] = [Math.cos(this.pose.yaw), Math.sin(this.pose.yaw)];
    this.goal.x = clamp(this.goal.x - (dx * c + dy * n) * s, [-0.9, 0.9]);
    this.goal.z = clamp(this.goal.z - (dy * c - dx * n) * s, [-0.8, 0.8]);
  }

  /** Vuelve a verse la ruta entera, sin dar un giro de golpe. */
  recenter() {
    this.following = false;
    this.idle = REST_S;
    this.goal = { ...ORBIT_HOME, yaw: this.pose.yaw };
  }

  follow() {
    this.following = true;
    this.playing = true;
    this.heading = this.ahead();
    this.goal = { ...this.goal, yaw: 0, pitch: 0.55, dist: 0.85 };
  }

  /** Punto de la ruta en `u` (0 a 1), entre dos muestras. */
  at(u: number): Vec3 {
    const t = clamp(u, [0, 1]) * (this.route.length - 1);
    const i = Math.min(this.route.length - 2, Math.floor(t));
    const [a, b] = [this.route[i]!, this.route[i + 1]!];
    return [a[0] + (b[0] - a[0]) * (t - i), a[1] + (b[1] - a[1]) * (t - i), a[2] + (b[2] - a[2]) * (t - i)];
  }

  /** Hacia dónde va la ruta, como giro de la cámara que mira desde atrás. */
  private ahead() {
    const [a, b] = [this.at(this.u + 0.03), this.at(this.u - 0.012)];
    return Math.atan2(b[0] - a[0], b[2] - a[2]);
  }

  /** Avanza `dt` segundos. `scrub`: posición que se señala en el perfil (0 a 1), que manda sobre el punto. */
  step(dt: number, scrub: number | null = null) {
    const g = this.goal;
    this.idle += dt;
    if (scrub != null) this.u = scrub;
    else if (this.playing) this.u = (this.u + dt / LAP_S) % 1;
    if (this.playing && !this.following && !this.held && this.idle > REST_S) {
      g.yaw += dt * SPIN;
      if (!this.free) {
        for (const k of ["pitch", "dist", "x", "z"] as const) g[k] += (ORBIT_HOME[k] - g[k]) * Math.min(1, dt * 0.6);
      }
    }
    let to = g;
    if (this.following) {
      const [x, y, z] = this.at(this.u);
      this.heading += turn(this.ahead() - this.heading) * Math.min(1, dt * 0.9);
      const yaw = this.pose.yaw + turn(g.yaw + this.heading - this.pose.yaw);
      to = { ...g, yaw, x, y, z };
    }
    const k = 1 - Math.exp(-dt * (this.held ? 22 : 5));
    for (const key of ["yaw", "pitch", "dist", "x", "y", "z"] as const) this.pose[key] += (to[key] - this.pose[key]) * k;
  }

  camera(view: Pick<CameraOptions, "aspect" | "fov" | "center">) {
    return orbitCamera(this.pose, view, this.ground);
  }
}

/** Encuadre con el que la ruta cabe en su hueco (`box`, en puntos) la gire como la gire el mapa. */
export function fitRoute(route: Vec3[], box: { x: number; y: number; w: number; h: number }, w: number, h: number, fov: number): Pick<CameraOptions, "fov" | "center"> {
  const middle: [number, number] = [(box.x + box.w / 2) / w, (box.y + box.h / 2) / h];
  const bounds = (fov: number, center: [number, number]) => {
    let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity];
    for (let k = 0; k < 12; k++) {
      const m = orbitCamera({ ...ORBIT_HOME, yaw: (k * Math.PI) / 6 }, { aspect: w / h, fov, center });
      for (const p of route) {
        const [x, y] = projectPoint(m, p);
        x0 = Math.min(x0, x * w);
        x1 = Math.max(x1, x * w);
        y0 = Math.min(y0, y * h);
        y1 = Math.max(y1, y * h);
      }
    }
    return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, w: x1 - x0, h: y1 - y0 };
  };
  const b = bounds(fov, middle);
  const zoom = Math.max(0.5, Math.min(1.3, (box.w * 0.94) / b.w, (box.h * 0.94) / b.h));
  const wide = 2 * Math.atan(Math.tan(fov / 2) / zoom);
  const c = bounds(wide, middle);
  return { fov: wide, center: [middle[0] + (box.x + box.w / 2 - c.x) / w, middle[1] + (box.y + box.h / 2 - c.y) / h] };
}

/** Kilómetros que se rotulan en el mapa ampliado: [km, índice del punto]. Como mucho, unos ocho. */
export function routeMarks(x: number[]): [number, number][] {
  const last = x[x.length - 1] ?? 0;
  const step = [1, 2, 5, 10, 20, 50, 100].find((s) => last / s <= 8) ?? 200;
  const out: [number, number][] = [];
  for (let k = step; k < last * 0.97; k += step) out.push([k, x.findIndex((v) => v >= k)]);
  return out;
}
