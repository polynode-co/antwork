import { getAdminDb, admin } from '@/lib/firebase-admin';
import type { ScheduledPost, SocialAccount } from '@/types/database';
import { constructPlatformUrl } from '../common/url-constructor';
import { refreshYouTubeToken, isYouTubeTokenExpired } from './token';
import { isPathMediaType, resolveMediaContentType, extractFirebaseStorageUrl } from '../common/media-specs';
import { checkVideoDuration, checkDurationSeconds } from '../common/video-duration-check';
import { getMediaDurationsByUrl } from '@/lib/media/media-durations';
import { uploadInChunks, gcsRangeSource, CHUNK_BYTES } from './resumable-upload';

/**
 * Largest file we will pull into memory purely to measure its length.
 *
 * Only reached when the media library has no `durationSeconds` for the video —
 * i.e. media uploaded before duration capture existed. It matches the library's
 * own video cap, so every file that could take this path today behaves exactly
 * as it did when this function downloaded everything. Above it the length is
 * simply unknown, and an unknown length never blocks a publish.
 */
const DURATION_PROBE_MAX_BYTES = 100 * 1024 * 1024;
import { PreflightRejectionError } from '../common/error-parser';

const adminDb = getAdminDb();

/**
 * Publish to YouTube Shorts
 *
 * Shorts wants a vertical 9:16 video. The duration ceiling is NOT stated here —
 * it lives in `platform-rules.json` as `maxDurationSeconds`, which every guard
 * and the MCP server read. This comment used to say 60 seconds, which stopped
 * being true when YouTube raised the cutoff to three minutes in October 2024,
 * and nothing failed because nothing reads a comment.
 *
 * That ceiling is a *classification* boundary rather than an upload limit: a
 * longer video still uploads to YouTube, it is simply not categorised as a
 * Short. There is no Shorts flag in the API — YouTube infers it from aspect
 * ratio and duration. See the note in `platforms/common/media-specs.ts`.
 *
 * We upload the first video from mediaUrls and add the #Shorts hashtag. If no
 * video is provided we throw, because Shorts requires video content.
 */
export async function publishToYouTube(account: SocialAccount, post: ScheduledPost): Promise<{ postId?: string; publishedUrl?: string } | undefined> {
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

  console.log('Publishing to YouTube Shorts:', {
    accountName: account.accountName,
    accountId: account.accountId,
    hasAccessToken: !!account.accessToken,
    contentLength: post.content?.text?.length || 0,
    mediaCount: post.content?.mediaUrls?.length || 0
  });

  if (!account.accessToken) {
    console.error('No access token for YouTube Shorts account:', account.accountName);
    throw new Error(`No YouTube Shorts access token found for account: ${account.accountName}`);
  }

  const postText = post.content?.text?.trim() || '';
  const shortsHashtagRegex = /#shorts\b/i;
  const ensureShortsInTitle = (title: string) => {
    const baseTitle = title || `Short from ${new Date().toLocaleDateString()}`;
    return shortsHashtagRegex.test(baseTitle) ? baseTitle : `${baseTitle} #Shorts`.trim();
  };
  const ensureShortsInDescription = (description: string) => {
    if (!description) {
      return '#Shorts';
    }
    return shortsHashtagRegex.test(description) ? description : `${description}\n\n#Shorts`;
  };
  
  // YouTube Shorts requires video content - check if we have video media
  if (!post.content?.mediaUrls || post.content.mediaUrls.length === 0) {
    throw new Error('YouTube Shorts requires video content. Please add a video file to your post.');
  }

  // Find the first video file
  let videoPath: string | null = null;
  let videoContentType: string = 'video/mp4';
  // Kept alongside the path so the length can be looked up from the media
  // library by URL, and so the size is read from the metadata we already
  // fetched rather than by downloading the file to measure it.
  let videoMediaUrl: string | null = null;
  let videoSize = 0;

  for (const mediaUrl of post.content.mediaUrls) {
    try {
      // Extract Firebase Storage URL (handles both direct URLs and proxy URLs)
      const firebaseStorageUrl = extractFirebaseStorageUrl(mediaUrl);
      if (!firebaseStorageUrl) {
        console.warn(`Invalid Firebase Storage URL format: ${mediaUrl}`);
        continue;
      }

      // Extract the path from the Firebase Storage URL
      const pathMatch = firebaseStorageUrl.match(/\/o\/(.+?)\?/);
      if (!pathMatch || !pathMatch[1]) {
        console.warn(`Invalid Firebase Storage URL format: ${firebaseStorageUrl}`);
        continue;
      }

      const path = decodeURIComponent(pathMatch[1]);
      
      // Download from Firebase Storage to verify it exists and get metadata
      const bucket = admin.storage().bucket();
      const file = bucket.file(path);

      const [exists] = await file.exists();
      if (!exists) {
        console.warn(`File not found in storage: ${path}`);
        continue;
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
      // error-reporting: log-only — per-item media failure; it is collected into
      // mediaErrors and surfaced to the user, and the top-level publish outcome
      // is tiered in the publish route
      console.error(`Error checking media file ${mediaUrl}:`, error);
      continue;
    }
  }

  if (!videoPath) {
    throw new Error('No video file found in post media. YouTube Shorts requires video content.');
  }

  console.log('Found video file:', { videoPath, videoContentType, videoSize });

  const bucket = admin.storage().bucket();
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

  let durationError: string | null = null;
  if (durationSeconds !== null) {
    durationError = checkDurationSeconds('youtube', durationSeconds, {
      displayName: 'YouTube Shorts',
    });
  } else if (videoSize <= DURATION_PROBE_MAX_BYTES) {
    const [bytes] = await file.download();
    durationError = checkVideoDuration('youtube', bytes, { displayName: 'YouTube Shorts' });
  }

  // Shorts are classified by YouTube from aspect ratio and duration — there is
  // no flag to set. Over three minutes it is simply uploaded as a regular
  // video, which is not what anyone posting through a "Shorts" flow expects
  // and is invisible until they look at their channel.
  if (durationError) {
    throw new PreflightRejectionError(
      `${durationError} Longer videos still upload to YouTube, but they are not published as Shorts.`
    );
  }

  // Prepare video metadata for YouTube Shorts
  const videoTitle = ensureShortsInTitle(postText);
  const videoDescription = ensureShortsInDescription(postText);
  const normalizedTags =
    post.content?.hashtags
      ?.map(tag => tag.replace(/^#/, '').trim().substring(0, 30))
      .filter(Boolean) ?? [];
  if (!normalizedTags.some(tag => tag.toLowerCase() === 'shorts')) {
    normalizedTags.push('Shorts');
  }

  // Extract YouTube configuration from post metadata (set by user in compose sidebar)
  let privacyStatus = 'public'; // Default to public
  
  if (post.platformMetadata && typeof post.platformMetadata === 'object') {
    const metadata = post.platformMetadata as Record<string, { privacyStatus?: string }>;
    const accountMetadata = metadata[account.id];
    if (accountMetadata?.privacyStatus) {
      privacyStatus = accountMetadata.privacyStatus;
      console.log('Using privacy status from post platformMetadata:', privacyStatus);
    }
  }

  // YouTube Data API v3 - Resumable upload
  // Step 1: Initialize resumable upload
  const videoMetadata = {
    snippet: {
      title: videoTitle.substring(0, 100), // YouTube title limit is 100 chars
      description: videoDescription.substring(0, 5000), // YouTube description limit is 5000 chars
      tags: normalizedTags,
      categoryId: '22', // People & Blogs category
    },
    status: {
      privacyStatus: privacyStatus, // Uses user-configured privacy setting
    },
  };

  /**
   * Open a resumable session and return its upload URL.
   *
   * Only the session is opened here. The bytes go up in `uploadInChunks`,
   * which is why this can be retried after a token refresh without the retry
   * carrying a second copy of the upload logic — the shape the 401 handler
   * used to have, where the same PUT existed twice and only one of them was
   * ever updated.
   */
  const openSession = async (): Promise<Response> =>
    fetch(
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
          accessToken: admin.firestore.FieldValue.delete(),
          expiresAt: admin.firestore.FieldValue.delete(),
        });

        throw new Error('YouTube Shorts access token has expired. Please reconnect your YouTube Shorts account in Settings > Social Connections.');
      }
    } else {
      throw new Error(`YouTube API error (${initiateResponse.status}): ${errorText}`);
    }
  }

  // Get the upload URL from Location header
  const uploadUrl = initiateResponse.headers.get('Location');
  if (!uploadUrl) {
    throw new Error('YouTube did not return an upload URL');
  }

  console.log('Initiated YouTube resumable upload, streaming video data...', {
    size: videoSize,
    chunkBytes: CHUNK_BYTES,
  });

  // The bytes, one chunk at a time. Peak memory is a chunk, not the file.
  const uploadResult = await uploadInChunks(
    uploadUrl,
    gcsRangeSource(file, videoSize),
    videoContentType
  );

  const videoId = typeof uploadResult.id === 'string' ? uploadResult.id : undefined;
  const publishedUrl = videoId ? constructPlatformUrl('youtube', videoId, account) : undefined;

  console.log(`✓ Successfully published to YouTube channel: ${account.accountName}, video ID: ${videoId}`);

  return videoId ? { postId: videoId, publishedUrl } : undefined;
}
