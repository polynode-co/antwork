import type { CumulativeMetricField } from '@/lib/platforms/common/metrics-fetch';
import type { ReachBasis, UnsupportedReason } from './metric-model';

/**
 * What each platform can and cannot report, and what its numbers mean.
 *
 * Every entry here replaces a hardcoded `0` in a fetcher. Those zeros are the
 * reason the analytics page cannot be trusted: `pinterest/metrics.ts:91-93`
 * writes `likes: 0, comments: 0, shares: 0` because Pinterest's v5 API has no
 * such fields, and the page renders that beside LinkedIn's real likes as
 * though Pinterest had been measured and found wanting.
 *
 * Verified field-by-field against every `src/lib/platforms/<name>/metrics.ts` —
 * this table is not a summary of intent, it is what the code returns today.
 *
 * A lookup table rather than a stored column: what a platform supports is a
 * property of its API and the account type, not of any individual post. The two
 * genuine per-read exceptions (X's scope, Facebook's object kind) are handled by
 * the `variant` argument and by `basis` written on the row.
 */

export type Capability =
  | { supported: true; basis?: ReachBasis }
  | { supported: false; reason: UnsupportedReason };

const yes = (basis?: ReachBasis): Capability => ({ supported: true, basis });
const no = (reason: UnsupportedReason): Capability => ({ supported: false, reason });

/** Absent from a platform's row = the platform never reports it at all. */
export type PlatformCapabilities = Partial<Record<CumulativeMetricField, Capability>>;

/**
 * Variants where one platform's answer genuinely differs per post or per token.
 *
 * `linkedin` splits on account type — a personal profile cannot report clicks
 * (`linkedin/metrics.ts:118` hardcodes `clicks: 0`) while an organization can
 * (`:164` reads a real `clickCount`).
 *
 * `facebook` splits on object kind — a page post goes through the insights
 * endpoint (`:85-87`), a photo or video object does not (`:127-128`).
 *
 * `x` splits on whether the token carries `non_public_metrics`. `x/metrics.ts:83`
 * falls back `nonPub -> pub -> 0`, and that final `0` is the fabrication: it
 * means "this token cannot see impressions", not "nobody saw the post".
 *
 * `tiktok` splits on whether the token carries `video.list`, without which
 * Query Videos answers nothing at all (`tiktok/metrics.ts`): an account
 * connected before 2026-11-04; see `src/lib/socials/tiktok-scopes.ts`.
 *
 * `youtube` splits on whether the channel granted `yt-analytics.readonly`,
 * which adds watch time, shares and subscribers gained from the Analytics API
 * (`youtube/analytics.ts`). See `src/lib/socials/youtube-scopes.ts`.
 */
export type CapabilityVariant =
  | 'linkedin:personal'
  | 'linkedin:organization'
  | 'facebook:page_post'
  | 'facebook:page_post_extended'
  | 'facebook:page_post_comments'
  | 'facebook:media_object'
  | 'x:elevated'
  | 'x:basic'
  | 'tiktok:elevated'
  | 'tiktok:basic'
  | 'youtube:analytics';

const BASE: Record<string, PlatformCapabilities> = {
  linkedin: {
    likes: yes(),
    comments: yes(),
    shares: yes(),
    impressions: yes('impressions'),
    clicks: yes(),
    // Personal posts: memberCreatorPostAnalytics MEMBERS_REACHED. Organization
    // posts: totalShareStatistics.uniqueImpressionsCount. Both are distinct
    // members, so reach rather than impressions.
    reach: yes('reach'),
    // memberCreatorPostAnalytics POST_SAVE, LINK_CLICKS,
    // PROFILE_VIEW_FROM_CONTENT and FOLLOWER_GAINED_FROM_CONTENT, all from
    // LinkedIn-Version 202604. Personal only; see the organization overlay.
    // https://learn.microsoft.com/en-us/linkedin/marketing/community-management/members/post-statistics
    saves: yes(),
    linkClicks: yes(),
    profileVisits: yes(),
    follows: yes(),
    // The member endpoint has no video query type at all, and the
    // organization one (`videoAnalytics`) is a separate call we do not make.
    watchTimeSeconds: no('not_exposed_by_api'),
  },

  x: {
    likes: yes(),
    comments: yes(),
    shares: yes(),
    impressions: yes('impressions'),
    bookmarks: yes(),
    // `non_public_metrics.url_link_clicks` and `.user_profile_clicks`, the same
    // scope and 30-day limit as impressions; see the `x:*` overlays.
    // https://docs.x.com/x-api/fundamentals/metrics
    linkClicks: yes(),
    profileVisits: yes(),
    // `public_metrics.quote_count`, also inside `shares` (reposts + quotes).
    quotes: yes(),
  },

  instagram: {
    likes: yes(),
    comments: yes(),
    shares: yes(),
    // Post-fix this is Graph's `views`, not the deprecated `impressions`.
    impressions: yes('views'),
    saves: yes(),
    reach: yes('reach'),
    // Insights `follows` and `profile_visits` exist for feed posts and stories
    // but not reels; `ig_reels_video_view_total_time` for reels only. The
    // fetcher names the ones a post's type cannot have as `inapplicable`.
    // https://developers.facebook.com/docs/instagram-platform/reference/instagram-media/insights
    follows: yes(),
    profileVisits: yes(),
    watchTimeSeconds: yes(),
  },

  facebook: {
    likes: yes(),
    comments: yes(),
    shares: no('not_exposed_by_api'),
    reach: yes('reach'),
    clicks: yes(),
    // The "link clicks" share of `post_clicks_by_type`, page posts only.
    linkClicks: yes(),
  },

  threads: {
    likes: yes(),
    comments: yes(),
    shares: yes(),
    impressions: yes('views'),
  },

  youtube: {
    likes: yes(),
    comments: yes(),
    impressions: yes('views'),
    // The Data API (`videos.list` statistics) has none of these three. The
    // Analytics API has all of them behind `yt-analytics.readonly`, so they
    // are supported only under the `youtube:analytics` overlay.
    shares: no('requires_elevated_scope'),
    watchTimeSeconds: no('requires_elevated_scope'),
    follows: no('requires_elevated_scope'),
  },

  tiktok: {
    likes: yes(),
    comments: yes(),
    shares: yes(),
    impressions: yes('views'),
  },

  bluesky: {
    // `app.bsky.feed.getPosts`: likeCount, replyCount, and repostCount +
    // quoteCount as shares (bluesky/metrics.ts).
    likes: yes(),
    comments: yes(),
    shares: yes(),
    // Bluesky counts no views or impressions for anyone, in the app or the
    // API. Nothing in the reach family (Mastodon is the same).
    impressions: no('not_exposed_by_api'),
  },

  mastodon: {
    // `GET /api/v1/statuses/:id`: favourites_count, replies_count and
    // reblogs_count as shares (mastodon/metrics.ts), as the account's own
    // server sees them.
    likes: yes(),
    comments: yes(),
    shares: yes(),
    // Mastodon counts no views or impressions, for anyone.
    impressions: no('not_exposed_by_api'),
  },

  pinterest: {
    // v5 exposes none of the three. Today all three are written as 0.
    likes: no('not_exposed_by_api'),
    comments: no('not_exposed_by_api'),
    shares: no('not_exposed_by_api'),
    // A ROLLING 30-DAY WINDOW, not a lifetime counter. It decreases as a pin
    // ages, the monotonic guard freezes it at its maximum, and every later
    // daily delta is 0. Never sum it with anything and never divide by it.
    impressions: yes('reach_30d'),
    saves: yes(),
    clicks: yes(),
    // OUTBOUND_CLICK, PROFILE_VISIT and USER_FOLLOW from the same pin analytics
    // call. The two profile metrics are absent from Pinterest's video-pin
    // metric set, so a video pin names them `inapplicable`.
    // https://developers.pinterest.com/docs/api/v5/pins-analytics
    //
    // Same window as every Pinterest number here. That window only shrinks a
    // count for a pin OLDER than it, and the refresh stops reading a pin at
    // METRICS_MAX_AGE_DAYS, which is no longer than the window; so every
    // value we store covers the pin's whole life up to that read, and diffing
    // two of them is sound. `PINTEREST_ANALYTICS_WINDOW_DAYS` and its test pin
    // that ordering.
    linkClicks: yes(),
    profileVisits: yes(),
    follows: yes(),
    // VIDEO_V50_WATCH_TIME exists but its unit is undocumented and it does not
    // reconcile with VIDEO_AVG_WATCH_TIME x VIDEO_MRC_VIEW in Pinterest's own
    // example, so no total is derived from it.
  },
};

const VARIANTS: Partial<Record<CapabilityVariant, PlatformCapabilities>> = {
  'linkedin:personal': { clicks: no('not_exposed_by_api') },
  'linkedin:organization': {
    clicks: yes(),
    // organizationalEntityShareStatistics has impressions, unique impressions,
    // clicks, likes, comments and shares; nothing finer.
    saves: no('not_exposed_by_api'),
    linkClicks: no('not_exposed_by_api'),
    profileVisits: no('not_exposed_by_api'),
    follows: no('not_exposed_by_api'),
  },

  'facebook:page_post': {
    // The insights endpoint returns `post_total_media_view_unique` (unique viewers), which is REACH.
    // Today it is written into both `impressions` and `reach`, so the same
    // number appears in two columns of the breakdown table.
    impressions: no('not_exposed_by_api'),
    reach: yes('reach'),
    comments: no('not_exposed_by_api'),
    clicks: yes(),
  },
  // A page post whose second call (`fetchPagePostViewsAndShares`) answered:
  // views (`post_media_view`) as the impressions headline, and shares.
  'facebook:page_post_extended': {
    impressions: yes('views'),
    reach: yes('reach'),
    shares: yes(),
    comments: no('not_exposed_by_api'),
    clicks: yes(),
  },
  // The same call also answered `comments.summary(true)` (top-level comments,
  // as on a photo). The Page token reads the count where Meta lets it; where
  // it does not, the call is retried without comments and the post stays
  // `facebook:page_post_extended`.
  'facebook:page_post_comments': {
    impressions: yes('views'),
    reach: yes('reach'),
    shares: yes(),
    comments: yes(),
    clicks: yes(),
  },
  'facebook:media_object': {
    // Plain photo/video objects have likes and comments but no insights.
    comments: yes(),
    impressions: no('not_available_for_type'),
    reach: no('not_available_for_type'),
    clicks: no('not_available_for_type'),
    linkClicks: no('not_available_for_type'),
  },

  'x:elevated': { impressions: yes('impressions'), linkClicks: yes(), profileVisits: yes() },

  // Query Videos is the only source of TikTok post stats, so without
  // `video.list` there are none: not zero, unavailable to this token.
  'tiktok:elevated': {},
  'tiktok:basic': {
    likes: no('requires_elevated_scope'),
    comments: no('requires_elevated_scope'),
    shares: no('requires_elevated_scope'),
    impressions: no('requires_elevated_scope'),
  },

  // reports.query `estimatedMinutesWatched` (x60), `shares`,
  // `subscribersGained`.
  // https://developers.google.com/youtube/analytics/metrics
  'youtube:analytics': {
    shares: yes(),
    watchTimeSeconds: yes(),
    follows: yes(),
  },
  // All three come from `non_public_metrics`, so they stand or fall together.
  'x:basic': {
    impressions: no('requires_elevated_scope'),
    linkClicks: no('requires_elevated_scope'),
    profileVisits: no('requires_elevated_scope'),
  },
};

/**
 * What this platform can report for this field.
 *
 * Returns `undefined` when the platform has no opinion at all, which callers
 * should treat as `never_fetched` rather than inventing a zero.
 */
export function capabilityFor(
  platform: string,
  field: CumulativeMetricField,
  variant?: CapabilityVariant,
): Capability | undefined {
  const overlay = variant ? VARIANTS[variant]?.[field] : undefined;
  return overlay ?? BASE[platform]?.[field];
}

/** What a platform's reach-family number actually counts, if it reports one. */
export function reachBasisFor(platform: string, variant?: CapabilityVariant): ReachBasis | undefined {
  const cap = capabilityFor(platform, 'impressions', variant);
  if (cap?.supported) return cap.basis;
  const viaReach = capabilityFor(platform, 'reach', variant);
  return viaReach?.supported ? viaReach.basis : undefined;
}

/**
 * Which variant a particular read falls under.
 *
 * Derived from what the fetcher actually got back rather than from
 * configuration, because that is the thing that varies. A LinkedIn account type
 * is stable, but whether an X token can see `non_public_metrics` is a property
 * of the token at the moment of the call, and whether a Facebook object went
 * through the insights endpoint depends on the object kind.
 */
export function capabilityVariantFor(
  platform: string,
  account: { accountType?: string } | undefined,
  read: {
    impressions?: number;
    reach?: number;
    watchTimeSeconds?: number;
    /** Facebook page posts: present only when a read established it. */
    comments?: number;
    basis?: Partial<Record<string, ReachBasis>>;
    /** Fields carried forward from an earlier read (`degradedFields`). */
    degradedFields?: readonly string[] | null;
  },
): CapabilityVariant | undefined {
  if (platform === 'linkedin') {
    return account?.accountType === 'organization'
      ? 'linkedin:organization'
      : 'linkedin:personal';
  }

  if (platform === 'x') {
    // The fetcher declares `impressions` only when it actually read one. No
    // declaration means the token lacked the scope — which must surface as
    // "requires_elevated_scope", never as zero impressions.
    return read.basis?.impressions ? 'x:elevated' : 'x:basic';
  }

  if (platform === 'tiktok') {
    // Same rule as X: the fetcher declares the views basis only when Query
    // Videos answered, which it does only for a token with `video.list`. A post
    // the refresh skipped for want of the scope has no row, and reads basic.
    return read.basis?.impressions ? 'tiktok:elevated' : 'tiktok:basic';
  }

  if (platform === 'youtube') {
    // Watch time is written only by an Analytics API read, which only a
    // channel that granted `yt-analytics.readonly` gets. Without it the Data
    // API numbers stand alone and the three Analytics fields need the scope.
    return read.watchTimeSeconds != null ? 'youtube:analytics' : undefined;
  }

  if (platform === 'facebook') {
    // Only the page-post path reaches the insights endpoint and so has reach;
    // it declares a views basis only when its views-and-shares call answered.
    if (read.reach == null) return 'facebook:media_object';
    if (read.basis?.impressions !== 'views') return 'facebook:page_post';
    // Comments ride on the views call, so a comment count counts only beside
    // a views basis and only when this read made it: a page post stored
    // before comments were read can still carry an old placeholder 0, kept
    // as degraded, which must not read as "no comments".
    const commentsRead = typeof read.comments === 'number' && !read.degradedFields?.includes('comments');
    return commentsRead ? 'facebook:page_post_comments' : 'facebook:page_post_extended';
  }

  return undefined;
}

/** Platforms this table knows about. Used by the completeness test. */
export function knownPlatforms(): string[] {
  return Object.keys(BASE);
}

export { BASE as PLATFORM_METRIC_CAPABILITIES, VARIANTS as PLATFORM_METRIC_VARIANTS };
