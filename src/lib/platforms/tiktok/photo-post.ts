import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { getAdminStorage } from '@/lib/firebase-admin';
import { getPlatformSpecs } from '../common/media-specs';
import { mediaFileException, mediaFileRefused } from '../common/media-file-failure';
import { PHOTO_COPY_PREFIX, tiktokPhotoLink } from './photo-links';

/**
 * A TikTok photo post: 1 to 35 images published as one post.
 *
 * https://developers.tiktok.com/doc/content-posting-api-reference-photo-post
 *
 * TikTok takes JPEG and WebP up to 1080p, and downloads them itself
 * (`photo-links.ts`). So each image, a PNG included, is written as a JPEG that
 * fits 1080 x 1920 and handed over as a link.
 */
export const TIKTOK_PHOTO_INIT_URL = 'https://open.tiktokapis.com/v2/post/publish/content/init/';

/** One attached image, as the publisher found it in storage. */
export interface TikTokPhoto {
  path: string;
  /** How a failure names the file (`mediaFileLabel`). */
  label: string;
}

/**
 * The image TikTok gets: upright (a phone photo's EXIF rotation applied), on
 * white where it was transparent, never enlarged. Always re-encoded, unlike
 * `adaptImageForPlatform`, which hands back the original when it cannot
 * convert it: TikTok refuses a PNG only after the publish has started.
 */
export async function toTikTokPhoto(source: Buffer): Promise<Buffer> {
  const max = getPlatformSpecs('tiktok')?.mediaTypes.image?.maxResolution ?? { width: 1080, height: 1920 };
  return sharp(source)
    .rotate()
    .resize({ width: max.width, height: max.height, fit: 'inside', withoutEnlargement: true })
    .flatten({ background: '#ffffff' })
    .jpeg({ quality: 90 })
    .toBuffer();
}

/**
 * The links TikTok downloads the post's photos from, in the post's order. One
 * at a time, so 35 images are never in memory together. A file that cannot be
 * used stops the publish before TikTok is called: the post never goes out with
 * a photo missing.
 */
export async function prepareTikTokPhotos(photos: TikTokPhoto[]): Promise<string[]> {
  const bucket = getAdminStorage().bucket();
  const batch = randomUUID();
  const links: string[] = [];
  for (const [index, photo] of photos.entries()) {
    try {
      const [source] = await bucket.file(photo.path).download();
      let jpeg: Buffer;
      try {
        jpeg = await toTikTokPhoto(source);
      } catch (error) {
        // error-reporting: log-only — a file that is not a readable image; the refusal names it
        console.warn(`[tiktok] could not read ${photo.path} as an image:`, error instanceof Error ? error.message : error);
        throw mediaFileRefused('TikTok', photo.label, 'it could not be read as an image');
      }
      const copy = `${PHOTO_COPY_PREFIX}${batch}/${index + 1}.jpg`;
      await bucket.file(copy).save(jpeg, { contentType: 'image/jpeg', resumable: false });
      links.push(tiktokPhotoLink(copy));
    } catch (error) {
      // error-reporting: log-only — rethrown to the publish route, which classifies and reports it
      throw mediaFileException('TikTok', photo.label, error);
    }
  }
  return links;
}

/** The choices a photo post sends: comments only, as TikTok has no Duet or Stitch on photos. */
export interface TikTokPhotoChoices {
  privacyLevel: string;
  disableComment: boolean;
  brandedContent: boolean;
  brandOrganic: boolean;
  aiGenerated: boolean;
}

/**
 * The init body. The caption goes in `description` whole: `title` is a separate
 * 90-character headline nobody wrote. Without `choices` the post goes to the
 * creator's TikTok app to finish there (`TIKTOK_SEND_TO_APP`), caption included.
 */
export function tiktokPhotoInitBody(links: string[], caption: string, choices: TikTokPhotoChoices | null) {
  const description = caption ? { description: caption } : {};
  return {
    media_type: 'PHOTO',
    post_mode: choices ? 'DIRECT_POST' : 'MEDIA_UPLOAD',
    post_info: choices
      ? {
          ...description,
          privacy_level: choices.privacyLevel,
          disable_comment: choices.disableComment,
          // TikTok would pick a song for the creator, who was not asked.
          auto_add_music: false,
          brand_content_toggle: choices.brandedContent,
          brand_organic_toggle: choices.brandOrganic,
        }
      : description,
    source_info: { source: 'PULL_FROM_URL', photo_cover_index: 0, photo_images: links },
    ...(choices ? { is_aigc: choices.aiGenerated } : {}),
  };
}
