import { getAdminDb } from '@/lib/firebase-admin';

/**
 * The trial's end as the reader's clock shows it: "November 12 at 17:46
 * (Tashkent time)". The emails and the in-app banner both print it, so a
 * user knows to the minute when their queue is cut to Free.
 *
 * The zone is the user's own (`users.timeZone`, stamped from the browser by
 * the banner's request), else their default workspace's posting timezone,
 * else UTC, which is then named as UTC.
 */

export function isValidTimeZone(tz: unknown): tz is string {
  if (typeof tz !== 'string' || !tz) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    // error-reporting: log-only — an unknown zone name falls back to the next source
    return false;
  }
}

/** The user's zone: their own, else their default workspace's, else UTC. */
export async function userTimeZone(user: FirebaseFirestore.DocumentData | undefined): Promise<string> {
  if (isValidTimeZone(user?.timeZone)) return user!.timeZone as string;
  const workspaceId = user?.defaultWorkspaceId;
  if (typeof workspaceId === 'string' && workspaceId) {
    const ws = await getAdminDb().collection('workspaces').doc(workspaceId).get();
    const tz = ws.data()?.settings?.defaultPostingSchedule?.timezone;
    if (isValidTimeZone(tz)) return tz;
  }
  return 'UTC';
}

/** "Tashkent", "New York", "UTC": the zone's city, readable in both languages. */
function zoneCity(tz: string): string {
  if (tz === 'UTC' || tz === 'Etc/UTC') return 'UTC';
  return (tz.split('/').pop() ?? tz).replace(/_/g, ' ');
}

/**
 * Event properties for a moment in the reader's zone:
 * `<prefix>_at_en` "November 12 at 17:46 (Tashkent time)",
 * `<prefix>_at_es` "12 de noviembre a las 17:46 (hora de Tashkent)".
 */
export function localMomentFacts(prefix: string, ms: number, tz: string): Record<string, string> {
  const zone = isValidTimeZone(tz) ? tz : 'UTC';
  const city = zoneCity(zone);
  const part = (locale: string, opts: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(locale, { ...opts, timeZone: zone }).format(ms);
  const time = part('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const en = `${part('en-US', { month: 'long', day: 'numeric' })} at ${time} (${city === 'UTC' ? 'UTC' : `${city} time`})`;
  const es = `${part('es-ES', { month: 'long', day: 'numeric' })} a las ${time} (${city === 'UTC' ? 'UTC' : `hora de ${city}`})`;
  return { [`${prefix}_at_en`]: en, [`${prefix}_at_es`]: es, [`${prefix}_time_zone`]: zone };
}
