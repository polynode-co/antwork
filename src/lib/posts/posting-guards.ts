import { getAdminDb } from '@/lib/firebase-admin';
import { capTierFromUser } from '@/lib/posts/daily-cap-limits';
import { limitReply } from '@/lib/billing/limit-reply';
import { CADENCE_HINT } from '@/lib/posts/posting-settings';
import { isDocumentId } from '@/lib/firestore-ids';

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

/** Minimum time between two committed posts on one account. */
export const MIN_GAP_MS = 30 * 60 * 1000;

/**
 * How far past the asked-for time the next free slot is looked for. The burst
 * guard holds an account's posts 30 minutes apart, so this window holds at
 * most 97 of them and `FREE_SLOT_READ_LIMIT` reads all of it.
 */
const FREE_SLOT_HORIZON_MS = 48 * 60 * 60 * 1000;
const FREE_SLOT_READ_LIMIT = 200;

/** How far back a new post is compared against the account's earlier ones. */
const DUPLICATE_LOOKBACK_MS = 14 * 24 * 60 * 60 * 1000;

/** Word-set overlap at or above which two posts count as substantially similar. */
const SIMILARITY_THRESHOLD = 0.85;

/** Below this many distinct words, only an exact match counts: short posts legitimately overlap. */
const MIN_WORDS_FOR_SIMILARITY = 8;

export type PostingGuardCode = 'duplicate_post' | 'posting_too_close' | 'x_link_requires_paid';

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

  constructor(opts: {
    code: PostingGuardCode;
    platform: string;
    nextAvailableAt?: Date;
    duplicateOf?: string;
  }) {
    super(opts.code);
    this.name = 'PostingGuardRefusal';
    this.code = opts.code;
    this.platform = opts.platform;
    this.nextAvailableAt = opts.nextAvailableAt;
    this.duplicateOf = opts.duplicateOf;
  }
}

export function isPostingGuardRefusal(error: unknown): error is PostingGuardRefusal {
  return !!error && typeof error === 'object' && (error as { isPostingGuardRefusal?: unknown }).isPostingGuardRefusal === true;
}

const PLATFORM_NAME: Record<string, string> = { x: 'X', threads: 'Threads' };

/** One sentence a person can act on. Compose and the REST API show this as-is. */
export function postingGuardMessage(refusal: PostingGuardRefusal): string {
  const name = PLATFORM_NAME[refusal.platform] ?? refusal.platform;
  if (refusal.code === 'x_link_requires_paid') {
    return 'Links in X posts are included on paid plans, because X charges about 13 times more for a post with a link. Remove the link (your profile bio is the usual place for it) or upgrade to post it.';
  }
  if (refusal.code === 'duplicate_post') {
    return `This repeats a post already on this ${name} account. ${name} treats repeated posts as spam, so change the wording before posting it again.`;
  }
  const when = refusal.nextAvailableAt ? ` The earliest free slot is ${refusal.nextAvailableAt.toISOString()}.` : '';
  return `Another post goes out on this ${name} account within 30 minutes of this one. ${name} limits accounts that post in bursts, so space them at least 30 minutes apart.${when}`;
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
export function postingGuardRefusalPayload(refusal: PostingGuardRefusal) {
  // The one guard a plan lifts: worded and linked like every plan limit.
  const plan = refusal.code === 'x_link_requires_paid' ? limitReply('x_links') : null;
  return {
    error: refusal.code,
    message: plan
      ? `${plan.instruction} ${postingGuardMessage(refusal)}`
      : refusal.code === 'posting_too_close'
        ? `${postingGuardMessage(refusal)} ${POSTING_TOO_CLOSE_NEXT_STEP}`
        : postingGuardMessage(refusal),
    ...(plan ? { userMessage: plan.userMessage, upgradeUrl: plan.upgradeUrl } : {}),
    platform: refusal.platform,
    ...(refusal.nextAvailableAt ? { nextAvailableAt: refusal.nextAvailableAt.toISOString() } : {}),
    ...(refusal.duplicateOf ? { duplicateOf: refusal.duplicateOf } : {}),
    ...(refusal.code === 'posting_too_close' ? { cadenceHint: CADENCE_HINT } : {}),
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

/**
 * Whether X will bill this post as one with a URL.
 *
 * X charges $0.015 to create a post and $0.20 when it carries a link, and it
 * links bare domains as well as `https://` ones. A link post costs far more X spend than one
 * without. Deliberately broad: a false positive costs a free
 * user one rewording, a miss costs many posts' worth.
 */
const LINK = /https?:\/\/|\bwww\.|\b[a-z0-9-]+\.(?:com|io|co|net|org|app|ai|dev|xyz|me|ly|gg|tv|es|uk|de|fr|info|biz|site|store|shop|link|page|so|sh|to|cc|us|ca|au|in)\b/i;

export function hasLink(text: string): boolean {
  return LINK.test(text);
}

/**
 * Throw `PostingGuardRefusal` when committing this post would break a rule.
 *
 * Besides duplicates and bursts, an X post with a link from a free account is
 * refused (`x_link_requires_paid`): links are what X bills us 13x for. Posts
 * re-sent by our own retry (`enforceXLinkRule: false`) were accepted before
 * the rule and are not refused now.
 *
 * One query, on the existing `accountId + status + workspaceId + scheduledFor`
 * index: the account's committed posts from two weeks back to half an hour past
 * delivery. At most 60 reads per commit, plus up to 200 more on a
 * `posting_too_close` refusal to name a slot that is really free.
 */
export async function assertPostingAllowed(input: {
  postId?: string;
  workspaceId: string;
  accountId?: string;
  platform?: string;
  text?: string;
  deliverAt: Date;
  /** The billing owner, whose tier decides the X link rule. */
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
}): Promise<void> {
  const { postId, workspaceId, accountId, platform, deliverAt } = input;
  const moving = new Set(input.movingPostIds ?? []);
  if (!accountId || !platform || !GUARDED_PLATFORMS.has(platform)) return;

  // Read the owner only for an X post that has a link, which is the rare case.
  if (platform === 'x' && input.ownerId && input.enforceXLinkRule !== false && hasLink(input.text ?? '')) {
    const owner = (await getAdminDb().collection('users').doc(input.ownerId).get()).data();
    if (capTierFromUser(owner) === 'free') {
      throw new PostingGuardRefusal({ code: 'x_link_requires_paid', platform });
    }
  }

  const others = await committedPosts(
    { postId, workspaceId, accountId },
    new Date(deliverAt.getTime() - DUPLICATE_LOOKBACK_MS),
    new Date(deliverAt.getTime() + MIN_GAP_MS),
    60,
  );

  const text = input.text ?? '';
  const duplicate = text ? others.find((o) => isSubstantiallySimilar(o.text, text)) : undefined;
  if (duplicate) {
    throw new PostingGuardRefusal({ code: 'duplicate_post', platform, duplicateOf: duplicate.id });
  }

  const staying = (o: CommittedPost) => !moving.has(o.id);
  if (others.some((o) => staying(o) && Math.abs(o.at.getTime() - deliverAt.getTime()) < MIN_GAP_MS)) {
    // The read above stops 30 minutes past `deliverAt`, so a slot found in it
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
