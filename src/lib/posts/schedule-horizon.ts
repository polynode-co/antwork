import { ownerScheduleAheadDays } from '@/lib/billing/analytics-access';
import { billingUrl } from '@/lib/billing/limit-reply';
import { workspaceBillingOwner } from '@/lib/workspace-access';
import { MAX_SCHEDULE_DAYS } from './schedule-window';

/**
 * The plan-aware half of the scheduling window (`schedule-window.ts`).
 *
 * Free schedules up to 30 days ahead; every paid plan any time. The owner is
 * only looked up when a time is past Free's window, so an ordinary schedule
 * costs no extra read.
 */

function beyondDays(at: Date, days: number, now: Date): boolean {
  const max = new Date(now);
  max.setDate(max.getDate() + days);
  return at > max;
}

/** Whether `at` is past the window of `ownerId`'s plan. */
export async function isBeyondOwnerHorizon(
  at: Date,
  ownerId: string | undefined,
  now: Date = new Date(),
): Promise<boolean> {
  if (!beyondDays(at, MAX_SCHEDULE_DAYS, now)) return false;
  const days = await ownerScheduleAheadDays(ownerId);
  return days !== null && beyondDays(at, days, now);
}

/** The same, for a post not written yet: the window of the workspace's billing owner. */
export async function isBeyondWorkspaceHorizon(
  at: Date,
  workspaceId: string,
  actorId: string,
  now: Date = new Date(),
): Promise<boolean> {
  if (!beyondDays(at, MAX_SCHEDULE_DAYS, now)) return false;
  return isBeyondOwnerHorizon(at, await workspaceBillingOwner(workspaceId, actorId), now);
}

/** The latest time Free accepts, for refusals that name it. */
export function latestFreeScheduleTime(now: Date = new Date()): Date {
  const max = new Date(now);
  max.setDate(max.getDate() + MAX_SCHEDULE_DAYS);
  return max;
}

/**
 * What every surface says when Free's window refuses a time. With the
 * workspace, the upgrade link opens its Plan & billing settings.
 */
export function scheduleTooFarDetails(now: Date = new Date(), workspaceId?: string | null) {
  return {
    maxDays: MAX_SCHEDULE_DAYS,
    latestAt: latestFreeScheduleTime(now).toISOString(),
    upgradeUrl: billingUrl('schedule_ahead', { plan: 'builder', reason: 'schedule_ahead', workspaceId }),
    message:
      `On Free, posts can be scheduled up to ${MAX_SCHEDULE_DAYS} days ahead; every paid plan schedules any time. ` +
      `The latest time accepted now is ${latestFreeScheduleTime(now).toISOString()}.`,
  };
}
