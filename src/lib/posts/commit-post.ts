import { getAdminDb } from '@/lib/firebase-admin';
import { threadPartsFor } from '@/lib/platforms/common/thread-chain';
import {
  getPostQuotaSnapshot,
  recordQuotaOutcome,
  type QuotaSnapshot,
  type QuotaSurface,
} from '@/lib/quota-helpers';
import { assertDailyCapRoom } from '@/lib/posts/daily-cap';
import { assertPostingAllowed, PostingGuardRefusal } from '@/lib/posts/posting-guards';
import type { XCreditSpend } from '@/lib/posts/x-allowance';
import { FieldValue } from 'firebase-admin/firestore';
import { limitReply } from '@/lib/billing/limit-reply';
import { isLaterCycle } from '@/lib/posts/post-quota-wording';
import { approvalHold, holdForApproval } from '@/lib/posts/approval-gate';
import { youtubeSendGate, type YouTubeSendOptions } from '@/lib/posts/youtube-send-gate';
import { holdForYouTubeConsent, recordYouTubeConsent } from '@/lib/platforms/youtube/consent';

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
 *
 * In a workspace that requires approval (Agency), a send that is not approved
 * yet is not committed at all: it is held as `pending_approval`
 * (`approval-gate.ts`) and the result says so. Callers must read `status`
 * before minting a Cloud Task.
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
export function quotaRefusalPayload(error: PostQuotaExceededError, workspaceId?: string | null) {
  const later = isLaterCycle(error.quota);
  const reply = limitReply('posts', {
    limit: error.quota.limit ?? undefined,
    plan: error.quota.plan === 'free' ? 'Free' : 'current',
    workspaceId,
    trialEndedAt: error.quota.trialEndedAt ?? null,
    trialPlan: error.quota.trialPlan ?? null,
    cycleStart: error.quota.cycle.start,
    cycleEnd: error.quota.cycle.end,
  });
  return {
    error: 'post_quota_exceeded',
    message:
      `${reply.instruction} The ${error.quota.plan} plan allows ${error.quota.limit} scheduled or published posts per billing cycle, counted in the cycle each post is dated in. ` +
      (later
        ? `${error.quota.used} of ${error.quota.limit} are used for the later cycle from ${error.quota.cycle.start.toISOString()} to ${error.quota.cycle.end.toISOString()}, the one this post is dated in. ` +
          'The draft is saved; deleting a post scheduled in that cycle frees a slot, and a date in another cycle is another way.'
        : `${error.quota.used} of ${error.quota.limit} are used for the cycle ending ${error.quota.cycle.end.toISOString()}. ` +
          'The draft is saved; deleting a scheduled post frees a slot, and the cycle reset is another way.'),
    userMessage: reply.userMessage,
    plan: error.quota.plan,
    used: error.quota.used,
    limit: error.quota.limit,
    cycleStart: error.quota.cycle.start.toISOString(),
    cycleEnd: error.quota.cycle.end.toISOString(),
    upgradeUrl: reply.upgradeUrl,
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
  /** The sender asked to publish now, not at `deliverAt`: the intent a held send keeps. */
  publishNow?: boolean;
  /** Who is sending, for `approval.requestedBy`. Defaults to the post's last editor, then the owner. */
  actorId?: string;
  /**
   * Posts of the same batch that move after this one: their current times do
   * not count against it (gap and daily cap), so a batch is held to its final
   * layout rather than to the times its own posts are leaving.
   */
  movingPostIds?: readonly string[];
  /**
   * Not refused by the plan's post quota: Antwork's own retry of a post the
   * plan already accepted and that only Antwork held past its slot (our X spend
   * cap, YouTube's shared upload allowance; `requeueFailedPost` with
   * `via: 'internal_retry'`). Without it a trial that ended during the hold
   * refused the post it had scheduled (#3605). The posting guards and the daily
   * cap still apply.
   */
  exemptFromPlanQuota?: boolean;
  /**
   * A YouTube post: the owner's yes given with this send (the AI chat), or
   * how a send without one is answered (`youtube-send-gate.ts`).
   */
  youtube?: YouTubeSendOptions;
}

/**
 * `scheduled` / `published`: committed, the quota charged. `pending_approval`:
 * held for a person to approve, nothing charged and no task to mint.
 */
export type CommitPostResult =
  | { postId: string; status: 'scheduled' | 'published'; quota: QuotaSnapshot }
  /** `youtubeConsent`: held for the YouTube channel owner's yes, not an Agency approval. */
  | { postId: string; status: 'pending_approval'; quota?: undefined; youtubeConsent?: true };

/**
 * What the posting guards check: the values being written, falling back to the
 * stored post for anything the caller is not changing.
 */
async function guardSubject(
  postId: string | undefined,
  workspaceId: string,
  deliverAt: Date,
  fields: Record<string, unknown>,
) {
  const content = fields.content as { text?: unknown } | undefined;
  let accountId = typeof fields.accountId === 'string' ? fields.accountId : undefined;
  let platform = typeof fields.platform === 'string' ? fields.platform : undefined;
  let text = typeof content?.text === 'string' ? content.text : undefined;
  let platformMetadata: unknown = fields.platformMetadata;
  const needsMetadata = platformMetadata === undefined && (platform === undefined || platform === 'x');
  if (postId && (!accountId || !platform || text === undefined || needsMetadata)) {
    const stored = (await getAdminDb().collection('posts').doc(postId).get()).data() ?? {};
    accountId ??= typeof stored.accountId === 'string' ? stored.accountId : undefined;
    platform ??= typeof stored.platform === 'string' ? stored.platform : undefined;
    text ??= typeof stored.content?.text === 'string' ? stored.content.text : undefined;
    platformMetadata ??= stored.platformMetadata;
  }
  // An X thread chain's further parts: each is an X post for the plan's
  // ceiling and the account's daily cap (#2722).
  const threadParts = platform === 'x' ? threadPartsFor(platformMetadata, accountId) : [];
  return { postId, workspaceId, accountId, platform, text, threadParts, deliverAt };
}

/**
 * Apply a committing status transition, subject to the posting guards and the
 * plan's post quota.
 *
 * @throws PostingGuardRefusal when the post would repeat or crowd another on its account.
 * @throws PostQuotaExceededError when the quota is already spent.
 * @throws DailyCapRefusal when the account already has its daily cap of posts
 *   in the 24 hours before `deliverAt`.
 */
export async function commitPost(input: CommitPostInput): Promise<CommitPostResult> {
  // YouTube first: a send its owner has not said yes to is refused or held
  // before any guard, cap or quota is read (`youtube-send-gate.ts`).
  if (input.toStatus === 'scheduled') {
    const gate = await youtubeSendGate({
      postId: input.postId,
      workspaceId: input.workspaceId,
      ownerId: input.ownerId,
      fields: input.fields ?? {},
      surface: input.surface,
      deliverAt: input.deliverAt,
      publishNow: input.publishNow,
      actorId: input.actorId,
      options: input.youtube,
    });
    if (gate && 'hold' in gate) {
      const held = await holdForYouTubeConsent({
        postId: input.postId,
        workspaceId: input.workspaceId,
        ownerId: input.ownerId,
        requestedBy: input.actorId ?? input.ownerId,
        deliverAt: input.deliverAt,
        publishNow: input.publishNow === true,
        fields: input.fields ?? {},
        reason: gate.hold,
      });
      return { postId: held.postId, status: 'pending_approval', youtubeConsent: true };
    }
    if (gate && 'write' in gate) {
      const committed = await commitPostChecked({ ...input, fields: { ...(input.fields ?? {}), youtubeConsent: gate.write.field } });
      await recordYouTubeConsent(committed.postId, input.workspaceId, gate.write);
      return committed;
    }
  }
  return commitPostChecked(input);
}

async function commitPostChecked(input: CommitPostInput): Promise<CommitPostResult> {
  const adminDb = getAdminDb();
  const { postId, ownerId, workspaceId, toStatus, deliverAt, surface, fields = {} } = input;

  // Platform-standing guards (duplicates, bursts) before the quota: a refused
  // post must not consume a slot. Throws `PostingGuardRefusal`.
  const subject = await guardSubject(postId, workspaceId, deliverAt, fields);
  const guards = await assertPostingAllowed({
    ...subject,
    ownerId,
    // Our own retry re-sends a post that was accepted before the X link rule.
    enforceXLinkRule: surface !== 'internal_retry',
    movingPostIds: input.movingPostIds,
  });

  // Approvals before the cap and the quota: a held send takes neither, and
  // both are checked again when the approval replays it. A post marked
  // published by hand (`toStatus: 'published'`) sends nothing, so it is not held.
  if (toStatus === 'scheduled') {
    const hold = await approvalHold({ postId, workspaceId, ownerId, fields });
    if (hold) {
      const requestedBy =
        input.actorId ??
        (typeof fields.updatedBy === 'string' ? fields.updatedBy : undefined) ??
        (typeof hold.stored.updatedBy === 'string' ? hold.stored.updatedBy : undefined) ??
        ownerId;
      const held = await holdForApproval({
        postId,
        workspaceId,
        ownerId,
        requestedBy,
        deliverAt,
        publishNow: input.publishNow === true,
        fields,
        stored: hold.stored,
      });
      return { postId: held.postId, status: 'pending_approval' };
    }
  }

  const writeFields: Record<string, unknown> = {
    ...fields,
    status: toStatus,
    scheduledFor: deliverAt,
    workspaceId,
    ownerId,
    updatedAt: new Date(),
    // What the X allowance counts link posts by (`x-allowance.ts`).
    ...(guards.xLink !== undefined ? { xLink: guards.xLink } : {}),
    // A thread chain's replies, which the X allowance adds to its count.
    ...(guards.xThreadReplies !== undefined ? { xThreadReplies: guards.xThreadReplies } : {}),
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
    movingPostIds: input.movingPostIds,
    units: 1 + subject.threadParts.length,
  });

  // Unlimited plans never open a transaction and never run the count query. This
  // is the cost guarantee: paid users pay nothing for the existence of the quota.
  // The cycle counted is the one the post is dated in (`cycleAt`), not today's:
  // a post for next month draws from next month's posts (#3603). A post exempt
  // from the quota (`exemptFromPlanQuota`) takes the same path.
  const plan = await getPostQuotaSnapshot(ownerId, { cycleAt: deliverAt });
  if (plan.limit === null || input.exemptFromPlanQuota) {
    const ref = postId ? adminDb.collection('posts').doc(postId) : adminDb.collection('posts').doc();
    const spend = guards.spendXCredits;
    if (spend) {
      await adminDb.runTransaction(async (tx) => {
        spendXCredits(tx, await tx.get(adminDb.collection('users').doc(ownerId)), spend);
        tx.set(ref, { ...writeFields, ...creditStamp(spend) }, { merge: true });
      });
    } else {
      await ref.set(writeFields, { merge: true });
    }
    return { postId: ref.id, status: toStatus, quota: plan };
  }

  return adminDb.runTransaction<CommitPostResult>(async (tx) => {
    // Reads first: Firestore requires every read in a transaction to precede every
    // write. The query's range is the transaction's read set, so a concurrent
    // commit into the same cycle forces a retry instead of an overshoot — which is
    // what makes batch scheduling from the calendar skill safe.
    const quota = await getPostQuotaSnapshot(ownerId, { readWithin: tx, cycleAt: deliverAt });
    const spend = guards.spendXCredits;
    const ownerSnap = spend ? await tx.get(adminDb.collection('users').doc(ownerId)) : null;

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
        upgradePlan: quota.trialPlan ?? null,
        laterCycle: isLaterCycle(quota),
      });

      throw new PostQuotaExceededError(quota, postId);
    }

    if (ownerSnap && spend) spendXCredits(tx, ownerSnap, spend);
    tx.set(ref, ownerSnap && spend ? { ...writeFields, ...creditStamp(spend) } : writeFields, { merge: true });

    return { postId: ref.id, status: toStatus, quota };
  });
}

/**
 * Take the post's prepaid X credits inside the commit's transaction, so two
 * posts committed at once cannot both spend the last one. The post is stamped
 * (`creditStamp`), which a reschedule reads (no second charge) and deleting it
 * before it publishes refunds (`delete-post.ts`).
 */
function spendXCredits(tx: FirebaseFirestore.Transaction, owner: FirebaseFirestore.DocumentSnapshot, spend: XCreditSpend) {
  const link = Number(owner.get('xLinkCredits')) || 0;
  const post = Number(owner.get('xPostCredits')) || 0;
  if (spend.link > link) throw new PostingGuardRefusal({ code: 'x_link_credits_needed', platform: 'x' });
  if (spend.post > post) throw new PostingGuardRefusal({ code: 'x_fair_use_reached', platform: 'x' });
  tx.update(owner.ref, {
    ...(spend.link > 0 ? { xLinkCredits: FieldValue.increment(-spend.link) } : {}),
    ...(spend.post > 0 ? { xPostCredits: FieldValue.increment(-spend.post) } : {}),
  });
}

/** What the post records of the credits it spent: `xLinkCredit` (one link credit) and `xPostCredits` (a count). */
function creditStamp(spend: XCreditSpend): { xLinkCredit?: true; xPostCredits?: number } {
  return {
    ...(spend.link > 0 ? { xLinkCredit: true as const } : {}),
    ...(spend.post > 0 ? { xPostCredits: spend.post } : {}),
  };
}
