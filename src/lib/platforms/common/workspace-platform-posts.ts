import { fetchPlatformPosts, fetchUnsupportedReason } from '@/lib/platforms/common/fetch-platform-posts';
import { tokenCanPublish } from '@/lib/socials/account-attention';
import { workspaceSocialAccountsForAgent } from '@/lib/workspaces/agent-workspace-reads';
import { reportServerError } from '@/lib/server-error-reporting';
import { log } from '@/lib/log';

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
 * others: one expired grant must not hide three healthy accounts.
 */

type Doc = Record<string, unknown>;

export type WorkspacePlatformPosts =
  | { ok: false; message: string }
  | {
      ok: true;
      entries: Doc[];
      totalPosts: number;
      /** The workspace's active accounts (`workspaceSocialAccountsForAgent`), avatars unsigned. */
      accounts: Doc[];
    };

export async function fetchWorkspacePlatformPosts(
  workspaceId: string,
  { platform, accountId, maxPosts }: { platform?: string; accountId?: string; maxPosts: number }
): Promise<WorkspacePlatformPosts> {
  const accounts = await workspaceSocialAccountsForAgent(workspaceId);
  let targets = accounts;
  if (platform) targets = targets.filter((a) => a.platform === platform);
  if (accountId) targets = targets.filter((a) => a.id === accountId);

  if (!targets.length) {
    if (accountId) return { ok: false, message: `No connected account found with id ${accountId}.` };
    if (platform) return { ok: false, message: `No connected ${platform} account found.` };
    return { ok: false, message: 'No social accounts connected.' };
  }

  const read = async (account: Doc): Promise<unknown[]> => {
    const id = String(account.id ?? '');
    if (!id || !tokenCanPublish(account.tokenHealthStatus as string | undefined)) return [];
    try {
      const outcome = await fetchPlatformPosts({ workspaceId, accountId: id, platform: String(account.platform), maxPosts });
      if (outcome.ok) return outcome.posts;
      // error-reporting: log-only — the account changed between the two reads
      // (disconnected, moved); its entry comes back empty.
      log.warn('[platform-posts] account not readable', { platform: account.platform, reason: outcome.reason });
      return [];
    } catch (error) {
      // A platform read that threw: reported, as the per-account route it
      // replaces reported it, and the other accounts still answer.
      await reportServerError(error, 'platform_posts.fetch', { workspaceId, platform: account.platform });
      return [];
    }
  };

  const unsupported = targets.map((a) => fetchUnsupportedReason(a));
  const posts = await Promise.all(targets.map((a, i) => (unsupported[i] ? Promise.resolve([]) : read(a))));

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
      entry.posts = posts[i];
      entry.postCount = posts[i].length;
      totalPosts += posts[i].length;
    }
    return entry;
  });

  return { ok: true, entries, totalPosts, accounts };
}
