import { getAdminDb, getAdminStorage } from '@/lib/firebase-admin';
import { FieldValue } from 'firebase-admin/firestore';
import type { ScheduledPost, SocialAccount } from '@/types/database';
import { constructPlatformUrl } from '../common/url-constructor';
import { refreshYouTubeToken, isYouTubeTokenExpired } from './token';
import { isPathMediaType, resolveMediaContentType, extractFirebaseStorageUrl } from '../common/media-specs';
import { checkDurationSeconds } from '../common/video-duration-check';
import { readStoredVideoTrackInfo } from '../common/storage-stream';
import { videoOrientation, type VideoTrackInfo } from '../common/video-metadata';
import { getMediaDurationsByUrl } from '@/lib/media/media-durations';
import { uploadInChunks, gcsRangeSource, queryOffset, CHUNK_BYTES, ResumableUploadError, type UploadProgress } from './resumable-upload';
import type { ssrfSafeFetch } from '@/lib/ssrf-safe-fetch';
import { http1Fetch } from '../common/http1-fetch';
import { readYouTubeConfig, youtubeVideoTags, type YouTubePostConfig } from './config';
import { addYouTubeVideoToPlaylist, uploadYouTubeCaption } from './manage';
import { youtubeForceSslRequestedFor } from '@/lib/socials/youtube-scopes';
import { setYouTubeThumbnail } from './thumbnail';
import { shortsMaxDurationSeconds } from '../common/media-specs';

import { googleQuotaKind, MEDIA_DELETED_MESSAGE, MEDIA_NOT_IN_LIBRARY_MESSAGE, PreflightRejectionError, UploadOutcomeUnknown } from '../common/error-parser';
import { mediaFileException, mediaFileLabel } from '../common/media-file-failure';
import { googleErrorSummary } from '../common/google-error';
import { buildYouTubeUploadMetadata } from './upload-metadata';

const adminDb = getAdminDb();

/** Tries at opening the upload session when the connection itself fails. */
const OPEN_SESSION_ATTEMPTS = 3;

/**
 * For a caller that survives being cut off mid-upload (`youtube-uploads/send.ts`).
 * With these, a second attempt asks the first one's session how far it got
 * and carries on from there, so it cannot make a second video.
 */
export interface YouTubeUploadHooks extends Omit<UploadProgress, 'from'> {
  /** The session an earlier attempt opened for this same video and text. */
  session?: string | null;
  /** Whether that attempt had started its last chunk. */
  lastChunkSent?: boolean;
  /** Awaited before any byte is sent. */
  onSession: (url: string) => Promise<void>;
  /** Reads the cover, when it is not behind a public link. */
  readCover?: typeof ssrfSafeFetch;
}

/** YouTube took the whole file and turned the video down: that upload is over, and nothing is on the channel. */
export class VideoRejected extends PreflightRejectionError {
  constructor(reason: string | undefined) {
    super(`YouTube rejected this video (${reason || 'unspecified'}). It was uploaded but will not be published.`);
    this.name = 'VideoRejected';
  }
}

/** YouTube will not answer for this session any more: gone, or refused for good. A limit is neither. */
export function sessionLost(error: unknown): boolean {
  return (
    error instanceof ResumableUploadError &&
    !error.refusedBytes &&
    error.status >= 400 &&
    error.status < 500 &&
    error.status !== 408 &&
    error.status !== 429 &&
    googleQuotaKind(error.message) === null
  );
}

/** Between questions about an upload whose ending was cut off, when no later attempt can ask. */
const ENDING_WAITS_MS = [2_000, 8_000, 20_000];

/** The finished video, or null when YouTube is missing bytes, so there is none. Throws when it does not say. */
async function askEnding(uploadUrl: string, size: number): Promise<string | null> {
  for (const wait of ENDING_WAITS_MS) {
    await new Promise((resolve) => setTimeout(resolve, wait));
    try {
      const state = await queryOffset(uploadUrl, size);
      if (state.done) return state.body;
      if (state.offset < size) return null;
    } catch (error) {
      // error-reporting: log-only — asked again below; silence to the end is thrown as unknown.
      console.warn('[youtube] no answer about how the upload ended:', error instanceof Error ? error.message : error);
    }
  }
  throw new UploadOutcomeUnknown();
}

/** How far an earlier attempt's session got; null when it is gone with nothing in it. */
async function resumeSession(hooks: YouTubeUploadHooks, size: number) {
  if (!hooks.session) return null;
  try {
    return await queryOffset(hooks.session, size);
  } catch (error) {
    // error-reporting: log-only — a session YouTube forgot is started over or
    // thrown as unknown; anything else goes to the caller, which retries it.
    if (!sessionLost(error)) throw error;
    if (hooks.lastChunkSent) throw new UploadOutcomeUnknown();
    return null;
  }
}

/**
 * Publish a video to YouTube.
 *
 * This published Shorts and only Shorts for most of its life: it refused
 * anything over three minutes, force-appended `#Shorts` to the title, the
 * description and the tags, and linked to `youtube.com/shorts/`. None of that
 * was YouTube's rule. Three minutes is the boundary at which YouTube stops
 * *classifying* an upload as a Short, not a limit on uploading, and there is
 * no Shorts flag in the API at all — YouTube infers it from duration and
 * aspect ratio. See the note in `platforms/common/media-specs.ts`.
 *
 * So a Short is now one shape of YouTube video rather than the only one. The
 * `#Shorts` treatment is applied when the video is short enough to earn it, or
 * when the caller says so outright; title, description, category, kids
 * designation and release time come from `platformMetadata` via
 * `readYouTubeConfig`, each defaulting to what this function used to hardcode.
 *
 * The bytes go up through `resumable-upload.ts`, one chunk at a time.
 */
export async function publishToYouTube(account: SocialAccount, post: ScheduledPost, hooks?: YouTubeUploadHooks): Promise<{ postId?: string; publishedUrl?: string } | undefined> {
  // Proactively refresh token if expired or about to expire
  if (isYouTubeTokenExpired(account) && account.refreshToken) {
    console.log(`YouTube access token expired or expiring soon for account ${account.accountName}, refreshing...`);
    try {
      await refreshYouTubeToken(account);
      console.log(`✓ Proactively refreshed YouTube token for account ${account.accountName}`);
    } catch (refreshError) {
      // error-reporting: log-only — the 401 handler on the call below performs
      // the real refresh and marks the account for reconnection
      // If proactive refresh fails, we'll still try to publish and let the 401 handler deal with it
      // This prevents issues if the refresh fails but the token is still valid
      console.warn(`Proactive YouTube token refresh failed, will attempt publish with current token:`, refreshError);
    }
  }

  console.log('Publishing to YouTube:', {
    accountName: account.accountName,
    accountId: account.accountId,
    hasAccessToken: !!account.accessToken,
    contentLength: post.content?.text?.length || 0,
    mediaCount: post.content?.mediaUrls?.length || 0
  });

  if (!account.accessToken) {
    console.error('No access token for YouTube account:', account.accountName);
    throw new Error(`No YouTube access token found for account: ${account.accountName}`);
  }

  const postText = post.content?.text?.trim() || '';
  const config = readYouTubeConfig(post.platformMetadata, account.id);
  const shortsHashtagRegex = /#shorts\b/i;
  const ensureShortsInTitle = (title: string) => {
    const baseTitle = title || `Video from ${new Date().toLocaleDateString()}`;
    return shortsHashtagRegex.test(baseTitle) ? baseTitle : `${baseTitle} #Shorts`.trim();
  };
  const ensureShortsInDescription = (description: string) => {
    if (!description) {
      return '#Shorts';
    }
    return shortsHashtagRegex.test(description) ? description : `${description}\n\n#Shorts`;
  };
  
  // YouTube is a video platform - check we actually have one
  if (!post.content?.mediaUrls || post.content.mediaUrls.length === 0) {
    throw new Error('YouTube requires video content. Please add a video file to your post.');
  }

  // Find the first video file
  let videoPath: string | null = null;
  let videoContentType: string = 'video/mp4';
  // Kept alongside the path so the length can be looked up from the media
  // library by URL, and so the size is read from the metadata we already
  // fetched rather than by downloading the file to measure it.
  let videoMediaUrl: string | null = null;
  let videoSize = 0;

  // A file that cannot be read stops the publish: it used to be skipped for
  // the next video in the post, which then went out in its place (#3556,
  // `media-file-failure.ts`). Files that are not videos are still passed over.
  const mediaUrls = post.content.mediaUrls;
  for (const [index, mediaUrl] of mediaUrls.entries()) {
    const label = mediaFileLabel(mediaUrl, index, mediaUrls.length);
    try {
      // Extract Firebase Storage URL (handles both direct URLs and proxy URLs)
      const firebaseStorageUrl = extractFirebaseStorageUrl(mediaUrl);
      // Extract the path from the Firebase Storage URL
      const pathMatch = firebaseStorageUrl?.match(/\/o\/(.+?)\?/);
      if (!pathMatch || !pathMatch[1]) {
        console.warn(`Invalid Firebase Storage URL format: ${mediaUrl}`);
        throw new PreflightRejectionError(MEDIA_NOT_IN_LIBRARY_MESSAGE);
      }

      const path = decodeURIComponent(pathMatch[1]);

      // Download from Firebase Storage to verify it exists and get metadata
      const bucket = getAdminStorage().bucket();
      const file = bucket.file(path);

      const [exists] = await file.exists();
      if (!exists) {
        console.warn(`File not found in storage: ${path}`);
        throw new PreflightRejectionError(MEDIA_DELETED_MESSAGE);
      }

      // Get metadata to check content type (files may not have extensions)
      const [metadata] = await file.getMetadata();
      
      // Check if this is a video file using both path detection and metadata contentType
      const isVideoFromPath = isPathMediaType(path, 'video');
      const isVideoFromContentType = metadata.contentType?.startsWith('video/') ?? false;
      const isVideo = isVideoFromPath || isVideoFromContentType;
      
      if (!isVideo) {
        console.log(`Skipping non-video file: ${path} (contentType: ${metadata.contentType || 'unknown'})`);
        continue;
      }

      const extension = path.split('.').pop();
      const contentType = resolveMediaContentType(metadata.contentType, extension, true);

      // Use the first video file found
      videoPath = path;
      videoContentType = contentType;
      videoMediaUrl = mediaUrl;
      videoSize = Number(metadata.size ?? 0);
      break;
    } catch (error) {
      // error-reporting: log-only — rethrown to the publish route, which
      // classifies and reports it; nothing has been uploaded yet
      console.error(`Error checking media file ${mediaUrl}:`, error);
      throw mediaFileException('YouTube', label, error);
    }
  }

  if (!videoPath) {
    throw new Error('No video file found in post media. YouTube requires video content.');
  }

  console.log('Found video file:', { videoPath, videoContentType, videoSize });

  const bucket = getAdminStorage().bucket();
  const file = bucket.file(videoPath);

  // A size of zero means the object metadata did not give us one, and the
  // resumable protocol needs a byte count up front for `Content-Range`. There
  // is nothing to upload and nothing to measure.
  if (videoSize <= 0) {
    throw new Error('The video file in this post is empty. Re-upload it and try again.');
  }

  // How long is it? Asked without downloading anything, where we can.
  //
  // The library stamps `durationSeconds` at upload, so the answer is normally
  // one indexed read. The buffer parse below is the fallback for media that
  // predates that, and it is bounded: it exists to preserve the exact
  // behaviour small files had when this function downloaded everything, not to
  // reintroduce it for large ones.
  //
  // An unknown duration returns null and null never blocks — see the header of
  // `video-duration-check.ts`. Refusing a valid video because we could not
  // measure it would be worse than the late rejection this prevents.
  let durationSeconds: number | null = null;
  if (videoMediaUrl && post.workspaceId) {
    const known = await getMediaDurationsByUrl(post.workspaceId, [videoMediaUrl]);
    durationSeconds = known.get(videoMediaUrl) ?? null;
  }

  // The picture's shape, and the length when the library did not have it.
  // Only the file's `moov` box is read, never the whole video: a full
  // download here can take the instance over its memory limit
  // (`storage-stream.ts`). Skipped when the caller already decided the Shorts
  // tag and the length is known, since then nothing below needs it.
  let track: VideoTrackInfo | null = null;
  if (config.shorts === undefined || durationSeconds === null) {
    track = await readStoredVideoTrackInfo(file, videoSize);
    durationSeconds ??= track?.durationSeconds ?? null;
  }

  let durationError: string | null = null;
  if (durationSeconds !== null) {
    durationError = checkDurationSeconds('youtube', durationSeconds, {
      displayName: 'YouTube',
    });
  }

  // Over YouTube's own ceiling — twelve hours — nothing can be done. That is a
  // refusal. Being longer than a Short is not, any more, and used to be.
  if (durationError) {
    throw new PreflightRejectionError(durationError);
  }

  /**
   * Is this a Short?
   *
   * There is no flag for it: YouTube classifies from duration and aspect
   * ratio, a vertical or square video of three minutes or less. So this
   * decides one thing only — whether to add the `#Shorts` hashtag and tag —
   * and never the outcome. Both are checked: a 90-second landscape tutorial
   * is a regular video, and used to come out titled "… #Shorts".
   *
   * The default is inferred from length rather than assumed, which is the
   * behaviour change. Every video published before this was tagged `#Shorts`
   * unconditionally, including one that YouTube had already filed as long-form.
   * An unmeasurable video is left untagged: wrongly labelling a long video a
   * Short is worse than leaving the label off a genuine one.
   */
  const shortsBoundary = shortsMaxDurationSeconds('youtube');
  const orientation = videoOrientation(track);
  const isShort =
    config.shorts ??
    (durationSeconds !== null && shortsBoundary !== undefined && orientation !== null
      ? durationSeconds <= shortsBoundary && orientation !== 'landscape'
      : false);

  // Title and description are separate fields now. They were the same string,
  // so a title worth reading was also the first line of the description.
  const rawTitle = config.title?.trim() || postText;
  const rawDescription = config.description?.trim() || postText;
  const videoTitle = isShort ? ensureShortsInTitle(rawTitle) : (rawTitle || `Video from ${new Date().toLocaleDateString()}`);
  const videoDescription = isShort ? ensureShortsInDescription(rawDescription) : rawDescription;

  const normalizedTags = youtubeVideoTags(config, post.content?.hashtags);
  if (isShort && !normalizedTags.some(tag => tag.toLowerCase() === 'shorts')) {
    normalizedTags.push('Shorts');
  }

  const categoryId = config.categoryId || '22';

  // `publishAt` only means anything on a private video: YouTube holds it and
  // makes it public at that instant. Sent on a public one it is ignored, which
  // would silently publish immediately. Forced rather than validated, so the
  // caller cannot express the broken combination.
  //
  // Every field is held to the Data API's limits before the send, and one only
  // the person can fix is refused naming it (`upload-metadata.ts`, #3611).
  const { metadata: videoMetadata, effectivePrivacy, publishAt, adjusted } = buildYouTubeUploadMetadata({
    title: videoTitle,
    description: videoDescription,
    tags: normalizedTags,
    categoryId,
    config,
  });

  console.log('YouTube video settings:', {
    isShort,
    orientation,
    privacyStatus: effectivePrivacy,
    categoryId,
    hasExplicitTitle: Boolean(config.title),
    publishAt,
    madeForKids: config.madeForKids ?? null,
    containsSyntheticMedia: config.containsSyntheticMedia ?? null,
    adjustedToFit: adjusted,
  });

  /**
   * Open a resumable session and return its upload URL.
   *
   * Only the session is opened here. The bytes go up in `uploadInChunks`,
   * which is why this can be retried after a token refresh without the retry
   * carrying a second copy of the upload logic — the shape the 401 handler
   * used to have, where the same PUT existed twice and only one of them was
   * ever updated.
   *
   * HTTP/1.1 like the chunks (see `http1-fetch.ts`, #3461), and a reset is
   * retried in place: a session holds no video until its bytes arrive, so
   * opening a second one after a lost answer cannot publish twice.
   */
  const openSession = async (): Promise<Response> => {
    for (let attempt = 1; ; attempt++) {
      try {
        return await http1Fetch(
          `https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status`,
          {
            method: 'POST',
            headers: {
              'Authorization': `Bearer ${account.accessToken}`,
              'Content-Type': 'application/json',
              'X-Upload-Content-Type': videoContentType,
              'X-Upload-Content-Length': String(videoSize),
            },
            body: JSON.stringify(videoMetadata),
          }
        );
      } catch (error) {
        // error-reporting: log-only — a transport failure is retried; the last
        // one is thrown to the publish route, which classifies and reports it
        if (attempt >= OPEN_SESSION_ATTEMPTS) throw error;
      }
    }
  };

  const earlier = hooks ? await resumeSession(hooks, videoSize) : null;
  let uploadUrl = earlier && hooks?.session ? hooks.session : null;
  if (!uploadUrl) {
    let initiateResponse = await openSession();

    if (!initiateResponse.ok) {
      const errorText = await initiateResponse.text();
      console.error('YouTube upload initiation failed:', {
        status: initiateResponse.status,
        statusText: initiateResponse.statusText,
        error: errorText,
      });

      // Check for expired token error - try refresh first
      const errorTextLower = errorText.toLowerCase();
      const looksLikeDeadToken =
        (initiateResponse.status === 401 || initiateResponse.status === 403) &&
        errorTextLower.includes('token') &&
        (errorTextLower.includes('expired') || errorTextLower.includes('invalid'));

      if (looksLikeDeadToken) {
        let refreshed = false;
        if (account.refreshToken) {
          try {
            console.log('YouTube token expired, attempting refresh...');
            await refreshYouTubeToken(account);
            refreshed = true;
          } catch (refreshError) {
            // error-reporting: log-only — a failed refresh falls through to the
            // reconnection marking below, which is the real report
            console.error('YouTube token refresh failed:', refreshError);
          }
        }

        if (refreshed) {
          initiateResponse = await openSession();
        }

        if (!refreshed || !initiateResponse.ok) {
          // Refresh failed, or the new token was refused too. Mark for reconnect.
          const accountRef = adminDb.collection('social_accounts').doc(account.id);
          await accountRef.update({
            isActive: false,
            accessToken: FieldValue.delete(),
            expiresAt: FieldValue.delete(),
          });

          throw new Error('YouTube access token has expired. Please reconnect your YouTube account in Settings > Social Connections.');
        }
      } else {
        // Google's body summarised, the refused field first, so the post's
        // clipped error and the analytics event keep what was refused (#3611).
        throw new Error(`YouTube API error (${initiateResponse.status}): ${googleErrorSummary(errorText)}`);
      }
    }

    // Get the upload URL from Location header
    uploadUrl = initiateResponse.headers.get('Location');
    if (!uploadUrl) {
      throw new Error('YouTube did not return an upload URL');
    }
    await hooks?.onSession(uploadUrl);
  }

  console.log('Initiated YouTube resumable upload, streaming video data...', {
    size: videoSize,
    chunkBytes: CHUNK_BYTES,
  });

  // The bytes, one chunk at a time. Peak memory is a chunk, not the file.
  let uploadResult: Record<string, unknown>;
  if (earlier?.done) {
    uploadResult = JSON.parse(earlier.body) as Record<string, unknown>;
  } else {
    let ending = false;
    try {
      uploadResult = await uploadInChunks(uploadUrl, gcsRangeSource(file, videoSize), videoContentType, undefined, {
        from: earlier?.offset,
        onProgress: hooks?.onProgress,
        onLastChunk: async () => {
          await hooks?.onLastChunk?.();
          ending = true;
        },
      });
    } catch (error) {
      // error-reporting: log-only — thrown on, unless YouTube turns out to have the video.
      // A caller with hooks kept the session and asks it on its next turn. For
      // the others the next attempt is a new upload, so this one is settled first.
      if (hooks || !ending || (error instanceof ResumableUploadError && error.refusedBytes)) throw error;
      const body = await askEnding(uploadUrl, videoSize);
      if (body === null) throw error;
      uploadResult = JSON.parse(body) as Record<string, unknown>;
    }
  }

  const videoId = typeof uploadResult.id === 'string' ? uploadResult.id : undefined;

  // What did YouTube actually do with it?
  //
  // The response carries `status`, and this used to read `id` and nothing
  // else — so a video YouTube refused outright was reported as published, with
  // a link to a page that shows an error. `rejectionReason` names causes the
  // user can act on: a duplicate upload, a copyright claim, a trademark.
  const returnedStatus = (uploadResult.status ?? {}) as {
    uploadStatus?: string;
    rejectionReason?: string;
    privacyStatus?: string;
  };

  if (returnedStatus.uploadStatus === 'rejected') {
    throw new VideoRejected(returnedStatus.rejectionReason);
  }

  // The visibility safety net. YouTube can store an upload as private even
  // when `privacyStatus` asked for public or unlisted, and nothing in the
  // response says so except this field disagreeing with the request. This was
  // written for unaudited API projects, whose uploads used to be forced
  // private; Google's videos.insert page (updated 2026-10-08) says they no
  // longer are, but any other downgrade still shows up here. Logged rather than thrown: the video
  // exists and the post did publish, so failing it would be wrong — but a
  // silent downgrade to private is exactly the kind of thing nobody notices
  // until they wonder why a launch got no views.
  if (
    returnedStatus.privacyStatus &&
    effectivePrivacy !== 'private' &&
    returnedStatus.privacyStatus === 'private'
  ) {
    console.warn(
      `YouTube stored this video as private although '${effectivePrivacy}' was requested. ` +
        `Check the channel's status and the project's API compliance.`,
      { videoId, accountId: account.id }
    );
  }

  // The custom thumbnail, once the video exists. Best-effort: the video is
  // published either way (`thumbnail.ts`).
  if (videoId && typeof config.thumbnailUrl === 'string' && config.thumbnailUrl.trim() && account.accessToken) {
    const thumb = await setYouTubeThumbnail({
      videoId,
      accessToken: account.accessToken,
      imageUrl: config.thumbnailUrl.trim(),
      ...(hooks?.readCover ? { fetchImage: hooks.readCover } : {}),
    });
    if (!thumb.ok) {
      console.warn(`[youtube] custom thumbnail not set: ${thumb.reason}`, { videoId, accountId: account.id });
    }
  }

  // Caption tracks and the playlist, once the video exists. Best-effort like
  // the thumbnail, and only where the channel was asked for youtube.force-ssl.
  if (videoId) await applyYouTubeExtras(account, videoId, config, effectivePrivacy);

  const publishedUrl = videoId ? constructPlatformUrl('youtube', videoId, account) : undefined;

  console.log(`✓ Successfully published to YouTube channel: ${account.accountName}, video ID: ${videoId}`);

  return videoId ? { postId: videoId, publishedUrl } : undefined;
}

/**
 * After the upload: the post's caption tracks and its playlist (`manage.ts`).
 * Never throws. The video is published either way; what did not go on is
 * logged for the post.
 */
async function applyYouTubeExtras(
  account: SocialAccount,
  videoId: string,
  config: YouTubePostConfig,
  privacyStatus: string,
): Promise<void> {
  const captions = Array.isArray(config.captions) ? config.captions : [];
  const playlist = typeof config.playlist === 'string' ? config.playlist.trim() : '';
  if (!captions.length && !playlist) return;
  if (!youtubeForceSslRequestedFor(account.ownerId)) {
    console.warn('[youtube] captions/playlist skipped: the channel was not asked for youtube.force-ssl yet', {
      videoId,
      accountId: account.id,
    });
    return;
  }
  for (const caption of captions) {
    try {
      await uploadYouTubeCaption(account, videoId, caption);
    } catch (error) {
      // error-reporting: log-only — the video is published; a caption YouTube refused is the channel's to retry
      console.warn(`[youtube] caption ${caption.language} not added:`, error instanceof Error ? error.message : error, { videoId });
    }
  }
  if (playlist) {
    try {
      await addYouTubeVideoToPlaylist(account, videoId, playlist, { privacyStatus });
    } catch (error) {
      // error-reporting: log-only — the video is published; the playlist is best-effort
      console.warn('[youtube] playlist not set:', error instanceof Error ? error.message : error, { videoId });
    }
  }
}
