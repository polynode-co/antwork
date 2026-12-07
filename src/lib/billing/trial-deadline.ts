import { getAdminDb } from '@/lib/firebase-admin';
import { laterYear } from '@/lib/emails/email-dates';

/**
 * The trial's end as the reader's clock shows it: "November 12 at 17:46
 * (Tashkent time)". The emails and the in-app banner both print it, so a
 * user knows to the minute when their queue is cut to Free.
 *
 * The zone is the user's own (`users.timeZone`, stamped from the browser at
 * signup and by the banner's request), else their default workspace's posting
 * timezone, else any of their workspaces' (a user may never persist a default),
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

/**
 * The user's zone: their own, else their default workspace's, else the first
 * of their workspaces that has one (needs `userId`), else UTC.
 */
export async function userTimeZone(
  user: FirebaseFirestore.DocumentData | undefined,
  userId?: string
): Promise<string> {
  if (isValidTimeZone(user?.timeZone)) return user!.timeZone as string;
  const db = getAdminDb();
  const workspaceId = user?.defaultWorkspaceId;
  if (typeof workspaceId === 'string' && workspaceId) {
    const ws = await db.collection('workspaces').doc(workspaceId).get();
    const tz = ws.data()?.settings?.defaultPostingSchedule?.timezone;
    if (isValidTimeZone(tz)) return tz;
  }
  if (userId) {
    const snap = await db.collection('workspaces').where('members', 'array-contains', userId).limit(10).get();
    for (const doc of snap.docs) {
      const tz = doc.data()?.settings?.defaultPostingSchedule?.timezone;
      if (isValidTimeZone(tz)) return tz;
    }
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
 * With `sentMs`, a moment in a later year (on that clock) carries it:
 * "November 23, 2027 at 10:00 (Madrid time)".
 */
export function localMomentFacts(prefix: string, ms: number, tz: string, sentMs?: number): Record<string, string> {
  const zone = isValidTimeZone(tz) ? tz : 'UTC';
  const city = zoneCity(zone);
  const part = (locale: string, opts: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(locale, { ...opts, timeZone: zone }).format(ms);
  const time = part('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const day: Intl.DateTimeFormatOptions = { month: 'long', day: 'numeric', ...(laterYear(ms, sentMs, zone) ? { year: 'numeric' } : {}) };
  const en = `${part('en-US', day)} at ${time} (${city === 'UTC' ? 'UTC' : `${city} time`})`;
  const es = `${part('es-ES', day)} a las ${time} (${city === 'UTC' ? 'UTC' : `hora de ${city}`})`;
  return { [`${prefix}_at_en`]: en, [`${prefix}_at_es`]: es, [`${prefix}_time_zone`]: zone };
}

/**
 * The same moment's day alone, on the reader's clock, for a subject line where
 * the minute is too long: `<prefix>_on_en` "November 12", `<prefix>_on_es`
 * "12 de noviembre". Not `emailDates`, which reads the day in UTC.
 */
export function localDayFacts(prefix: string, ms: number, tz: string, sentMs?: number): Record<string, string> {
  const zone = isValidTimeZone(tz) ? tz : 'UTC';
  const day: Intl.DateTimeFormatOptions = { month: 'long', day: 'numeric', ...(laterYear(ms, sentMs, zone) ? { year: 'numeric' } : {}), timeZone: zone };
  return {
    [`${prefix}_on_en`]: new Intl.DateTimeFormat('en-US', day).format(ms),
    [`${prefix}_on_es`]: new Intl.DateTimeFormat('es-ES', day).format(ms),
  };
}
