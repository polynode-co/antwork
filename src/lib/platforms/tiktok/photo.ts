/**
 * TikTok photo posts: a carousel of 1-35 still images, published through the
 * Content Posting API's `content/init` endpoint.
 *
 * Docs: https://developers.tiktok.com/doc/content-posting-api-reference-photo-post
 *       https://developers.tiktok.com/doc/content-posting-api-media-transfer-guide
 *
 * Two things make this different from the video path:
 *
 *  - The only source TikTok accepts for photos is `PULL_FROM_URL`. TikTok
 *    fetches each image itself, and it only fetches from a domain or URL prefix
 *    the app has verified in the developer portal (`url_ownership_unverified`
 *    otherwise). Our storage URLs live on storage.googleapis.com, which we
 *    cannot verify, so every image is handed over as an antwork.io URL served
 *    by `/api/image/proxy`. antwork.io carries a
 *    `tiktok-developers-site-verification` TXT record.
 *  - The caption goes in `description` (4000 max), not `title` (90 max). Our
 *    TikTok text limit is 2200, so anything that passed compose fits.
 *
 * Same scope as video Direct Post: `video.publish`.
 */
import type { TikTokPostConfig } from './creator-info';

export const TIKTOK_PHOTO_INIT_ENDPOINT = 'https://open.tiktokapis.com/v2/post/publish/content/init/';

/** TikTok's cap on images in one photo post. */
export const TIKTOK_PHOTO_MAX_IMAGES = 35;

/** `post_info.description` cap for photo posts, in UTF-16 code units. */
export const TIKTOK_PHOTO_DESCRIPTION_MAX = 4000;

/**
 * The URL TikTok pulls an image from.
 *
 * `storageUrl` is any Storage URL the image proxy understands (a Firebase
 * download URL, a GCS URL or a signed GCS URL). The proxy answers 200 with the
 * bytes, never a redirect on success, which matters: TikTok treats any 3xx as
 * an invalid media URL.
 */
export function tiktokPullUrl(appUrl: string, storageUrl: string): string {
  const base = appUrl.replace(/\/+$/, '');
  return `${base}/api/image/proxy?url=${encodeURIComponent(storageUrl)}`;
}

export interface TikTokPhotoInitInput {
  imageUrls: string[];
  description: string;
  privacyLevel: string;
  disableComment: boolean;
  config: Pick<TikTokPostConfig, 'brandedContent' | 'brandOrganic' | 'aiGenerated'>;
}

/** Request body for `content/init`, Direct Post of a photo carousel. */
export function buildTikTokPhotoInitBody(input: TikTokPhotoInitInput) {
  return {
    post_mode: 'DIRECT_POST',
    media_type: 'PHOTO',
    post_info: {
      // Omitted when empty, as on the video path: an empty caption is allowed.
      ...(input.description ? { description: input.description } : {}),
      privacy_level: input.privacyLevel,
      disable_comment: input.disableComment,
      // TikTok's own photo mode adds a sound by default, and the creator can
      // change it afterwards in the app. A silent slideshow is the surprise.
      auto_add_music: true,
      brand_content_toggle: input.config.brandedContent === true,
      brand_organic_toggle: input.config.brandOrganic === true,
    },
    source_info: {
      source: 'PULL_FROM_URL',
      photo_images: input.imageUrls,
      // The first image the author attached is the cover, as everywhere else.
      photo_cover_index: 0,
    },
    // Top level for photos, unlike video where it sits in post_info.
    is_aigc: input.config.aiGenerated === true,
  };
}
