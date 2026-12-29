import { getAdminDb } from '@/lib/firebase-admin';
import { threadHasLink } from '@/lib/platforms/common/thread-chain';
import { capTierFromUser } from '@/lib/posts/daily-cap-limits';
import { limitReply } from '@/lib/billing/limit-reply';
import { CADENCE_HINT } from '@/lib/posts/posting-settings';
import { isDocumentId } from '@/lib/firestore-ids';
import { YOUTUBE_CONSENT_MESSAGE } from '@/lib/platforms/youtube/consent-message';
import { checkXAllowance, creditsPassCeiling, type XCreditSpend } from '@/lib/posts/x-allowance';

/**
 * Guards that keep a connected account in good standing with its platform.
 *
 * Two rules, both from the platforms' own policies rather than from engagement
 * folklore:
 *
 * - **Duplicates.** X's automation rules forbid "duplicative or substantially
 *   similar" posts on one account. Threads applies the same anti-spam reading.
 * - **Bursts.** X splits its daily posting limits into half-hour windows. One account
 * published X and Threads posts through Antwork in bursts minutes apart (2026-10-13) — the
 *   pattern both platforms restrict, and one that can put the whole app's API
 *   access at risk, not only that user's account.
 *
 * Applied in `commitPost`, the one door every schedule and publish goes
 * through, so no surface (compose, MCP, retry, REST) can skip them. Drafts are
 * never checked: a draft commits to nothing.
 */

/** Platforms whose own rules these guards enforce. */
export const GUARDED_PLATFORMS = new Set(['x', 'threads']);

/**
 * Minimum time between two committed posts on one account. 30 minutes until
 * 2026-11-11, cut to 10: queue rebuilds on X kept landing
 * inside it, and 10 still keeps an account out of burst posting.
 */
export const MIN_GAP_MINUTES = 10;
export const MIN_GAP_MS = MIN_GAP_MINUTES * 60 * 1000;

/**
 * How far past the asked-for time the next free slot is looked for. The burst
 * guard holds an account's posts `MIN_GAP_MINUTES` apart, so this window holds at
 * most 289 of them and `FREE_SLOT_READ_LIMIT` reads all of it.
 */
const FREE_SLOT_HORIZON_MS = 48 * 60 * 60 * 1000;
const FREE_SLOT_READ_LIMIT = 300;

/** How far back a new post is compared against the account's earlier ones. */
const DUPLICATE_LOOKBACK_MS = 14 * 24 * 60 * 60 * 1000;

/** Word-set overlap at or above which two posts count as substantially similar. */
const SIMILARITY_THRESHOLD = 0.85;

/** Below this many distinct words, only an exact match counts: short posts legitimately overlap. */
const MIN_WORDS_FOR_SIMILARITY = 8;

export type PostingGuardCode =
  | 'duplicate_post'
  | 'posting_too_close'
  | 'x_link_requires_paid'
  | 'x_fair_use_reached'
  | 'x_link_credits_needed'
  /** YouTube: this version has no consent from the channel's owner (`platforms/youtube/consent.ts`). */
  | 'youtube_consent_needed'
  /** YouTube: the person sending is neither the workspace's owner nor whoever connected the channel. */
  | 'youtube_approver_only'
  /** YouTube is not reachable through the public REST API. */
  | 'youtube_not_available_via_api';

/** For the X allowance refusals: where the owner stands this billing cycle. */
export interface XAllowanceFigures {
  /** The fair-use ceiling, or the included link posts, whichever refused. */
  limit: number;
  used: number;
  /** Prepaid link credits left (always 0 on `x_link_credits_needed`). */
  linkCredits: number;
  resetsAt: Date;
}

/**
 * A guard declined the commit.
 *
 * Branded rather than relying on `instanceof` alone: a class thrown in one Next
 * chunk and caught in another fails `instanceof` in production.
 */
export class PostingGuardRefusal extends Error {
  readonly isPostingGuardRefusal = true;
  readonly code: PostingGuardCode;
  readonly platform: string;
  /** For `posting_too_close`: the earliest time this post could go out. */
  readonly nextAvailableAt?: Date;
  /** For `duplicate_post`: the earlier post it repeats. */
  readonly duplicateOf?: string;
  /** For `x_fair_use_reached` and `x_link_credits_needed`. */
  readonly xAllowance?: XAllowanceFigures;
  /** For `youtube_consent_needed`: what to show the owner (`youtubeConsentNeeded`). */
  readonly details?: Record<string, unknown>;

  constructor(opts: {
    code: PostingGuardCode;
    platform: string;
    nextAvailableAt?: Date;
    duplicateOf?: string;
    xAllowance?: XAllowanceFigures;
    details?: Record<string, unknown>;
  }) {
    super(opts.code);
    this.name = 'PostingGuardRefusal';
    this.code = opts.code;
    this.platform = opts.platform;
    this.nextAvailableAt = opts.nextAvailableAt;
    this.duplicateOf = opts.duplicateOf;
    this.xAllowance = opts.xAllowance;
    this.details = opts.details;
  }
}

export function isPostingGuardRefusal(error: unknown): error is PostingGuardRefusal {
  return !!error && typeof error === 'object' && (error as { isPostingGuardRefusal?: unknown }).isPostingGuardRefusal === true;
}

const PLATFORM_NAME: Record<string, string> = { x: 'X', threads: 'Threads' };

/** `youtube_not_available_via_api`, worded once for the API and its docs. */
export const YOUTUBE_NOT_ON_API_MESSAGE =
  'YouTube is not available through the Antwork API: every YouTube upload, post and reply is approved by the channel owner before it happens, ' +
  'in the Antwork app or in their AI conversation. Other networks are not affected.';

/** One sentence a person can act on. Compose and the REST API show this as-is. */
export function postingGuardMessage(refusal: PostingGuardRefusal): string {
  const name = PLATFORM_NAME[refusal.platform] ?? refusal.platform;
  if (refusal.code === 'youtube_not_available_via_api') return YOUTUBE_NOT_ON_API_MESSAGE;
  if (refusal.code === 'youtube_consent_needed') return YOUTUBE_CONSENT_MESSAGE;
  if (refusal.code === 'youtube_approver_only') return 'Only the workspace owner or the person who connected this YouTube channel can send a video to it.';
  if (refusal.code === 'x_link_requires_paid') {
    return 'Links in X posts are included on paid plans, because X charges about 13 times more for a post with a link. Remove the link (your profile bio is the usual place for it) or upgrade to post it.';
  }
  if (refusal.code === 'x_fair_use_reached') {
    const x = refusal.xAllowance;
    // A lifetime plan includes no X posts (#2878): each one is a credit.
    if (x?.limit === 0) {
      return 'This account owner\'s plan posts to X with X post credits, one per post, and has none left. X charges Antwork for every post, so this X post waits for more credits (sold at cost on the plan page). Other networks are not affected.';
    }
    // Past the ceiling each X post spends an X post credit (#2877), sold at cost.
    const credits = creditsPassCeiling() ? ', X post credits (one per post past it, sold at cost on the plan page)' : '';
    return `This account owner has posted ${x?.used ?? 'the'} X posts this billing cycle, all their plan includes${x ? ` (${x.limit})` : ''}, and has no X post credits left. X charges Antwork for every post, so more X posts wait for the cycle to reset${x ? ` on ${x.resetsAt.toISOString().slice(0, 10)}` : ''}${credits} or a larger plan. Other networks are not affected.`;
  }
  if (refusal.code === 'x_link_credits_needed') {
    const x = refusal.xAllowance;
    if (x?.limit === 0) {
      return 'This account owner\'s plan posts X posts with a link with X link credits, one per post, and has none left, because X charges about 13 times more for a post with a link. Buy X link credits (sold at cost on the plan page) to post it with its link, or post it without the link (your profile bio is the usual place for it).';
    }
    return `The X posts with a link included in this plan${x ? ` (${x.limit} per billing cycle)` : ''} are used, because X charges about 13 times more for a post with a link. Buy X link credits (sold at cost on the plan page) to post it with its link, or post it without the link (your profile bio is the usual place for it).`;
  }
  if (refusal.code === 'duplicate_post') {
    return `This repeats a post already on this ${name} account. ${name} treats repeated posts as spam, so change the wording before posting it again.`;
  }
  const when = refusal.nextAvailableAt ? ` The earliest free slot is ${refusal.nextAvailableAt.toISOString()}.` : '';
  return `Another post goes out on this ${name} account within ${MIN_GAP_MINUTES} minutes of this one. ${name} limits accounts that post in bursts, so space them at least ${MIN_GAP_MINUTES} minutes apart.${when}`;
}

/**
 * What the agent does next on a burst refusal. Named rather than implied: a conversation that
 * met this refusal could send nothing after it, though the post could have gone out half an
 * hour later.
 */
export const POSTING_TOO_CLOSE_NEXT_STEP =
  'Offer the user to send this same post at `nextAvailableAt`: schedule_post with scheduled_for set to it. ' +
  'Sending it now again gets this same answer. ' +
  'Do not create the post again: that leaves a duplicate draft.';

/** Refusal body for the internal routes, which the agent service dispatches on by `error`. */
export function postingGuardRefusalPayload(refusal: PostingGuardRefusal, workspaceId?: string | null) {
  // The guards a plan lifts: worded and linked like every plan limit.
  const x = refusal.xAllowance;
  const plan =
    refusal.code === 'x_link_requires_paid'
      ? limitReply('x_links', { workspaceId })
      : refusal.code === 'x_fair_use_reached'
      ? limitReply('x_fair_use', { limit: x?.limit, resetsAt: x?.resetsAt, creditsOnSale: creditsPassCeiling(), workspaceId })
      : refusal.code === 'x_link_credits_needed'
      ? limitReply('x_link_credits', { limit: x?.limit, workspaceId })
      : null;
  return {
    error: refusal.code,
    message: plan
      ? `${plan.instruction} ${postingGuardMessage(refusal)}`
      : refusal.code === 'posting_too_close'
        ? `${postingGuardMessage(refusal)} ${POSTING_TOO_CLOSE_NEXT_STEP}`
        : postingGuardMessage(refusal),
    ...(plan ? { userMessage: plan.userMessage, upgradeUrl: plan.upgradeUrl } : {}),
    ...(x ? { limit: x.limit, used: x.used, linkCredits: x.linkCredits, resetsAt: x.resetsAt.toISOString() } : {}),
    platform: refusal.platform,
    ...(refusal.nextAvailableAt ? { nextAvailableAt: refusal.nextAvailableAt.toISOString() } : {}),
    ...(refusal.duplicateOf ? { duplicateOf: refusal.duplicateOf } : {}),
    ...(refusal.code === 'posting_too_close' ? { cadenceHint: CADENCE_HINT } : {}),
    ...(refusal.details ?? {}),
    // The same call again gets the same answer: the post (or its time) has to change.
    retryable: false,
  };
}

/** Posts one batch call names: `schedule_post(schedules)` takes 25, `update_post(updates)` 50. */
const MAX_MOVING_POSTS = 50;

/**
 * The internal routes' `movingPostIds`: the batch posts the agent service
 * moves after this one, or undefined when absent or malformed (then every
 * committed post counts at its stored time, the one-post behaviour).
 */
export function movingPostIdsFrom(value: unknown): string[] | undefined {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_MOVING_POSTS) return undefined;
  return value.every(isDocumentId) ? (value as string[]) : undefined;
}

/** Lowercased words, with links, mentions and punctuation removed. */
export function wordsOf(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/[@#]\w+/g, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

/** True when two posts say the same thing, allowing for small edits. */
export function isSubstantiallySimilar(a: string, b: string): boolean {
  const wa = wordsOf(a);
  const wb = wordsOf(b);
  if (wa.length === 0 || wb.length === 0) return false;
  if (wa.join(' ') === wb.join(' ')) return true;
  const sa = new Set(wa);
  const sb = new Set(wb);
  if (Math.min(sa.size, sb.size) < MIN_WORDS_FOR_SIMILARITY) return false;
  let shared = 0;
  for (const w of sa) if (sb.has(w)) shared++;
  return shared / (sa.size + sb.size - shared) >= SIMILARITY_THRESHOLD;
}

interface CommittedPost {
  id: string;
  at: Date;
  text: string;
}

/**
 * The earliest time at or after `wanted` that sits at least MIN_GAP_MS from every
 * other committed post on the account.
 */
export function nextFreeSlot(wanted: Date, others: Date[]): Date {
  let candidate = wanted.getTime();
  const sorted = others.map((d) => d.getTime()).sort((a, b) => a - b);
  for (let moved = true; moved; ) {
    moved = false;
    for (const t of sorted) {
      if (Math.abs(t - candidate) < MIN_GAP_MS) {
        candidate = t + MIN_GAP_MS;
        moved = true;
      }
    }
  }
  return new Date(candidate);
}



/** What `commitPost` writes because of the guards: the X link stamp, and whether to spend a link credit. */
export interface PostingGuardOutcome {
  /** For an X post: whether it carries a link, stored as `xLink` (the X allowance counts on it). */
  xLink?: boolean;
  /** For an X post: a thread chain's replies after the first post, stored as `xThreadReplies` (0 for a single post). */
  xThreadReplies?: number;
  /** X credits this post spends with the commit (past the plan's X posts or its included links). */
  spendXCredits?: XCreditSpend;
}

/**
 * Throw `PostingGuardRefusal` when committing this post would break a rule.
 *
 * Besides duplicates and bursts, X posts answer to the owner's plan, because X
 * bills Antwork per post (`x-allowance.ts`):
 * - a link from a free account is refused (`x_link_requires_paid`): links are
 *   what X bills us 13x for;
 * - a paid plan's fair-use ceiling (`x_fair_use_reached`);
 * - a link past the plan's included links with no credit left
 *   (`x_link_credits_needed`).
 * Posts re-sent by our own retry (`enforceXLinkRule: false`) were accepted
 * before and are not refused now.
 *
 * One query, on the existing `accountId + status + workspaceId + scheduledFor`
 * index: the account's committed posts from two weeks back to half an hour past
 * delivery. At most 60 reads per commit, plus up to 200 more on a
 * `posting_too_close` refusal to name a slot that is really free. An X post
 * adds the owner read and two `count()` reads.
 */
export async function assertPostingAllowed(input: {
  postId?: string;
  workspaceId: string;
  accountId?: string;
  platform?: string;
  text?: string;
  /** An X thread chain's further parts (`threadPartsFor`): each is an X post too. */
  threadParts?: readonly string[];
  deliverAt: Date;
  /** The billing owner, whose plan decides the X rules. */
  ownerId?: string;
  /** False for a post our retry re-sends: it was accepted before. Default true. */
  enforceXLinkRule?: boolean;
  /**
   * Posts of the same batch that move after this one (`schedule_post(schedules)`,
   * `update_post(updates)`): their current times are left out of the gap check,
   * since they are about to change. Each is checked at its new time when its
   * own turn comes, against this one already there, so the batch is held to
   * its final layout. Still compared for duplicates.
   */
  movingPostIds?: readonly string[];
}): Promise<PostingGuardOutcome> {
  const { postId, workspaceId, accountId, platform, deliverAt } = input;
  const moving = new Set(input.movingPostIds ?? []);
  if (!accountId || !platform || !GUARDED_PLATFORMS.has(platform)) return {};

  const outcome: PostingGuardOutcome = {};
  if (platform === 'x') {
    const parts = input.threadParts ?? [];
    const link = threadHasLink(input.text, parts);
    outcome.xLink = link;
    outcome.xThreadReplies = parts.length;
    if (input.ownerId && input.enforceXLinkRule !== false) {
      const ownerDoc = await getAdminDb().collection('users').doc(input.ownerId).get();
      const owner = ownerDoc.data();
      if (link && capTierFromUser(owner) === 'free') {
        throw new PostingGuardRefusal({ code: 'x_link_requires_paid', platform });
      }
      const x = await checkXAllowance({
        owner,
        ownerCreatedAtMs: ownerDoc.createTime ? ownerDoc.createTime.toMillis() : null,
        ownerId: input.ownerId,
        postId,
        link,
        units: 1 + parts.length,
        deliverAt,
      });
      if (x?.refusal) {
        const fairUse = x.refusal === 'x_fair_use_reached';
        throw new PostingGuardRefusal({
          code: x.refusal,
          platform,
          xAllowance: {
            limit: (fairUse ? x.limits.fairUsePostsPerMonth : x.limits.linkPostsPerMonth) ?? 0,
            used: fairUse ? x.posts : x.linkPosts ?? 0,
            linkCredits: x.linkCredits,
            resetsAt: x.cycle.end,
          },
        });
      }
      if (x?.spend) outcome.spendXCredits = x.spend;
    }
  }

  const others = await committedPosts(
    { postId, workspaceId, accountId },
    new Date(deliverAt.getTime() - DUPLICATE_LOOKBACK_MS),
    new Date(deliverAt.getTime() + MIN_GAP_MS),
    60,
  );

  throwOnDuplicate(others, input.text, platform);

  const staying = (o: CommittedPost) => !moving.has(o.id);
  if (others.some((o) => staying(o) && Math.abs(o.at.getTime() - deliverAt.getTime()) < MIN_GAP_MS)) {
    // The read above stops `MIN_GAP_MS` past `deliverAt`, so a slot found in it
    // alone can land on a post booked further out: on 2026-10-26 the retry
    // cron was offered 17:31 on an account with a post at 17:31, and every
    // surface quoting the slot to a user had the same flaw. Read ahead only on
    // refusal, which is the rare path.
    const ahead = await committedPosts(
      { postId, workspaceId, accountId },
      deliverAt,
      new Date(deliverAt.getTime() + FREE_SLOT_HORIZON_MS),
      FREE_SLOT_READ_LIMIT,
    );
    throw new PostingGuardRefusal({
      code: 'posting_too_close',
      platform,
      nextAvailableAt: nextFreeSlot(deliverAt, [...others, ...ahead].filter(staying).map((o) => o.at)),
    });
  }
  return outcome;
}

function throwOnDuplicate(others: readonly CommittedPost[], text: string | undefined, platform: string): void {
  const duplicate = text ? others.find((o) => isSubstantiallySimilar(o.text, text)) : undefined;
  if (duplicate) {
    throw new PostingGuardRefusal({ code: 'duplicate_post', platform, duplicateOf: duplicate.id });
  }
}

/**
 * The duplicate check alone, for an edit of a post that stays committed at its
 * own time: `updatePost` changing the text (or the account) of a scheduled
 * post without moving it keeps its Cloud Task and never passes `commitPost`,
 * so until 2026-11-19 a scheduled X post could be edited into a repeat of
 * another one and go out as one. The same window and comparison as
 * `assertPostingAllowed`, the post itself left out; the burst and X allowance
 * checks do not run, since its slot and its count do not change.
 *
 * @throws PostingGuardRefusal `duplicate_post`.
 */
export async function assertNotDuplicate(input: {
  postId: string;
  workspaceId: string;
  accountId?: string;
  platform?: string;
  text?: string;
  deliverAt: Date;
}): Promise<void> {
  const { postId, workspaceId, accountId, platform, deliverAt } = input;
  if (!accountId || !platform || !GUARDED_PLATFORMS.has(platform) || !input.text) return;
  const others = await committedPosts(
    { postId, workspaceId, accountId },
    new Date(deliverAt.getTime() - DUPLICATE_LOOKBACK_MS),
    new Date(deliverAt.getTime() + MIN_GAP_MS),
    60,
  );
  throwOnDuplicate(others, input.text, platform);
}

/**
 * The account's committed posts with `scheduledFor` in `[from, to]`, newest
 * first, on the `accountId + status + workspaceId + scheduledFor` index.
 */
async function committedPosts(
  q: { postId?: string; workspaceId: string; accountId: string },
  from: Date,
  to: Date,
  limit: number,
): Promise<CommittedPost[]> {
  const snap = await getAdminDb()
    .collection('posts')
    .where('accountId', '==', q.accountId)
    .where('status', 'in', ['scheduled', 'published'])
    .where('workspaceId', '==', q.workspaceId)
    .where('scheduledFor', '>=', from)
    .where('scheduledFor', '<=', to)
    .orderBy('scheduledFor', 'desc')
    .limit(limit)
    .get();

  const posts: CommittedPost[] = [];
  for (const doc of snap.docs) {
    if (doc.id === q.postId) continue;
    const data = doc.data();
    if (data.deletedAt) continue;
    const at = data.scheduledFor?.toDate?.() ?? data.scheduledFor;
    if (!(at instanceof Date)) continue;
    posts.push({ id: doc.id, at, text: String(data.content?.text ?? '') });
  }
  return posts;
}
