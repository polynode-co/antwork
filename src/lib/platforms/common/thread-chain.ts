/**
 * Thread chains: one post published as a sequence on X or Threads.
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

/** The platforms whose publisher can post a chain. */
export const THREAD_CHAIN_PLATFORMS = ['x', 'threads'] as const;

/**
 * The longest chain, first part included.
 *
 * Every part is a separate create call, and both platforms rate-limit post
 * creation per user (X also per app, by API tier). A chain spends that budget
 * in one burst, so it is capped. 25 is long for a thread, and it keeps the
 * Threads chain (container, status poll, publish, per part) well inside the
 * publish route's 900s Cloud Run budget.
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
 * Built, but switched off until the platform grants what replies need. Threads
 * answers a `reply_to_id` only with `threads_manage_replies`, which the connect
 * flow does not request yet, so every chain would post
 * part 1 and fail at part 2. Remove an entry once its permission is requested,
 * approved and users have reconnected.
 */
const AWAITING_PERMISSION: readonly string[] = ['threads'];

export function supportsThreadChain(platform: string | null | undefined): boolean {
  const name = (platform ?? '').toLowerCase();
  return (THREAD_CHAIN_PLATFORMS as readonly string[]).includes(name) && !AWAITING_PERMISSION.includes(name);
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
  | { kind: 'too_many'; max: number; count: number }
  | { kind: 'too_long'; part: number; count: number; max: number };

/**
 * Why this chain cannot publish, or null when it can.
 *
 * `parts` are the further parts only, as `threadPartsFor` returns them. A
 * problem's `part` is 1-based over the whole chain, so the first further part
 * is part 2 — the number the author sees next to it.
 */
export function threadPartsProblem(platform: string, parts: readonly string[]): ThreadPartsProblem | null {
  if (parts.length === 0) return null;
  if (!supportsThreadChain(platform)) return { kind: 'unsupported' };
  if (parts.length > THREAD_MAX_EXTRA_PARTS) {
    return { kind: 'too_many', max: THREAD_MAX_PARTS, count: parts.length + 1 };
  }
  for (let i = 0; i < parts.length; i++) {
    const v = validateTextForPlatform(platform as Platform, parts[i]);
    if (!v.valid) return { kind: 'too_long', part: i + 2, count: v.characterCount, max: v.maxLength };
  }
  return null;
}

/** The sentence `posts/create` and the publishers refuse with. */
export function threadPartsProblemMessage(platform: string, problem: ThreadPartsProblem): string {
  const name = platform === 'x' ? 'X' : platform.charAt(0).toUpperCase() + platform.slice(1);
  switch (problem.kind) {
    case 'unsupported':
      return `${name} cannot publish a thread. Remove the extra thread parts, then schedule it again.`;
    case 'too_many':
      return `A thread can have at most ${problem.max} parts. This one has ${problem.count}. Remove some, then schedule it again.`;
    case 'too_long':
      return `Part ${problem.part} of the thread is ${problem.count} characters. ${name} allows ${problem.max}. Shorten it, then schedule it again.`;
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
