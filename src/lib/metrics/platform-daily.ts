import { getAdminDb } from '@/lib/firebase-admin';
import type { SocialAccount } from '@/types/database';
import { fetchLinkedInMemberDailyImpressions } from '@/lib/platforms/linkedin/member-daily';

/**
 * Daily impressions straight from the platform, for the accounts that have one.
 *
 * Today that is LinkedIn personal profiles only. The accounts that answered
 * are returned in `exactAccountIds` so the snapshot estimate leaves them out —
 * counting a profile from both sources would double it. An account whose
 * read fails is simply not in the set, and falls back to the estimate.
 *
 * Cached per (account, window) for a few hours in this instance's memory.
 * LinkedIn's figure for a finished day does not change, and the analytics page
 * re-renders on every filter change; without the cache each click is another
 * LinkedIn call per profile.
 */
const CACHE_TTL_MS = 3 * 60 * 60 * 1000;
const CACHE_MAX = 500;
const cache = new Map<string, { at: number; series: Map<string, number> }>();

export async function loadPlatformDaily(
  workspaceId: string,
  window: { fromKey: string; toKey: string },
  filters: { platform?: string; accountId?: string } = {}
): Promise<{ series: Array<Map<string, number>>; exactAccountIds: Set<string> }> {
  const empty = { series: [], exactAccountIds: new Set<string>() };
  if (filters.platform && filters.platform !== 'linkedin' && !filters.accountId) return empty;

  const snap = await getAdminDb()
    .collection('social_accounts')
    .where('workspaceId', '==', workspaceId)
    .where('platform', '==', 'linkedin')
    .where('isActive', '==', true)
    .get();

  const accounts = snap.docs
    .map((doc) => {
      const data = doc.data();
      return { id: doc.id, ...data, expiresAt: data.expiresAt?.toDate?.() } as SocialAccount;
    })
    .filter((a) => a.accountType !== 'organization')
    .filter((a) => !filters.accountId || a.id === filters.accountId);

  const results = await Promise.all(
    accounts.map(async (account) => {
      const key = `${account.id}:${window.fromKey}:${window.toKey}`;
      const hit = cache.get(key);
      if (hit && Date.now() - hit.at < CACHE_TTL_MS) return { id: account.id, series: hit.series };
      try {
        const series = await fetchLinkedInMemberDailyImpressions(account, window);
        if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value as string);
        cache.set(key, { at: Date.now(), series });
        return { id: account.id, series };
      } catch (error) {
        // error-reporting: log-only — a revoked token or missing scope; this
        // account falls back to the snapshot estimate on the same chart
        console.warn(`[analytics] LinkedIn daily impressions unavailable for ${account.id}:`, error);
        return null;
      }
    })
  );

  const ok = results.filter((r): r is { id: string; series: Map<string, number> } => r !== null);
  return { series: ok.map((r) => r.series), exactAccountIds: new Set(ok.map((r) => r.id)) };
}
