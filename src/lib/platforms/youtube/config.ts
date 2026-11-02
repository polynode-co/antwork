/**
 * Per-account YouTube settings carried on a post's `platformMetadata`.
 *
 * Declared once here rather than spelled out inline in the publisher, the
 * compose sidebar and the editor hook — the shape that let `privacyStatus`
 * be optional in one place and defaulted in another. `TikTokPostConfig` in
 * `../tiktok/creator-info.ts` is the same pattern for the same reason.
 *
 * Everything is optional, and every default is the behaviour YouTube had when
 * it published Shorts and nothing else. A post written before any of this
 * existed must publish identically.
 */
export interface YouTubePostConfig {
  /** `public` | `unlisted` | `private`. Defaults to public. */
  privacyStatus?: string;

  /**
   * The video's title.
   *
   * Absent, the first 100 characters of the post body are used, which is what
   * the publisher has always done and what `derivedTitleLimits` in the rules
   * file, the composer's title notice and the MCP server all describe. That
   * default is fine for a Short and wrong for anything someone put work into.
   */
  title?: string;

  /**
   * The description. Absent, the post body is used.
   *
   * Title and description came from the same string, so a title long enough to
   * be useful was also the opening line of the description.
   */
  description?: string;

  /**
   * YouTube category id. Defaults to `22` (People & Blogs), which is what was
   * hardcoded for every video this app has ever published.
   */
  categoryId?: string;

  /**
   * COPPA. YouTube requires the designation on every upload, and we were never
   * sending it — so YouTube fell back to the channel-level default silently.
   */
  madeForKids?: boolean;

  /**
   * YouTube's altered-or-synthetic-content disclosure (`status.containsSyntheticMedia`):
   * realistic content made or changed with AI. Unset leaves the upload undeclared.
   */
  containsSyntheticMedia?: boolean;

  /**
   * A custom thumbnail (JPEG or PNG, under 2 MB), set with `thumbnails.set`
   * after the upload. YouTube allows it only on channels that verified a
   * phone number; elsewhere the video keeps its auto thumbnail and the post
   * still publishes. Users' agents asked for one in October 2026.
   */
  thumbnailUrl?: string;

  /**
   * Ask YouTube to hold the video and release it at this instant (ISO 8601).
   *
   * Different from scheduling a post in Antwork, which holds the *upload*.
   * This uploads now and lets YouTube publish later, which is what a creator
   * means by a release time — the video is fully processed and its URL exists
   * before it goes live. Requires `privacyStatus: 'private'`, which the
   * publisher enforces rather than making the caller remember.
   */
  publishAt?: string;

  /**
   * Force the `#Shorts` treatment on or off.
   *
   * Left unset, the publisher infers it from the video's length, which
   * reproduces exactly what it used to do unconditionally. There is no Shorts
   * flag in the API — YouTube classifies from duration and aspect ratio — so
   * this only controls the hashtag and tag we add, never the outcome.
   */
  shorts?: boolean;
}

/** Read one account's config off a post, with none of the shape assumed. */
export function readYouTubeConfig(
  platformMetadata: unknown,
  accountId: string
): YouTubePostConfig {
  if (!platformMetadata || typeof platformMetadata !== 'object') return {};
  const entry = (platformMetadata as Record<string, unknown>)[accountId];
  if (!entry || typeof entry !== 'object') return {};
  return entry as YouTubePostConfig;
}
