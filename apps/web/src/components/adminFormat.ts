/** Fechas relativas del panel de admin («hoy, 14:32», «hace 3 h», «en 5 días»). */
const DAY = 86_400_000;
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

/** «hoy, 14:32», «ayer», «12 dic». */
export function whenLabel(iso: string, withTime = true): string {
  const d = new Date(iso);
  const days = Math.round((startOfDay(new Date()) - startOfDay(d)) / DAY);
  const time = d.toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });
  if (days === 0) return withTime ? `hoy, ${time}` : "hoy";
  if (days === 1) return "ayer";
  return d.toLocaleDateString("es-ES", { day: "numeric", month: "short", ...(d.getFullYear() !== new Date().getFullYear() ? { year: "numeric" } : {}) });
}

/** Último acceso: «ahora», «hace 3 h», «ayer», «hace 40 días». */
export function seenLabel(iso: string | null): string {
  if (!iso) return "nunca";
  const ms = Date.now() - new Date(iso).getTime();
  if (ms < 15 * 60_000) return "ahora";
  if (ms < 12 * 3_600_000) return `hace ${Math.max(1, Math.round(ms / 3_600_000))} h`;
  const days = Math.round((startOfDay(new Date()) - startOfDay(new Date(iso))) / DAY);
  if (days <= 0) return "hoy";
  if (days === 1) return "ayer";
  return `hace ${days} días`;
}

export const daysLeft = (iso: string) => Math.max(0, Math.ceil((new Date(iso).getTime() - Date.now()) / DAY));


/** «hace 4 min», «hace 3 h», «ayer, 18:02», «12 dic». */
export function agoLabel(iso: string | null): string {
  if (!iso) return "nunca";
  const ms = Date.now() - new Date(iso).getTime();
  if (ms < 60_000) return "hace un momento";
  if (ms < 3_600_000) return `hace ${Math.round(ms / 60_000)} min`;
  if (ms < 12 * 3_600_000) return `hace ${Math.round(ms / 3_600_000)} h`;
  return whenLabel(iso);
}

export function bytesLabel(n: number | null): string {
  if (n == null) return "—";
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  return `${(n / 1024 / 1024).toLocaleString("es-ES", { maximumFractionDigits: 1 })} MB`;
}
