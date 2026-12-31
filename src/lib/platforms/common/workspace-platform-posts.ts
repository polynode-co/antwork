import {
  decodePostsCursor,
  fetchPlatformPosts,
  fetchUnsupportedReason,
  INVALID_CURSOR_MESSAGE,
  publishedRowCount,
} from '@/lib/platforms/common/fetch-platform-posts';
import { tokenCanPublish } from '@/lib/socials/account-attention';
import { workspaceSocialAccountsForAgent } from '@/lib/workspaces/agent-workspace-reads';
import { reportServerError } from '@/lib/server-error-reporting';
import { log } from '@/lib/log';
import { noConnectedAccount } from '@/lib/connections/no-connected-account';
import { closestAccount, didYouMeanSentence } from '@/lib/connections/closest-account';

/**
 * MCP `fetch_platform_posts`: a workspace's accounts read back from their
 * platforms, one entry per account, so two LinkedIn accounts come back side
 * by side. Each account is `fetchPlatformPosts`, the read
 * `POST /api/v1/accounts/{id}/platform-posts:fetch` makes for one account,
 * after the same rules: a LinkedIn personal profile cannot be read
 * (`fetchUnsupportedReason`), and an account whose token cannot publish is not
 * asked. Until 2026-10-24 the agent selected the accounts and merged the
 * answers itself (`fetch_platform_posts` / `_fetch_recent_posts_for_platforms`
 * in `server.py`), kept here to its exact output
 * (`test/fixtures/platform-posts-contract.json`).
 *
 * An account whose read fails comes back with no posts rather than failing the
 * others: one expired grant must not hide three healthy accounts. It also
 * carries `fetchError` (`reason`, `message`), because an empty list alone said
 * "this account posts nothing": on 2026-11-06 an AI told a user their X
 * account had no posts after it had published 15 that day, when the read had
 * failed. A read served from the week-long X copy carries `cachedAt`.
 *
 * An Instagram or TikTok entry carries `nextCursor` while the account has
 * older posts. `cursor` (one of those) reads that one account's next page:
 * the cursor names its account, so `accountId` may be left out (#3366).
 */

type Doc = Record<string, unknown>;

/** Why an account's entry has no posts when it was not read. */
export type FetchError = {
  reason: 'reconnect_required' | 'platform_error' | 'not_readable' | 'read_failed';
  message: string;
};

type Read = { posts: unknown[]; fetchError?: FetchError; cachedAt?: string; nextCursor?: string };

/**
 * A read that never got an HTTP answer: undici's `TypeError: fetch failed`
 * (its `cause` names the connect timeout, reset or DNS failure) or a request
 * that timed out. #3426: users' reads hit a 10 s
 * connect timeout to Meta and each filed an `$exception`.
 */
function isPlatformUnreachable(error: unknown): boolean {
  if (error instanceof TypeError && /fetch failed/i.test(error.message)) return true;
  const name = (error as { name?: unknown } | null)?.name;
  return name === 'TimeoutError' || name === 'AbortError';
}

/**
 * How long one account's read may take before its entry says it did not
 * answer. Under the agent's 25 s for the whole call
 * (`nextjs_client.platform_posts`), so one slow account never costs the
 * others their posts.
 */
export const ACCOUNT_READ_TIMEOUT_MS = 20_000;

/** `promise`, or a `TimeoutError` (`isPlatformUnreachable`) once `ms` have passed. */
function withinTime<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new DOMException(`no answer after ${ms} ms`, 'TimeoutError')), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

function errorText(error: unknown): string {
  const cause = (error as { cause?: { code?: unknown; message?: unknown } } | null)?.cause;
  const base = error instanceof Error ? error.message : String(error);
  return cause ? `${base} (${String(cause.code ?? cause.message ?? '')})` : base;
}

export type WorkspacePlatformPosts =
  /**
   * `refusal`: a platform with no account, the `no_connected_account` answer get_post_context gives.
   * `code: 'invalid_cursor'`: a cursor no read of the selected account returned.
   */
  | { ok: false; message: string; refusal?: Doc; code?: 'invalid_cursor' }
  | {
      ok: true;
      entries: Doc[];
      totalPosts: number;
      /** The workspace's active accounts (`workspaceSocialAccountsForAgent`), avatars unsigned. */
      accounts: Doc[];
    };

export async function fetchWorkspacePlatformPosts(
  workspaceId: string,
  {
    platform,
    accountId,
    maxPosts,
    actorId,
    cursor,
  }: { platform?: string; accountId?: string; maxPosts: number; actorId: string; cursor?: string }
): Promise<WorkspacePlatformPosts> {
  if (cursor !== undefined) {
    // A cursor continues one account: it names it, and any account or
    // platform sent beside it must be that one.
    const decoded = decodePostsCursor(cursor);
    if (!decoded || (accountId && accountId !== decoded.accountId) || (platform && platform !== decoded.platform)) {
      return { ok: false, code: 'invalid_cursor', message: INVALID_CURSOR_MESSAGE };
    }
    accountId = decoded.accountId;
    platform = decoded.platform;
  }
  const accounts = await workspaceSocialAccountsForAgent(workspaceId);
  let targets = accounts;
  if (platform) targets = targets.filter((a) => a.platform === platform);
  if (accountId) targets = targets.filter((a) => a.id === accountId);

  if (!targets.length) {
    if (accountId) {
      return {
        ok: false,
        message: `No connected account found with id ${accountId}. Call list_social_accounts for this workspace's account ids.${didYouMeanSentence(closestAccount(accountId, accounts as Array<{ id: string }>))}`,
      };
    }
    if (platform) {
      // "No connected pinterest account found." can read as "Antwork cannot
      // read Pinterest": say what is connected and hand over the connect link.
      const refusal = await noConnectedAccount(workspaceId, actorId, platform, 'read');
      return { ok: false, message: String(refusal.message), refusal };
    }
    return { ok: false, message: 'No social accounts connected.' };
  }

  const read = async (account: Doc): Promise<Read> => {
    const id = String(account.id ?? '');
    if (!id || !tokenCanPublish(account.tokenHealthStatus as string | undefined)) {
      return {
        posts: [],
        fetchError: {
          reason: 'reconnect_required',
          message: 'Not read: this account needs reconnecting in Antwork before its posts can be read.',
        },
      };
    }
    try {
      const outcome = await withinTime(
        fetchPlatformPosts({
          workspaceId,
          accountId: id,
          platform: String(account.platform),
          maxPosts,
          ...(cursor !== undefined ? { cursor } : {}),
        }),
        ACCOUNT_READ_TIMEOUT_MS
      );
      if (outcome.ok) {
        return {
          posts: outcome.posts,
          ...(outcome.fetchedAt ? { cachedAt: outcome.fetchedAt } : {}),
          ...(outcome.nextCursor ? { nextCursor: outcome.nextCursor } : {}),
        };
      }
      if (outcome.reason === 'platform_error') {
        // error-reporting: log-only — the platform refused the read; the entry says so.
        log.warn('[platform-posts] platform refused the read', { platform: account.platform, status: outcome.status });
        return { posts: [], fetchError: { reason: 'platform_error', message: outcome.message } };
      }
      if (outcome.reason === 'reconnect_required') {
        // error-reporting: log-only — the platform refused the account's
        // sign-in for good (#3433); only a reconnect fixes it, and the entry says so.
        log.warn('[platform-posts] account needs reconnecting', { platform: account.platform });
        return { posts: [], fetchError: { reason: 'reconnect_required', message: outcome.message } };
      }
      // error-reporting: log-only — the account changed between the two reads
      // (disconnected, moved); its entry comes back empty.
      log.warn('[platform-posts] account not readable', { platform: account.platform, reason: outcome.reason });
      return { posts: [], fetchError: { reason: 'not_readable', message: `Not read: ${outcome.message}.` } };
    } catch (error) {
      if (isPlatformUnreachable(error)) {
        // error-reporting: log-only — the platform did not answer (connect
        // timeout, reset, DNS); nothing of ours to change, and a retry reads it.
        log.warn('[platform-posts] platform unreachable', { platform: account.platform, error: errorText(error) });
        return {
          posts: [],
          fetchError: {
            reason: 'platform_error',
            message: `Not read: ${String(account.platform)} did not answer in time. This is not an empty account; try again in a minute.`,
          },
        };
      }
      // A platform read that threw: reported, as the per-account route it
      // replaces reported it, and the other accounts still answer.
      await reportServerError(error, 'platform_posts.fetch', { workspaceId, platform: account.platform });
      return {
        posts: [],
        fetchError: { reason: 'read_failed', message: 'The read failed on our side. This is not an empty account; try again later.' },
      };
    }
  };

  const unsupported = targets.map((a) => fetchUnsupportedReason(a));
  const reads = await Promise.all(targets.map((a, i) => (unsupported[i] ? Promise.resolve<Read>({ posts: [] }) : read(a))));

  let totalPosts = 0;
  const entries = targets.map((account, i) => {
    const entry: Doc = {
      accountId: account.id ?? '',
      platform: account.platform ?? '',
      accountName: account.accountName ?? '',
      accountHandle: account.accountHandle ?? '',
    };
    const reason = unsupported[i];
    if (reason) {
      entry.unsupported = true;
      entry.unsupportedReason = reason;
      entry.posts = [];
      entry.postCount = 0;
    } else {
      const { posts, fetchError, cachedAt, nextCursor } = reads[i];
      entry.posts = posts;
      // Published posts only: a YouTube video scheduled in Studio is listed
      // (`scheduled: true`) and counted apart.
      const published = publishedRowCount(posts);
      entry.postCount = published;
      if (posts.length > published) entry.scheduledCount = posts.length - published;
      totalPosts += published;
      if (fetchError) entry.fetchError = fetchError;
      if (cachedAt) entry.cachedAt = cachedAt;
      if (nextCursor) entry.nextCursor = nextCursor;
    }
    return entry;
  });

  return { ok: true, entries, totalPosts, accounts };
}
