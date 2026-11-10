import { getAdminStorage } from '@/lib/firebase-admin';
import type { ScheduledPost, SocialAccount } from '@/types/database';
import {
  MEDIA_DELETED_MESSAGE,
  MEDIA_NOT_IN_LIBRARY_MESSAGE,
  PreflightRejectionError,
} from '../common/error-parser';
import { adaptAndUploadForPlatform } from '../common/image-processor';
import { extractFirebaseStorageUrl, formatFileSize, isPathMediaType } from '../common/media-specs';
import { assertTextValidForPlatform } from '../common/text-validations';
import { googleBusinessCallToAction } from './call-to-action';
import { MY_BUSINESS_V4_BASE, googleBusinessAccountRequest, localPostsParent, type LocalPost } from './api';

/**
 * Publish one post to a Business Profile location as a STANDARD local post
 * ("What's new" / Updates): `POST v4/accounts/{a}/locations/{l}/localPosts`.
 *
 * Text up to 1500 characters (`summary`), at most one photo. Google fetches
 * the photo itself from `media[].sourceUrl`, so it goes as a URL it can read:
 * the stored file's download URL, or a re-encoded JPEG when the original is
 * not JPEG/PNG, over 5 MB, under 250 px or under 10 KB
 * (`adaptAndUploadForPlatform`). A photo under 10 KB that no re-encode lifts
 * over the floor is refused here: Google answers it with a bare
 * `500 INTERNAL`, which reads as transient and was retried to exhaustion.
 * An optional call-to-action button (`call-to-action.ts`). No video, events
 * or offers.
 *
 * The stored post id is the post's resource name
 * (`accounts/…/locations/…/localPosts/…`), which is what delete takes; the
 * public link is Google's own `searchUrl`.
 */

/**
 * Google's floor for a post photo. Not in platform-rules.json, whose schema
 * has no minimum file size; the 5 MB ceiling and 250 px minimum are there.
 */
export const GOOGLE_BUSINESS_MIN_PHOTO_BYTES = 10 * 1024;

export function photoTooSmallMessage(bytes: number): string {
  return `Google Business Profile needs a photo between 10 KB and 5 MB. This one is ${formatFileSize(bytes)}. Use a larger photo.`;
}

/** The photo as a URL Google can fetch. */
async function photoSourceUrl(mediaUrl: string): Promise<string> {
  const storageUrl = extractFirebaseStorageUrl(mediaUrl);
  const pathMatch = storageUrl?.match(/\/o\/(.+?)\?/);
  if (!storageUrl || !pathMatch?.[1]) throw new PreflightRejectionError(MEDIA_NOT_IN_LIBRARY_MESSAGE);
  const path = decodeURIComponent(pathMatch[1]);
  if (isPathMediaType(path, 'video')) {
    throw new PreflightRejectionError('Google Business Profile posts take one photo, not a video. Remove the video or replace it with a photo.');
  }
  if (!isPathMediaType(path, 'image')) {
    throw new PreflightRejectionError('Google Business Profile posts take a JPEG or PNG photo, not this file.');
  }
  const file = getAdminStorage().bucket().file(path);
  const [exists] = await file.exists();
  if (!exists) throw new PreflightRejectionError(MEDIA_DELETED_MESSAGE);
  const [metadata] = await file.getMetadata();
  const [buffer] = await file.download();
  const size = Number(metadata.size ?? buffer.length);
  try {
    const adapted = await adaptAndUploadForPlatform(path, 'google_business', metadata.contentType || 'image/jpeg', buffer, {
      minSizeBytes: GOOGLE_BUSINESS_MIN_PHOTO_BYTES,
    });
    if (adapted.wasProcessed) return adapted.url;
  } catch (error) {
    // error-reporting: log-only — falls back to the original image, which
    // Google usually still accepts (unless it is under the floor, below)
    console.warn('Image adaptation failed for Google Business Profile, using the original:', error instanceof Error ? error.message : error);
  }
  // Nothing re-encoded it, so the original goes as is: refuse it here if
  // Google would, rather than let its 500 be retried.
  if (size < GOOGLE_BUSINESS_MIN_PHOTO_BYTES) throw new PreflightRejectionError(photoTooSmallMessage(size));
  // A Firebase download URL carries its own token and is readable without auth.
  return storageUrl;
}

export async function publishToGoogleBusiness(
  account: SocialAccount,
  post: ScheduledPost,
): Promise<{ postId?: string; publishedUrl?: string }> {
  const text = post.content?.text?.trim() || '';
  const mediaUrls = (post.content?.mediaUrls ?? []).filter(Boolean);
  try {
    assertTextValidForPlatform('google_business', text);
  } catch (error) {
    // error-reporting: log-only — a deterministic content refusal, rethrown
    // as one so it is not retried
    throw new PreflightRejectionError(error instanceof Error ? error.message : String(error));
  }
  if (!text) throw new PreflightRejectionError('A Google Business Profile post needs text.');
  if (mediaUrls.length > 1) {
    throw new PreflightRejectionError(
      `Google Business Profile posts take one photo, and this post has ${mediaUrls.length}. Keep one.`,
    );
  }

  const settings = (post.platformMetadata as Record<string, unknown> | undefined)?.[account.id];
  const cta = googleBusinessCallToAction(settings);
  if (cta.problem) throw new PreflightRejectionError(cta.problem.message);

  const body: Record<string, unknown> = {
    languageCode: account.googleBusinessLanguageCode || 'en',
    summary: text,
    topicType: 'STANDARD',
  };
  if (cta.callToAction) body.callToAction = cta.callToAction;
  if (mediaUrls.length === 1) {
    body.media = [{ mediaFormat: 'PHOTO', sourceUrl: await photoSourceUrl(mediaUrls[0]) }];
  }

  const created = await googleBusinessAccountRequest<LocalPost>(
    account,
    `${MY_BUSINESS_V4_BASE}/${localPostsParent(account)}/localPosts`,
    // Named in the error message, so `parsePlatformError` can point a bare
    // Google 500 at the photo, its usual cause.
    body.media ? 'post with photo' : 'post',
    { method: 'POST', body },
  );
  if (!created.name) throw new Error('Google Business Profile post failed (502): the response named no post');
  return { postId: created.name, ...(created.searchUrl ? { publishedUrl: created.searchUrl } : {}) };
}
