import { routeInk, terrainScene } from "@trainiq/client";
import { RouteMapMotion, fitRoute, pointDepth, projectPoint, routeMarks, routeOnTerrain, terrainCamera, terrainOf, type HomeTrack, type Relief, type Vec3 } from "@trainiq/core";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { api } from "../../api";
import { useResolvedTheme } from "../../theme";
import { mapGestures } from "./mapGestures";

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
  /** Dentro de su contenedor (la ficha en ventana flotante o el mapa ampliado) en vez de detrás de toda la página. */
  inside?: boolean;
  /** La ruta en neutro y solo las series en el color de acento (Inicio). */
  quiet?: boolean;
  /** Mapa ampliado: se inclina, se arrastra y se queda donde se deja; `surface`, dónde se toca. */
  full?: { surface: RefObject<HTMLElement | null>; motion: RefObject<RouteMapMotion | null> };
}

/**
 * El relieve de donde se entrenó, en 3D, con la luz moviéndose por las laderas. Con ruta es un mapa: gira
 * solo, un punto la recorre y en su hueco (`anchor`) se gira y se acerca con el dedo o el ratón. Se queda
 * quieto con «reducir movimiento», y parado si no se ve.
 *
 * En una página, el mapa sube con ella hasta arriba del todo y ahí se queda fijo, de fondo, mientras la ruta
 * se desvanece. Lo mueve el navegador (`position: sticky`), para que no vaya a tirones con el dedo.
 */
export function TerrainBackground(props: TerrainProps) {
  const { relief, track, inside } = props;
  const free = !!props.full;
  const rides = !!track?.lat && !inside;
  // Cuelga de `.app`, que mide lo que la página entera.
  const [page, setPage] = useState<Element | null>(null);
  useLayoutEffect(() => setPage(rides ? document.querySelector(".app") : null), [rides]);
  const host = useRef<HTMLDivElement>(null);
  const tipEl = useRef<HTMLDivElement>(null);
  const marksEl = useRef<HTMLDivElement>(null);
  const dark = useResolvedTheme() === "dark";
  const live = useRef({ ...props, dark });
  live.current = { ...props, dark };

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    // El lienzo se crea aquí: uno con el contexto ya liberado no se puede volver a usar.
    const land = document.createElement("canvas");
    el.prepend(land);
    const gl = land.getContext("webgl2", { antialias: true });
    const terrain = terrainOf(relief);
    const draw = gl && terrainScene(gl, terrain);
    const ink = gl && routeInk(gl);
    if (!gl || !draw || !ink) {
      land.remove();
      return;
    }
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)");
    const route = track?.lat && track.lng ? routeOnTerrain(terrain, relief, track.lat, track.lng) : null;
    const map = route && new RouteMapMotion(route, terrain, { still: calm.matches, free });
    const { full, anchor } = live.current;
    if (full) full.motion.current = map;
    const surface = (full?.surface ?? anchor)?.current;
    const release = map && surface ? mapGestures(surface, map, free) : null;
    const marks = free && track?.axis === "km" ? routeMarks(track.x) : [];
    marksEl.current?.replaceChildren(...marks.map(([km]) => Object.assign(document.createElement("span"), { textContent: String(km) })));
    let raf = 0;
    let last = -100;
    let pace = 30;
    let pending: WebGLSync | null = null;
    let drawn = "";
    let fitted = "";
    let placed = "";
    let view: View = { fov: 0.8, center: [0.5, 0.4] };
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      // No se pide otro fotograma hasta que la gráfica acaba el anterior: si no, en un equipo lento se le
      // acumulan y la página se queda parada. Y si ha tardado, se la deja respirar antes del siguiente:
      // mejor que la ruta vaya a saltos a que no respondan los botones.
      if (pending) {
        const late = now - last;
        if (gl.getSyncParameter(pending, gl.SYNC_STATUS) !== gl.SIGNALED && late < 10_000) return;
        gl.deleteSync(pending);
        pending = null;
        pace = late > 50 ? Math.min(600, late * 2) : 30;
      }
      if (document.hidden || now - last < pace) return;
      // Con el mapa ampliado encima, el de debajo no se ve: que no gaste.
      const over = document.querySelector(".map-full");
      if (over && !over.contains(el)) return;
      const dt = Math.min(0.25, (now - last) / 1000);
      last = now;
      const { anchor, hover, cursor, tip, dark } = live.current;
      const w = el.clientWidth;
      const y = inside ? 0 : window.scrollY;
      const at = anchor?.current?.getBoundingClientRect();
      if (anchor && !at) return;
      const narrow = w < 760;
      // `start`: dónde empieza el lienzo en la página; `pin`: cuánto sube con ella antes de quedarse fijo.
      let [start, pin] = [0, 0];
      if (rides && at) {
        const top = at.top + y;
        const bar = parseFloat(getComputedStyle(el).getPropertyValue("--top")) || 0;
        pin = Math.max(0, Math.round(top - (narrow ? 12 : 30) - bar));
        start = narrow ? Math.min(pin, Math.max(0, Math.round(top + at.height / 2 - w))) : 0;
        const ride = `${start},${pin}`;
        if (ride !== placed) {
          placed = ride;
          el.style.marginTop = `${start}px`;
          el.style.top = `${start - pin}px`;
          el.style.height = `calc(100lvh + ${pin - start}px)`;
          el.style.maskImage = start ? "linear-gradient(transparent, #000 90px)" : "";
        }
      }
      const h = el.clientHeight;
      const own = inside ? el.getBoundingClientRect() : { left: 0, top: start - y };
      const box = at ? { left: at.left - own.left, top: at.top - own.top, width: at.width, height: at.height } : { left: 0, top: 0, width: w, height: h * 0.9 };
      if (!w || !h || !box.width) return;
      const still = calm.matches;
      map?.step(dt, hover?.current ?? null);
      // Quieto: solo se repinta si algo ha cambiado.
      const pose = map && [map.u, ...Object.values(map.pose).map((v) => v.toFixed(4))];
      const key = still ? [w, h, y, box.top, box.left, box.width, pose, dark].join() : "";
      if (still && key === drawn) return;
      drawn = key;
      const dpr = Math.min(1.5, window.devicePixelRatio || 1);
      if (land.width !== Math.round(w * dpr) || land.height !== Math.round(h * dpr)) {
        land.width = Math.round(w * dpr);
        land.height = Math.round(h * dpr);
      }
      const time = still ? 9 : now / 1000 + 6;
      const size = [w, h, box.top, box.left, box.width, box.height].join();
      if (size !== fitted) {
        fitted = size;
        // La misma escala sea cual sea el alto del lienzo.
        const fov = 2 * Math.atan(Math.tan(narrow ? 0.575 : 0.4) * (h / (h - pin + start)));
        view = route
          ? fitRoute(route, { x: box.left, y: box.top, w: box.width, h: box.height }, w, h, fov)
          : { fov, center: [(box.left + box.width / 2) / w, (box.top + box.height / 2) / h] };
      }
      const m = map ? map.camera({ aspect: w / h, ...view }) : terrainCamera({ time, aspect: w / h, ...view });
      // Ya arriba, la ruta se desvanece y queda el paisaje.
      const alpha = 1 - Math.max(0, Math.min(1, (y - pin) / 260));
      draw(m, time, dark);
      if (map && route) ink(m, route, track!.fast, map.at(map.u), { w, h, dark, alpha, quiet: live.current.quiet });
      pending = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      if (!map || !route) return;

      const spot = map.at(map.u);
      const line = cursor?.current;
      line?.setAttribute("x1", String(map.u * 1000));
      line?.setAttribute("x2", String(map.u * 1000));
      const t = tipEl.current;
      if (t) {
        const [px, py] = screen(m, spot, w, h);
        // Encima del punto, o debajo si taparía los datos de arriba.
        t.style.opacity = String(alpha);
        t.style.transform = `translate(${Math.max(122, box.left + (narrow ? 0 : 116), Math.min(box.left + box.width - (narrow ? 122 : 116), px))}px, ${py}px) translate(-50%, ${py - 46 < box.top ? 14 : -42}px)`;
        const text = tip?.(Math.round(map.u * (route.length - 1))) ?? "";
        if (t.textContent !== text) t.textContent = text;
      }
      marks.forEach(([, i], k) => {
        const mark = marksEl.current?.children[k] as HTMLElement | undefined;
        if (!mark) return;
        const [x, y] = screen(m, route[i]!, w, h);
        mark.style.opacity = pointDepth(m, route[i]!) > 0.06 ? "1" : "0";
        mark.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%)`;
      });
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      release?.();
      if (full) full.motion.current = null;
      gl.getExtension("WEBGL_lose_context")?.loseContext();
      land.remove();
    };
  }, [relief, track, inside, free, rides, page]);

  const scene = (
    <div ref={host} className={`terrain${inside ? " inside" : ""}`} aria-hidden>
      {free && <div ref={marksEl} className="terrain-marks" />}
      {track?.lat && <div ref={tipEl} className="terrain-tip" style={{ opacity: 0 }} />}
    </div>
  );
  if (!rides) return scene;
  return page && createPortal(<div className="terrain-page">{scene}</div>, page);
}

interface View { fov: number; center: [number, number] }

const screen = (m: number[], p: Vec3, w: number, h: number): [number, number] => {
  const [x, y] = projectPoint(m, p);
  return [x * w, y * h];
};
