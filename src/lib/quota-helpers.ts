/**
 * Quota Helper Functions
 * Centralized functions for checking and enforcing quota limits
 *
 * NOTE: This file uses Firebase Admin SDK and must only be used server-side
 */

import { getAdminDb } from './firebase-admin';
import {
  type PlanType,
  getPlanLimits,
  resolveEntitledPlan,
  SELF_SERVE_ACCOUNT_CEILING,
} from './plan-limits';
import { getBillingModel, isUsageBilled, resolveBillingModel } from './billing/billing-model';
import {
  LIFETIME_PLANS,
  LIFETIME_TIERS,
  PAID_PLAN_NAMES,
  PLANS,
  onPlanBillingExtras,
  parsePaidPlan,
  publicPlanId,
  resolvePlanEntitlements,
  type PaidPlan,
  type PlanEntitlements,
} from './billing/entitlements';
import { stampPlansTrial } from './billing/plans-trial';
import { ownerTeamLimits } from './billing/team-limits';
import { getAccountAllowance } from './billing/account-allowance-server';
import { isBillableAccount } from './socials/account-billing';
import { isPausedAccount } from './socials/billable-account';
import { withoutDeletedWorkspaces } from './socials/deleted-workspace-accounts';
import { resolveBillingCycle, type BillingCycle } from './billing-cycle';
import { captureServer } from './server-analytics';
import { captureAccountPaywallReached } from './billing-analytics';
import { reportServerError } from './server-error-reporting';
import { EVENTS } from './events';
import { emailDates } from './emails/email-dates';

/** Statuses that consume a post slot. Drafts and failures are free. */
export const COMMITTED_STATUSES = ['scheduled', 'published'] as const;

/** Which code path asked. Passed explicitly by callers; never inferred. */
export type QuotaSurface =
  | 'web_create'
  | 'web_update'
  | 'internal_schedule'
  | 'internal_publish'
  | 'internal_retry'
  | 'web_retry'
  // The public API. Its own value rather than reusing `web_create`, because
  // "which surface is burning the quota" stops being answerable the moment two
  // of them share a label.
  | 'api_create'
  // MCP `update_post` scheduling or rescheduling a post (the agent's
  // `update-post` route). `schedule_post` itself still reads `internal_schedule`.
  | 'mcp_update'
  // `PATCH /api/v1/posts/{id}` rescheduling a post.
  | 'api_update'
  // `POST /api/v1/posts/{id}/publish` and `/schedule` (and the campaign
  // twins), and the publish of a failed post, which is its retry.
  | 'api_publish'
  | 'api_schedule'
  | 'api_retry'
  // An approval replaying a held send (`approve-post.ts`): from the app, or
  // from a client link.
  | 'approval_app'
  | 'approval_client_link'
  // A button on one of Antwork's Slack messages (`src/lib/slack/interactions.ts`).
  | 'slack'
  // An upgrade putting back the posts the drop to Free moved to draft
  // (`billing/restore-held-posts.ts`).
  | 'plan_restore'
  // The hourly cron making the next post of a repeat or evergreen queue
  // (`posts/recurrence/run.ts`).
  | 'recurrence';

export interface QuotaSnapshot {
  plan: PlanType;
  used: number;
  /** null = unlimited. */
  limit: number | null;
  remaining: number | null;
  cycle: BillingCycle;
  /**
   * The count could not be taken because its composite index is missing or still
   * building. Usage reads as zero and the caller should let the write through.
   */
  indexUnavailable?: boolean;
  /**
   * When the no-card trial ended, on a capped plan only: the post-limit reply
   * tells someone who just used the trial that this is why they are on Free.
   */
  trialEndedAt?: Date | null;
  /** The plan that trial gave (`trialPlan`, absent = Pro). */
  trialPlan?: PaidPlan | null;
}

/** Firestore reports a missing or still-building composite index as FAILED_PRECONDITION (gRPC 9). */
export function isMissingIndex(error: unknown): boolean {
  const code = (error as { code?: number | string })?.code;
  if (code === 9 || code === 'failed-precondition') return true;
  const message = error instanceof Error ? error.message : '';
  return message.includes('requires an index');
}

function toDate(value: unknown): Date | null {
  if (!value) return null;
  if (value instanceof Date) return value;
  if (typeof value === 'object' && value !== null && 'toDate' in value) {
    const converted = (value as { toDate: () => Date }).toDate();
    return Number.isNaN(converted.getTime()) ? null : converted;
  }
  const parsed = new Date(value as string);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/**
 * Resolve what a user is entitled to, from their own document.
 *
 * Honours `subscriptionStatus` via resolveEntitledPlan rather than reading `plan`
 * alone. The two used to disagree: this file mapped a cancelled `pro` user to pro
 * while SubscriptionService.getEffectivePlan mapped them to free, so entitlement
 * depended on which one you happened to ask.
 */
export async function getEffectivePlan(userId: string): Promise<PlanType> {
  // Per-account pricing is a billing MODEL, not a stored plan, so it is
  // resolved here rather than in `resolveEntitledPlan` — nothing ever writes
  // `usage` into the `plan` field, and `UserSubscription.plan` is the Stripe
  // subscription's plan, which cannot be it.
  //
  // Its limits are all null except `socialAccounts`, which is the free
  // allowance. Crossing that opens a checkout instead of refusing.
  const model = await getBillingModel(userId);
  if (isUsageBilled(model)) {
    return 'usage';
  }
  const { data: user, createdAtMs } = await readUserDoc(userId);
  if (model === 'plans') return planTypeOf(resolvePlanEntitlements(user, Date.now(), createdAtMs));
  return planFromUser(user);
}

/**
 * The plans tier as the `PlanType` analytics and messages already speak.
 * Every paid tier, the trial and the comp read as `pro`: unlimited posts.
 */
function planTypeOf(entitlements: PlanEntitlements): PlanType {
  return entitlements.tier === 'free' ? 'free' : 'pro';
}

async function readUser(
  userId: string,
  readWithin?: FirebaseFirestore.Transaction
): Promise<FirebaseFirestore.DocumentData | undefined> {
  return (await readUserDoc(userId, readWithin)).data;
}

/** The user document and its server-set `createTime`, which the billing model needs. */
async function readUserDoc(
  userId: string,
  readWithin?: FirebaseFirestore.Transaction
): Promise<{ data: FirebaseFirestore.DocumentData | undefined; createdAtMs: number | null }> {
  const ref = getAdminDb().collection('users').doc(userId);
  const doc = readWithin ? await readWithin.get(ref) : await ref.get();
  return {
    data: doc.data(),
    createdAtMs: doc.createTime ? doc.createTime.toMillis() : null,
  };
}

function planFromUser(userData: FirebaseFirestore.DocumentData | undefined): PlanType {
  return resolveEntitledPlan(
    userData?.plan as string | undefined,
    userData?.subscriptionStatus as string | undefined,
    userData?.subscriptionPastDueSince
  );
}

export function cycleFromUser(userData: FirebaseFirestore.DocumentData | undefined, now: Date): BillingCycle {
  return resolveBillingCycle({
    currentPeriodStart: toDate(userData?.currentPeriodStart),
    now,
  });
}

/**
 * Check if user has completed onboarding (has a subscription)
 * Subscription existence is the single source of truth for onboarding completion
 */
async function hasCompletedOnboarding(userId: string): Promise<boolean> {
  const adminDb = getAdminDb();
  const userDoc = await adminDb.collection('users').doc(userId).get();
  const userData = userDoc.data();

  // User has completed onboarding if they have a subscription status (set by Stripe webhook)
  const subscriptionStatus = userData?.subscriptionStatus as string | undefined;
  return subscriptionStatus === 'active' || subscriptionStatus === 'trialing';
}

/** Resolve the cycle a user's usage is measured over. */
export async function resolveUserCycle(userId: string, now = new Date()): Promise<BillingCycle> {
  return cycleFromUser(await readUser(userId), now);
}

/**
 * Count the posts occupying a slot in `cycle`.
 *
 * Bucketed on `scheduledFor`, the post's delivery time, not on when it was
 * committed. That matches how "20 posts / month" reads, and it means scheduling
 * four weeks of content draws from the cycles those posts land in rather than
 * draining today's. Every commit path writes `scheduledFor`, so no fallback
 * field and no backfill are needed.
 *
 * `readWithin` lets the caller run this inside a transaction, which is what makes
 * concurrent batch scheduling safe.
 */
export async function countCommittedPosts(
  userId: string,
  cycle: BillingCycle,
  options: {
    limit?: number | null;
    readWithin?: FirebaseFirestore.Transaction;
  } = {}
): Promise<number> {
  const adminDb = getAdminDb();

  let query = adminDb
    .collection('posts')
    .where('ownerId', '==', userId)
    .where('status', 'in', COMMITTED_STATUSES)
    .where('scheduledFor', '>=', cycle.start)
    .where('scheduledFor', '<', cycle.end);

  // One document past the limit is all the answer needs, and it bounds the read
  // set of the surrounding transaction. Without a limit this is still small: it
  // only ever runs for capped plans.
  if (typeof options.limit === 'number') {
    query = query.limit(options.limit + 1);
  }

  const snapshot = options.readWithin ? await options.readWithin.get(query) : await query.get();

  // Soft deletes are filtered here rather than in the query: only published posts
  // are soft-deleted (delete-post.ts hard-deletes everything else), Firestore has
  // no clean "field is absent or null" predicate, and the result set is bounded.
  return snapshot.docs.filter((doc) => !doc.get('deletedAt')).length;
}

/** A Firestore Timestamp, Date or millis as a Date; anything else is null. */
function toDateOrNull(value: unknown): Date | null {
  if (value instanceof Date) return value;
  if (typeof value === 'number') return new Date(value);
  if (value && typeof (value as { toDate?: unknown }).toDate === 'function') {
    return (value as { toDate: () => Date }).toDate();
  }
  return null;
}

/**
 * Read a user's post-quota position without committing anything.
 *
 * `cycleAt` picks the cycle counted: the one containing that instant, which
 * for a commit is the post's delivery time, so a post dated next month is
 * held to next month's count (#3603). The plan and trial still resolve at
 * `now`, since that is what the user is entitled to today. Without it the
 * cycle is the current one, which is what a "this month" display reads.
 */
export async function getPostQuotaSnapshot(
  userId: string,
  options: { readWithin?: FirebaseFirestore.Transaction; now?: Date; cycleAt?: Date } = {}
): Promise<QuotaSnapshot> {
  // One read of the user document serves both the plan and the cycle. Inside a
  // transaction it also has to be a transaction read, or the count is checked
  // against an entitlement nobody locked.
  const now = options.now ?? new Date();
  const { data: userData, createdAtMs } = await readUserDoc(userId, options.readWithin);
  // Free/Pro plans meter posts per calendar month; every other model keeps the
  // plan table, where posts are uncapped.
  const onPlans = resolveBillingModel(userData?.billingModel, createdAtMs) === 'plans';
  const plansEntitlements = onPlans
    ? resolvePlanEntitlements(userData, now.getTime(), createdAtMs)
    : null;
  // Not inside a transaction: a write there would join the caller's commit.
  if (onPlans && !options.readWithin) {
    await stampPlansTrial(getAdminDb().collection('users').doc(userId), userData, createdAtMs);
  }
  const plan = plansEntitlements ? planTypeOf(plansEntitlements) : planFromUser(userData);
  const limit = plansEntitlements
    ? plansEntitlements.postsPerMonth
    : getPlanLimits(plan).postsPerCycle;
  const cycle = cycleFromUser(userData, options.cycleAt ?? now);

  if (limit === null) {
    return { plan, used: 0, limit: null, remaining: null, cycle };
  }

  const trial = {
    trialEndedAt: toDateOrNull(userData?.proTrialEndedAt),
    trialPlan: parsePaidPlan(userData?.trialPlan ?? null),
  };

  try {
    const used = await countCommittedPosts(userId, cycle, {
      limit,
      readWithin: options.readWithin,
    });

    return { plan, used, limit, remaining: Math.max(0, limit - used), cycle, ...trial };
  } catch (error) {
    if (!isMissingIndex(error)) throw error;

    // The app and the index deploy on independent Cloud Build chains, and a
    // composite index keeps building after the deploy call returns, so there is a
    // window where this query cannot run. Failing closed here would mean nobody on
    // the free plan can post at all; failing open means the cap is briefly
    // unenforced. Reported, not swallowed — an index missing for longer than a
    // deploy is a defect, and this is the only thing that would surface it.
    await reportServerError(error, 'quota.count_index_unavailable', {
      distinctId: userId,
    });

    return { plan, used: 0, limit, remaining: limit, cycle, indexUnavailable: true, ...trial };
  }
}

/**
 * The single emitter for quota outcomes.
 *
 * Fires only when a limit is actually reached, so volume tracks refusals (real or
 * would-be) rather than every successful post.
 */
export async function recordQuotaOutcome(input: {
  userId: string;
  quota: 'posts_per_cycle' | 'social_accounts' | 'workspaces';
  plan: PlanType;
  used: number;
  limit: number;
  surface?: QuotaSurface;
  cycle?: BillingCycle;
  postId?: string;
  /**
   * Accounts this connection would add. A Facebook connect brings every Page
   * picked at once, so `used: 1, limit: 2` is a refusal of two Pages, not a
   * miscount; without this the event reads as a bug.
   */
  requested?: number;
  /** `posts_per_cycle`: the plan the refusal offered (the one they tried, else Pro). */
  upgradePlan?: PaidPlan | null;
  /**
   * `posts_per_cycle`: the full cycle is a later one than today's, the month
   * the refused post is dated in. Waiting does not make room there, so the
   * email gets no reset day.
   */
  laterCycle?: boolean;
}): Promise<void> {
  await captureServer(input.userId, EVENTS.QUOTA_LIMIT_REACHED, {
    quota: input.quota,
    plan: input.plan,
    used: input.used,
    limit: input.limit,
    // `quota_surface`, not `surface`: that one is reserved and server-stamped
    // (`app`), and sending it here silently lost the value for every event
    // this has ever emitted. The breakdown that matters for a quota is which
    // code path hit it, which is a different question from which product
    // surface the person was on.
    quota_surface: input.surface,
    cycle_start: input.cycle?.start.toISOString(),
    cycle_end: input.cycle?.end.toISOString(),
    post_id: input.postId,
    requested: input.requested,
    ...(input.quota === 'posts_per_cycle'
      ? {
          ...(input.laterCycle ? { cycle_is_later: true } : {}),
          ...postLimitEmailProps(input.cycle, input.upgradePlan, input.laterCycle === true),
        }
      : {}),
  });
}

/**
 * What the once-per-cycle "post limit reached" email prints
 * (`emails/lifecycle/post-limit-reached.ts`), which PostHog sends on this
 * event: the day new posts fit again, in both languages, and the plan the
 * refusal offered with its monthly price, the same one `limitReply('posts')`
 * names to the user's AI. A refusal in a later cycle (`laterCycle`) has no
 * reset day to wait for, so the email leaves its "Wait" line out.
 */
export function postLimitEmailProps(
  cycle: BillingCycle | undefined,
  upgradePlan: PaidPlan | null | undefined,
  laterCycle = false
): Record<string, string | number> {
  const plan = upgradePlan ?? 'builder';
  return {
    ...(cycle && !laterCycle ? emailDates('posts_reset_on', cycle.end.getTime()) : {}),
    upgrade_plan_id: publicPlanId(plan),
    upgrade_plan_name: PAID_PLAN_NAMES[plan],
    upgrade_plan_monthly_usd: PLANS[plan].monthlyUsd,
  };
}

/**
 * Active workspaces this user owns, and what their plan allows.
 *
 * The limit is the one `createWorkspaceForUser` enforces: `ownerTeamLimits`,
 * which caps Free under the plans model at one. Reading the legacy
 * `PLAN_LIMITS` instead told MCP `list_workspaces` and `/api/v1/usage` that
 * Free had unlimited workspaces, then the create refused the second one.
 * Every other model and tier is uncapped, so `limit` is null for them and
 * this returns without counting.
 */
export async function getWorkspaceQuota(
  userId: string
): Promise<{ plan: PlanType; used: number; limit: number | null; remaining: number | null }> {
  const adminDb = getAdminDb();
  const [user, team] = await Promise.all([readUser(userId), ownerTeamLimits(userId)]);
  const plan = planFromUser(user);
  const limit = team.workspaceLimit ?? getPlanLimits(plan).workspaces;

  if (limit === null) {
    return { plan, used: 0, limit: null, remaining: null };
  }

  // Ownership, not membership: being invited into someone else's workspace does
  // not spend your own allowance.
  const snapshot = await adminDb
    .collection('workspaces')
    .where('ownerId', '==', userId)
    .where('isActive', '==', true)
    .limit(limit + 1)
    .get();

  const used = snapshot.size;
  return { plan, used, limit, remaining: Math.max(0, limit - used) };
}

/**
 * The workspaces a user owns and the teammates in them, for the usage table
 * on `/billing`. A teammate is anyone other than the owner in a workspace's
 * `members`, counted once across workspaces. One read per owned workspace.
 */
export async function countOwnedTeam(
  userId: string
): Promise<{ workspaces: number; teammates: number; workspaceIds: string[] }> {
  const snapshot = await getAdminDb()
    .collection('workspaces')
    .where('ownerId', '==', userId)
    .where('isActive', '==', true)
    .get();
  const teammates = new Set<string>();
  for (const doc of snapshot.docs) {
    const members = doc.get('members');
    if (!Array.isArray(members)) continue;
    for (const uid of members) if (typeof uid === 'string' && uid !== userId) teammates.add(uid);
  }
  return { workspaces: snapshot.size, teammates: teammates.size, workspaceIds: snapshot.docs.map((doc) => doc.id) };
}

/**
 * Accounts allowed before the user has a subscription.
 *
 * Deliberately looser than any plan's allowance: a user connecting accounts
 * during setup has not chosen a plan yet, and refusing them there is the worst
 * possible moment to do it.
 */
export const ONBOARDING_ACCOUNT_LIMIT = 5;

/**
 * A social-account allowance is spent.
 *
 * Typed, rather than a bare Error, because the OAuth callbacks
 * must tell a plan refusal (a product outcome, redirect with a code) from a real
 * connection failure (an `$exception`). Threads used to let this throw reach its
 * generic handler, which filed an exception for a refusal and degraded the user's
 * message to `connection_failed`.
 *
 * Read the brand, never `instanceof` — see `isSocialAccountLimitReached`.
 */
export class SocialAccountLimitReachedError extends Error {
  /**
   * The brand `isSocialAccountLimitReached` actually tests. See that function:
   * an `instanceof` against this class is not reliable across server chunks.
   */
  readonly isSocialAccountLimitReached = true as const;
  readonly used: number;
  readonly limit: number;
  /** Slots left. Zero when already at the limit; never negative. */
  readonly available: number;
  /**
   * The `?error=` code the OAuth callbacks redirect with, so `socials-tab`
   * can pick the copy. Carried on the error rather than chosen at each of the
   * ten call sites, which is how the two refusals would drift into saying the
   * same thing.
   */
  readonly code: string = 'social_account_limit_reached';

  constructor(used: number, limit: number, message: string) {
    super(message);
    this.name = 'SocialAccountLimitReachedError';
    this.used = used;
    this.limit = limit;
    this.available = Math.max(0, limit - used);
  }
}

/**
 * How many accounts occupy a paid slot.
 *
 * A union of two queries, on purpose, because this has to be right both before
 * and after the `billingState` backfill has run in a given environment:
 *
 *   A. `billingState == 'billable'` — every migrated account, INCLUDING one
 *      whose token has died. That is the fix: `isActive` goes false at ~11
 *      publisher and token modules when a platform stops accepting a token, and
 *      counting on it meant an expired token silently vacated a paid slot.
 *
 *   B. `isActive == true` AND no `billingState` — unmigrated documents only.
 *      Without this leg, deploying ahead of the backfill would exclude every
 *      legacy account, undershoot the count, and fail OPEN: the limit would
 *      hand out accounts it should refuse.
 *
 * Leg B contributes only documents with the field ABSENT. A document explicitly
 * marked `released` must never be resurrected by the `isActive` side — release
 * writes both fields together, so this cannot happen today, but the guard is
 * free and the failure would be silent.
 *
 * Once the backfill has been applied everywhere, leg B is dead weight and
 * should be deleted along with this paragraph.
 */
/** Accounts paused above a Free/Pro plan's limit. */
export async function countPausedAccounts(userId: string): Promise<number> {
  const snapshot = await getAdminDb()
    .collection('social_accounts')
    .where('ownerId', '==', userId)
    .get();
  const paused = snapshot.docs.filter((doc) => isPausedAccount(doc.data()));
  return (await withoutDeletedWorkspaces(userId, paused)).length;
}

export async function countBillableAccounts(userId: string): Promise<number> {
  const adminDb = getAdminDb();

  const [migrated, legacy] = await Promise.all([
    adminDb
      .collection('social_accounts')
      .where('ownerId', '==', userId)
      .where('billingState', '==', 'billable')
      .get(),
    adminDb
      .collection('social_accounts')
      .where('ownerId', '==', userId)
      .where('isActive', '==', true)
      .get(),
  ]);

  // Both snapshots run through `isBillableAccount`, which IS the two legs
  // above. Applying the shared predicate rather than re-deriving it here is
  // what keeps this count and the connect paths from disagreeing about the
  // same document — the disagreement that let a reconnect past the allowance
  // through for free.
  //
  // An account in a deleted workspace holds no slot (#3583).
  const billable = [...migrated.docs, ...legacy.docs].filter((doc) => isBillableAccount(doc.data()));
  const ids = new Set((await withoutDeletedWorkspaces(userId, billable)).map((doc) => doc.id));
  return ids.size;
}

/**
 * The allowance is spent and the user is billed per account, so this is a price
 * to accept rather than a limit to refuse.
 *
 * A SEPARATE type from `SocialAccountLimitReachedError` on purpose. A caller
 * that has not been taught about per-account billing will not catch this, and
 * will therefore fail closed — no account created — rather than treating a
 * payable event as a plain success. Failing closed on an unhandled billing
 * state is the only safe direction.
 */
/**
 * How many accounts this user has parked awaiting payment.
 *
 * The authority on what a checkout should charge for. Counting the ids a caller
 * happens to be holding under-prices the moment a user has abandoned an earlier
 * checkout: they park a 3rd account and leave, park two Facebook pages and
 * leave, park a 6th and leave, then click "4 accounts waiting on payment" — and
 * that button opened a checkout for ONE, because it passed the one id it was
 * clicked on.
 */
export async function countPendingAccounts(userId: string): Promise<number> {
  const adminDb = getAdminDb();
  const snapshot = await adminDb
    .collection('social_accounts')
    .where('ownerId', '==', userId)
    .where('billingState', '==', 'pending_payment')
    .get();
  return snapshot.size;
}

/**
 * Connecting past the included allowance, on usage billing. A purchase.
 *
 * Read the brand, never `instanceof` — see `isAccountPaymentRequired`.
 */
export class AccountPaymentRequiredError extends Error {
  /**
   * The brand `isAccountPaymentRequired` actually tests. See that function: an
   * `instanceof` against this class is not reliable across server chunks.
   */
  readonly isAccountPaymentRequired = true as const;
  readonly used: number;
  readonly allowance: number;
  readonly adding: number;

  constructor(used: number, allowance: number, adding: number) {
    super(
      `Connecting ${adding === 1 ? 'this account' : `these ${adding} accounts`} goes beyond the ${allowance} included, so it needs a payment method.`
    );
    this.name = 'AccountPaymentRequiredError';
    this.used = used;
    this.allowance = allowance;
    this.adding = adding;
  }
}

/**
 * The single account-limit decision. Every connect path must route through here.
 *
 * There used to be three implementations of this rule and two paths with none:
 *
 *  - this function, called by the x / tiktok / pinterest / instagram / threads
 *    callbacks;
 *  - a hand-rolled copy in `facebook/callback`, `facebook/select`,
 *    `linkedin/select` and `youtube/select`, which read `userData?.plan || 'pro'`
 *    and therefore granted UNLIMITED accounts whenever the user doc was missing
 *    or the plan field unset — it failed open, in the direction of giving away
 *    the product;
 *  - an advisory pre-check in all eight `<platform>/connect` routes;
 *  - and nothing at all in `linkedin/callback` / `youtube/callback`, on the
 *    single-account onboarding auto-connect branch.
 *
 * The copies were also the only batch-aware ones, which is why `adding` exists:
 * a select page commits several accounts at once and must be refused as a set,
 * not one at a time.
 *
 * @param adding how many accounts this action would create. Reconnects update an
 *   existing doc and must not call this at all.
 * @throws SocialAccountLimitReachedError when the allowance cannot cover `adding`.
 */
/**
 * The self-serve ceiling is spent.
 *
 * Extends the plan refusal so the ten OAuth callbacks that already catch that
 * type keep working unchanged — an unknown error type there would be reported
 * as a connection failure, which this is not. The distinct `code` is what makes
 * the user's message "talk to us" instead of "upgrade".
 */
/**
 * Over a plan's account limit: Free's 2, or the trial's or Pro's 3. A
 * refusal whose answer is "upgrade", so it gets its own `?error=` code and the
 * connections page opens the upgrade dialog instead of a dead end.
 */
export class PlanAccountLimitError extends SocialAccountLimitReachedError {
  readonly code = 'plan_account_limit';

  constructor(used: number, limit: number, message: string) {
    super(used, limit, message);
    this.name = 'PlanAccountLimitError';
  }
}

export class AccountCeilingReachedError extends SocialAccountLimitReachedError {
  readonly code = 'social_account_ceiling_reached';

  constructor(used: number, ceiling: number) {
    super(
      used,
      ceiling,
      `Connecting this account would take you past ${ceiling} connected accounts. Past that we set you up directly rather than through a checkout.`
    );
    this.name = 'AccountCeilingReachedError';
  }
}

/**
 * A member tried to connect an account past the owner's free allowance.
 *
 * Members are free and the owner pays, so an addition that costs money is the
 * owner's decision: refused with its own code rather than turned into a charge
 * on someone else's card. The owner connects it, or frees a slot.
 */
export class OwnerMustApproveError extends SocialAccountLimitReachedError {
  readonly code = 'owner_must_approve';

  constructor(used: number, limit: number) {
    super(
      used,
      limit,
      'This workspace has used its free accounts. Ask the workspace owner to add this one: it would be billed to them.'
    );
    this.name = 'OwnerMustApproveError';
  }
}

/**
 * Is this the plan refusal?
 *
 * Deliberately NOT `instanceof`. The module that throws and the module that
 * catches land in different server chunks, and each chunk carries its own copy
 * of this one — so the class the thrower constructs is not the class the
 * catcher compares against, and every `instanceof` site returns false in
 * production while the source reads as though it cannot.
 *
 * This is the same defect `isPreflightRejection` was written for on 2026-08-31
 * (`platforms/common/error-parser.ts`), which documents the chunk ids. It was
 * fixed there and left here, with this consequence: a Threads connection that
 * was simply out of free accounts fell past the refusal branch in
 * `socials/threads/callback`, redirected with the generic `connection_failed`
 * instead of the upgrade code, and filed a `socials.callback:threads:callback`
 * exception into the repair loop — for a user who needed a paywall, not a pull
 * request.
 *
 * A brand on the instance survives module duplication because it is read off
 * the object, not off a class identity.
 */
export function isSocialAccountLimitReached(
  error: unknown
): error is SocialAccountLimitReachedError {
  return (
    error instanceof Error &&
    (error as Partial<SocialAccountLimitReachedError>).isSocialAccountLimitReached === true
  );
}

/**
 * Is this the purchase?
 *
 * Same reasoning as `isSocialAccountLimitReached` above, and the more expensive
 * of the two to get wrong: a missed refusal shows the wrong message, a missed
 * purchase drops the user out of a checkout they were willing to start.
 */
export function isAccountPaymentRequired(
  error: unknown
): error is AccountPaymentRequiredError {
  return (
    error instanceof Error &&
    (error as Partial<AccountPaymentRequiredError>).isAccountPaymentRequired === true
  );
}

/**
 * The `?error=` code for a caught connection refusal.
 *
 * The four callbacks that catch this branch generically bind an `unknown`, so
 * they cannot read `.code` directly. Falling back to the plan-refusal code
 * preserves what those catches did before there were two kinds of refusal.
 */
export function accountLimitErrorCode(error: unknown): string {
  return isSocialAccountLimitReached(error)
    ? error.code
    : 'social_account_limit_reached';
}

/**
 * A lifetime plan (AppSumo codes, #2878) at its account limit: the next tier
 * is one more code, not a subscription. Agency is the top; no extra accounts.
 */
function lifetimeAccountLimitMessage(tier: PlanEntitlements['tier'], limit: number): string {
  const at = LIFETIME_PLANS.indexOf(tier as PaidPlan);
  const name = at >= 0 ? PAID_PLAN_NAMES[LIFETIME_PLANS[at]] : 'lifetime';
  const next = at >= 0 ? LIFETIME_TIERS[at + 1] : undefined;
  return next
    ? `Your ${name} lifetime plan includes ${limit} social accounts. Redeem another AppSumo code at /appsumo to move up to ${PAID_PLAN_NAMES[next.plan]} (${next.accounts} accounts).`
    : `Your ${name} lifetime plan includes ${limit} social accounts, the most a lifetime plan holds. Disconnect an account to connect another.`;
}

export async function checkSocialAccountLimit(
  userId: string,
  adding = 1,
  /**
   * Which platform the user was connecting. Optional so a caller that has not
   * been taught about it still compiles, but every caller passes it — the
   * routes are all platform-specific and it is the breakdown that says which
   * connection walked someone into the price.
   */
  platform?: string,
  /**
   * Who is connecting, when it is not `userId`: a member of a workspace
   * `userId` owns and pays for. A member is never sold an account; past the
   * allowance they get `OwnerMustApproveError` instead of a purchase.
   */
  actorId?: string,
  /**
   * `preflight`: the connect route asking before it sends the user to the
   * provider (`connect-limit-precheck.ts`). Same decision, but a purchase is
   * not recorded here: the callback reaches this again with the account in
   * hand and records it then, so recording it twice would double the paywall
   * count. A refusal is still recorded, because the callback never runs.
   */
  options: { preflight?: boolean } = {}
): Promise<void> {
  const adminDb = getAdminDb();

  // Subscription presence is what "finished onboarding" means here; see
  // `hasCompletedOnboarding`.
  const subscribed = await hasCompletedOnboarding(userId);

  const currentCount = await countBillableAccounts(userId);

  // Checked before the payment branch on purpose: past the ceiling the answer
  // is not "pay for it", it is "talk to us", and reaching a checkout first
  // would sell something we then refuse to connect.
  if (currentCount + adding > SELF_SERVE_ACCOUNT_CEILING) {
    await recordQuotaOutcome({
      userId,
      quota: 'social_accounts',
      plan: await getEffectivePlan(userId),
      used: currentCount,
      limit: SELF_SERVE_ACCOUNT_CEILING,
      requested: adding,
    });
    throw new AccountCeilingReachedError(currentCount, SELF_SERVE_ACCOUNT_CEILING);
  }

  // Plans: Free, the trial, Pro, Business and Scale stop at their limit, with an
  // upgrade refusal; Agency has no wall.
  if ((await getBillingModel(userId)) === 'plans') {
    const { data: planUser, createdAtMs } = await readUserDoc(userId);
    const entitlements = resolvePlanEntitlements(planUser, Date.now(), createdAtMs);
    await stampPlansTrial(getAdminDb().collection('users').doc(userId), planUser, createdAtMs);
    const planLimit = entitlements.accountLimit;
    // Agency has no wall: accounts above its included ones are billed as
    // extras (`syncExtraAccounts`, on disconnect and in the
    // nightly reconcile).
    if (onPlanBillingExtras(entitlements)) return;
    if (planLimit === null || currentCount + adding <= planLimit) return;
    const tierPlan = planTypeOf(entitlements);
    await recordQuotaOutcome({
      userId,
      quota: 'social_accounts',
      plan: tierPlan,
      used: currentCount,
      limit: planLimit,
      requested: adding,
    });
    // A trial reads as the plan it gives ("Your Business trial includes 10").
    const limitedPlan = entitlements.tier === 'trial' ? entitlements.trialPlan : entitlements.tier;
    const what = entitlements.tier === 'trial' ? 'trial' : 'plan';
    const message = entitlements.lifetime
      ? lifetimeAccountLimitMessage(entitlements.tier, planLimit)
      : limitedPlan === 'free'
        ? `Your Free plan includes ${planLimit} social accounts. Upgrade to Pro for ${PLANS.builder.accounts}, or Business for ${PLANS.business.accounts}.`
        : limitedPlan === 'business'
          ? `Your Business ${what} includes ${planLimit} social accounts. Upgrade to Scale to connect up to ${PLANS.scale.accounts}.`
          : limitedPlan === 'scale'
            ? `Your Scale ${what} includes ${planLimit} social accounts. Upgrade to Agency to connect up to ${PLANS.agency.accounts}.`
            : limitedPlan === 'agency'
              ? `Your Agency ${what} includes ${planLimit} social accounts. Adding more needs a paid Agency plan, which bills each extra account.`
              : `Your Pro ${what} includes ${planLimit} social accounts. Upgrade to Business to connect up to ${PLANS.business.accounts}.`;
    throw new PlanAccountLimitError(currentCount, planLimit, message);
  }

  // `getEffectivePlan` routes through `resolveEntitledPlan`, which fails CLOSED
  // to `free` on an unknown plan or a lapsed status — the opposite of the
  // `|| 'pro'` default in the copies this replaces.
  const plan = await getEffectivePlan(userId);
  const usageBilled = await isUsageBilledUser(userId);

  // A usage-billed user's allowance is the free allowance, WHATEVER their plan
  // field says.
  //
  // This is not hypothetical tidiness. `getPlanLimits('pro').socialAccounts` is
  // null, and a user migrated onto per-account pricing can still carry a plan
  // string from an earlier tier — `solo`, `starter`, `growth`, all of which
  // `normalizePlan` maps to `pro`. Reading the plan limit first would hand that
  // user unlimited FREE accounts: the null short-circuits below, before the
  // payment branch that is the whole point of the usage model. The bug is
  // invisible until it has been giving product away for a month.
  const planLimit = subscribed ? getPlanLimits(plan).socialAccounts : ONBOARDING_ACCOUNT_LIMIT;
  // Per user, not the module constant: a comped or partner account carries its
  // own allowance, and `null` there is unlimited — the same "no limit" the
  // early return below already understands.
  const limit = usageBilled && subscribed ? await getAccountAllowance(userId) : planLimit;

  // null = unlimited: a legacy `pro` plan, or a comped allowance.
  if (limit === null) return;
  if (currentCount + adding <= limit) return;

  // Under per-account pricing the allowance is a price boundary, not a wall.
  // Crossing it is not a refusal — it is a purchase, and the caller is expected
  // to open a checkout rather than show an error. Signalled with a distinct
  // error type so a caller that has NOT been taught about billing keeps failing
  // closed instead of silently letting the account through.
  if (usageBilled && actorId && actorId !== userId) {
    throw new OwnerMustApproveError(currentCount, limit);
  }
  if (usageBilled) {
    // Recorded BEFORE the throw, and not via `recordQuotaOutcome`.
    //
    // `quota_limit_reached` means refused — its comment says volume tracks
    // refusals, and its other two call sites both throw a hard error the user
    // cannot pay their way past. This branch is the opposite, as the comment
    // above says: a price boundary, not a wall. Folding the two would fill the
    // refusal metric with purchase intent, and no schema change would show it.
    //
    // The ceiling branch above keeps `quota_limit_reached`. That one really is
    // a refusal — past it the answer is "talk to us", not "pay".
    if (!options.preflight) {
      await captureAccountPaywallReached({
        userId,
        platform,
        adding,
        billableAccounts: currentCount,
        allowance: limit,
      });
    }
    throw new AccountPaymentRequiredError(currentCount, limit, adding);
  }

  // Recorded on BOTH branches now. The onboarding refusal used to emit nothing,
  // so pre-subscription rejections were invisible in PostHog.
  await recordQuotaOutcome({
    userId,
    quota: 'social_accounts',
    plan,
    used: currentCount,
    limit,
    requested: adding,
  });

  const available = Math.max(0, limit - currentCount);
  const message = subscribed
    ? `Social account limit reached. Your ${plan} plan allows ${limit} social account${limit === 1 ? '' : 's'}. Please upgrade to connect more accounts.`
    : `You can connect up to ${limit} accounts during setup. Complete onboarding to connect more.`;
  const withSlots =
    adding > 1
      ? `${message} You can add ${available} more right now.`
      : message;

  throw new SocialAccountLimitReachedError(currentCount, limit, withSlots);
}

/**
 * How many more accounts `checkSocialAccountLimit` takes before it REFUSES, or
 * null when it has no wall to refuse at.
 *
 * The account pickers ask this so they tick only what fits and say how much
 * room is left before "Connect selected", rather than learning it from a 403
 * (#3452: a LinkedIn picker opened with more rows ticked than the plan had
 * room for, and the user was refused twice before unticking enough).
 *
 * The same decision as `checkSocialAccountLimit`, read only: nothing recorded,
 * no trial stamped. Null where crossing the line is not a refusal: per-account
 * billing (a purchase, priced by the picker itself), Agency's billed extras, an
 * unlimited plan. `social-account-limit.test.ts` holds the two to the same
 * answer.
 */
export async function accountRoomBeforeRefusal(userId: string): Promise<number | null> {
  const currentCount = await countBillableAccounts(userId);
  const withinCeiling = (limit: number) =>
    Math.max(0, Math.min(limit, SELF_SERVE_ACCOUNT_CEILING) - currentCount);

  if ((await getBillingModel(userId)) === 'plans') {
    const { data, createdAtMs } = await readUserDoc(userId);
    const entitlements = resolvePlanEntitlements(data, Date.now(), createdAtMs);
    if (onPlanBillingExtras(entitlements)) return null;
    return entitlements.accountLimit === null ? null : withinCeiling(entitlements.accountLimit);
  }

  if (await isUsageBilledUser(userId)) return null;
  const subscribed = await hasCompletedOnboarding(userId);
  const limit = subscribed
    ? getPlanLimits(await getEffectivePlan(userId)).socialAccounts
    : ONBOARDING_ACCOUNT_LIMIT;
  return limit === null ? null : withinCeiling(limit);
}

/** Whether this user is billed per connected account. */
async function isUsageBilledUser(userId: string): Promise<boolean> {
  return isUsageBilled(await getBillingModel(userId));
}
