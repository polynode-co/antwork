import type { ScheduledPost, SocialAccount } from '@/types/database';
import { PreflightRejectionError } from '../common/error-parser';
import { checkDurationSeconds } from '../common/video-duration-check';
import { FACEBOOK_STORY_MAX_VIDEO_SECONDS } from '../common/story-rules';
import { readStoredVideoDurationSeconds, storageRangeBody, streamedInit, type StoredFile } from '../common/storage-stream';

/**
 * Facebook Page Stories, through Meta's Page Stories API.
 *
 * https://developers.facebook.com/docs/page-stories-api (checked 2026-10-12):
 *   - Photo: upload to `/{page-id}/photos` with `published=false`, then
 *     `POST /{page-id}/photo_stories {photo_id}`.
 *   - Video: `POST /{page-id}/video_stories {upload_phase: start}` returns a
 *     `video_id` and an `upload_url` on rupload.facebook.com; the bytes go
 *     there (`offset` + `file_size` headers); then
 *     `POST /{page-id}/video_stories {video_id, upload_phase: finish}`.
 *   - Both answer `{success, post_id}`.
 *   - Same permissions as a feed post: pages_manage_posts,
 *     pages_read_engagement, pages_show_list.
 *   - "A video story can not exceed 60 seconds."
 *
 * A story is one photo or one video, and it carries no caption: the API has no
 * text parameter, so the post's text is not shown. That matches Instagram,
 * where a story's caption is accepted and never displayed.
 */

const FB_GRAPH = 'https://graph.facebook.com/v21.0';

/** Formats the photo-stories endpoint lists; anything else is converted to JPEG. */
const STORY_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/bmp', 'image/tiff']);

/** `reel` is a Facebook Reel (`reel.ts`, #3217). */
export type FacebookPublishType = 'timeline' | 'story' | 'reel';

/** The publish type this post asked for on this account. Absent means feed. */
export function facebookPublishType(
  platformMetadata: ScheduledPost['platformMetadata'] | undefined,
  accountId: string | undefined,
): FacebookPublishType {
  if (!platformMetadata || typeof platformMetadata !== 'object' || !accountId) return 'timeline';
  const entry = (platformMetadata as Record<string, { publishType?: unknown } | undefined>)[accountId];
  return entry?.publishType === 'story' || entry?.publishType === 'reel' ? entry.publishType : 'timeline';
}

/** Is this post a Facebook Page Story? Read by the publisher and the metrics refresh. */
export function isFacebookStoryPost(
  post: Pick<ScheduledPost, 'platform' | 'accountId' | 'platformMetadata'>,
): boolean {
  return (
    (post.platform || '').toLowerCase() === 'facebook' &&
    facebookPublishType(post.platformMetadata, post.accountId) === 'story'
  );
}

/**
 * The refusal for a story whose attachments the API cannot take, or null.
 * A preflight refusal: no retry, no `$exception`, the message is the advice.
 */
export function storyMediaCountError(mediaCount: number): string | null {
  if (mediaCount === 0) {
    return 'A Facebook Story needs one photo or one video. Attach one, or switch this post to a timeline post.';
  }
  if (mediaCount > 1) {
    return (
      `A Facebook Story takes one photo or one video, and this post has ${mediaCount}. ` +
      'Keep one, or switch this post to a timeline post.'
    );
  }
  return null;
}

/**
 * A story's attachment. A photo is held in memory (it may be converted); a
 * video stays in storage and is streamed into the upload, never held whole
 * (#2929: a large video held in memory twice can exhaust the instance).
 */
export type StoryMedia =
  | { kind: 'image'; buffer: Buffer; contentType: string; fileName: string }
  | { kind: 'video'; file: StoredFile; size: number; contentType: string; fileName: string };

async function graphError(step: string, response: Response): Promise<Error> {
  const text = await response.text();
  console.error(`Facebook story ${step} error:`, { status: response.status, error: text });
  return new Error(`Facebook story ${step} failed (${response.status}): ${text}`);
}

function toArrayBuffer(buffer: Buffer): ArrayBuffer {
  return buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer;
}

async function publishPhotoStory(account: SocialAccount, accessToken: string, media: Extract<StoryMedia, { kind: 'image' }>): Promise<string> {
  let { buffer, contentType, fileName } = media;
  if (!STORY_IMAGE_TYPES.has(contentType)) {
    // WebP is accepted for feed photos but not listed for stories.
    const { default: sharp } = await import('sharp');
    buffer = await sharp(buffer).jpeg({ quality: 90 }).toBuffer();
    contentType = 'image/jpeg';
    fileName = fileName.replace(/\.[^.]+$/, '') + '.jpg';
  }

  const form = new FormData();
  form.append('source', new Blob([toArrayBuffer(buffer)], { type: contentType }), fileName);
  form.append('access_token', accessToken);
  form.append('published', 'false');
  const upload = await fetch(`${FB_GRAPH}/${account.accountId}/photos`, { method: 'POST', body: form });
  if (!upload.ok) throw await graphError('photo upload', upload);
  const photoId = ((await upload.json()) as { id?: string }).id;
  if (!photoId) throw new Error('Facebook story photo upload succeeded but returned no photo id');

  const publish = await fetch(`${FB_GRAPH}/${account.accountId}/photo_stories`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ photo_id: photoId, access_token: accessToken }),
  });
  if (!publish.ok) throw await graphError('publish', publish);
  return storyPostId(await publish.json());
}

async function publishVideoStory(account: SocialAccount, accessToken: string, media: Extract<StoryMedia, { kind: 'video' }>): Promise<string> {
  const seconds = await readStoredVideoDurationSeconds(media.file, media.size);
  const durationError = checkDurationSeconds('facebook', seconds, {
    overrideMaxSeconds: FACEBOOK_STORY_MAX_VIDEO_SECONDS,
    displayName: 'a Facebook Story',
  });
  if (durationError) throw new PreflightRejectionError(durationError);

  const start = await fetch(`${FB_GRAPH}/${account.accountId}/video_stories`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ upload_phase: 'start', access_token: accessToken }),
  });
  if (!start.ok) throw await graphError('upload start', start);
  const { video_id: videoId, upload_url: uploadUrl } = (await start.json()) as {
    video_id?: string;
    upload_url?: string;
  };
  if (!videoId || !uploadUrl) throw new Error('Facebook story upload start returned no video id or upload URL');

  const upload = await fetch(
    uploadUrl,
    streamedInit({
      method: 'POST',
      headers: {
        Authorization: `OAuth ${accessToken}`,
        offset: '0',
        file_size: String(media.size),
        'Content-Length': String(media.size),
        'Content-Type': 'application/octet-stream',
      },
      body: storageRangeBody(media.file, 0, media.size - 1),
    }),
  );
  if (!upload.ok) throw await graphError('video upload', upload);

  const finish = await fetch(`${FB_GRAPH}/${account.accountId}/video_stories`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ video_id: videoId, upload_phase: 'finish', access_token: accessToken }),
  });
  if (!finish.ok) throw await graphError('publish', finish);
  return storyPostId(await finish.json(), videoId);
}

function storyPostId(body: unknown, fallback?: string): string {
  const data = body as { success?: boolean; post_id?: string; id?: string };
  const id = data.post_id || data.id || fallback;
  if (!id) throw new Error(`Facebook story publish returned no post id: ${JSON.stringify(body)}`);
  return id;
}

/**
 * Publish one photo or video as a Page Story.
 *
 * `publishedUrl` is the Page itself: a story has no permalink of the
 * `/{page}/posts/{id}` shape, and it expires after 24 hours anyway.
 */
export async function publishFacebookStory(
  account: SocialAccount,
  media: StoryMedia,
): Promise<{ postId: string; publishedUrl: string }> {
  const accessToken = account.accessToken;
  if (!accessToken) throw new Error(`No Facebook access token found for account: ${account.accountName}`);

  const postId =
    media.kind === 'video'
      ? await publishVideoStory(account, accessToken, media)
      : await publishPhotoStory(account, accessToken, media);

  console.log(`✓ Published Facebook ${media.kind} story to ${account.accountName}: ${postId}`);
  return { postId, publishedUrl: `https://www.facebook.com/${account.accountId}` };
}
