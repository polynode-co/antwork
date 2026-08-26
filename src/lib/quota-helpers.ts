/**
 * Quota Helper Functions
 * Centralized functions for checking and enforcing quota limits
 *
 * NOTE: This file uses Firebase Admin SDK and must only be used server-side
 */

import { getAdminDb } from './firebase-admin';
import { type PlanType, getPlanLimits, resolveEntitledPlan } from './plan-limits';
import { resolveBillingCycle, type BillingCycle } from './billing-cycle';
import { captureServer } from './server-analytics';
import { reportServerError } from './server-error-reporting';
import { EVENTS } from './events';

/** Statuses that consume a post slot. Drafts and failures are free. */
export const COMMITTED_STATUSES = ['scheduled', 'published'] as const;

/** Which code path asked. Passed explicitly by callers; never inferred. */
export type QuotaSurface =
  | 'web_create'
  | 'web_update'
  | 'internal_schedule'
  | 'internal_publish'
  | 'internal_retry';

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
}

/** Firestore reports a missing or still-building composite index as FAILED_PRECONDITION (gRPC 9). */
function isMissingIndex(error: unknown): boolean {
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
  return planFromUser(await readUser(userId));
}

async function readUser(
  userId: string,
  readWithin?: FirebaseFirestore.Transaction
): Promise<FirebaseFirestore.DocumentData | undefined> {
  const ref = getAdminDb().collection('users').doc(userId);
  const doc = readWithin ? await readWithin.get(ref) : await ref.get();
  return doc.data();
}

function planFromUser(userData: FirebaseFirestore.DocumentData | undefined): PlanType {
  return resolveEntitledPlan(
    userData?.plan as string | undefined,
    userData?.subscriptionStatus as string | undefined
  );
}

function cycleFromUser(userData: FirebaseFirestore.DocumentData | undefined, now: Date): BillingCycle {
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

/** Read a user's post-quota position without committing anything. */
export async function getPostQuotaSnapshot(
  userId: string,
  options: { readWithin?: FirebaseFirestore.Transaction; now?: Date } = {}
): Promise<QuotaSnapshot> {
  // One read of the user document serves both the plan and the cycle. Inside a
  // transaction it also has to be a transaction read, or the count is checked
  // against an entitlement nobody locked.
  const userData = await readUser(userId, options.readWithin);
  const plan = planFromUser(userData);
  const limit = getPlanLimits(plan).postsPerCycle;
  const cycle = cycleFromUser(userData, options.now ?? new Date());

  if (limit === null) {
    return { plan, used: 0, limit: null, remaining: null, cycle };
  }

  try {
    const used = await countCommittedPosts(userId, cycle, {
      limit,
      readWithin: options.readWithin,
    });

    return { plan, used, limit, remaining: Math.max(0, limit - used), cycle };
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

    return { plan, used: 0, limit, remaining: limit, cycle, indexUnavailable: true };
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
}): Promise<void> {
  await captureServer(input.userId, EVENTS.QUOTA_LIMIT_REACHED, {
    quota: input.quota,
    plan: input.plan,
    used: input.used,
    limit: input.limit,
    surface: input.surface,
    cycle_start: input.cycle?.start.toISOString(),
    cycle_end: input.cycle?.end.toISOString(),
    post_id: input.postId,
  });
}

/** Active workspaces this user owns, and what their plan allows. */
export async function getWorkspaceQuota(
  userId: string
): Promise<{ plan: PlanType; used: number; limit: number | null; remaining: number | null }> {
  const adminDb = getAdminDb();
  const plan = planFromUser(await readUser(userId));
  const limit = getPlanLimits(plan).workspaces;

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

export class WorkspaceLimitReachedError extends Error {
  readonly plan: PlanType;
  readonly used: number;
  readonly limit: number;

  constructor(plan: PlanType, used: number, limit: number) {
    super(
      `Workspace limit reached (${used}/${limit}). The ${plan} plan allows ${limit} workspace${limit === 1 ? '' : 's'}.`
    );
    this.name = 'WorkspaceLimitReachedError';
    this.plan = plan;
    this.used = used;
    this.limit = limit;
  }
}

/**
 * Check whether the user may own another workspace.
 *
 * @throws WorkspaceLimitReachedError when the allowance is spent.
 */
export async function checkWorkspaceLimit(userId: string): Promise<void> {
  const { plan, used, limit } = await getWorkspaceQuota(userId);
  if (limit === null || used < limit) return;

  await recordQuotaOutcome({
    userId,
    quota: 'workspaces',
    plan,
    used,
    limit,
  });

  throw new WorkspaceLimitReachedError(plan, used, limit);
}

/**
 * A social-account allowance is spent.
 *
 * Typed for the same reason as `WorkspaceLimitReachedError`: the OAuth callbacks
 * must tell a plan refusal (a product outcome, redirect with a code) from a real
 * connection failure (an `$exception`). Threads used to let this throw reach its
 * generic handler, which filed an exception for a refusal and degraded the user's
 * message to `connection_failed`.
 */
export class SocialAccountLimitReachedError extends Error {
  readonly used: number;
  readonly limit: number;

  constructor(used: number, limit: number, message: string) {
    super(message);
    this.name = 'SocialAccountLimitReachedError';
    this.used = used;
    this.limit = limit;
  }
}

/**
 * Check if user can create a new social account
 * @throws SocialAccountLimitReachedError if limit is reached
 */
export async function checkSocialAccountLimit(userId: string): Promise<void> {
  const adminDb = getAdminDb();

  // Check if user has a subscription (single source of truth for onboarding completion)
  const hasSubscription = await hasCompletedOnboarding(userId);

  // During onboarding (before plan selection), allow up to 5 social accounts
  // This matches the "starter" plan limit and allows users to connect accounts before choosing a plan
  if (!hasSubscription) {
    const accountsSnapshot = await adminDb
      .collection('social_accounts')
      .where('ownerId', '==', userId)
      .where('isActive', '==', true)
      .get();

    const currentCount = accountsSnapshot.size;
    const onboardingLimit = 5; // Starter plan limit

    if (currentCount >= onboardingLimit) {
      throw new SocialAccountLimitReachedError(
        currentCount,
        onboardingLimit,
        `Please complete onboarding to connect more accounts. You can connect up to ${onboardingLimit} accounts during setup.`
      );
    }
    return;
  }

  // Get effective plan (starter for trial users, actual plan otherwise)
  const plan = await getEffectivePlan(userId);

  // After onboarding, enforce plan limits based on the user's effective plan
  const accountsSnapshot = await adminDb
    .collection('social_accounts')
    .where('ownerId', '==', userId)
    .where('isActive', '==', true)
    .get();

  const currentCount = accountsSnapshot.size;
  const limit = getPlanLimits(plan).socialAccounts;

  // null = unlimited
  if (limit === null) return;

  if (currentCount >= limit) {
    // Reported so both quotas show up in the same insight.
    await recordQuotaOutcome({
      userId,
      quota: 'social_accounts',
      plan,
      used: currentCount,
      limit,
    });

    throw new SocialAccountLimitReachedError(
      currentCount,
      limit,
      `Social account limit reached. Your ${plan} plan allows ${limit} social account${limit === 1 ? '' : 's'}. Please upgrade to connect more accounts.`
    );
  }
}
