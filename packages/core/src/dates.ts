/** Utilidades de fechas de calendario (`YYYY-MM-DD`, sin zona horaria). */

export type IsoDate = string;

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function isIsoDate(s: string): boolean {
  return ISO_DATE.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
}

export function toDate(d: IsoDate): Date {
  return new Date(`${d}T00:00:00Z`);
}

export function fromDate(d: Date): IsoDate {
  return d.toISOString().slice(0, 10);
}

export function addDays(d: IsoDate, n: number): IsoDate {
  const date = toDate(d);
  date.setUTCDate(date.getUTCDate() + n);
  return fromDate(date);
}

export function diffDays(a: IsoDate, b: IsoDate): number {
  return Math.round((toDate(a).getTime() - toDate(b).getTime()) / 86_400_000);
}

/** Lunes de la semana de `d` (semanas ISO, de lunes a domingo). */
export function startOfWeek(d: IsoDate): IsoDate {
  const day = toDate(d).getUTCDay(); // 0 = domingo
  return addDays(d, day === 0 ? -6 : 1 - day);
}

export function eachDay(from: IsoDate, to: IsoDate): IsoDate[] {
  const out: IsoDate[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

/** Fecha local de hoy en una zona horaria IANA (por defecto Europe/Madrid). */
export function today(timeZone = "Europe/Madrid"): IsoDate {
  return new Intl.DateTimeFormat("en-CA", { timeZone }).format(new Date());
}
