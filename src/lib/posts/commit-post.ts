import { getAdminDb } from '@/lib/firebase-admin';
import {
  getPostQuotaSnapshot,
  recordQuotaOutcome,
  type QuotaSnapshot,
  type QuotaSurface,
} from '@/lib/quota-helpers';
import { assertDailyCapRoom } from '@/lib/posts/daily-cap';

/**
 * Committing a post.
 *
 * A post becomes a commitment the moment it reaches `scheduled` or `published`.
 * This is the only function permitted to make that transition, which is the whole
 * point: the quota previously lived at one HTTP route while eight code paths could
 * write the status, so seven of them silently bypassed it. Enforcement lives inside
 * here rather than at the call sites, so a caller cannot forget it.
 *
 * `scheduled -> published` is deliberately NOT routed through here. Under the
 * counting rule the slot was taken at schedule time, so metering the publish would
 * double-charge, and a refusal raised inside a Cloud Task would kill a post the
 * user legitimately scheduled. The publish executor writes that transition directly.
 */

export class PostQuotaExceededError extends Error {
  readonly quota: QuotaSnapshot;
  readonly postId?: string;

  constructor(quota: QuotaSnapshot, postId?: string) {
    super(
      `Post limit reached (${quota.used}/${quota.limit}) for the cycle ending ${quota.cycle.end.toISOString()}.`
    );
    this.name = 'PostQuotaExceededError';
    this.quota = quota;
    this.postId = postId;
  }
}

/**
 * Refusal body for the internal routes.
 *
 * These carry the machine code in `error`, because only the agent service reads
 * them and its tools dispatch on that field. The web route does the opposite: it
 * keeps `error` a human sentence, since compose renders it straight into a toast.
 */
export function quotaRefusalPayload(error: PostQuotaExceededError) {
  return {
    error: 'post_quota_exceeded',
    message:
      `The ${error.quota.plan} plan allows ${error.quota.limit} scheduled or published posts per billing cycle. ` +
      `${error.quota.used} of ${error.quota.limit} are used for the cycle ending ${error.quota.cycle.end.toISOString()}. ` +
      `The draft is saved. Tell the user they can upgrade, delete a scheduled post to free a slot, ` +
      `or schedule this one after the cycle resets.`,
    plan: error.quota.plan,
    used: error.quota.used,
    limit: error.quota.limit,
    cycleStart: error.quota.cycle.start.toISOString(),
    cycleEnd: error.quota.cycle.end.toISOString(),
  };
}

export interface CommitPostInput {
  /** Omit to create a new post document. */
  postId?: string;
  ownerId: string;
  workspaceId: string;
  toStatus: 'scheduled' | 'published';
  /** Delivery time. Written as `scheduledFor`, and the field the quota buckets on. */
  deliverAt: Date;
  surface: QuotaSurface;
  /** Everything else the caller wants written alongside the status. */
  fields?: Record<string, unknown>;
}

export interface CommitPostResult {
  postId: string;
  quota: QuotaSnapshot;
}

/**
 * Apply a committing status transition, subject to the plan's post quota.
 *
 * @throws PostQuotaExceededError when the quota is already spent.
 * @throws DailyCapRefusal when the account already has its daily cap of posts
 *   in the 24 hours before `deliverAt`.
 */
export async function commitPost(input: CommitPostInput): Promise<CommitPostResult> {
  const adminDb = getAdminDb();
  const { postId, ownerId, workspaceId, toStatus, deliverAt, surface, fields = {} } = input;

  const writeFields = {
    ...fields,
    status: toStatus,
    scheduledFor: deliverAt,
    workspaceId,
    ownerId,
    updatedAt: new Date(),
  };

  // Per-account daily cap, before the plan quota: it applies to every plan, and
  // a refusal here must not consume a quota slot. Throws `DailyCapRefusal`.
  await assertDailyCapRoom({
    postId,
    ownerId,
    workspaceId,
    accountId: fields.accountId as string | undefined,
    platform: fields.platform as string | undefined,
    deliverAt,
  });

  // Unlimited plans never open a transaction and never run the count query. This
  // is the cost guarantee: paid users pay nothing for the existence of the quota.
  const plan = await getPostQuotaSnapshot(ownerId);
  if (plan.limit === null) {
    const ref = postId ? adminDb.collection('posts').doc(postId) : adminDb.collection('posts').doc();
    await ref.set(writeFields, { merge: true });
    return { postId: ref.id, quota: plan };
  }

  return adminDb.runTransaction(async (tx) => {
    // Reads first: Firestore requires every read in a transaction to precede every
    // write. The query's range is the transaction's read set, so a concurrent
    // commit into the same cycle forces a retry instead of an overshoot — which is
    // what makes batch scheduling from the calendar skill safe.
    const quota = await getPostQuotaSnapshot(ownerId, { readWithin: tx });

    const ref = postId ? adminDb.collection('posts').doc(postId) : adminDb.collection('posts').doc();

    // An existing post already holding a slot must not be charged twice. Moving a
    // scheduled post to a different time inside the same cycle is a no-op for the
    // count; moving it across a cycle boundary correctly moves its slot, because
    // the count is derived from `scheduledFor` rather than a stored counter.
    let alreadyCounted = false;
    if (postId) {
      const existing = await tx.get(ref);
      const data = existing.data();
      const currentlyCommitted =
        data?.status === 'scheduled' || data?.status === 'published';
      const currentDelivery = data?.scheduledFor?.toDate?.() ?? data?.scheduledFor;
      alreadyCounted =
        currentlyCommitted &&
        currentDelivery instanceof Date &&
        currentDelivery >= quota.cycle.start &&
        currentDelivery < quota.cycle.end;
    }

    const wouldUse = alreadyCounted ? quota.used : quota.used + 1;

    if (wouldUse > quota.limit!) {
      // Reported before the throw, so the refusal is visible in analytics rather
      // than only in whatever the caller does with the error.
      await recordQuotaOutcome({
        userId: ownerId,
        quota: 'posts_per_cycle',
        plan: quota.plan,
        used: quota.used,
        limit: quota.limit!,
        surface,
        cycle: quota.cycle,
        postId,
      });

      throw new PostQuotaExceededError(quota, postId);
    }

    tx.set(ref, writeFields, { merge: true });

    return { postId: ref.id, quota };
  });
}
