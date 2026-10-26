import type { SocialAccount } from '@/types/database';
import { LINKEDIN_API_VERSION } from '@/lib/platforms/linkedin/api-version';
import { refreshLinkedInToken } from './token';
import { isTokenExpired } from '../common/token-utils';
import {
  MetricsUnavailableError,
  unreadablePost,
  type CumulativeMetricField,
  type MetricsFetchContext,
  type MetricsFetchResult,
} from '../common/metrics-fetch';

const LINKEDIN_HEADERS = {
  'X-Restli-Protocol-Version': '2.0.0',
  'LinkedIn-Version': LINKEDIN_API_VERSION,
};

/**
 * Fetch engagement metrics for a published LinkedIn post.
 *
 * For personal accounts:
 *   - memberCreatorPostAnalytics API (r_member_postAnalytics)
 *     → REACTION, COMMENT, IMPRESSION, RESHARE on every read
 *     → MEMBERS_REACHED, POST_SAVE, LINK_CLICKS, FOLLOWER_GAINED_FROM_CONTENT,
 *       PROFILE_VIEW_FROM_CONTENT on the first read of each UTC day
 *
 * For organization accounts:
 *   - organizationalEntityShareStatistics (r_organization_social)
 *     → impressions, unique impressions, clicks, shares, likes, comments
 */
export async function fetchLinkedInMetrics(
  account: SocialAccount,
  platformPostId: string,
  context: MetricsFetchContext = {},
): Promise<MetricsFetchResult> {
  // Refresh token if needed
  if (isTokenExpired(account, 5) && account.refreshToken) {
    try {
      await refreshLinkedInToken(account);
    } catch (error) {
      // error-reporting: log-only — a stale metric is preferable to a failed
      // read; the publish path refreshes properly
      console.warn(`LinkedIn token refresh failed for metrics fetch:`, error);
    }
  }

  if (!account.accessToken) {
    throw new Error(`No LinkedIn access token found for account: ${account.accountName}`);
  }

  const headers: Record<string, string> = {
    'Authorization': `Bearer ${account.accessToken}`,
    ...LINKEDIN_HEADERS,
  };

  if (account.accountType === 'organization') {
    return fetchOrgMetrics(account, platformPostId, headers);
  }

  return fetchMemberMetrics(platformPostId, headers, context);
}

/** Read on every refresh: the counters that move fastest. */
const CORE_QUERIES = [
  ['REACTION', 'likes'],
  ['COMMENT', 'comments'],
  ['IMPRESSION', 'impressions'],
  ['RESHARE', 'shares'],
] as const satisfies ReadonlyArray<readonly [string, CumulativeMetricField]>;

/**
 * Read once per UTC day.
 *
 * The endpoint takes ONE `queryType` per request, so each of these is another
 * call against the ~500/day member analytics budget the refresh tiers were
 * built around (`refresh-cadence.ts`). The daily rollup books one delta per
 * day, so reading these more often than daily buys no resolution anywhere in
 * the product; daily is the cheapest cadence that loses nothing. A post in its
 * first two days is read four times a day for the core four and once for
 * these; a post read daily or every three days gets both on every read.
 *
 * All five need LinkedIn-Version 202604 or later.
 * https://learn.microsoft.com/en-us/linkedin/marketing/community-management/members/post-statistics
 */
const DAILY_QUERIES = [
  ['MEMBERS_REACHED', 'reach'],
  ['POST_SAVE', 'saves'],
  ['LINK_CLICKS', 'linkClicks'],
  ['FOLLOWER_GAINED_FROM_CONTENT', 'follows'],
  ['PROFILE_VIEW_FROM_CONTENT', 'profileVisits'],
] as const satisfies ReadonlyArray<readonly [string, CumulativeMetricField]>;

/**
 * Whether this read should include the once-a-day queries: it is the post's
 * first read, or the first of its UTC day. Keyed on the day alone, not on
 * whether a value is stored, so a query LinkedIn keeps refusing for one post
 * costs five requests a day rather than five on every tick.
 */
export function wantsDailyQueries(context: MetricsFetchContext): boolean {
  const previous = context.previous;
  if (!previous?.fetchedAt) return true;
  const now = context.now ?? new Date();
  return previous.fetchedAt.toISOString().slice(0, 10) !== now.toISOString().slice(0, 10);
}

/**
 * Fetch metrics for personal accounts using memberCreatorPostAnalytics.
 * Requires r_member_postAnalytics scope.
 */
async function fetchMemberMetrics(
  platformPostId: string,
  headers: Record<string, string>,
  context: MetricsFetchContext,
): Promise<MetricsFetchResult> {
  // Determine entity parameter format based on URN type
  const entityParam = platformPostId.includes('ugcPost')
    ? `(ugc:${encodeURIComponent(platformPostId)})`
    : `(share:${encodeURIComponent(platformPostId)})`;

  const baseUrl = `https://api.linkedin.com/rest/memberCreatorPostAnalytics?q=entity&entity=${entityParam}&aggregation=TOTAL`;

  const queries: ReadonlyArray<readonly [string, CumulativeMetricField]> = wantsDailyQueries(context)
    ? [...CORE_QUERIES, ...DAILY_QUERIES]
    : CORE_QUERIES;

  const responses = await Promise.all(
    queries.map(([queryType]) => fetch(`${baseUrl}&queryType=${queryType}`, { method: 'GET', headers })),
  );

  // A non-OK response tells us nothing about the real count. Returning 0 here
  // would drive lifetime counters *down*: a single rate-limited IMPRESSION
  // query would write "0 impressions" over the post's real count, and the next
  // day's rollup would re-count the whole lifetime as one day. Report the
  // field as unreadable instead and let the caller carry the last known value.
  //
  // An empty `elements` on a 200 is how one query says "none of this" — a post
  // with no reshares yet — so on its own it is a real 0. Empty on ALL FOUR core
  // queries, including impressions, is a post LinkedIn no longer returns: such
  // a post read 0 on every field for 30 days.
  const parseCount = async (res: Response): Promise<{ count: number | null; empty: boolean }> => {
    if (!res.ok) {
      console.warn(`LinkedIn member analytics query failed (${res.status}) for ${platformPostId}`);
      return { count: null, empty: false };
    }
    const data = await res.json() as { elements?: Array<{ count?: number }> };
    const count = data.elements?.[0]?.count;
    if (typeof count === 'number') return { count, empty: false };
    return { count: 0, empty: true };
  };

  const parsed = await Promise.all(responses.map(parseCount));
  const read = new Map<CumulativeMetricField, number | null>();
  queries.forEach(([, field], i) => read.set(field, parsed[i].count));

  const coreEmpty = CORE_QUERIES.filter((_, i) => parsed[i].empty).length;
  if (coreEmpty === CORE_QUERIES.length) return unreadablePost('not_found');

  const unavailable: CumulativeMetricField[] = [];
  for (const [field, value] of read) if (value === null) unavailable.push(field);

  // Every core sub-query failed — treat the whole read as a failure rather
  // than handing back an all-zero row.
  if (CORE_QUERIES.every(([, field]) => read.get(field) === null)) {
    throw new MetricsUnavailableError('linkedin', responses[0].status, 'all member analytics queries failed');
  }

  const result: MetricsFetchResult = {
    likes: read.get('likes') ?? 0,
    comments: read.get('comments') ?? 0,
    shares: read.get('shares') ?? 0,
    impressions: read.get('impressions') ?? 0,
    // A personal profile has no click analytics. This 0 is dropped by the
    // guard via the capability table ('linkedin:personal') and shown as a dash
    // rather than as "nobody clicked".
    clicks: 0,
    // LinkedIn is one of only two sources of TRUE impressions (X with elevated
    // scope is the other). Everything else in the product reports views or
    // reach under the same field name. MEMBERS_REACHED is distinct members.
    basis: { impressions: 'impressions', reach: 'reach' },
    ...(unavailable.length ? { unavailable } : {}),
  };
  // Left absent, not 0, on a read that skipped them: the guard then carries
  // the stored value forward without calling the read degraded.
  for (const [, field] of DAILY_QUERIES) {
    const value = read.get(field);
    if (typeof value === 'number') result[field] = value;
  }
  return result;
}

/**
 * Fetch metrics for organization accounts using organizationalEntityShareStatistics.
 * Requires r_organization_social scope.
 */
async function fetchOrgMetrics(
  account: SocialAccount,
  platformPostId: string,
  headers: Record<string, string>
): Promise<MetricsFetchResult> {
  const encodedUrn = encodeURIComponent(platformPostId);
  const orgUrn = encodeURIComponent(`urn:li:organization:${account.accountId}`);

  const paramName = platformPostId.includes('ugcPost') ? 'ugcPosts' : 'shares';
  const statsUrl = `https://api.linkedin.com/rest/organizationalEntityShareStatistics?q=organizationalEntity&organizationalEntity=${orgUrn}&${paramName}=List(${encodedUrn})`;

  const statsResponse = await fetch(statsUrl, { method: 'GET', headers });

  if (!statsResponse.ok) {
    const errorText = await statsResponse.text();
    // The share is gone, or this organization did not post it: no later tick
    // can read it, so it is an unreadable post rather than a failed run.
    if (statsResponse.status === 400 && errorText.includes('Unable to get activityIds')) {
      return unreadablePost('not_found');
    }
    throw new Error(`LinkedIn org stats API error (${statsResponse.status}): ${errorText}`);
  }

  const statsData = await statsResponse.json() as {
    elements?: Array<{
      totalShareStatistics?: {
        impressionCount?: number;
        uniqueImpressionsCount?: number;
        clickCount?: number;
        shareCount?: number;
        likeCount?: number;
        commentCount?: number;
      };
    }>;
  };

  const stats = statsData.elements?.[0]?.totalShareStatistics;
  // No element: the post was deleted, or belongs to a different organization
  // than this token's. Either way nothing was measured.
  if (!stats) return unreadablePost('not_found');

  return {
    likes: stats?.likeCount ?? 0,
    comments: stats?.commentCount ?? 0,
    shares: stats?.shareCount ?? 0,
    impressions: stats?.impressionCount ?? 0,
    clicks: stats?.clickCount ?? 0,
    // Distinct members who saw it. Only when present: LinkedIn's own sample
    // responses for a per-share query leave it out, and its absence is not a
    // zero.
    // https://learn.microsoft.com/en-us/linkedin/marketing/community-management/organizations/share-statistics
    ...(typeof stats.uniqueImpressionsCount === 'number' ? { reach: stats.uniqueImpressionsCount } : {}),
    basis: { impressions: 'impressions', reach: 'reach' },
  };
}
