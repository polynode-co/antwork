import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { serverErrorResponse } from '@/lib/api-error';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { PAID_PLAN_NAMES, PLANS, activeTrialEnd, millis, publicPlanId, trialPlanOf, trialStatus } from '@/lib/billing/entitlements';
import { accountIdsPausedOnFree } from '@/lib/billing/pro-subscription';
import { planFreePostHold } from '@/lib/billing/trial-end-posts';
import { isValidTimeZone } from '@/lib/billing/trial-deadline';
import { countBillableAccounts, countPausedAccounts, getPostQuotaSnapshot } from '@/lib/quota-helpers';

export const dynamic = 'force-dynamic';

/** The banner shows in the trial's last days only; before that nothing is computed. */
const BANNER_DAYS = 3;
const DAY = 86_400_000;
/** The "you're on Free now" explainer, for the first two weeks after the sweep moved them. */
const ENDED_DAYS = 14;

/**
 * After the trial (#3234): which accounts stay active on Free, how many are
 * paused, and this month's posts, read after the sweep moved them, so the
 * banner says the same as the "you're on Free now" email. Null outside
 * `ENDED_DAYS` of `proTrialEndedAt`, or before the sweep has run.
 */
async function endedFacts(userId: string, user: Record<string, unknown>, nowMs: number) {
  const endedMs = millis(user.proTrialEndedAt);
  if (endedMs === null || nowMs - endedMs > ENDED_DAYS * DAY) return null;
  const [active, paused, posts] = await Promise.all([
    countBillableAccounts(userId),
    countPausedAccounts(userId),
    getPostQuotaSnapshot(userId),
  ]);
  return {
    endedAt: new Date(endedMs).toISOString(),
    planName: PAID_PLAN_NAMES[trialPlanOf(user)],
    freeAccounts: PLANS.free.accounts,
    accountsActive: active,
    accountsPaused: paused,
    postsUsed: posts.used,
    postsLimit: posts.limit,
    postsResetAt: posts.cycle ? posts.cycle.end.toISOString() : null,
  };
}

/**
 * The trial countdown for the in-app banner (`TrialEndingBanner`): when the
 * trial ends, to the minute, and exactly what the drop to Free will do to
 * this user's queue (`planFreePostHold`, the same plan the hourly sweep
 * carries out and the "trial ends soon" email prints).
 *
 * `?tz=` is the browser's IANA zone. It is stamped on the user as `timeZone`
 * when it changed, so the emails print the end on the same clock as the
 * banner. Answers `{ trial: null }` outside a trial; the counts only inside
 * its last `BANNER_DAYS` days, so a page view early in a trial reads nothing
 * beyond the user document.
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
    const tz = request.nextUrl.searchParams.get('tz');
    if (isValidTimeZone(tz) && user?.timeZone !== tz) {
      await ref.update({ timeZone: tz });
    }

    const nowMs = Date.now();
    const createdAtMs = snap.createTime?.toMillis() ?? null;
    // Paying or comped has no trial to end, whatever date is stored.
    const status = trialStatus(user, nowMs, createdAtMs);
    if (user && status === 'used') {
      return NextResponse.json({ trial: null, ended: await endedFacts(userId, user, nowMs) });
    }
    const endMs = status === 'active' ? activeTrialEnd(user, nowMs, createdAtMs) : null;
    if (!user || endMs === null) return NextResponse.json({ trial: null });

    const plan = trialPlanOf(user);
    const base = {
      endsAt: new Date(endMs).toISOString(),
      planId: publicPlanId(plan),
      planName: PAID_PLAN_NAMES[plan],
    };
    if (endMs - nowMs > BANNER_DAYS * DAY) return NextResponse.json({ trial: { ...base, showBanner: false } });

    const [pausing, accounts] = await Promise.all([accountIdsPausedOnFree(userId), countBillableAccounts(userId)]);
    const hold = await planFreePostHold({ userId, user, fromMs: endMs, pausingAccountIds: new Set(pausing) });
    return NextResponse.json({
      trial: {
        ...base,
        showBanner: true,
        postsToDrafts: hold.hold.length,
        postsOverCap: hold.overCap,
        postsOnPausedAccounts: hold.onPausedAccounts,
        postsKept: hold.kept,
        accountsToPause: Math.max(0, accounts - PLANS.free.accounts),
      },
    });
  } catch (error) {
    return serverErrorResponse(error, 'api.billing.trial_status', { distinctId: userId });
  }
}
