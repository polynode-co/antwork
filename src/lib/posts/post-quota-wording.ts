import { dayLabel } from '@/lib/billing/limit-reply';
import type { QuotaSnapshot } from '@/lib/quota-helpers';

/**
 * Whether the full cycle is a later one than today's: the refused post is
 * dated in a month that is already full, so only that month's posts make
 * room and today's reset changes nothing (#3603).
 */
export function isLaterCycle(quota: Pick<QuotaSnapshot, 'cycle'>, now: Date = new Date()): boolean {
  return quota.cycle.start.getTime() > now.getTime();
}

/**
 * The post-limit refusal as one sentence for a person: the web routes'
 * toasts. Names the month that is full when it is not this one.
 */
export function postQuotaRefusalText(
  quota: Pick<QuotaSnapshot, 'cycle' | 'limit' | 'plan'>,
  now: Date = new Date()
): string {
  if (isLaterCycle(quota, now)) {
    return (
      `All ${quota.limit} posts on the ${quota.plan} plan are already scheduled for the month starting ${dayLabel(quota.cycle.start)}, the month this post is dated in. ` +
      'Upgrade, delete a post scheduled in that month to free a slot, or date this one in another month.'
    );
  }
  return `You've used all ${quota.limit} posts on the ${quota.plan} plan for this cycle. Upgrade, or delete a scheduled post to free a slot.`;
}
