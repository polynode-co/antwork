import { AggregateField } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';
import { resolveBillingModel } from '@/lib/billing/billing-model';
import { resolvePlanEntitlements, type XLimits } from '@/lib/billing/entitlements';
import { getXLinkCreditsPriceId } from '@/lib/billing/plans-price-ids';
import { COMMITTED_STATUSES, cycleFromUser, isMissingIndex } from '@/lib/quota-helpers';
import type { BillingCycle } from '@/lib/billing-cycle';
import { reportServerError } from '@/lib/server-error-reporting';

/**
 * X posts a plan includes per billing cycle.
 *
 * X bills Antwork per post: $0.015, and $0.20 when the post carries a link
 * (docs.x.com pricing, 2026-11-05). Paid plans post plain X posts without a
 * visible limit, up to a fair-use ceiling per owner that keeps one account
 * from costing more than its plan (`x.fairUsePostsPerMonth` in plans.json).
 * Link posts are a small monthly allowance, then a prepaid credit each
 * (`xLinkCredits` on the user, bought from /billing).
 *
 * Counted per billing owner across workspaces, on the cycle the post goes out
 * in (`scheduledFor`), like the Free plan's post quota. Two aggregate reads:
 * X posts committed in the cycle, and those stamped `xLink` when committed
 * (`commitPost` writes it, so links never need re-reading).
 *
 * A thread chain is that many X posts (#2722): `commitPost` stamps
 * `xThreadReplies` (its replies after the first post), and the posts count is
 * `count() + sum(xThreadReplies)`. A chain carries a link in at most one post
 * (`thread-chain.ts`), so it is at most one link post.
 */

export interface XAllowanceCheck {
  limits: XLimits;
  cycle: BillingCycle;
  /** X posts already committed in the cycle, this one excluded. */
  posts: number;
  /** Link posts already committed in the cycle, this one excluded (only counted for a link post). */
  linkPosts: number | null;
  /** Prepaid link credits on the owner. */
  linkCredits: number;
  /** This link post is past the included links and must spend a credit when committed. */
  needsLinkCredit: boolean;
  refusal: 'x_fair_use_reached' | 'x_link_credits_needed' | null;
}

/** The stored post, if it already holds an X slot in `cycle` (a reschedule must not count twice). */
function heldSlot(stored: FirebaseFirestore.DocumentData | undefined, cycle: BillingCycle) {
  if (!stored || stored.platform !== 'x') return { post: false, units: 0, link: false, creditPaid: false };
  const at: unknown = stored.scheduledFor?.toDate?.() ?? stored.scheduledFor;
  const inCycle =
    (COMMITTED_STATUSES as readonly string[]).includes(stored.status) &&
    at instanceof Date &&
    at >= cycle.start &&
    at < cycle.end &&
    !stored.deletedAt;
  return {
    post: inCycle,
    /** X posts the stored post holds: 1, plus a chain's replies. */
    units: inCycle ? 1 + Math.max(0, Number(stored.xThreadReplies) || 0) : 0,
    link: inCycle && stored.xLink === true,
    creditPaid: stored.xLinkCredit === true,
  };
}

async function countX(ownerId: string, cycle: BillingCycle, linksOnly: boolean): Promise<number> {
  let query = getAdminDb()
    .collection('posts')
    .where('ownerId', '==', ownerId)
    .where('platform', '==', 'x')
    .where('status', 'in', COMMITTED_STATUSES as unknown as string[]);
  if (linksOnly) query = query.where('xLink', '==', true);
  const inCycle = query.where('scheduledFor', '>=', cycle.start).where('scheduledFor', '<', cycle.end);
  const posts = (await inCycle.count().get()).data().count;
  // A link post is one link post however long its chain (one link per thread).
  if (linksOnly) return posts;
  return posts + (await sumThreadReplies(inCycle));
}

/**
 * The cycle's thread replies, read apart from the count: a sum needs an index
 * holding `xThreadReplies`, and an index leaves out every post without the
 * field (all X posts committed before #2722), so a count on that index would
 * miss them. Missing that index costs only the replies, never the ceiling.
 */
async function sumThreadReplies(inCycle: FirebaseFirestore.Query): Promise<number> {
  try {
    const snap = await inCycle.aggregate({ replies: AggregateField.sum('xThreadReplies') }).get();
    return Number(snap.data().replies) || 0;
  } catch (error) {
    if (!isMissingIndex(error)) throw error;
    await reportServerError(error, 'x_allowance.thread_sum_index_unavailable');
    return 0;
  }
}

/**
 * Whether this X post fits the owner's plan. Null for anyone the X allowance
 * does not apply to: not on the plans billing model, or a plan with neither
 * limit (a comp). Free's link rule stays `x_link_requires_paid`, checked by
 * the caller.
 */
export async function checkXAllowance(input: {
  owner: Record<string, unknown> | undefined;
  ownerCreatedAtMs: number | null;
  ownerId: string;
  postId?: string;
  link: boolean;
  /** X posts this post is: 1, or a thread chain's length. Default 1. */
  units?: number;
  deliverAt: Date;
  now?: Date;
}): Promise<XAllowanceCheck | null> {
  const { owner, ownerId, postId, link, deliverAt } = input;
  const now = input.now ?? new Date();
  if (resolveBillingModel(owner?.billingModel, input.ownerCreatedAtMs) !== 'plans') return null;
  const limits = resolvePlanEntitlements(owner, now.getTime(), input.ownerCreatedAtMs).x;
  const checksLinks = link && limits.linkPostsPerMonth !== null && limits.linkPostsPerMonth > 0;
  if (limits.fairUsePostsPerMonth === null && !checksLinks) return null;

  const cycle = cycleFromUser(owner, deliverAt);
  const stored = postId ? (await getAdminDb().collection('posts').doc(postId).get()).data() : undefined;
  const held = heldSlot(stored, cycle);
  const linkCredits = Math.max(0, Number(owner?.xLinkCredits) || 0);

  let posts = 0;
  let linkPosts: number | null = null;
  try {
    [posts, linkPosts] = await Promise.all([
      limits.fairUsePostsPerMonth === null ? Promise.resolve(0) : countX(ownerId, cycle, false),
      checksLinks ? countX(ownerId, cycle, true) : Promise.resolve(null),
    ]);
  } catch (error) {
    if (!isMissingIndex(error)) throw error;
    // Same stance as the post quota: an index still building after a deploy
    // must not stop every X post, so the allowance is briefly unenforced, and
    // reported so a missing index never lasts longer than a deploy.
    await reportServerError(error, 'x_allowance.count_index_unavailable', { distinctId: ownerId });
    return null;
  }
  if (held.post) posts -= held.units;
  const units = Math.max(1, input.units ?? 1);
  if (linkPosts !== null && held.link) linkPosts -= 1;

  const result: XAllowanceCheck = { limits, cycle, posts, linkPosts, linkCredits, needsLinkCredit: false, refusal: null };
  if (limits.fairUsePostsPerMonth !== null && posts + units > limits.fairUsePostsPerMonth) {
    // Past the ceiling, the link credits path (#2725, Iker 2026-11-11): each X
    // post spends one credit, a link included. A post that already paid one
    // (a reschedule) is not charged again. No credit, the ceiling refuses.
    // A thread chain (#2722) would need a credit per post, and a commit
    // spends one: past the ceiling only a single post takes the credit path.
    if (creditsPassCeiling() && units === 1) {
      if (held.creditPaid) return result;
      if (linkCredits >= 1) return { ...result, needsLinkCredit: true };
    }
    return { ...result, refusal: 'x_fair_use_reached' };
  }
  if (checksLinks && linkPosts !== null && linkPosts + 1 > (limits.linkPostsPerMonth as number) && !held.creditPaid) {
    if (linkCredits < 1) {
      // Until the credits price exists in this environment (a Terraform apply),
      // there is nothing to buy, so a link past the allowance posts as it did
      // before the allowance: refusing it would leave the user no way forward.
      return getXLinkCreditsPriceId() === null ? result : { ...result, refusal: 'x_link_credits_needed' };
    }
    return { ...result, needsLinkCredit: true };
  }
  return result;
}

/** Where an owner stands on X this billing cycle, for `get_post_context` and the billing page. */
export interface XUsage {
  /** X posts committed this cycle. */
  posts: number;
  /** The fair-use ceiling; null = none (Free, bounded by its post quota, or a comp). */
  fairUseCeiling: number | null;
  /** Whether links in X posts are allowed at all on this plan. */
  linksAllowed: boolean;
  /** Link posts included per cycle; null = unlimited (a comp). */
  linkPostsIncluded: number | null;
  linkPosts: number;
  linkCredits: number;
  cycleEnd: string;
  /** From 80% of the fair-use ceiling (#2725): where the owner stands and what comes next. */
  warning?: XUsageWarning;
}

/**
 * Whether an X post past the fair-use ceiling may spend a link credit instead
 * of being refused (#2725). OFF until Iker confirms it: it charges a credit
 * for a post with no link, which credits never paid for before. While off,
 * the ceiling refuses as it always did, and no message offers credits as the
 * way past it. Turning it on is this one line.
 */
export const X_CREDITS_PAST_CEILING = false;

/** Credits are the way past the ceiling: the flag is on and the credits price exists here. */
export function creditsPassCeiling(): boolean {
  return X_CREDITS_PAST_CEILING && getXLinkCreditsPriceId() !== null;
}

/** The share of the ceiling at which paid users are warned (#2725, Iker 2026-11-11). */
export const X_CEILING_WARN_AT = 0.8;

export interface XUsageWarning {
  /** `near`: 80% or more used; `reached`: at the ceiling, each further X post spends a link credit. */
  level: 'near' | 'reached';
  used: number;
  ceiling: number;
  /** Link credits are on sale here (the price exists): the way past the ceiling. */
  creditsOnSale: boolean;
  linkCredits: number;
  resetsAt: string;
  message: string;
}

/** The warning for these figures, or undefined below 80% of the ceiling or without one. */
export function xCeilingWarning(input: {
  posts: number;
  ceiling: number | null;
  linkCredits: number;
  resetsAt: Date;
  creditsOnSale: boolean;
}): XUsageWarning | undefined {
  const { posts, ceiling, linkCredits, resetsAt, creditsOnSale } = input;
  if (ceiling === null || ceiling <= 0 || posts < Math.ceil(ceiling * X_CEILING_WARN_AT)) return undefined;
  const level = posts >= ceiling ? 'reached' : 'near';
  const day = resetsAt.toISOString().slice(0, 10);
  const head =
    level === 'near'
      ? `${posts} of the ${ceiling} X posts in this plan's fair-use ceiling are used this billing cycle (it resets on ${day}).`
      : `The ${ceiling} X posts in this plan's fair-use ceiling are used this billing cycle (it resets on ${day}).`;
  const then = !creditsOnSale
    ? ' Past it, X posts wait for the reset or a larger plan; other networks are not affected.'
    : linkCredits > 0
      ? ` Past it, each X post uses one X link credit (${linkCredits} left), then X posts wait for the reset, more credits or a larger plan.`
      : ' Past it, each X post uses one X link credit (bought on the plan page, X link credits), or waits for the reset or a larger plan.';
  return { level, used: posts, ceiling, creditsOnSale, linkCredits, resetsAt: resetsAt.toISOString(), message: head + then };
}

/** Null when the owner is not on the plans, or the count cannot be read (an index still building). */
export async function xUsageForOwner(ownerId: string, now: Date = new Date()): Promise<XUsage | null> {
  const ownerDoc = await getAdminDb().collection('users').doc(ownerId).get();
  const owner = ownerDoc.data();
  const createdAtMs = ownerDoc.createTime ? ownerDoc.createTime.toMillis() : null;
  if (resolveBillingModel(owner?.billingModel, createdAtMs) !== 'plans') return null;
  const limits = resolvePlanEntitlements(owner, now.getTime(), createdAtMs).x;
  const cycle = cycleFromUser(owner, now);
  try {
    const [posts, linkPosts] = await Promise.all([countX(ownerId, cycle, false), countX(ownerId, cycle, true)]);
    const usage: XUsage = {
      posts,
      fairUseCeiling: limits.fairUsePostsPerMonth,
      linksAllowed: limits.linkPostsPerMonth !== 0,
      linkPostsIncluded: limits.linkPostsPerMonth,
      linkPosts,
      linkCredits: Math.max(0, Number(owner?.xLinkCredits) || 0),
      cycleEnd: cycle.end.toISOString(),
    };
    const warning = xCeilingWarning({
      posts,
      ceiling: usage.fairUseCeiling,
      linkCredits: usage.linkCredits,
      resetsAt: cycle.end,
      creditsOnSale: creditsPassCeiling(),
    });
    return warning ? { ...usage, warning } : usage;
  } catch (error) {
    // error-reporting: log-only — rethrown unless it is an index still
    // building after a deploy, which the commit's own check reports.
    if (!isMissingIndex(error)) throw error;
    return null;
  }
}

/**
 * For a send's answer (`schedule_post`, `publish_post` on X): `{ xUsage }` when
 * the owner is at 80% of the ceiling or past it, else nothing (#2725). Never
 * throws: the post went out either way.
 */
export async function xUsageNotice(ownerId: string | undefined): Promise<{ xUsage?: XUsage }> {
  if (!ownerId) return {};
  try {
    const usage = await xUsageForOwner(ownerId);
    return usage?.warning ? { xUsage: usage } : {};
  } catch (error) {
    // error-reporting: log-only — a hint on a send that already succeeded.
    console.warn('[x-allowance] usage notice unavailable:', error instanceof Error ? error.message : error);
    return {};
  }
}
