/** «Ir a fecha»: la hoja de elegir día avisa al calendario, que salta a ese día. */
let listener: ((date: string) => void) | undefined;

export function onCalendarGoTo(fn: (date: string) => void) {
  listener = fn;
  return () => {
    if (listener === fn) listener = undefined;
  };
}

export function calendarGoTo(date: string) {
  listener?.(date);
}
