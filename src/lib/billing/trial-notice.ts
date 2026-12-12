import { PAID_PLAN_NAMES, PLANS, activeFoundingOfferEnd, publicPlanId, trialEnd, trialPlanOf, trialStatus } from './entitlements';
import { billingUrl } from './limit-reply';
import { ENDING_NOTICE_DAYS } from './pro-trial-sweep';
import { countBillableAccounts, countPausedAccounts } from '@/lib/quota-helpers';
import type { LinkPlacement } from './offer-placement';
import { trialOffersFor, type TrialOffers } from './trial-offers-notice';

const DAY = 86_400_000;

/**
 * How long after the end the "you're on Free now" notice still rides along.
 * Long enough to reach someone who only comes back to their AI a few days
 * later, short enough that it stops being news.
 */
export const ENDED_NOTICE_DAYS = 7;

/**
 * The trial's end, told by the AI or API the user actually works in.
 *
 * Someone who uses Antwork only from Claude or ChatGPT had the trial emails as
 * the only place the end was announced: the AI met the paused
 * accounts and the monthly cap as refusals, with nothing saying why. This is
 * the same moment as the emails (`ENDING_NOTICE_DAYS` before the end, from
 * the daily sweep in `pro-trial-sweep.ts`, and the move to Free after it),
 * as one sentence to relay (`userMessage`) and the plan page (`upgradeUrl`).
 *
 * Only for users on the plans model, as `billingContext`; the caller decides
 * that. Nothing for a payer, a comp, or a trial outside both windows.
 */
export interface TrialNotice {
  /** `ending`: inside the last `ENDING_NOTICE_DAYS`. `ended`: moved to Free in the last `ENDED_NOTICE_DAYS`. */
  state: 'ending' | 'ended';
  /** The plan tried, as customers see it (`pro`, `business`, ...). */
  plan: string;
  /** When the trial ends or ended. */
  endsAt: string;
  /** Whole days until the end, rounded up; `ending` only. */
  daysLeft?: number;
  /** What Free keeps, so the AI does not guess it. */
  free: { accounts: number; postsPerMonth: number | null; analytics: boolean };
  /** `ending`: accounts that will pause. `ended`: accounts paused now. */
  accountsPaused: number;
  upgradeUrl: string;
  /** The sentence to tell the user, once, as written. */
  userMessage: string;
  /**
   * The trial-end offers this person can take now (`trial-offers-notice.ts`):
   * the first month off with its checkout link, the review bonus with its
   * testimonial link, and `advice`, the sentence that offers them. Absent
   * when neither is open.
   */
  offers?: TrialOffers;
  /** For the AI: what to do with `userMessage`. Carried here, not in the server instructions, so it costs nothing on the calls without a notice. */
  instruction: string;
}

const INSTRUCTION =
  'Tell the user `userMessage` once in this conversation, as written with its link, then carry on with what they asked. Not an error.';
const INSTRUCTION_WITH_OFFERS =
  'Tell the user `userMessage` and then `offers.advice` once in this conversation, as written with their links, then carry on with what they asked. Not an error.';

const dateLabel = (ms: number) =>
  new Date(ms).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' });

/**
 * The notice for `user`, or null. Reads Firestore (the account counts) only
 * when a notice applies, so callers can ask on every request.
 */
export async function trialNotice(
  userId: string,
  user: Record<string, unknown> | undefined,
  nowMs: number = Date.now(),
  createdAtMs?: number | null,
  /** The workspace whose Settings the link opens on Plan & billing; without one, `/billing`. */
  workspaceId?: string | null,
  /** Who relays it: an AI over MCP, or a REST API caller. Marks the offer links and their events. */
  placement: LinkPlacement = 'mcp'
): Promise<TrialNotice | null> {
  const status = trialStatus(user, nowMs, createdAtMs);
  if (status !== 'active' && status !== 'used') return null;
  const endMs = trialEnd(user, createdAtMs);
  if (endMs === null) return null;

  const ending = status === 'active' && endMs - nowMs <= ENDING_NOTICE_DAYS * DAY;
  const ended = status === 'used' && nowMs - endMs <= ENDED_NOTICE_DAYS * DAY;
  if (!ending && !ended) return null;

  const plan = trialPlanOf(user);
  const name = PAID_PLAN_NAMES[plan];
  const upgradeUrl = billingUrl('trial_notice', { plan, reason: 'trial', workspaceId });
  const free = {
    accounts: PLANS.free.accounts as number,
    postsPerMonth: PLANS.free.postsPerMonth as number | null,
    analytics: false,
  };
  const keeps = `${free.accounts} social accounts and ${free.postsPerMonth} posts a month, without analytics`;
  const offerEnd = activeFoundingOfferEnd(user, nowMs);
  const offer =
    offerEnd !== null
      ? ` Until ${dateLabel(offerEnd)}, any yearly plan is ${PLANS.foundingOffer.percentOff}% off its first year.`
      : '';

  if (ending) {
    const daysLeft = Math.max(1, Math.ceil((endMs - nowMs) / DAY));
    const [billable, offers] = await Promise.all([
      countBillableAccounts(userId),
      trialOffersFor(userId, user, nowMs, placement),
    ]);
    const accountsPaused = Math.max(0, billable - free.accounts);
    const pause =
      accountsPaused > 0
        ? ` Your ${accountsPaused} newest social account${accountsPaused === 1 ? '' : 's'} would pause: still connected, but not publishing.`
        : '';
    return {
      state: 'ending',
      plan: publicPlanId(plan),
      endsAt: new Date(endMs).toISOString(),
      daysLeft,
      free,
      accountsPaused,
      upgradeUrl,
      ...(offers ? { offers } : {}),
      instruction: offers ? INSTRUCTION_WITH_OFFERS : INSTRUCTION,
      userMessage:
        `Your ${name} trial ends in ${daysLeft} day${daysLeft === 1 ? '' : 's'}, on ${dateLabel(endMs)}. ` +
        `After that your account moves to Free: ${keeps}.${pause}${offer} ` +
        `To keep ${name}, choose a plan here: ${upgradeUrl}`,
    };
  }

  // The first month off stays open 48 hours past the end.
  const [accountsPaused, offers] = await Promise.all([
    countPausedAccounts(userId),
    trialOffersFor(userId, user, nowMs, placement),
  ]);
  const pause =
    accountsPaused > 0
      ? ` ${accountsPaused} social account${accountsPaused === 1 ? ' is' : 's are'} paused: still connected, but not publishing until you upgrade or choose which ${free.accounts} stay active.`
      : '';
  return {
    state: 'ended',
    plan: publicPlanId(plan),
    endsAt: new Date(endMs).toISOString(),
    free,
    accountsPaused,
    upgradeUrl,
    ...(offers ? { offers } : {}),
    instruction: offers ? INSTRUCTION_WITH_OFFERS : INSTRUCTION,
    userMessage:
      `Your ${name} trial ended on ${dateLabel(endMs)}, so your account is on Free now: ${keeps}.${pause}${offer} ` +
      `To get ${name} back, choose a plan here: ${upgradeUrl}`,
  };
}
