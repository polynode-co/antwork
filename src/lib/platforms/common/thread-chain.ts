/**
 * Thread chains: one X post published as a sequence of replies (#2722, every
 * plan; first built in #1700 for X and Threads, held in #1708, rebuilt here).
 *
 * The post's own text is the first part. Each further part is posted as a reply
 * to the part before it, so the platform shows them as one thread. The post is
 * still ONE document bound to ONE account: the further parts are a per-account
 * setting, `platformMetadata[accountId].threadParts`, next to the other
 * per-account options (`pinTitle`, `publishType`, `communityId`).
 *
 * Shared by the composer (validation bar, counters), `posts/create` (refusing a
 * target up front), and both publishers (the final refusal and the reply loop),
 * so all of them agree on what a valid chain is.
 */
import { validateTextForPlatform, type Platform } from './text-validations';
import { hasLink } from '../x/has-link';

/**
 * The platforms whose publisher can post a chain. X only for now; Threads
 * takes the same field when its publisher learns the reply loop.
 */
export const THREAD_CHAIN_PLATFORMS = ['x'] as const;

/**
 * The longest chain, first part included.
 *
 * Every part is a separate create call: X rate-limits post creation per user
 * and per app, bills each one, and counts each against the plan's X ceiling
 * and the account's daily cap (`threadPostCount`). 25 is long for a thread.
 */
export const THREAD_MAX_PARTS = 25;

/** How many parts can follow the first one. */
export const THREAD_MAX_EXTRA_PARTS = THREAD_MAX_PARTS - 1;

/**
 * Stop posting replies once the publish has run this long.
 *
 * A Cloud Run timeout mid-chain is the one failure that could duplicate a
 * post: the request dies before the success write, Cloud Tasks retries, and
 * the first part goes out a second time. Recording the chain as incomplete
 * and returning is always better than that.
 */
export const THREAD_CHAIN_TIME_BUDGET_MS = 10 * 60 * 1000;

/**
 * How many X posts this post is: 1, plus its further parts. What the plan's X
 * ceiling and the account's daily cap count it as.
 */
export function threadPostCount(platform: string | null | undefined, platformMetadata: unknown, accountId: string | null | undefined): number {
  return supportsThreadChain(platform) ? 1 + threadPartsFor(platformMetadata, accountId).length : 1;
}

export function supportsThreadChain(platform: string | null | undefined): boolean {
  return (THREAD_CHAIN_PLATFORMS as readonly string[]).includes((platform ?? '').toLowerCase());
}

/**
 * This account's further parts: trimmed, empty ones dropped. `[]` when the post
 * is not a chain, or the platform cannot post one.
 */
export function threadPartsFor(
  platformMetadata: unknown,
  accountId: string | null | undefined,
): string[] {
  if (!accountId || !platformMetadata || typeof platformMetadata !== 'object') return [];
  const entry = (platformMetadata as Record<string, unknown>)[accountId];
  if (!entry || typeof entry !== 'object') return [];
  const parts = (entry as { threadParts?: unknown }).threadParts;
  if (!Array.isArray(parts)) return [];
  return parts
    .filter((p): p is string => typeof p === 'string')
    .map(p => p.trim())
    .filter(Boolean);
}

export type ThreadPartsProblem =
  | { kind: 'unsupported' }
  | { kind: 'links'; parts: number[] }
  | { kind: 'too_many'; max: number; count: number }
  | { kind: 'too_long'; part: number; count: number; max: number };

/**
 * Why this chain cannot publish, or null when it can.
 *
 * `parts` are the further parts only, as `threadPartsFor` returns them. A
 * problem's `part` is 1-based over the whole chain, so the first further part
 * is part 2 — the number the author sees next to it.
 */
export function threadPartsProblem(
  platform: string,
  parts: readonly string[],
  /** The post's own text, the first part, when known: its link counts too. */
  firstText?: string | null,
): ThreadPartsProblem | null {
  if (parts.length === 0) return null;
  if (!supportsThreadChain(platform)) return { kind: 'unsupported' };
  if (parts.length > THREAD_MAX_EXTRA_PARTS) {
    return { kind: 'too_many', max: THREAD_MAX_PARTS, count: parts.length + 1 };
  }
  for (let i = 0; i < parts.length; i++) {
    const v = validateTextForPlatform(platform as Platform, parts[i]);
    if (!v.valid) return { kind: 'too_long', part: i + 2, count: v.characterCount, max: v.maxLength };
  }
  // X bills each post that carries a URL as a link post ($0.20, against the
  // plan's included links). One link per thread keeps a chain at most one
  // link post, counted and paid for like any other (`x-allowance.ts`).
  const linked = [firstText ?? '', ...parts].flatMap((text, i) => (hasLink(text) ? [i + 1] : []));
  if (linked.length > 1) return { kind: 'links', parts: linked };
  return null;
}

/** Whether any post of the chain, the first included, carries a link. */
export function threadHasLink(firstText: string | null | undefined, parts: readonly string[]): boolean {
  return [firstText ?? '', ...parts].some(hasLink);
}

/** The sentence `posts/create` and the publishers refuse with. */
export function threadPartsProblemMessage(platform: string, problem: ThreadPartsProblem): string {
  const name = platform === 'x' ? 'X' : platform.charAt(0).toUpperCase() + platform.slice(1);
  switch (problem.kind) {
    case 'unsupported':
      return `${name} posts cannot be a thread; only X posts can. Remove the thread parts, then schedule it again.`;
    case 'too_many':
      return `A thread can have at most ${problem.max} parts. This one has ${problem.count}. Remove some, then schedule it again.`;
    case 'too_long':
      return `Part ${problem.part} of the thread is ${problem.count} characters. ${name} allows ${problem.max}. Shorten it, then schedule it again.`;
    case 'links':
      return `Parts ${problem.parts.join(', ')} of the thread each carry a link. A thread can carry a link in one of its posts: ${name} bills every post with a link as a link post. Keep one, then schedule it again.`;
  }
}

/**
 * What happened to a chain, stored on the post's `platformStatus[platform]`
 * next to the first part's `postId`.
 *
 * `replyIds` are the platform ids of the parts that went out after the first,
 * in order, so a retry can continue from the last one rather than starting
 * over. When `failedPart` is set the chain stopped there: parts before it are
 * live, it and everything after it are not.
 */
export interface ThreadChainRecord {
  /** Parts in the chain, first part included. */
  total: number;
  replyIds: string[];
  /** 1-based over the whole chain. Absent when every part went out. */
  failedPart?: number;
  errorMessage?: string;
}

/** What a publisher that can post a chain returns. */
export interface PublishResult {
  postId?: string;
  publishedUrl?: string;
  /** Present only when the post had further parts. */
  thread?: ThreadChainRecord;
}

/**
 * Post `parts` as a reply chain under `firstId`.
 *
 * Never throws. The first part is already live when this runs, so the post IS
 * published whatever happens here: a failure stops the chain and is returned,
 * for the caller to record, rather than failing a post that is on the platform.
 */
export async function postReplyChain(
  parts: readonly string[],
  firstId: string,
  postReply: (text: string, replyToId: string) => Promise<string>,
  opts: {
    /** When the publish began. The budget covers media uploads too. Defaults to now. */
    startedAt?: number;
    budgetMs?: number;
    now?: () => number;
  } = {},
): Promise<ThreadChainRecord> {
  const now = opts.now ?? Date.now;
  const deadline = (opts.startedAt ?? now()) + (opts.budgetMs ?? THREAD_CHAIN_TIME_BUDGET_MS);
  const record: ThreadChainRecord = { total: parts.length + 1, replyIds: [] };
  let previous = firstId;

  for (let i = 0; i < parts.length; i++) {
    const partNumber = i + 2;
    if (now() > deadline) {
      record.failedPart = partNumber;
      record.errorMessage = 'Stopped before this part: the thread took too long to publish.';
      return record;
    }
    try {
      const id = await postReply(parts[i], previous);
      if (!id) throw new Error('The platform returned no id for the reply.');
      record.replyIds.push(id);
      previous = id;
    } catch (error) {
      // error-reporting: log-only — the post is live and the failure is
      // recorded on it and counted as `thread_chain_incomplete` by the
      // publish route. A platform refusing a reply is a product outcome.
      record.failedPart = partNumber;
      record.errorMessage = error instanceof Error ? error.message : String(error);
      console.warn(`[thread-chain] part ${partNumber} of ${record.total} failed:`, record.errorMessage);
      return record;
    }
  }
  return record;
}
