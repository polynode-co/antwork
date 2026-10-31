import { getAdminStorage } from '@/lib/firebase-admin';
import type { ScheduledPost, SocialAccount } from '@/types/database';
import {
  MEDIA_DELETED_MESSAGE,
  MEDIA_NOT_IN_LIBRARY_MESSAGE,
  PreflightRejectionError,
} from '../common/error-parser';
import { adaptAndUploadForPlatform } from '../common/image-processor';
import { extractFirebaseStorageUrl, isPathMediaType } from '../common/media-specs';
import { assertTextValidForPlatform } from '../common/text-validations';
import { MY_BUSINESS_V4_BASE, googleBusinessAccountRequest, localPostsParent, type LocalPost } from './api';

/**
 * Publish one post to a Business Profile location as a STANDARD local post
 * ("What's new" / Updates): `POST v4/accounts/{a}/locations/{l}/localPosts`.
 *
 * Text up to 1500 characters (`summary`), at most one photo. Google fetches
 * the photo itself from `media[].sourceUrl`, so it goes as a URL it can read:
 * the stored file's download URL, or a re-encoded JPEG when the original is
 * not JPEG/PNG, over 5 MB or under 250 px (`adaptAndUploadForPlatform`).
 * No video, events, offers or call-to-action buttons.
 *
 * The stored post id is the post's resource name
 * (`accounts/…/locations/…/localPosts/…`), which is what delete takes; the
 * public link is Google's own `searchUrl`.
 */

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
  try {
    const [metadata] = await file.getMetadata();
    const [buffer] = await file.download();
    const adapted = await adaptAndUploadForPlatform(path, 'google_business', metadata.contentType || 'image/jpeg', buffer);
    if (adapted.wasProcessed) return adapted.url;
  } catch (error) {
    // error-reporting: log-only — falls back to the original image, which
    // Google usually still accepts
    console.warn('Image adaptation failed for Google Business Profile, using the original:', error instanceof Error ? error.message : error);
  }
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

  const body: Record<string, unknown> = {
    languageCode: account.googleBusinessLanguageCode || 'en',
    summary: text,
    topicType: 'STANDARD',
  };
  if (mediaUrls.length === 1) {
    body.media = [{ mediaFormat: 'PHOTO', sourceUrl: await photoSourceUrl(mediaUrls[0]) }];
  }

  const created = await googleBusinessAccountRequest<LocalPost>(
    account,
    `${MY_BUSINESS_V4_BASE}/${localPostsParent(account)}/localPosts`,
    'post',
    { method: 'POST', body },
  );
  if (!created.name) throw new Error('Google Business Profile post failed (502): the response named no post');
  return { postId: created.name, ...(created.searchUrl ? { publishedUrl: created.searchUrl } : {}) };
}
