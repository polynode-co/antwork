import { getAdminDb } from '@/lib/firebase-admin';
import { parsePostingSettings } from '@/lib/posts/posting-settings';
import { scheduleTooFarDetails } from '@/lib/posts/schedule-horizon';

/**
 * The allowed window a `schedule_in_past` / `schedule_too_far` refusal names,
 * in the account's own timezone, with what the AI does next.
 *
 * The refusals named the window in UTC only, so a model working in the user's
 * local time misread "now" and tried again with another past time. Read only
 * on the refusal path: the account's `posting.timezone`, else the workspace's
 * default posting timezone, else UTC.
 */

type Json = Record<string, unknown>;

export async function refusalTimeZone(workspaceId: string, accountId?: string | null): Promise<string> {
  try {
    const db = getAdminDb();
    const [account, workspace] = await Promise.all([
      accountId ? db.collection('social_accounts').doc(accountId).get() : Promise.resolve(null),
      db.collection('workspaces').doc(workspaceId).get(),
    ]);
    const own = account?.exists ? parsePostingSettings((account.data() ?? {}).posting)?.timezone : undefined;
    if (own) return own;
    const settings = (workspace.data()?.settings ?? {}) as Json;
    const tz = (settings.defaultPostingSchedule as Json | undefined)?.timezone;
    if (typeof tz === 'string' && tz && isZone(tz)) return tz;
  } catch (error) {
    // error-reporting: log-only — the refusal stands in UTC without the zone.
    console.warn('[schedule-window] timezone unreadable', error instanceof Error ? error.message : error);
  }
  return 'UTC';
}

function isZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    // error-reporting: log-only — a stored zone the runtime rejects reads as UTC.
    return false;
  }
}

/** `2026-11-09 15:42` in `timeZone`. */
export function localLabel(at: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(at);
}

/** The fields a `schedule_in_past` refusal adds: now, in the account's zone, and the next step. */
export function inPastWindow(now: Date, timeZone: string): Json {
  const nowLocal = localLabel(now, timeZone);
  return {
    timezone: timeZone,
    nowLocal,
    earliestAt: new Date(Math.ceil((now.getTime() + 60_000) / 60_000) * 60_000).toISOString(),
    nextStep:
      `It is now ${nowLocal} in ${timeZone}. Ask the user for a time after that (or confirm one), then schedule it ` +
      'with a full ISO 8601 time including the offset; or publish_post if they want it out now.',
  };
}

/** The fields a `schedule_too_far` refusal adds: the latest time accepted, in the account's zone, and the next step. */
export function tooFarWindow(now: Date, timeZone: string): Json {
  const tooFar = scheduleTooFarDetails(now);
  const latestAtLocal = localLabel(new Date(tooFar.latestAt), timeZone);
  return {
    timezone: timeZone,
    nowLocal: localLabel(now, timeZone),
    latestAtLocal,
    nextStep:
      `Ask the user for a time before ${latestAtLocal} ${timeZone} and schedule it then, or, if they want it ` +
      `further out, offer the upgrade (upgradeUrl). Do not create the post again: the draft is saved.`,
  };
}
