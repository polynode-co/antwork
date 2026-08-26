import type { ScheduledPost, SocialAccount } from '@/types/database';

/** A post whose platform could not be established from anything on the document. */
export const UNATTRIBUTED = 'unattributed' as const;

export type ResolvedPlatform = string | typeof UNATTRIBUTED;

/**
 * Which platform a post belongs to.
 *
 * Some posts in production carry no `platform` field at
 * all — legacy documents from before the single-account migration. They are not
 * lost, though: `platformStatus` and `platformMetrics` are both keyed BY
 * platform, and `accountId` resolves to an account that has one. A published
 * post with metrics necessarily has at least one of those.
 *
 * The ladder resolves what it can and refuses to guess the rest. Anything left
 * over is grouped as `unattributed` and kept out of every per-platform figure —
 * attributing it would be a guess, and not guessing is the whole premise of
 * this rebuild.
 *
 * Steps 3 and 4 stay in place after the one-off backfill as a safety net for
 * any document the script could not reach.
 */
export function resolvePostPlatform(
  post: Pick<ScheduledPost, 'platform' | 'accountId' | 'platformMetrics' | 'platformStatus'>,
  accounts: Pick<SocialAccount, 'id' | 'platform'>[],
): ResolvedPlatform {
  // 1. The field, when the post has it.
  if (post.platform) return post.platform;

  // 2. The bound account. Authoritative — it is where `platform` came from
  //    originally at write time.
  if (post.accountId) {
    const account = accounts.find((a) => a.id === post.accountId);
    if (account?.platform) return account.platform;
  }

  // 3. A single metrics key. Only safe when there is exactly one: a legacy
  //    multi-platform post has several, and picking one would invent an
  //    attribution.
  const metricKeys = Object.keys(post.platformMetrics ?? {});
  if (metricKeys.length === 1) return metricKeys[0];

  // 4. A single successful publish. Same one-key rule.
  const succeeded = Object.entries(post.platformStatus ?? {})
    .filter(([, status]) =>
      status === 'success' ||
      (typeof status === 'object' && status !== null && 'status' in status && status.status === 'success'),
    )
    .map(([platform]) => platform);
  if (succeeded.length === 1) return succeeded[0];

  return UNATTRIBUTED;
}

/**
 * Every (post, platform) pair the post contributes to a report.
 *
 * A row per platform, not per post. The current top-posts table sums across
 * `platformMetrics` keys for legacy multi-key documents, which is a
 * cross-platform sum of numbers that measure different things — LinkedIn
 * impressions added to TikTok views. Expanding to one row each keeps them
 * apart.
 */
export function expandPostPlatforms(
  post: Pick<ScheduledPost, 'platform' | 'accountId' | 'platformMetrics' | 'platformStatus'>,
  accounts: Pick<SocialAccount, 'id' | 'platform'>[],
): ResolvedPlatform[] {
  const metricKeys = Object.keys(post.platformMetrics ?? {});
  if (metricKeys.length > 1) return metricKeys;

  return [resolvePostPlatform(post, accounts)];
}
