import type { CSSProperties, ReactNode } from "react";

/**
 * Iconos de línea de la web: 24 px de lienzo, trazo 1,8, como los del menú del perfil.
 * Un único juego para toda la interfaz: nada de emoji ni caracteres Unicode como iconos.
 */
const PATHS = {
  calendar: <><rect x="3.5" y="5" width="17" height="15" rx="2" /><path d="M3.5 10h17M8 3v4M16 3v4" /></>,
  upload: <path d="M12 16V4M7 9l5-5 5 5M4 20h16" />,
  sync: <path d="M20 12a8 8 0 1 1-2.3-5.7M20 4v4.5h-4.5" />,
  search: <><circle cx="11" cy="11" r="6.5" /><path d="m20 20-4.2-4.2" /></>,
  library: <><rect x="4" y="4" width="4" height="16" rx="1" /><rect x="10" y="4" width="4" height="16" rx="1" /><path d="m15.6 5.4 3.4-.9 3.6 14.4-3.4.9z" /></>,
  folder: <path d="M3.5 6.5a1.5 1.5 0 0 1 1.5-1.5h4l2 2.5h8a1.5 1.5 0 0 1 1.5 1.5v8.5A1.5 1.5 0 0 1 19 19H5a1.5 1.5 0 0 1-1.5-1.5z" />,
  note: <><path d="M6 3.5h9l4 4v13H6z" /><path d="M15 3.5v4h4M9 12h7M9 16h5" /></>,
  flag: <path d="M5 21V4M5 4h11l-2 4 2 4H5" />,
  trophy: <><path d="M8 4h8v5a4 4 0 0 1-8 0z" /><path d="M8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M8.5 20h7M10 17h4" /></>,
  medal: <><circle cx="12" cy="15" r="5" /><path d="M8.5 11 6 3.5h4l2 5 2-5h4L15.5 11" /><path d="m12 13 .9 1.8 2 .3-1.4 1.4.3 2-1.8-1-1.8 1 .3-2-1.4-1.4 2-.3z" /></>,
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  x: <path d="M6 6l12 12M18 6 6 18" />,
  up: <path d="m6 15 6-6 6 6" />,
  down: <path d="m6 9 6 6 6-6" />,
  left: <path d="m15 5-7 7 7 7" />,
  right: <path d="m9 5 7 7-7 7" />,
  play: <path d="M8 5.5v13l10.5-6.5z" />,
  external: <path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />,
  expand: <path d="M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7" />,
  pause: <path d="M8.5 5.5v13M15.5 5.5v13" />,
  follow: <path d="m12 3.5 7 16.5-7-4-7 4z" />,
  target: <><circle cx="12" cy="12" r="6" /><path d="M12 2v4M12 18v4M2 12h4M18 12h4" /></>,
  spark: <path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 16l.7 1.8 1.8.7-1.8.7L19 21l-.7-1.8-1.8-.7 1.8-.7z" />,
  heart: <path d="M12 20s-7.5-4.6-7.5-10A4.3 4.3 0 0 1 12 7a4.3 4.3 0 0 1 7.5 3c0 5.4-7.5 10-7.5 10z" />,
  run: <><circle cx="14" cy="4.5" r="1.8" /><path d="M8 21l3-6 3 2v4M6 12l3-4 4 1 3 4 3 1M11 15l2-6" /></>,
  bike: <><circle cx="6" cy="16" r="3.5" /><circle cx="18" cy="16" r="3.5" /><path d="M6 16l4-7h5l3 7M10 9 8.5 6H7M12 16l3-7" /></>,
  swim: <><path d="M3 17c1.5 1 3 1 4.5 0s3-1 4.5 0 3 1 4.5 0 3-1 4.5 0M8 13l4-5 3 2 3-2" /><circle cx="17" cy="5.5" r="1.8" /></>,
  strength: <path d="M6.5 6.5v11M17.5 6.5v11M3.5 9v6M20.5 9v6M6.5 12h11" />,
  other: <><circle cx="12" cy="12" r="8" /><path d="M12 8v4l2.5 2.5" /></>,
  clock: <><circle cx="12" cy="12" r="8" /><path d="M12 8v4l2.5 2.5" /></>,
  shield: <><path d="M12 3l8 3v6c0 4.5-3.4 8.2-8 9-4.6-.8-8-4.5-8-9V6z" /><path d="m9 12 2 2 4-4" /></>,
  mail: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 6 9-6" /></>,
  link: <><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" /><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" /></>,
  more: <><circle cx="5" cy="12" r="1.3" /><circle cx="12" cy="12" r="1.3" /><circle cx="19" cy="12" r="1.3" /></>,
  key: <><circle cx="8" cy="15" r="4" /><path d="m11 12 9-9M17 6l3 3M15 8l2 2" /></>,
  trash: <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" />,
  sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" /></>,
  partly: <><path d="M8 3.5v1.5M3.5 8H5M4.8 4.8l1 1M11.2 4.8l-1 1" /><path d="M5.6 10.5a3 3 0 1 1 5.3-2.7" /><path d="M8 19h9.5a3.5 3.5 0 0 0 0-7 5 5 0 0 0-9.6 1.2A3 3 0 0 0 8 19z" /></>,
  cloud: <path d="M7 19h10.5a4 4 0 0 0 .4-8A6 6 0 0 0 6.4 12.2 3.5 3.5 0 0 0 7 19z" />,
  fog: <path d="M4 9h16M6 13h12M4 17h16M8 5h8" />,
  rain: <><path d="M7 15h10.5a4 4 0 0 0 .4-8A6 6 0 0 0 6.4 8.2 3.5 3.5 0 0 0 7 15z" /><path d="M8 18l-1 2.5M12 18l-1 2.5M16 18l-1 2.5" /></>,
  snow: <><path d="M7 15h10.5a4 4 0 0 0 .4-8A6 6 0 0 0 6.4 8.2 3.5 3.5 0 0 0 7 15z" /><path d="M8 18.5h.01M12 20h.01M16 18.5h.01" /></>,
  storm: <><path d="M7 15h10.5a4 4 0 0 0 .4-8A6 6 0 0 0 6.4 8.2 3.5 3.5 0 0 0 7 15z" /><path d="m12.5 15-2 3.5h3l-2 3.5" /></>,
  wind: <path d="M3 9h11a3 3 0 1 0-3-3M3 15h15a3 3 0 1 1-3 3M3 12h7" />,
  thermo: <><path d="M10 14.5V5a2 2 0 0 1 4 0v9.5a4 4 0 1 1-4 0z" /><path d="M12 9v7" /></>,
  alert: <><path d="M12 4 2.8 19.5h18.4z" /><path d="M12 10v4.5M12 17.2h.01" /></>,
  bell: <path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15zM10 20.5a2 2 0 0 0 4 0" />,
  bottle: <><path d="M10 2.5h4v3l1.5 2V20a1.5 1.5 0 0 1-1.5 1.5h-4A1.5 1.5 0 0 1 8.5 20V7.5l1.5-2z" /><path d="M8.5 11h7M8.5 16h7" /></>,
  flame: <path d="M12 3c.5 3.5 5.5 5.5 5.5 11a5.5 5.5 0 0 1-11 0c0-2.2 1-3.7 2.2-5 .3 1.6 1 2.4 1.8 2.8C10.3 8.5 10.5 5.5 12 3z" />,
  steps: <><path d="M7.5 4C9.2 4 10 6 10 8.2c0 1.8-.8 2.8-1 4.3H6c-.3-1.5-1.5-2.5-1.5-4.8C4.5 5.5 5.8 4 7.5 4zM6.2 15h2.7v1.2a1.35 1.35 0 0 1-2.7 0z" /><path d="M16.5 7.5c1.7 0 3 1.5 3 3.7 0 2.3-1.2 3.3-1.5 4.8h-3c-.2-1.5-1-2.5-1-4.3 0-2.2.8-4.2 2.5-4.2zM15.1 18.5h2.7v.7a1.35 1.35 0 0 1-2.7 0z" /></>,
  scale: <><rect x="3.5" y="3.5" width="17" height="17" rx="3.5" /><path d="M7.5 10.2a6.2 6.2 0 0 1 9 0l-2.3 2.3a3 3 0 0 0-4.4 0zM12 9.6l.9-1.7" /></>,
  food: <><path d="M4.5 3v4.5A2.5 2.5 0 0 0 7 10a2.5 2.5 0 0 0 2.5-2.5V3M7 3v18" /><path d="M17.5 21v-7H15V7c0-2.5 1-4 2.5-4z" /></>,
  camera: <><path d="M4 8h3.5L9 5.5h6L16.5 8H20v11H4z" /><circle cx="12" cy="13" r="3.5" /></>,
  copy: <><rect x="8.5" y="8.5" width="11.5" height="11.5" rx="2" /><path d="M15.5 8.5V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7.5a2 2 0 0 0 2 2h2.5" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
  offline: <><path d="M3 3l18 18" /><path d="M8.5 16.5a5 5 0 0 1 7 0M5 13a10 10 0 0 1 5-2.7M19 13a10 10 0 0 0-2.4-1.7M2 9.5a14 14 0 0 1 4.3-2.6M22 9.5A14 14 0 0 0 11 6" /><path d="M12 20h.01" /></>,
  feel1: <><circle cx="12" cy="12" r="8.5" /><path d="M8.5 16.5a4 4 0 0 1 7 0M7.5 9l2.5 1.5L7.5 12M16.5 9 14 10.5l2.5 1.5" /></>,
  feel2: <><circle cx="12" cy="12" r="8.5" /><path d="M8.5 16a4.5 4.5 0 0 1 7 0M9 10h.01M15 10h.01" /></>,
  feel3: <><circle cx="12" cy="12" r="8.5" /><path d="M8.5 15h7M9 10h.01M15 10h.01" /></>,
  feel4: <><circle cx="12" cy="12" r="8.5" /><path d="M8.5 14.5a4.5 4.5 0 0 0 7 0M9 10h.01M15 10h.01" /></>,
  feel5: <><circle cx="12" cy="12" r="8.5" /><path d="M7.5 13.5h9a4.5 4.5 0 0 1-9 0zM8 10.5a1.3 1.3 0 0 1 2.5 0M13.5 10.5a1.3 1.3 0 0 1 2.5 0" /></>,
} satisfies Record<string, ReactNode>;

export type IconName = keyof typeof PATHS;

/** Icono en línea con el texto (1 em por defecto) y del color del texto. */
export function Icon({ name, size, className, title, style }: { name: IconName; size?: number; className?: string; title?: string; style?: CSSProperties | Record<`--${string}`, string | undefined> }) {
  return (
    <svg
      className={`ico${className ? ` ${className}` : ""}`}
      viewBox="0 0 24 24"
      width={size ?? "1.15em"}
      height={size ?? "1.15em"}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden={title ? undefined : true}
      role={title ? "img" : undefined}
      style={style as CSSProperties}
    >
      {title && <title>{title}</title>}
      {PATHS[name]}
    </svg>
  );
}

/** Icono de cada deporte (los mismos nombres que `Sport` de core). */
export function sportIcon(sport: string): IconName {
  return sport === "run" ? "run" : sport === "bike" ? "bike" : sport === "swim" ? "swim" : sport === "strength" ? "strength" : "other";
}
