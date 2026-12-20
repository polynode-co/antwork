import plans from './plans.json';
import { normalizeAccountAllowance, type AccountAllowance } from './account-allowance';
import { activeLaunchOfferEnd, launchOffer } from './launch-offer';
import { activeHolidayOfferEnd, holidayOffer } from './holiday-offer';
import { isBillingOff } from './billing-off';
import { pastDueGraceLapsed } from './past-due';

/**
 * What a user on the Free / Pro / Business / Scale / Agency plans may do, in one place.
 *
 * The figures live in `plans.json` so the pricing page, the server and the
 * MCP service read one set of numbers. This module is pure so the browser can
 * share it; the billing model itself is resolved server-side
 * (`billing-model.ts`) and passed in.
 *
 * Only the `plans` billing model is answered here. `legacy` and `usage` users
 * keep the rules they have always had (`plan-limits.ts`, the per-account
 * allowance), so nothing about them changes when this ships.
 *
 * The stored field names still say `pro` (`proSubscriptionId`, `proStatus`,
 * `proTrialEndsAt`): they mean "the paid plan", whichever one `proPlan` names.
 * The no-card trial is a date (`proTrialEndsAt`) and a plan (`trialPlan`,
 * Pro when absent): every new sign-up starts on Pro, and choosing another
 * paid plan's trial changes the plan, never the date (`choose-trial.ts`).
 */
export const PLANS = plans;

/** The four paid plans, smallest first. */
export type PaidPlan = 'builder' | 'business' | 'scale' | 'agency';

export const PAID_PLANS: readonly PaidPlan[] = ['builder', 'business', 'scale', 'agency'];

export function isPaidPlan(value: unknown): value is PaidPlan {
  return (PAID_PLANS as readonly unknown[]).includes(value);
}

/**
 * A plan id as a customer or an AI assistant reads it. `builder` is the code's
 * name for Pro and never leaves the server: every plan id in an MCP result, a
 * REST response, an email or a link goes through here (`pro`, `business`, ...).
 */
export type PublicPlanId<T extends string> = T extends 'builder' ? 'pro' : T;

export function publicPlanId<T extends string>(plan: T): PublicPlanId<T> {
  return (plan === 'builder' ? 'pro' : plan) as PublicPlanId<T>;
}

/**
 * A paid plan id from a request or a link: the public `pro`, or the internal
 * id (`builder` is still accepted, as links and clients sent it before).
 * `null` for anything else.
 */
export function parsePaidPlan(value: unknown): PaidPlan | null {
  if (value === 'pro') return 'builder';
  return isPaidPlan(value) ? value : null;
}

/**
 * Whether a switch gives anything up: a smaller plan, or yearly to monthly.
 * Those wait for the end of the paid period, with no credit for the rest of
 * it (`changePaidPlan`); everything else is charged the difference that day.
 */
export function isPlanDowngrade(
  from: { plan: PaidPlan; interval: 'month' | 'year' },
  to: { plan: PaidPlan; interval: 'month' | 'year' }
): boolean {
  return (
    PAID_PLANS.indexOf(to.plan) < PAID_PLANS.indexOf(from.plan) ||
    (from.interval === 'year' && to.interval === 'month')
  );
}

/** Each paid plan's name as customers see it, the same in every locale (`builder` is sold as Pro). */
export const PAID_PLAN_NAMES: Record<PaidPlan, string> = {
  builder: 'Pro',
  business: 'Business',
  scale: 'Scale',
  agency: 'Agency',
};

/**
 * The paid plans that bill accounts above their included ones
 * (`extraAccountMonthlyUsd`). Only Agency: Business stopped selling extras on
 * 2026-10-28 (Iker), and Scale never sold them, so above each plan's accounts
 * the next plan up holds more (Pro 5 → Business 10 → Scale 30 → Agency 100).
 */
export type ExtraAccountPlan = 'agency';

/**
 * Whether `plan` bills extra accounts rather than pausing them: any plan
 * with an extra-account price in `plans.json`.
 */
export function billsExtraAccounts(plan: unknown): plan is ExtraAccountPlan {
  return isPaidPlan(plan) && 'extraAccountMonthlyUsd' in PLANS[plan];
}

/**
 * Whether the plan someone is on bills extra accounts rather than stopping at
 * its limit: a paid plan that does, never a lifetime tier named after one
 * (lifetime Agency stops at its 100 accounts). Ask this of entitlements or a
 * plans summary; `billsExtraAccounts` is for a plan id alone.
 */
export function onPlanBillingExtras(plan: { tier: unknown; lifetime?: boolean }): boolean {
  return plan.lifetime !== true && billsExtraAccounts(plan.tier);
}

/**
 * The lifetime plan (#2878): AppSumo codes, one payment each, never billed
 * here. Codes stack on the account that redeems them (`appsumoCodes`, the
 * redeemed codes' ids, written only by `billing/appsumo.ts`): one is Pro, two
 * Business, three Scale, four Agency (`PLANS.lifetime.tiers`). A tier is
 * named after a plan and has that plan's posts, analytics, comments,
 * Autopilot, teammates, workspaces and features (lifetime Agency has the
 * Agency features: client approvals, client links, roles and reports), but
 * its own accounts and storage (10, 25, 50 and 100 of each), and no X posts
 * included (`PLANS.lifetime.x`): X bills Antwork per post, so every X post
 * spends an X credit, sold at cost. No extra accounts: the top tier stops at
 * its limit (`onPlanBillingExtras`).
 */
export type LifetimePlan = PaidPlan;

export interface LifetimeTier {
  plan: LifetimePlan;
  accounts: number;
  mediaStorageGb: number;
}

/** The lifetime tiers, one code each, smallest first. */
export const LIFETIME_TIERS = PLANS.lifetime.tiers as readonly LifetimeTier[];

export const LIFETIME_PLANS: readonly LifetimePlan[] = LIFETIME_TIERS.map((tier) => tier.plan);

/** A lifetime tier by the plan it is named after. */
export function lifetimeTierOf(plan: LifetimePlan): LifetimeTier {
  return LIFETIME_TIERS.find((tier) => tier.plan === plan)!;
}

/** How many codes the account holds now, at most `PLANS.lifetime.maxCodes`. */
export function lifetimeCodesOf(user: Record<string, unknown> | undefined): number {
  const codes = user?.appsumoCodes;
  if (!Array.isArray(codes)) return 0;
  const held = codes.filter((c) => typeof c === 'string' && c !== '').length;
  return Math.min(held, PLANS.lifetime.maxCodes);
}

/** The plan the account's codes give, or null without one. */
export function lifetimePlanOf(user: Record<string, unknown> | undefined): LifetimePlan | null {
  const codes = lifetimeCodesOf(user);
  return codes > 0 ? (LIFETIME_PLANS[codes - 1] ?? null) : null;
}

/** The Agency features, one flag each in every plan's `features` in `plans.json`. */
export type PlanFeature = keyof typeof plans.free.features;

export const PLAN_FEATURES: readonly PlanFeature[] = [
  'approvals',
  'clientLinks',
  'roles',
  'reports',
  'allClients',
];

/**
 * A paid plan is live while the subscription is active, trialing or past due.
 * Past due is Stripe still retrying the card; cutting the plan off on the
 * first failed charge would pause someone's accounts over a card that may
 * succeed tomorrow. The subscription stays live (`hasPaidPro`) until Stripe
 * cancels it, but its limits hold only for the grace (`past-due.ts`):
 * `entitledPaidPlanOf` is what the limits read.
 */
const PRO_STATUSES = new Set(['active', 'trialing', 'past_due']);

export type PlanTier = 'free' | 'trial' | PaidPlan | 'comped';

export interface XLimits {
  fairUsePostsPerMonth: number | null;
  linkPostsPerMonth: number | null;
}

export interface PlanEntitlements {
  /**
   * The plan whose limits apply. A comp at a plan (`compPlan`) reads as that
   * plan, with `comped` set; the unlimited comp (`accountAllowance: null`) is
   * its own tier, `comped`.
   */
  tier: PlanTier;
  /**
   * Given, never billed: the unlimited comp, or a comp at a plan
   * (`compPlan`). No trial, no founding offer, nothing to buy, switch or
   * cancel.
   */
  comped: boolean;
  /**
   * A lifetime plan (AppSumo codes, #2878): `tier` is the plan the tier is
   * named after and `comped` is set, as nothing is billed, but the accounts
   * and storage are the tier's own (`PLANS.lifetime.tiers`), there are no
   * billed extra accounts and X is credits only. Absent on every other plan.
   */
  lifetime?: boolean;
  /** The connected-account limit. `null` = unlimited (a comp). */
  accountLimit: AccountAllowance;
  /** Posts scheduled or published per calendar month. `null` = unlimited. */
  postsPerMonth: number | null;
  /** The analytics page and the MCP analytics tools. */
  analytics: boolean;
  /** Reading and replying to comments on published posts (web, MCP, API). */
  comments: boolean;
  /**
   * Viral-post discovery: other people's public posts by search or creator
   * (MCP `fetch_platform_posts` with `source`, `platform-posts:fetch`). Paid plans only.
   */
  discovery: boolean;
  /** Outbound webhooks (web Developer page and `/v1/webhooks`). Paid plans only. */
  webhooks: boolean;
  /**
   * Recurring posts and the evergreen queue (`src/lib/posts/recurrence/`):
   * setting one up, and the hourly cron making its posts. Paid plans only.
   */
  recurring: boolean;
  /**
   * How many days ahead a post can be scheduled. `null` = any time (every
   * paid plan); Free is 30 (`src/lib/posts/schedule-window.ts`).
   */
  scheduleAheadDays: number | null;
  /**
   * Routines the owner may keep (`src/lib/routines/`): a cadence and a brief
   * the user's own AI follows on a schedule. `null` = unlimited (every paid
   * plan); Free keeps one.
   */
  routines: number | null;
  /** Workspaces the user may own. `null` = unlimited. */
  workspaceLimit: number | null;
  /** Whether the user's workspaces may have teammates (invites). */
  teammates: boolean;
  /**
   * Media library storage, in GB, summed across every workspace the user
   * owns (`src/lib/media/storage-limit.ts`). `null` = no limit (a comp).
   */
  mediaStorageGb: number | null;
  /**
   * X, which bills Antwork per post ($0.015, $0.20 with a link): the most X
   * posts per billing cycle (`null` = no ceiling; Free is bounded by
   * `postsPerMonth` instead), and the link posts included per cycle (0 =
   * links need a paid plan, `x_link_requires_paid`; `null` = unlimited, a
   * comp). Past the included links, a link post spends a link credit
   * (`xLinkCredits` on the user).
   */
  x: XLimits;
  /** The Agency features (approvals, client links, roles, reports, all clients). */
  features: Record<PlanFeature, boolean>;
  /** When the no-card trial ends (ms), or `null` outside it. */
  trialEndsAt: number | null;
  /** The paid plan the trial gives, or `null` outside it. */
  trialPlan: PaidPlan | null;
}

/** A stored date (Firestore Timestamp, Date, ms or ISO string) as ms, or null. */
export function millis(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.getTime();
  if (typeof value === 'object' && value !== null && 'toMillis' in value) {
    const ms = (value as { toMillis: () => number }).toMillis();
    return Number.isFinite(ms) ? ms : null;
  }
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? null : parsed;
  }
  return null;
}

/** A paid subscription (any paid plan) that Stripe still considers live. */
export function hasPaidPro(user: Record<string, unknown> | undefined): boolean {
  if (!user) return false;
  return (
    typeof user.proSubscriptionId === 'string' &&
    user.proSubscriptionId !== '' &&
    typeof user.proStatus === 'string' &&
    PRO_STATUSES.has(user.proStatus)
  );
}

/**
 * When the trial ends: the stored `proTrialEndsAt`, or, before it has been
 * stamped, `PLANS.trialDays` after the document was born. Only a caller that knows the
 * user is on `plans` may pass `createdAtMs`; the fallback would hand a trial to
 * anyone else born in the last fortnight.
 */
export function trialEnd(
  user: Record<string, unknown> | undefined,
  createdAtMs?: number | null
): number | null {
  const stored = millis(user?.proTrialEndsAt);
  if (stored !== null) return stored;
  return typeof createdAtMs === 'number' ? createdAtMs + PLANS.trialDays * 86_400_000 : null;
}

/**
 * The paid plan a trial gives: the stored `trialPlan`, or `PLANS.trialPlan`
 * (Pro) for a trial that never chose one, which is every trial started
 * before plans other than Pro could be tried.
 */
export function trialPlanOf(user: Record<string, unknown> | undefined): PaidPlan {
  return isPaidPlan(user?.trialPlan) ? user.trialPlan : (PLANS.trialPlan as PaidPlan);
}

/**
 * The paid plan a user is given for free (`compPlan`), or null. Set by hand or
 * by the plans migration (`--comp=<uid>:<plan>`): that plan's limits and
 * features, never billed, no trial and no founding offer.
 */
export function compPlanOf(user: Record<string, unknown> | undefined): PaidPlan | null {
  return isPaidPlan(user?.compPlan) ? user.compPlan : null;
}

/**
 * Whether the user is comped: at a plan (`compPlan`), on a lifetime plan
 * (`lifetimePlanOf`), or unlimited (`accountAllowance: null`). Everyone is, while billing is off (`billing-off.ts`).
 */
export function isComped(user: Record<string, unknown> | undefined): boolean {
  if (isBillingOff()) return true;
  if (compPlanOf(user) !== null) return true;
  // A lifetime plan is paid once, on AppSumo: here it is never billed either.
  if (lifetimePlanOf(user) !== null) return true;
  return Boolean(user && 'accountAllowance' in user && normalizeAccountAllowance(user.accountAllowance) === null);
}

/**
 * Where a `plans` user stands with the one trial an account gets:
 *   - `active`: inside it; choosing another plan's trial switches its plan and
 *     keeps its end;
 *   - `available`: never had one (no `proTrialEndsAt`, nothing to derive), so
 *     choosing a plan's trial starts a fresh `PLANS.trialDays`;
 *   - `used`: it has ended, or paying ended it (`proTrialEndsAt` is never
 *     deleted, so it is the record), and a plan is bought at checkout;
 *   - `none`: paying or comped, where a trial means nothing.
 * Pass `createdAtMs` only for a user known to be on `plans`, as for `trialEnd`.
 */
export type TrialStatus = 'active' | 'available' | 'used' | 'none';

export function trialStatus(
  user: Record<string, unknown> | undefined,
  nowMs: number = Date.now(),
  createdAtMs?: number | null
): TrialStatus {
  if (hasPaidPro(user) || isComped(user)) return 'none';
  const end = trialEnd(user, createdAtMs);
  if (end === null) return 'available';
  return end > nowMs ? 'active' : 'used';
}

/**
 * When the founding offer (`foundingOfferEndsAt`) ends, if it has not passed
 * yet. Only users moved by the plans migration (`--founding-offer`) have one.
 */
export function activeFoundingOfferEnd(
  user: Record<string, unknown> | undefined,
  nowMs: number = Date.now()
): number | null {
  const end = millis(user?.foundingOfferEndsAt);
  return end !== null && end > nowMs ? end : null;
}

/**
 * When the Black Friday offer (`PLANS.blackFridayOffer`) ends, while it is
 * open: 50% off the first year of any yearly plan, 2026-11-23 to 2026-11-30
 * (the founding offer's end), for everyone who is not paying. Same Stripe
 * coupon as the founding offer (`founding-50-first-year`, no expiry or
 * redemption limit). `enabled: false` switches it off.
 */
export function activeBlackFridayOfferEnd(nowMs: number = Date.now()): number | null {
  const offer = PLANS.blackFridayOffer;
  if (!offer.enabled) return null;
  const start = Date.parse(offer.startsAt);
  const end = Date.parse(offer.endsAt);
  return nowMs >= start && nowMs < end ? end : null;
}

/**
 * Who can take the Black Friday offer: anyone not paying and not comped
 * (Free, a trial, a visitor). A monthly payer cannot: switching to yearly at
 * half price would cost more than it brings (Iker, 2026-11-19).
 */
export function canTakeBlackFridayOffer(user: Record<string, unknown> | undefined): boolean {
  return paidPlanOf(user) === null && !isComped(user);
}

/**
 * A discount granted to one account by hand (an ops script):
 * `users/<uid>.personalOffer = { couponId, endsAt, interval? }`. A monthly
 * checkout (or the offer's own `interval`) takes the coupon until `endsAt`,
 * with no code, so it cannot be passed on. Server-written only
 * (firestore.rules).
 */
export interface PersonalOffer {
  couponId: string;
  /** Epoch ms. */
  endsAt: number;
  interval: 'month' | 'year';
}

export function activePersonalOffer(
  user: Record<string, unknown> | undefined,
  interval: 'month' | 'year',
  nowMs: number = Date.now()
): PersonalOffer | null {
  const raw = user?.personalOffer as Record<string, unknown> | undefined;
  if (!raw || typeof raw !== 'object') return null;
  const couponId = typeof raw.couponId === 'string' ? raw.couponId : null;
  const endsAt = millis(raw.endsAt);
  const offerInterval = raw.interval === 'year' ? 'year' : 'month';
  if (!couponId || endsAt === null || endsAt <= nowMs || offerInterval !== interval) return null;
  return { couponId, endsAt, interval: offerInterval };
}

/** The yearly offer a checkout takes now, and what the plan pages show. */
export interface YearlyOffer {
  /**
   * `trial_end`: the trial-end first year off (`trial-end-offer.ts`), added by `yearlyOfferNow`, never by `activeYearlyOffer`.
   * `holiday`: the holiday sale (`holiday-offer.ts`).
   */
  kind: 'founding' | 'black_friday' | 'holiday' | 'launch' | 'trial_end';
  couponId: string;
  percentOff: number;
  /** Epoch ms. */
  endsAt: number;
}

/**
 * The offer a yearly checkout takes for this user now: their own founding
 * offer first, else Black Friday (not paying, 2026-11-23 to 11-30), else the
 * holiday sale (not paying, until 31 December, `holiday-offer.ts`), else the
 * launch window.
 */
export function activeYearlyOffer(
  user: Record<string, unknown> | undefined,
  nowMs: number = Date.now()
): YearlyOffer | null {
  const founding = activeFoundingOfferEnd(user, nowMs);
  if (founding !== null) {
    return { kind: 'founding', couponId: PLANS.foundingOffer.couponId, percentOff: PLANS.foundingOffer.percentOff, endsAt: founding };
  }
  const blackFriday = canTakeBlackFridayOffer(user) ? activeBlackFridayOfferEnd(nowMs) : null;
  if (blackFriday !== null) {
    return {
      kind: 'black_friday',
      couponId: PLANS.blackFridayOffer.couponId,
      percentOff: PLANS.blackFridayOffer.percentOff,
      endsAt: blackFriday,
    };
  }
  // Not paying and not comped, as Black Friday: a payer never gets a second discount.
  const holiday = canTakeBlackFridayOffer(user) ? holidayOffer() : null;
  const holidayEnd = activeHolidayOfferEnd(nowMs, holiday);
  if (holiday && holidayEnd !== null) {
    return { kind: 'holiday', couponId: holiday.couponId, percentOff: holiday.percentOff, endsAt: holidayEnd };
  }
  const launch = launchOffer();
  const launchEnd = activeLaunchOfferEnd(nowMs, launch);
  if (launch && launchEnd !== null) {
    return { kind: 'launch', couponId: launch.couponId, percentOff: launch.percentOff, endsAt: launchEnd };
  }
  return null;
}

/**
 * When the migration's grace ends (`freeGraceEndsAt`), if it has not passed
 * yet. Users moved onto the plans from the old model keep what they had (Free's
 * accounts, everything else unlimited) until then, with no trial; only
 * the plans migration sets it.
 */
export function activeGraceEnd(
  user: Record<string, unknown> | undefined,
  nowMs: number = Date.now()
): number | null {
  const end = millis(user?.freeGraceEndsAt);
  return end !== null && end > nowMs ? end : null;
}

/** The trial's end, if it has not passed yet. */
export function activeTrialEnd(
  user: Record<string, unknown> | undefined,
  nowMs: number = Date.now(),
  createdAtMs?: number | null
): number | null {
  const end = trialEnd(user, createdAtMs);
  return end !== null && end > nowMs ? end : null;
}

/**
 * Paid limits right now (the higher daily caps): a paid plan, a comp at a
 * plan, a lifetime plan, or inside the trial. Legacy and usage users never carry these fields, so this is safe to
 * ask about anyone.
 */
export function hasProAccess(
  user: Record<string, unknown> | undefined,
  nowMs: number = Date.now()
): boolean {
  if (isBillingOff()) return true;
  return (
    entitledPaidPlanOf(user, nowMs) !== null ||
    compPlanOf(user) !== null ||
    lifetimePlanOf(user) !== null ||
    activeTrialEnd(user, nowMs) !== null
  );
}

/**
 * Which paid plan a live subscription is on. `proPlan` is written with the
 * subscription by the webhook; a live subscription without it (written before
 * Pro existed) reads as Business, the only paid plan there was, so a payer
 * is never cut to Pro's 5 accounts by a missing field.
 */
export function paidPlanOf(user: Record<string, unknown> | undefined): PaidPlan | null {
  if (!hasPaidPro(user)) return null;
  return isPaidPlan(user?.proPlan) ? user.proPlan : 'business';
}

/**
 * The paid plan whose limits apply right now: `paidPlanOf`, except a past-due
 * subscription past its grace (`PAST_DUE_GRACE_DAYS` from `proPastDueSince`),
 * which is still live in Stripe but gives Free's limits until a payment goes
 * through.
 */
export function entitledPaidPlanOf(
  user: Record<string, unknown> | undefined,
  nowMs: number = Date.now()
): PaidPlan | null {
  const paid = paidPlanOf(user);
  if (paid === null) return null;
  return pastDueGraceLapsed(user?.proStatus, user?.proPastDueSince, nowMs) ? null : paid;
}

function planLimits(plan: 'free' | PaidPlan) {
  const p = PLANS[plan];
  return {
    accountLimit: p.accounts,
    postsPerMonth: p.postsPerMonth,
    analytics: p.analytics,
    comments: p.comments,
    discovery: p.discovery,
    webhooks: p.webhooks,
    recurring: p.recurring,
    scheduleAheadDays: p.scheduleAheadDays,
    routines: p.routines,
    workspaceLimit: p.workspaces,
    teammates: p.teammates,
    mediaStorageGb: p.mediaStorageGb,
    x: { ...p.x },
    features: { ...p.features },
  };
}

const ALL_FEATURES = Object.fromEntries(PLAN_FEATURES.map((f) => [f, true])) as Record<
  PlanFeature,
  boolean
>;

/**
 * The limits for a `plans` user.
 *
 * A comp at a plan (`compPlan`) comes first: that plan's limits and features,
 * `comped: true`, no trial. It wins over a live subscription too, so a comp
 * given to a payer can never also be billed for as another plan.
 *
 * An explicit `accountAllowance: null` is still the comp, exactly as under
 * per-account pricing, so a partner or reviewer account keeps working without
 * a subscription. A numeric allowance is ignored here: under plans the account
 * limit belongs to the tier, and an old per-account override must not cut a
 * paying user below their plan.
 *
 * A lifetime plan (AppSumo codes) comes after a live subscription and before
 * the trial, which it replaces: the plan it mirrors, `comped` and `lifetime`
 * set, X through credits only.
 *
 * While billing is off (`billing-off.ts`) every user is the unlimited comp,
 * whatever their document says.
 */
export function resolvePlanEntitlements(
  user: Record<string, unknown> | undefined,
  nowMs: number = Date.now(),
  createdAtMs?: number | null
): PlanEntitlements {
  const off = isBillingOff();
  const comp = off ? null : compPlanOf(user);
  if (comp) return { tier: comp, comped: true, ...planLimits(comp), trialEndsAt: null, trialPlan: null };
  if (off || (user && 'accountAllowance' in user && normalizeAccountAllowance(user.accountAllowance) === null)) {
    return {
      tier: 'comped',
      comped: true,
      accountLimit: null,
      postsPerMonth: null,
      analytics: true,
      comments: true,
      discovery: true,
      webhooks: true,
      recurring: true,
      scheduleAheadDays: null,
      routines: null,
      workspaceLimit: null,
      teammates: true,
      mediaStorageGb: null,
      x: { fairUsePostsPerMonth: null, linkPostsPerMonth: null },
      features: { ...ALL_FEATURES },
      trialEndsAt: null,
      trialPlan: null,
    };
  }
  const paid = entitledPaidPlanOf(user, nowMs);
  if (paid) return { tier: paid, comped: false, ...planLimits(paid), trialEndsAt: null, trialPlan: null };
  // A live subscription wins over a lifetime plan: it is what the owner pays
  // for, and redeeming refuses one that is not ending (`billing/appsumo.ts`).
  const lifetime = lifetimePlanOf(user);
  if (lifetime) {
    const tier = lifetimeTierOf(lifetime);
    return {
      tier: lifetime,
      comped: true,
      lifetime: true,
      ...planLimits(lifetime),
      accountLimit: tier.accounts,
      mediaStorageGb: tier.mediaStorageGb,
      x: { ...PLANS.lifetime.x },
      trialEndsAt: null,
      trialPlan: null,
    };
  }
  const trialEndsAt = activeTrialEnd(user, nowMs, createdAtMs);
  if (trialEndsAt !== null) {
    // The trial is the trial plan's limits and features (Pro unless another
    // plan was chosen; an Agency trial has the Agency features). It never
    // bills extra accounts, which need a card, so it stops at that plan's
    // account limit.
    const trialPlan = trialPlanOf(user);
    return { tier: 'trial', comped: false, ...planLimits(trialPlan), trialEndsAt, trialPlan };
  }
  if (activeGraceEnd(user, nowMs) !== null) {
    // The old model, kept until the grace ends: Free's accounts, and
    // everything else as before the plans (unlimited posts, analytics...).
    return {
      tier: 'free',
      comped: false,
      ...planLimits('builder'),
      accountLimit: PLANS.free.accounts,
      // X stays on Free's rules through the grace (no links, the free daily
      // cap): X bills every post, and the grace was never a promise about X.
      x: { ...PLANS.free.x },
      trialEndsAt: null,
      trialPlan: null,
    };
  }
  return { tier: 'free', comped: false, ...planLimits('free'), trialEndsAt: null, trialPlan: null };
}

/** Whether these entitlements include an Agency feature. */
export function planHasFeature(entitlements: PlanEntitlements, feature: PlanFeature): boolean {
  return entitlements.features[feature] === true;
}


/**
 * Whether X posts may carry a link at all: Free's links need a paid plan
 * (`x_link_requires_paid`). A plan with no X posts included (a lifetime plan)
 * posts every X post, a link post included, with a credit.
 */
export function xLinksAllowed(x: XLimits): boolean {
  return x.linkPostsPerMonth !== 0 || x.fairUsePostsPerMonth === 0;
}
