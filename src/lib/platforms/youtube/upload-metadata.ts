import { PreflightRejectionError } from '../common/error-parser';
import { truncateChars, truncateUtf8Bytes } from '../common/truncate';
import { isLanguageCode } from './captions';
import { YOUTUBE_TAGS_MAX_LENGTH, youtubeTagsLength } from './tags';
import type { YouTubePostConfig } from './config';

/**
 * The `snippet` and `status` a YouTube upload sends, held to the Data API's
 * limits (`videos.insert`, the `video` resource) before the send.
 *
 * YouTube refuses the whole upload with a 400 when one field is out of
 * bounds, and the refusal arrives after the person has pressed publish. So
 * what can be fitted is fitted, and what only the person can fix is refused
 * here, naming the field (#3611):
 *
 * - title: at most 100 characters, no `<` or `>`.
 * - description: at most 5000 **bytes**, no `<` or `>`. It was cut at 5000
 *   characters, which a description with accents or emoji passes in bytes.
 * - tags: at most 500 characters together as YouTube counts them, no `<` or
 *   `>`. Tags made from the post's hashtags were never counted.
 * - `selfDeclaredMadeForKids` / `containsSyntheticMedia`: booleans only.
 * - `publishAt`: a valid instant in the future, or not sent.
 * - `privacyStatus` and `defaultAudioLanguage`: refused when unusable.
 *
 * `<` and `>` become `‹` and `›`: the text reads the same and YouTube takes it.
 */

const PRIVACY = ['public', 'unlisted', 'private'] as const;

export interface YouTubeUploadMetadataInput {
  title: string;
  description: string;
  tags: string[];
  categoryId: string;
  config: YouTubePostConfig;
  now?: Date;
}

export interface YouTubeUploadMetadata {
  metadata: {
    snippet: Record<string, unknown>;
    status: Record<string, unknown>;
  };
  /** The privacy sent: `private` when YouTube holds the video for `publishAt`. */
  effectivePrivacy: string;
  /** `publishAt` as sent, or null. */
  publishAt: string | null;
  /** What was changed to fit, for the log. */
  adjusted: string[];
}

/** YouTube's text fields take every character but `<` and `>`. */
export function youtubeSafeText(text: string): string {
  return text.replace(/</g, '‹').replace(/>/g, '›');
}

/** Tags YouTube takes: `<` and `>` dropped, then as many as fit in its 500 characters, in order. */
export function fitYouTubeTags(tags: string[], max: number = YOUTUBE_TAGS_MAX_LENGTH): string[] {
  const fitted: string[] = [];
  for (const raw of tags) {
    const tag = raw.replace(/[<>]/g, '').trim();
    if (!tag) continue;
    if (youtubeTagsLength([...fitted, tag]) > max) continue;
    fitted.push(tag);
  }
  return fitted;
}

export function buildYouTubeUploadMetadata(input: YouTubeUploadMetadataInput): YouTubeUploadMetadata {
  const { config } = input;
  const now = input.now ?? new Date();
  const adjusted: string[] = [];

  const title = truncateChars(youtubeSafeText(input.title), 100);
  if (title !== input.title) adjusted.push('title');
  const description = truncateUtf8Bytes(youtubeSafeText(input.description), 5000);
  if (description !== input.description) adjusted.push('description');
  const tags = fitYouTubeTags(input.tags);
  if (tags.length !== input.tags.length || tags.some((t, i) => t !== input.tags[i])) adjusted.push('tags');

  const privacyStatus = typeof config.privacyStatus === 'string' && config.privacyStatus.trim()
    ? config.privacyStatus.trim().toLowerCase()
    : 'public';
  if (!(PRIVACY as readonly string[]).includes(privacyStatus)) {
    throw new PreflightRejectionError(
      `The YouTube visibility "${truncateChars(String(config.privacyStatus), 40)}" is not one YouTube takes. Set it to public, unlisted or private in the post's YouTube settings, then publish again.`
    );
  }

  const language = typeof config.defaultAudioLanguage === 'string' ? config.defaultAudioLanguage.trim() : '';
  if (language && !isLanguageCode(language)) {
    throw new PreflightRejectionError(
      `The video's spoken language "${truncateChars(language, 40)}" is not a language code YouTube takes. Use a code such as "en", "es" or "pt-BR" in the post's YouTube settings, then publish again.`
    );
  }

  // `publishAt` holds the video private and releases it then. YouTube refuses
  // one that is not a future instant; a release time that has already passed
  // means the person wants it out, so it is not sent and the video goes out
  // at the visibility they chose.
  let publishAt: string | null = null;
  if (typeof config.publishAt === 'string' && config.publishAt.trim()) {
    const at = new Date(config.publishAt.trim());
    if (Number.isFinite(at.getTime()) && at.getTime() > now.getTime()) publishAt = at.toISOString();
    else adjusted.push('publishAt');
  }
  const effectivePrivacy = publishAt ? 'private' : privacyStatus;

  return {
    metadata: {
      snippet: {
        title,
        description,
        tags,
        categoryId: String(input.categoryId),
        ...(language ? { defaultAudioLanguage: language } : {}),
      },
      status: {
        privacyStatus: effectivePrivacy,
        // COPPA. YouTube requires the designation on every upload; unset it
        // falls back to the channel default. Only a boolean is sent.
        ...(typeof config.madeForKids === 'boolean' ? { selfDeclaredMadeForKids: config.madeForKids } : {}),
        ...(typeof config.containsSyntheticMedia === 'boolean'
          ? { containsSyntheticMedia: config.containsSyntheticMedia }
          : {}),
        ...(publishAt ? { publishAt } : {}),
      },
    },
    effectivePrivacy,
    publishAt,
    adjusted,
  };
}
