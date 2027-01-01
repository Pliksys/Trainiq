import type { RouteMapMotion } from "@trainiq/core";

/**
 * Dedos y ratón sobre el mapa de la ruta. En la página (`free` = false) un dedo solo lo gira, para no
 * estorbar al desplazamiento; con ratón o ampliado, también se inclina. Dos dedos lo acercan y giran y,
 * ampliado, lo arrastran (con ratón: rueda y botón derecho o Mayús). Devuelve cómo quitarlo.
 */
export function mapGestures(el: HTMLElement, map: RouteMapMotion, free: boolean) {
  const fingers = new Map<number, { x: number; y: number }>();
  const pair = () => {
    const [a, b] = [...fingers.values()] as [{ x: number; y: number }, { x: number; y: number }];
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, size: Math.hypot(b.x - a.x, b.y - a.y), angle: Math.atan2(b.y - a.y, b.x - a.x) };
  };
  let two: ReturnType<typeof pair> | null = null;
  const down = (e: PointerEvent) => {
    if ((e.target as Element).closest("button") || (e.button && !free)) return;
    el.setPointerCapture(e.pointerId);
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    two = fingers.size === 2 ? pair() : null;
    map.hold(true);
  };
  const move = (e: PointerEvent) => {
    const f = fingers.get(e.pointerId);
    if (!f) return;
    const [dx, dy] = [e.clientX - f.x, e.clientY - f.y];
    f.x = e.clientX;
    f.y = e.clientY;
    if (two) {
      const now = pair();
      map.pinch(now.size / Math.max(1, two.size), now.angle - two.angle);
      if (free) map.pan(now.x - two.x, now.y - two.y, innerHeight);
      two = now;
    } else if (fingers.size === 1) {
      if (free && (e.shiftKey || e.buttons === 2)) map.pan(dx, dy, innerHeight);
      else map.drag(dx, free || e.pointerType === "mouse" ? dy : 0);
    }
  };
  const up = (e: PointerEvent) => {
    if (!fingers.delete(e.pointerId)) return;
    two = fingers.size === 2 ? pair() : null;
    map.hold(fingers.size > 0);
  };
  // En la página la rueda es para desplazarse.
  const wheel = (e: WheelEvent) => {
    e.preventDefault();
    map.pinch(Math.exp(-e.deltaY * 0.0012));
  };
  const menu = (e: Event) => e.preventDefault();
  el.addEventListener("pointerdown", down);
  el.addEventListener("pointermove", move);
  el.addEventListener("pointerup", up);
  el.addEventListener("pointercancel", up);
  if (free) {
    el.addEventListener("wheel", wheel, { passive: false });
    el.addEventListener("contextmenu", menu);
  }
  return () => {
    el.removeEventListener("pointerdown", down);
    el.removeEventListener("pointermove", move);
    el.removeEventListener("pointerup", up);
    el.removeEventListener("pointercancel", up);
    el.removeEventListener("wheel", wheel);
    el.removeEventListener("contextmenu", menu);
  };
}
