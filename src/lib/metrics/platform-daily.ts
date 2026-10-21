import { getAdminDb } from '@/lib/firebase-admin';
import type { SocialAccount } from '@/types/database';
import type { PlatformDaily } from '@/lib/platforms/common/daily';
import {
  fetchLinkedInMemberDailyImpressions,
  fetchLinkedInOrgDailyImpressions,
} from '@/lib/platforms/linkedin/member-daily';
import { fetchFacebookPageDailyViews } from '@/lib/platforms/facebook/daily';
import { fetchInstagramDailyReach } from '@/lib/platforms/instagram/daily';
import { fetchPinterestDailyImpressions } from '@/lib/platforms/pinterest/daily';

/**
 * Daily figures straight from the platform, for the accounts that have one.
 *
 *   linkedin   profiles: impressions (member `me` finder)
 *              pages:    impressions (organizationalEntityShareStatistics)
 *   facebook   page views (`page_media_view`)
 *   instagram  reach (its daily views series does not exist)
 *   pinterest  impressions, last 90 days
 *
 * Engagement by day, where the same read carries it (`engagement`):
 *
 *   linkedin   reactions + comments + reshares (profiles), likes + comments +
 *              shares (pages)
 *   facebook   post engagements (`page_post_engagements`, includes clicks)
 *   pinterest  saves
 *
 * Instagram has no daily engagement series (likes, comments and shares are
 * range totals only), so its engagement stays estimated even though its reach
 * is exact.
 *
 * Not here, and estimated from snapshots instead: Threads (its account-level
 * `views` counts PROFILE views, not post views), TikTok and X (no daily
 * account figure on our API access), YouTube (needs the YouTube Analytics
 * scope, which a channel may not have granted).
 *
 * `exactFrom` maps each account that answered to the first day it answered
 * for, and `exactEngagementFrom` the same for engagement. The snapshot estimate
 * leaves that account out from that day on, so it
 * is never counted twice, and still covers the days the platform cannot
 * reach back to. An account whose read fails is not in the map and falls back
 * to the estimate entirely.
 *
 * Cached per (account, window) for a few hours in this instance's memory: a
 * finished day's figure does not change, and the page refetches on every
 * filter change.
 */
const CACHE_TTL_MS = 3 * 60 * 60 * 1000;
const CACHE_MAX = 500;
const cache = new Map<string, { at: number; daily: PlatformDaily }>();

const SUPPORTED = ['linkedin', 'facebook', 'instagram', 'pinterest'] as const;

type Fetcher = (account: SocialAccount, window: { fromKey: string; toKey: string }) => Promise<PlatformDaily>;

function fetcherFor(account: SocialAccount): Fetcher | null {
  switch (account.platform) {
    case 'linkedin':
      return account.accountType === 'organization'
        ? fetchLinkedInOrgDailyImpressions
        : fetchLinkedInMemberDailyImpressions;
    case 'facebook':
      return fetchFacebookPageDailyViews;
    case 'instagram':
      return fetchInstagramDailyReach;
    case 'pinterest':
      return fetchPinterestDailyImpressions;
    default:
      return null;
  }
}

export interface PlatformDailyResult {
  /** One entry per account that answered, with its platform. */
  series: Array<{
    accountId: string;
    platform: string;
    series: Map<string, number>;
    engagement?: Map<string, number>;
  }>;
  exactFrom: Map<string, string>;
  exactEngagementFrom: Map<string, string>;
}

export async function loadPlatformDaily(
  workspaceId: string,
  window: { fromKey: string; toKey: string },
  filters: { platform?: string; accountId?: string } = {}
): Promise<PlatformDailyResult> {
  const empty: PlatformDailyResult = { series: [], exactFrom: new Map(), exactEngagementFrom: new Map() };
  const platforms = filters.platform && !filters.accountId
    ? SUPPORTED.filter((p) => p === filters.platform)
    : [...SUPPORTED];
  if (platforms.length === 0) return empty;

  const snap = await getAdminDb()
    .collection('social_accounts')
    .where('workspaceId', '==', workspaceId)
    .where('isActive', '==', true)
    .get();

  const accounts = snap.docs
    .map((doc) => {
      const data = doc.data();
      return { id: doc.id, ...data, expiresAt: data.expiresAt?.toDate?.() } as SocialAccount;
    })
    .filter((a) => (platforms as readonly string[]).includes(a.platform))
    .filter((a) => !filters.accountId || a.id === filters.accountId);

  const results = await Promise.all(
    accounts.map(async (account) => {
      const fetcher = fetcherFor(account);
      if (!fetcher) return null;
      const key = `${account.id}:${window.fromKey}:${window.toKey}`;
      const hit = cache.get(key);
      if (hit && Date.now() - hit.at < CACHE_TTL_MS) return { account, daily: hit.daily };
      try {
        const daily = await fetcher(account, window);
        if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value as string);
        cache.set(key, { at: Date.now(), daily });
        return { account, daily };
      } catch (error) {
        // error-reporting: log-only — a revoked token or missing permission;
        // this account falls back to the snapshot estimate on the same chart
        console.warn(`[analytics] ${account.platform} daily figures unavailable for ${account.id}:`, error);
        return null;
      }
    })
  );

  const out: PlatformDailyResult = { series: [], exactFrom: new Map(), exactEngagementFrom: new Map() };
  for (const r of results) {
    if (!r) continue;
    out.series.push({
      accountId: r.account.id,
      platform: r.account.platform,
      series: r.daily.series,
      engagement: r.daily.engagement,
    });
    out.exactFrom.set(r.account.id, r.daily.fromKey);
    if (r.daily.engagement) out.exactEngagementFrom.set(r.account.id, r.daily.fromKey);
  }
  return out;
}
