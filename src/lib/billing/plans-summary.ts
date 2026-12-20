import { getAdminDb } from '@/lib/firebase-admin';
import { countBillableAccounts, countOwnedTeam, countPausedAccounts, getPostQuotaSnapshot } from '@/lib/quota-helpers';
import { reportServerError } from '@/lib/server-error-reporting';
import { mediaBytesInWorkspaces } from '@/lib/media/storage-limit';
import { resolveBillingModel } from './billing-model';
import {
  PLANS,
  activeFoundingOfferEnd,
  type YearlyOffer,
  activeGraceEnd,
  isPaidPlan,
  lifetimeCodesOf,
  paidPlanOf,
  resolvePlanEntitlements,
  trialStatus,
  type PaidPlan,
  type PlanEntitlements,
  type PlanTier,
} from './entitlements';
import { planCurrencyOf, type PlanCurrency } from './currency';
import { resolveTrialEndMonthlyOffer, yearlyOfferNow } from './trial-end-offer-server';
import { pastDueGraceEnd } from './past-due';

function isoOf(value: unknown): string | null {
  if (value && typeof value === 'object' && 'toMillis' in value) {
    return new Date((value as { toMillis: () => number }).toMillis()).toISOString();
  }
  return value instanceof Date ? value.toISOString() : null;
}

/** `PlansSummary.pastDueDetail`, from the user document. */
export function pastDueDetailOf(
  data: Record<string, unknown> | undefined
): PlansSummary['pastDueDetail'] {
  const plan = data?.proStatus === 'past_due' ? paidPlanOf(data) : null;
  if (!plan) return null;
  const end = pastDueGraceEnd(data?.proPastDueSince);
  const invoiceUrl = data?.proPastDueInvoiceUrl;
  return {
    plan,
    graceEndsAt: end === null ? null : new Date(end).toISOString(),
    invoiceUrl: typeof invoiceUrl === 'string' && invoiceUrl.startsWith('https://') ? invoiceUrl : null,
  };
}

/** What the app shell shows a plans user: tier, limits and usage. */
export interface PlansSummary {
  tier: PlanTier;
  /**
   * Given, never billed (`PlanEntitlements.comped`): a comp at a plan reads
   * as that plan's tier with this set. Nothing to buy, switch or cancel.
   */
  comped: boolean;
  /**
   * A lifetime plan (AppSumo codes, #2878): `tier` is the plan the tier is
   * named after, `comped` is set, and `accountLimit` and `mediaStorageGb` are
   * the tier's own. `lifetimeCodes` is how many codes it holds (1 to 4), 0
   * on any other plan.
   */
  lifetime?: boolean;
  lifetimeCodes?: number;
  accountLimit: number | null;
  accountsUsed: number;
  /** Accounts paused above the tier's limit (`pausedAccountBillingFields`). */
  accountsPaused: number;
  postsPerMonth: number | null;
  postsUsed: number;
  /** Whether the analytics page and the MCP analytics tools are open. */
  analytics: boolean;
  /** Whether comments are included: reading and replying, and the first comment. */
  comments: boolean;
  /**
   * How many days ahead a post can be scheduled (Free 30), `null` for any
   * time: what the date pickers cap at (`schedule-horizon.ts` enforces it).
   */
  scheduleAheadDays: number | null;
  /** Active workspaces the user owns, and how many the plan allows (`null` = unlimited). */
  workspacesOwned: number;
  workspaceLimit: number | null;
  /** People other than the user in the workspaces they own, and whether the plan allows any. */
  teammatesUsed: number;
  teammatesAllowed: boolean;
  /**
   * Bytes in the media libraries of every workspace the user owns, and the
   * plan's storage in GB (`null` = no limit, a comp). `storage-limit.ts`.
   */
  mediaStorageUsedBytes: number;
  mediaStorageGb: number | null;
  trialEndsAt: string | null;
  /** Free with unlimited posts until then: the migration's grace (`activeGraceEnd`). */
  graceEndsAt: string | null;
  /** The paid plan the running trial gives, or `null` outside it. */
  trialPlan: PaidPlan | null;
  /**
   * Whether choosing a paid plan's trial does anything: inside the trial (it
   * moves the trial to that plan, same end) or before any trial. `false`
   * once the account's one trial is used, paying or comped: a plan is then
   * bought at checkout.
   */
  canTrial: boolean;
  proInterval: 'month' | 'year' | null;
  /** When the paid period renews (or, if cancelling, ends). */
  currentPeriodEnd: string | null;
  /** What they pay per billing period before tax, discounts included (minor units of `currency`). */
  amountCents: number | null;
  /**
   * The paid subscription's currency, which never changes for it (#3411): the
   * plan pages price everything in it for a payer. `null` with no subscription.
   */
  currency: PlanCurrency | null;
  /** The paid plan moves to Free at `currentPeriodEnd`. */
  cancelAtPeriodEnd: boolean;
  /** A downgrade waiting for `currentPeriodEnd`: the plan and period it moves to. */
  scheduledPlan: PaidPlan | null;
  scheduledInterval: 'month' | 'year' | null;
  /** Stripe still retrying a failed charge: the card needs updating. */
  pastDue: boolean;
  /**
   * While `pastDue`: the plan that failed to renew (`tier` is `free` once the
   * grace is over), when its grace ends (`null` until the failure is stamped),
   * and the unpaid invoice's Stripe page, where a new card pays it
   * (`billing/past-due.ts`). `null` otherwise.
   */
  pastDueDetail: { plan: PaidPlan; graceEndsAt: string | null; invoiceUrl: string | null } | null;
  /**
   * Until when a yearly plan takes the founding offer (50% off the first
   * year), for users moved onto the plans with it: a checkout from Free or the
   * trial, or a monthly payer's switch to yearly (a payer kept on their old
   * price included). `null` once it ends, on a yearly plan, or comped.
   */
  foundingOfferEndsAt: string | null;
  /**
   * The yearly offer a checkout takes now, for whoever can still take it:
   * the user's founding offer, else Black Friday (`PLANS.blackFridayOffer`, not
   * paying), else the launch window (`LAUNCH_OFFER`,
   * `launch-offer.ts`), else the trial-end first year off (`trial_end`,
   * `trial-end-offer.ts`). What the plan pages show the discount from.
   */
  yearlyOffer: { kind: YearlyOffer['kind']; percentOff: number; endsAt: string } | null;
  /**
   * The first month off a monthly Pro or Business plan, from the trial's
   * last 2 days to 48 hours after it (`trial-end-offer.ts`), next to any
   * `yearlyOffer`. `endsAt` is the deadline.
   */
  monthlyOffer?: { percentOff: number; endsAt: string } | null;
  /** The Agency features the user's plan includes. */
  features: PlanEntitlements['features'];
  plans: {
    builder: typeof PLANS.builder;
    business: typeof PLANS.business;
    scale: typeof PLANS.scale;
    agency: typeof PLANS.agency;
  };
}

/**
 * The summary, or `null` for anyone not on the plans model. Never throws: the
 * subscription route it feeds wraps the whole app shell.
 */
export async function getPlansSummary(userId: string): Promise<PlansSummary | null> {
  try {
    const snap = await getAdminDb().collection('users').doc(userId).get();
    const data = snap.data();
    const createdAtMs = snap.createTime ? snap.createTime.toMillis() : null;
    if (resolveBillingModel(data?.billingModel, createdAtMs) !== 'plans') return null;

    const nowMs = Date.now();
    const entitlements = resolvePlanEntitlements(data, nowMs, createdAtMs);
    const trial = trialStatus(data, nowMs, createdAtMs);
    const [accountsUsed, accountsPaused, posts, team] = await Promise.all([
      countBillableAccounts(userId),
      countPausedAccounts(userId),
      // Also stamps the trial's end on a user who does not carry one yet.
      getPostQuotaSnapshot(userId),
      countOwnedTeam(userId),
    ]);
    // One aggregation over the libraries of the workspaces just read. A
    // failure costs the usage line, never the summary the app shell needs.
    const mediaStorageUsedBytes = await mediaBytesInWorkspaces(team.workspaceIds ?? []).catch(async (error) => {
      await reportServerError(error, 'billing.plans_summary_storage', { distinctId: userId });
      return 0;
    });
    const interval = data?.proInterval;
    const offerOpen =
      !entitlements.comped &&
      (entitlements.tier === 'trial' ||
        entitlements.tier === 'free' ||
        (isPaidPlan(entitlements.tier) && interval === 'month'));
    const offerEnd = offerOpen ? activeFoundingOfferEnd(data) : null;
    // Any founding, Black Friday or launch offer, else the trial-end first year off.
    const offer = offerOpen ? await yearlyOfferNow(data, nowMs) : null;
    const grace = entitlements.tier === 'free' ? activeGraceEnd(data) : null;
    // The trial's first month off, from its last 2 days to 48 hours after it,
    // next to any yearly offer: only a trial, or Free after it, can hold it.
    const monthly =
      (entitlements.tier === 'trial' || entitlements.tier === 'free') && !entitlements.comped
        ? await resolveTrialEndMonthlyOffer(data, nowMs)
        : null;
    return {
      tier: entitlements.tier,
      comped: entitlements.comped,
      lifetime: entitlements.lifetime === true,
      lifetimeCodes: entitlements.lifetime ? lifetimeCodesOf(data) : 0,
      accountLimit: entitlements.accountLimit,
      accountsUsed,
      accountsPaused,
      postsPerMonth: entitlements.postsPerMonth,
      postsUsed: posts.used,
      analytics: entitlements.analytics,
      comments: entitlements.comments,
      scheduleAheadDays: entitlements.scheduleAheadDays,
      workspacesOwned: team.workspaces,
      workspaceLimit: entitlements.workspaceLimit,
      teammatesUsed: team.teammates,
      teammatesAllowed: entitlements.teammates,
      mediaStorageUsedBytes,
      mediaStorageGb: entitlements.mediaStorageGb,
      trialEndsAt: entitlements.trialEndsAt ? new Date(entitlements.trialEndsAt).toISOString() : null,
      graceEndsAt: grace ? new Date(grace).toISOString() : null,
      trialPlan: entitlements.trialPlan,
      canTrial: trial === 'active' || trial === 'available',
      proInterval: interval === 'month' || interval === 'year' ? interval : null,
      currentPeriodEnd: isoOf(data?.proCurrentPeriodEnd),
      cancelAtPeriodEnd: data?.proCancelAtPeriodEnd === true,
      scheduledPlan: isPaidPlan(data?.proScheduledPlan) ? data.proScheduledPlan : null,
      scheduledInterval:
        data?.proScheduledInterval === 'month' || data?.proScheduledInterval === 'year' ? data.proScheduledInterval : null,
      amountCents: typeof data?.proAmountCents === 'number' ? data.proAmountCents : null,
      // A payer synced before EUR existed has no stamp, and paid in USD.
      currency: isPaidPlan(entitlements.tier) && !entitlements.comped ? (planCurrencyOf(data?.proCurrency) ?? 'usd') : null,
      pastDue: data?.proStatus === 'past_due',
      pastDueDetail: pastDueDetailOf(data),
      foundingOfferEndsAt: offerEnd ? new Date(offerEnd).toISOString() : null,
      yearlyOffer: offer
        ? { kind: offer.kind, percentOff: offer.percentOff, endsAt: new Date(offer.endsAt).toISOString() }
        : null,
      monthlyOffer: monthly ? { percentOff: monthly.percentOff, endsAt: new Date(monthly.endsAt).toISOString() } : null,
      features: entitlements.features,
      plans: { builder: PLANS.builder, business: PLANS.business, scale: PLANS.scale, agency: PLANS.agency },
    };
  } catch (error) {
    await reportServerError(error, 'billing.plans_summary', { distinctId: userId });
    return null;
  }
}
