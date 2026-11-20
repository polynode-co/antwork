import { captureServer } from '@/lib/server-analytics';
import { EVENTS } from '@/lib/events';
import { routineAlertProps } from './alert-props';
import { nextDueAfter } from './cadence';
import { liveSubscriptionCount } from './mcp-events';
import type { RoutineDoc } from './routines';

/**
 * A ChatGPT routine runs only while ChatGPT is subscribed to its `routine.due`
 * event (`mcp-events.ts`). With no subscription at the due time the run fails
 * with `no_subscriptions` and the post is simply missed (#3005).
 *
 * So the hourly check (`markMissedRoutineRuns`) looks ahead: for each active
 * ChatGPT routine whose next run is within `LISTEN_CHECK_AHEAD_MS`, it counts
 * the subscriptions that will still be live at that time. With none, the
 * routine carries `listenWarning` (shown on Home and the Routines pages, and
 * in every `manage_routine` answer as `warning`), so the user can ask ChatGPT
 * again before the run. The warning goes when ChatGPT subscribes
 * (`subscribeMcpEvent`) or a later check finds it listening.
 *
 * The check runs hourly at :20, so a run is looked at once or twice in its
 * last two hours: the first look is between one and two hours ahead.
 *
 * Reads: one query per ChatGPT routine with a run in the window, returning its
 * subscriptions (usually one). Nothing for any other routine.
 */
export const LISTEN_CHECK_AHEAD_MS = 2 * 3600_000;

const tsMs = (v: unknown): number | null => {
  const t = v as { toMillis?: () => number } | undefined;
  return typeof t?.toMillis === 'function' ? t.toMillis() : null;
};

/** Pure: the due time to check for, or null when this routine has none to check now. */
export function listenCheckDueAt(doc: Pick<RoutineDoc, 'status' | 'trigger' | 'cadence' | 'createdAt' | 'runs'>, now: number): number | null {
  if (doc.status !== 'active' || doc.trigger?.kind !== 'chatgpt_events') return null;
  const due = nextDueAfter(doc.cadence, tsMs(doc.createdAt) ?? now, now);
  if (due === null || due - now > LISTEN_CHECK_AHEAD_MS) return null;
  // A run already recorded for that time (started by hand) has nothing left to warn about.
  if ((doc.runs ?? []).some((r) => r.dueAt === due)) return null;
  return due;
}

export type ListenCheck = 'skipped' | 'listening' | 'warned' | 'still_warned';

interface RoutineRef {
  update(patch: Record<string, unknown>): Promise<unknown>;
}

/**
 * Look ahead for one routine. Writes only when the answer changed, and tells
 * PostHog once per due time (`routine_not_listening`), never once per check.
 */
export async function checkRoutineListening(routineId: string, ref: RoutineRef, doc: RoutineDoc, now: number = Date.now()): Promise<ListenCheck> {
  const due = listenCheckDueAt(doc, now);
  if (due === null) return 'skipped';
  if ((await liveSubscriptionCount(routineId, due)) > 0) {
    if (doc.listenWarning) await ref.update({ listenWarning: null });
    return 'listening';
  }
  if (doc.listenWarning?.dueAt === due) return 'still_warned';
  await ref.update({ listenWarning: { dueAt: due, at: now } });
  await captureServer(doc.ownerId, EVENTS.ROUTINE_NOT_LISTENING, {
    routine_id: routineId,
    workspace_id: doc.workspaceId,
    trigger: 'chatgpt_events',
    due_at: new Date(due).toISOString(),
    minutes_ahead: Math.round((due - now) / 60_000),
    ...routineAlertProps(doc, due, 'no_subscriptions'),
  });
  return 'warned';
}
