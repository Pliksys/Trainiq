import { useSyncExternalStore } from "react";

/** true mientras se cumpla la media query (p. ej. "(max-width: 760px)"). */
export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (cb) => {
      const m = window.matchMedia(query);
      m.addEventListener("change", cb);
      return () => m.removeEventListener("change", cb);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}

export const MOBILE = "(max-width: 760px)";
