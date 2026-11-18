import { log } from '@/lib/log';
import { isInternalUser } from '@/lib/server-analytics';
import type { RoutineDoc, RoutineRunOutcome } from './routines';

/**
 * One structured line per routine run that did not happen, for Cloud
 * Monitoring (`routine_run_failed`). The PostHog
 * events next to it (`routine_fire_failed`, `routine_run_missed`) answer "which
 * users"; this line answers "is Antwork's clock broken", so it carries the two
 * facts the alert filters on:
 *
 * - `ours`: the reason is Antwork's side (the queue gave up, the task was never
 *   sent, the run expired before it could be sent, a stored token became
 *   unreadable), not the user's (no endpoint, a revoked Claude token, an AI
 *   that never called back).
 * - `internal`: the routine belongs to an internal account.
 * - `canary`: an internal routine Antwork starts by webhook, which is how the
 *   canary (#2619) is built. Any failure there is ours to look at. An internal
 *   account's own routines (run by its own scheduler) are not: they would
 *   page on every missed run.
 */

/** Reasons that point at Antwork's machinery rather than the user's setup. */
export const OUR_SIDE_REASONS: ReadonlySet<string> = new Set(['expired', 'gave_up', 'not_sent', 'enqueue_failed', 'token_unreadable']);

export async function logRoutineRunFailure(input: {
  routineId: string;
  doc: Pick<RoutineDoc, 'ownerId' | 'workspaceId' | 'trigger'>;
  outcome: Extract<RoutineRunOutcome, 'fire_failed' | 'no_callback' | 'missed'>;
  reason: string | null;
  dueAt: number | null;
}): Promise<void> {
  const reason = input.reason ?? input.outcome;
  let internal = false;
  try {
    internal = await isInternalUser(input.doc.ownerId);
  } catch {
    // error-reporting: log-only — a log line must never break settling a run;
    // an unknown owner reads as external, so only `ours` can raise the alert.
  }
  const trigger = input.doc.trigger?.kind ?? 'own_scheduler';
  log.warn('routine run did not happen', {
    event: 'routine_run_failed',
    scope: 'routines.run',
    routineId: input.routineId,
    workspaceId: input.doc.workspaceId,
    trigger,
    outcome: input.outcome,
    reason,
    ours: OUR_SIDE_REASONS.has(reason),
    internal,
    canary: internal && trigger === 'webhook',
    dueAt: input.dueAt !== null ? new Date(input.dueAt).toISOString() : null,
  });
}
