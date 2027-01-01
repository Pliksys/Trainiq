import { trackPoint } from "@trainiq/client";
import type { HomeTrack, Relief, RouteMapMotion } from "@trainiq/core";
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type Ref } from "react";
import { createPortal } from "react-dom";
import { Icon } from "../Icon";
import { useModalKeys } from "../ui";
import { TrackProfile } from "./Hero";
import { TerrainBackground } from "./Terrain";

interface RouteProps {
  relief: Relief;
  track: HomeTrack;
  title: string;
  elevationGain: number | null;
}

/** El hueco de la página donde se ve la ruta: aquí se gira el mapa, y el botón lo amplía. */
export function RouteSpace({ ref, className, ...route }: RouteProps & { ref: Ref<HTMLDivElement>; className: string }) {
  const [full, setFull] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => {
    setFull(false);
    button.current?.focus({ preventScroll: true });
  }, []);
  return (
    <div ref={ref} className={`route-space ${className}`}>
      <button ref={button} type="button" className="map-btn" onClick={() => setFull(true)} aria-label="Ampliar el mapa" title="Ampliar el mapa">
        <Icon name="expand" size={20} />
      </button>
      {full && createPortal(<RouteMapDialog {...route} onClose={close} />, document.body)}
    </div>
  );
}

/** El mapa de la ruta a pantalla completa: se gira, se inclina, se acerca y se arrastra. */
function RouteMapDialog({ relief, track, title, elevationGain, onClose }: RouteProps & { onClose: () => void }) {
  const dialog = useRef<HTMLDivElement>(null);
  const surface = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const hover = useRef<number | null>(null);
  const cursor = useRef<SVGLineElement>(null);
  const motion = useRef<RouteMapMotion | null>(null);
  const [playing, setPlaying] = useState(() => !matchMedia("(prefers-reduced-motion: reduce)").matches);
  const [following, setFollowing] = useState(false);
  const tip = useCallback((i: number) => trackPoint(track, i), [track]);
  useModalKeys(onClose);
  useEffect(() => {
    dialog.current?.focus();
    const { overflow } = document.body.style;
    document.body.style.overflow = "hidden";
    return () => void (document.body.style.overflow = overflow);
  }, []);
  const act = (f: (m: RouteMapMotion) => void) => () => {
    const m = motion.current;
    if (!m) return;
    f(m);
    setPlaying(m.playing);
    setFollowing(m.following);
  };
  const keys = (e: KeyboardEvent) => {
    const m = motion.current;
    const step = { ArrowLeft: [40, 0], ArrowRight: [-40, 0], ArrowUp: [0, 24], ArrowDown: [0, -24] }[e.key];
    if (e.key === "Tab") {
      // El foco no sale del mapa mientras está abierto.
      const buttons = [...dialog.current!.querySelectorAll("button")];
      const edge = e.shiftKey ? buttons[0] : buttons.at(-1);
      if (document.activeElement !== edge && document.activeElement !== dialog.current) return;
      (e.shiftKey ? buttons.at(-1) : buttons[0])?.focus();
    } else if (m && step) m.drag(step[0]!, step[1]!);
    else if (m && (e.key === "+" || e.key === "-")) m.pinch(e.key === "+" ? 1.2 : 1 / 1.2);
    else return;
    e.preventDefault();
  };
  return (
    <div ref={dialog} className="map-full" role="dialog" aria-modal="true" aria-label={`Mapa de ${title}`} tabIndex={-1} onKeyDown={keys}>
      <TerrainBackground relief={relief} track={track} anchor={box} hover={hover} cursor={cursor} tip={tip} inside full={{ surface, motion }} />
      <div ref={surface} className="map-touch" />
      <div className="map-head">
        <h2>{title}</h2>
        <button type="button" className="map-btn" onClick={onClose} aria-label="Cerrar el mapa"><Icon name="x" size={20} /></button>
      </div>
      <div ref={box} className="map-box" />
      <p className="map-hint">{matchMedia("(pointer: coarse)").matches ? "Un dedo gira · dos dedos acercan y mueven" : "Arrastra para girar · rueda para acercar · botón derecho para mover"}</p>
      <div className="map-panel">
        <TrackProfile track={track} elevationGain={elevationGain} hover={hover} cursor={cursor} />
        <div className="map-actions">
          <button type="button" onClick={act((m) => void (m.playing = !m.playing))}><Icon name={playing ? "pause" : "play"} />{playing ? "Pausa" : "Mover"}</button>
          <button type="button" aria-pressed={following} onClick={act((m) => (m.following ? m.recenter() : m.follow()))}><Icon name="follow" />Seguir</button>
          <button type="button" onClick={act((m) => m.recenter())}><Icon name="target" />Centrar</button>
        </div>
      </div>
    </div>
  );
}
