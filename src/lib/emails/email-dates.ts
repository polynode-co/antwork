/**
 * A day as the emails print it, in each language ("December 2", "2 de
 * diciembre"). Event properties rather than a Liquid `date` filter, which
 * only knows English month names. UTC, like every stored end.
 */
export function emailDates(prefix: string, ms: number): Record<string, string> {
  const day = (locale: string) =>
    new Intl.DateTimeFormat(locale, { month: 'long', day: 'numeric', timeZone: 'UTC' }).format(ms);
  return { [`${prefix}_en`]: day('en-US'), [`${prefix}_es`]: day('es-ES') };
}
