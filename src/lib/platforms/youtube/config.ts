import { truncateChars } from '../common/truncate';
import type { YouTubeCaptionInput } from './captions';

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
   * The language spoken in the video (`snippet.defaultAudioLanguage`), a
   * BCP-47 code such as `en`, `es` or `pt-BR`. YouTube uses it for search,
   * auto-captions and dubbing; unset, YouTube guesses (an AI asked for it on
   * 2026-11-12 and was refused, #2947).
   */
  defaultAudioLanguage?: string;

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
   * The video's tags (`snippet.tags`), which viewers never see. Set, they are
   * used instead of the post's hashtags, so the visible #hashtags and the
   * search tags can differ; absent, the hashtags are the tags, as before.
   * At most 500 characters as YouTube counts them (`youtubeTagsLength` in `./tags.ts`).
   */
  tags?: string[];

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
   * The playlist to add the video to once it is up: a playlist id, or a title
   * (matched case-insensitively among the channel's playlists, created when
   * missing). Needs `youtube.force-ssl` (`manage.ts`); without it the video
   * publishes and the playlist is skipped with a log line.
   */
  playlist?: string;

  /**
   * Caption tracks uploaded right after the video (`captions.insert`), each the
   * SRT or WebVTT file's text. Same scope and same best-effort as `playlist`.
   */
  captions?: YouTubeCaptionInput[];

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

/**
 * The upload's `snippet.tags`: the post's own `tags` when set (checked against
 * YouTube's 500 characters when they were set), else its hashtags, as every
 * video before them, each cut to 30 characters. Agents wanted
 * search tags apart from the visible #hashtags.
 */
export function youtubeVideoTags(config: YouTubePostConfig, hashtags: unknown): string[] {
  const own = Array.isArray(config.tags)
    ? config.tags.filter((tag): tag is string => typeof tag === 'string').map((tag) => tag.trim()).filter(Boolean)
    : [];
  if (own.length) return own;
  if (!Array.isArray(hashtags)) return [];
  return hashtags
    .filter((tag): tag is string => typeof tag === 'string')
    .map((tag) => truncateChars(tag.replace(/^#/, '').trim(), 30))
    .filter(Boolean);
}
