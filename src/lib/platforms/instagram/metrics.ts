import type { SocialAccount } from '@/types/database';
import { unreadablePost, type CumulativeMetricField, type MetricsFetchResult } from '../common/metrics-fetch';
import { refreshInstagramToken } from './token';
import { isInstagramTokenExpired } from './token';
import { instagramGraphHost } from './graph-host';

/**
 * One version constant, used by both calls.
 *
 * Both URLs inlined `v18.0` while every other Meta call in the repo is on
 * v21.0, and that drift leaves a call on a metric Meta has retired.
 * Instagram insights specifically needs to be past v22: `impressions` was
 * deprecated for Feed/Reels/Story media created after 2024-07-02 and removed
 * outright on v22+, replaced by `views`. So this deliberately runs ahead of the
 * Facebook calls rather than matching them — pinned here, in one place, so the
 * next drift is a one-line change instead of a hunt.
 */
const IG_API_VERSION = 'v23.0';

/**
 * Insights metrics worth asking for, by media type.
 *
 * Stories expose a much smaller set and 400 on the rest, which is why the old
 * code swallowed every insights failure wholesale. Asking for the right list
 * per type means a failure now means something.
 */
/*
 * Per Meta's media-insights reference, by media product type:
 *   follows, profile_visits         FEED and STORY, not REELS
 *   ig_reels_video_view_total_time  REELS only
 *   saved                           FEED and REELS, not STORY
 * https://developers.facebook.com/docs/instagram-platform/reference/instagram-media/insights
 *
 * `media_product_type` is what the kind is keyed on when Graph returns it;
 * IMAGE and CAROUSEL_ALBUM are the `media_type` fallback and are always feed
 * posts. VIDEO on its own could be a feed video or a reel, so it asks only for
 * what both have.
 */
const INSIGHTS_BY_MEDIA_TYPE: Record<string, string[]> = {
  STORY: ['views', 'reach', 'replies', 'follows', 'profile_visits'],
  REELS: ['views', 'reach', 'saved', 'shares', 'ig_reels_video_view_total_time'],
  FEED: ['views', 'reach', 'saved', 'shares', 'follows', 'profile_visits'],
  VIDEO: ['views', 'reach', 'saved', 'shares'],
  IMAGE: ['views', 'reach', 'saved', 'shares', 'follows', 'profile_visits'],
  CAROUSEL_ALBUM: ['views', 'reach', 'saved', 'shares', 'follows', 'profile_visits'],
};

const DEFAULT_INSIGHTS = ['views', 'reach', 'saved', 'shares'];

/**
 * Fields a media kind cannot have, so the read model shows "not available for
 * this type" rather than a counter it failed to fetch. Only the kinds whose
 * answer is certain; VIDEO and unknown kinds name nothing.
 */
const INAPPLICABLE_BY_MEDIA_TYPE: Record<string, CumulativeMetricField[]> = {
  STORY: ['watchTimeSeconds'],
  REELS: ['follows', 'profileVisits'],
  FEED: ['watchTimeSeconds'],
  IMAGE: ['watchTimeSeconds'],
  CAROUSEL_ALBUM: ['watchTimeSeconds'],
};

/** Insights metric name -> the field we store it in. */
const INSIGHT_TO_FIELD: Record<string, CumulativeMetricField> = {
  // `views` is Instagram's replacement for the retired `impressions`. It is a
  // different quantity, so it is reported with `basis: 'views'` and labelled
  // "Views" rather than being quietly slotted into an impressions column.
  views: 'impressions',
  reach: 'reach',
  saved: 'saves',
  shares: 'shares',
  follows: 'follows',
  profile_visits: 'profileVisits',
  ig_reels_video_view_total_time: 'watchTimeSeconds',
  // `replies` (stories) is requested and deliberately NOT mapped: a story reply
  // is a private DM to the author, not a public comment, and storing it as
  // `comments` would put DMs in the engagement total.
};

/**
 * Reel watch time is read as milliseconds. Meta's reference does not state the
 * unit (checked 2026-10-20); milliseconds is what third-party documentation of
 * the same field gives. Not yet confirmed against a live value: check one
 * reel's number against Instagram's own app.
 */
const MS_PER_SECOND = 1000;
const toStoredValue = (metric: string, value: number): number =>
  metric === 'ig_reels_video_view_total_time' ? Math.round(value / MS_PER_SECOND) : value;

/**
 * A media read that cannot succeed on any later tick, as an unreadable post.
 *
 * - code 100 / subcode 33, "Object with ID … does not exist": the post was
 *   deleted on Instagram, the story expired, or the account is gone.
 * - code 190, OAuthException: the token is dead (e.g. an Instagram checkpoint).
 *   The health cron flags the account for reconnection; the post is not at fault.
 *
 * Anything else stays a thrown failure, so a new kind of refusal is still seen.
 */
export function unreadableInstagramMedia(status: number, body: string): MetricsFetchResult | null {
  if (status !== 400) return null;
  let error: { code?: number; error_subcode?: number } | undefined;
  try {
    error = (JSON.parse(body) as { error?: { code?: number; error_subcode?: number } }).error;
  } catch {
    // error-reporting: log-only — a non-JSON body is not one of the known refusals
    return null;
  }
  if (error?.code === 100 && error.error_subcode === 33) return unreadablePost('not_found');
  if (error?.code === 190) return unreadablePost('token_expired');
  return null;
}

/**
 * Fetch engagement metrics for a published Instagram post.
 * Uses Instagram Graph API - media fields + insights endpoint.
 */
export async function fetchInstagramMetrics(
  account: SocialAccount,
  platformPostId: string
): Promise<MetricsFetchResult> {
  // Refresh token if needed
  if (isInstagramTokenExpired(account) && account.accessToken) {
    try {
      await refreshInstagramToken(account);
    } catch (error) {
      // error-reporting: log-only — a stale metric is preferable to a failed
      // read; the publish path refreshes properly
      console.warn(`Instagram token refresh failed for metrics fetch:`, error);
    }
  }

  if (!account.accessToken) {
    throw new Error(`No Instagram access token found for account: ${account.accountName}`);
  }

  // Determine which API host to use based on login type
  const apiHost = instagramGraphHost(account);

  // Fetch basic media fields. `media_product_type` and `media_type` come along
  // for free in the same request and decide which insights are even askable —
  // a story 400s on `saved`/`shares`.
  const mediaFieldsUrl = `${apiHost}/${IG_API_VERSION}/${platformPostId}?fields=like_count,comments_count,media_type,media_product_type,permalink&access_token=${account.accessToken}`;
  const mediaResponse = await fetch(mediaFieldsUrl);

  if (!mediaResponse.ok) {
    const errorText = await mediaResponse.text();
    const gone = unreadableInstagramMedia(mediaResponse.status, errorText);
    if (gone) return gone;
    throw new Error(`Instagram API error (${mediaResponse.status}): ${errorText}`);
  }

  const mediaData = await mediaResponse.json() as {
    like_count?: number;
    comments_count?: number;
    media_type?: string;
    media_product_type?: string;
    permalink?: string;
  };

  // Fetch insights: views, reach, saved, shares, and per type follows,
  // profile visits and reel watch time.
  //
  // These come from a separate endpoint that legitimately refuses for some
  // post types (stories) and transiently fails for the rest. Either way a
  // failure means "we don't know", not "zero" — reporting 0 here walks the
  // lifetime counters backwards and makes the daily rollup re-count the post.
  const mediaKind = mediaData.media_product_type ?? mediaData.media_type ?? '';
  const wanted = INSIGHTS_BY_MEDIA_TYPE[mediaKind] ?? DEFAULT_INSIGHTS;

  /**
   * Seeded null, filled only by names the response actually carried.
   *
   * The old code tracked a single `insightsRead` boolean set on HTTP 200. Graph
   * happily returns 200 with a partial `data` array — `reach` present,
   * `views` dropped — and that path wrote `impressions: 0` with an EMPTY
   * `unavailable`, i.e. asserting the post genuinely had zero views. The
   * monotonic guard then pinned it, because 0 is never a decrease from 0, and
   * a post read 0 impressions against real likes.
   *
   * Availability is per metric, decided by what came back, not by the status
   * code of the envelope.
   */
  const readings = new Map<CumulativeMetricField, number | null>(
    wanted.map((name) => [INSIGHT_TO_FIELD[name], null] as const).filter(([f]) => f),
  );

  // Why the insights read failed, for the refresh run's tally, so a refused
  // insights call is not counted as a success.
  let insightsFailure: string | undefined;

  try {
    const insightsUrl = `${apiHost}/${IG_API_VERSION}/${platformPostId}/insights?metric=${wanted.join(',')}&access_token=${account.accessToken}`;
    const insightsResponse = await fetch(insightsUrl);

    if (insightsResponse.ok) {
      const insightsData = await insightsResponse.json() as {
        data?: Array<{
          name: string;
          values?: Array<{ value: number }>;
          // Graph reports a per-metric refusal inline rather than failing the
          // whole call; without this an errored metric looks like a 0.
          error?: { message?: string };
        }>;
      };

      for (const metric of insightsData.data ?? []) {
        const field = INSIGHT_TO_FIELD[metric.name];
        if (!field || metric.error) continue;
        const value = metric.values?.[0]?.value;
        if (typeof value === 'number') readings.set(field, toStoredValue(metric.name, value));
      }
    } else {
      insightsFailure = `insights_${insightsResponse.status}`;
      // The body is the only thing that says WHICH permission is missing —
      // the status alone does not. Meta error bodies carry
      // no token.
      // error-reporting: log-only — best-effort context for the warning below
      const body = (await insightsResponse.text().catch(() => '')).slice(0, 300);
      console.warn(
        `Instagram insights returned ${insightsResponse.status} for post ${platformPostId}: ${body}`,
      );
    }
  } catch (error) {
    // error-reporting: log-only — recorded as `unavailableReason`, which the
    // refresh run tallies per platform
    insightsFailure = 'insights_error';
    console.warn(`Instagram insights not available for post ${platformPostId}:`, error);
  }

  const unavailable: CumulativeMetricField[] = [];
  // `like_count` is omitted when the owner hides like counts. That is "not
  // readable", not zero likes.
  if (mediaData.like_count == null) unavailable.push('likes');
  if (mediaData.comments_count == null) unavailable.push('comments');
  const result: MetricsFetchResult = {
    likes: mediaData.like_count ?? 0,
    comments: mediaData.comments_count ?? 0,
    shares: 0,
    impressions: 0,
    // `views`, not the retired `impressions`. This is what tells
    // `applyMonotonicGuard` to rebase rather than diff against the stored 0,
    // and what makes the tile read "Views" instead of "Impressions".
    basis: { impressions: 'views' },
    ...(INAPPLICABLE_BY_MEDIA_TYPE[mediaKind] ? { inapplicable: INAPPLICABLE_BY_MEDIA_TYPE[mediaKind] } : {}),
    ...(mediaData.permalink ? { permalink: mediaData.permalink } : {}),
  };

  for (const [field, value] of readings) {
    if (value === null) unavailable.push(field);
    else result[field] = value;
  }

  return unavailable.length
    ? { ...result, unavailable, unavailableReason: insightsFailure ?? 'partial_insights' }
    : result;
}
