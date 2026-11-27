/**
 * Whether `ms` falls in a later calendar year than `sentMs` in `timeZone`:
 * the day then prints with its year, so a yearly plan's end received a few
 * days after that date a year earlier does not read as already past.
 */
export function laterYear(ms: number, sentMs: number | undefined, timeZone: string): boolean {
  if (sentMs === undefined) return false;
  const year = (t: number) => Number(new Intl.DateTimeFormat('en-US', { year: 'numeric', timeZone }).format(t));
  return year(ms) > year(sentMs);
}

/**
 * A day as the emails print it, in each language ("December 2", "2 de
 * diciembre"). Event properties rather than a Liquid `date` filter, which
 * only knows English month names. UTC, like every stored end. With `sentMs`
 * (when the email goes out), a day in a later year carries it ("November 23,
 * 2027", "23 de noviembre de 2027").
 */
export function emailDates(prefix: string, ms: number, sentMs?: number): Record<string, string> {
  const year = laterYear(ms, sentMs, 'UTC') ? { year: 'numeric' as const } : {};
  const day = (locale: string) =>
    new Intl.DateTimeFormat(locale, { month: 'long', day: 'numeric', ...year, timeZone: 'UTC' }).format(ms);
  return { [`${prefix}_en`]: day('en-US'), [`${prefix}_es`]: day('es-ES') };
}
