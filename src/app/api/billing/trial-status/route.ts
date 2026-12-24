import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { serverErrorResponse } from '@/lib/api-error';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import {
  PAID_PLAN_NAMES,
  PLANS,
  activeTrialEnd,
  isComped,
  isPaidPlan,
  millis,
  paidPlanOf,
  publicPlanId,
  trialPlanOf,
  trialStatus,
} from '@/lib/billing/entitlements';
import { accountIdsPausedOnFree } from '@/lib/billing/pro-subscription';
import { planFreePostHold } from '@/lib/billing/trial-end-posts';
import { resolveTrialEndMonthlyOffer, yearlyOfferNow } from '@/lib/billing/trial-end-offer-server';
import { trialOfferPlan, type TrialEndMonthlyOffer } from '@/lib/billing/trial-end-offer';
import type { YearlyOffer } from '@/lib/billing/entitlements';
import { isValidTimeZone } from '@/lib/billing/trial-deadline';
import { reviewOfferFor } from '@/lib/billing/review-bonus-server';
import { countBillableAccounts, countPausedAccounts, getPostQuotaSnapshot } from '@/lib/quota-helpers';

export const dynamic = 'force-dynamic';

/**
 * The trial's first month off as the banners show it: its percentage, its
 * deadline, the plan quoted, and the yearly offer that runs alongside (the
 * trial-end first year off, or any founding, Black Friday or launch offer:
 * its own percentage and kind, or `null` for the yearly list price).
 */
function offerFacts(offer: TrialEndMonthlyOffer | null, user: Record<string, unknown>, yearly: YearlyOffer | null) {
  if (!offer) return null;
  return {
    percentOff: offer.percentOff,
    endsAt: new Date(offer.endsAt).toISOString(),
    planId: publicPlanId(trialOfferPlan(user)),
    yearlyPercentOff: yearly?.percentOff ?? null,
    yearlyKind: yearly?.kind ?? null,
  };
}

/** The first month off and the yearly offer beside it, read together. */
async function trialEndOffers(user: Record<string, unknown>, nowMs: number) {
  const [monthly, yearly] = await Promise.all([resolveTrialEndMonthlyOffer(user, nowMs), yearlyOfferNow(user, nowMs)]);
  return offerFacts(monthly, user, yearly);
}

/** The banner shows in the trial's last days only; before that nothing is computed. */
const BANNER_DAYS = 3;
const DAY = 86_400_000;
/** The "you're on Free now" explainer, for the first two weeks after the sweep moved them. */
const ENDED_DAYS = 14;

/**
 * After the trial (#3234), or a paid plan the user cancelled (#3399): which
 * accounts stay active on Free, how many are paused, and this month's posts,
 * read after the drop moved them, so the banner says the same as the "you're
 * on Free now" email. The later of `proTrialEndedAt` and `proPlanEndedAt`;
 * null outside `ENDED_DAYS` of it, or before the drop has run.
 */
async function endedFacts(userId: string, user: Record<string, unknown>, nowMs: number) {
  const trialEndedMs = millis(user.proTrialEndedAt);
  const planEndedMs = millis(user.proPlanEndedAt);
  const kind = planEndedMs !== null && (trialEndedMs === null || planEndedMs > trialEndedMs) ? 'plan' : 'trial';
  const endedMs = kind === 'plan' ? planEndedMs : trialEndedMs;
  if (endedMs === null || nowMs - endedMs > ENDED_DAYS * DAY) return null;
  const [active, paused, posts, monthlyOffer] = await Promise.all([
    countBillableAccounts(userId),
    countPausedAccounts(userId),
    getPostQuotaSnapshot(userId),
    // The first month off a monthly plan, up to 48 hours after the trial:
    // the banner names it and its deadline.
    kind === 'trial' ? trialEndOffers(user, nowMs) : null,
  ]);
  return {
    kind,
    endedAt: new Date(endedMs).toISOString(),
    planName: PAID_PLAN_NAMES[kind === 'plan' ? (isPaidPlan(user.proPlan) ? user.proPlan : 'business') : trialPlanOf(user)],
    freeAccounts: PLANS.free.accounts,
    accountsActive: active,
    accountsPaused: paused,
    postsUsed: posts.used,
    postsLimit: posts.limit,
    postsResetAt: posts.cycle ? posts.cycle.end.toISOString() : null,
    monthlyOffer,
  };
}

/** Exactly what the drop to Free at `endMs` does to this user's queue and accounts. */
async function dropFacts(userId: string, user: Record<string, unknown>, endMs: number) {
  const [pausing, accounts] = await Promise.all([accountIdsPausedOnFree(userId), countBillableAccounts(userId)]);
  const hold = await planFreePostHold({ userId, user, fromMs: endMs, pausingAccountIds: new Set(pausing) });
  return {
    postsToDrafts: hold.hold.length,
    postsOverCap: hold.overCap,
    postsOnPausedAccounts: hold.onPausedAccounts,
    postsKept: hold.kept,
    accountsToPause: Math.max(0, accounts - PLANS.free.accounts),
  };
}

/**
 * The trial countdown for the in-app banner (`TrialEndingBanner`): when the
 * trial ends, to the minute, and exactly what the drop to Free will do to
 * this user's queue (`planFreePostHold`, the same plan the hourly sweep
 * carries out and the "trial ends soon" email prints). A paid plan the user
 * cancelled gets the same countdown (`kind: 'plan'`, #3399): its end holds
 * the queue the same way, and its "ending in 3 days" email prints the same
 * numbers.
 *
 * `?tz=` is the browser's IANA zone. It is stamped on the user as `timeZone`
 * when it changed, so the emails print the end on the same clock as the
 * banner. Answers `{ trial: null }` outside a trial; the counts only inside
 * its last `BANNER_DAYS` days, so a page view early in a trial reads nothing
 * beyond the user document. Inside a trial it also carries `reviewOffer`, the
 * review bonus card, which costs one capped post count from its first day on
 * until the bonus is granted.
 */
export async function GET(request: NextRequest) {
  let userId: string | undefined;
  try {
    const authResult = await verifyAuthOrRespond(request);
    if (authResult instanceof NextResponse) return authResult;
    userId = authResult.userId;

    const ref = getAdminDb().collection('users').doc(userId);
    const snap = await ref.get();
    const user = snap.data();
    // No document (sign-up has not written it, or the account was deleted): no
    // trial to count down, and nothing to stamp. Creating one here would leave
    // a user made of a time zone alone.
    if (!user) return NextResponse.json({ trial: null });
    const tz = request.nextUrl.searchParams.get('tz');
    if (isValidTimeZone(tz) && user.timeZone !== tz) {
      await ref.update({ timeZone: tz });
    }

    const nowMs = Date.now();
    const createdAtMs = snap.createTime?.toMillis() ?? null;
    // Paying or comped has no trial to end, whatever date is stored.
    const status = trialStatus(user, nowMs, createdAtMs);
    if (status === 'used' || status === 'available') {
      return NextResponse.json({ trial: null, ended: await endedFacts(userId, user, nowMs) });
    }
    // Paying, with the plan set to end at its period end (a comp never drops to Free).
    const paid = user.proCancelAtPeriodEnd === true && !isComped(user) ? paidPlanOf(user) : null;
    const planEndMs = paid ? millis(user.proCurrentPeriodEnd) : null;
    const endMs =
      status === 'active' ? activeTrialEnd(user, nowMs, createdAtMs) : planEndMs !== null && planEndMs > nowMs ? planEndMs : null;
    if (endMs === null) return NextResponse.json({ trial: null });

    const plan = status === 'active' ? trialPlanOf(user) : paid!;
    const banner = endMs - nowMs <= BANNER_DAYS * DAY;
    const [reviewOffer, drop, monthlyOffer] = await Promise.all([
      // The review bonus card (`billing/review-bonus.ts`), inside a trial only.
      status === 'active' ? reviewOfferFor(userId, user, nowMs) : null,
      banner ? dropFacts(userId, user, endMs) : null,
      // The first month off, from the trial's last 2 days (`trial-end-offer.ts`).
      banner && status === 'active' ? trialEndOffers(user, nowMs) : null,
    ]);
    const base = {
      kind: status === 'active' ? 'trial' : 'plan',
      endsAt: new Date(endMs).toISOString(),
      planId: publicPlanId(plan),
      planName: PAID_PLAN_NAMES[plan],
      ...(status === 'active' ? { reviewOffer } : {}),
    };
    if (!drop) return NextResponse.json({ trial: { ...base, showBanner: false } });

    return NextResponse.json({
      trial: {
        ...base,
        showBanner: true,
        ...drop,
        ...(status === 'active' ? { monthlyOffer } : {}),
      },
    });
  } catch (error) {
    return serverErrorResponse(error, 'api.billing.trial_status', { distinctId: userId });
  }
}
