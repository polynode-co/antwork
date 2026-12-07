import { getAdminStorage } from '@/lib/firebase-admin';
import { pdfToPng } from 'pdf-to-png-converter';
import sharp from 'sharp';
import type { ScheduledPost, SocialAccount } from '@/types/database';
import { constructPlatformUrl } from '../common/url-constructor';
import { refreshXToken, isXTokenExpired } from './token';
import { isPathMediaType, resolveMediaContentType, extractFirebaseStorageUrl } from '../common/media-specs';
import { adaptImageForPlatform } from '../common/image-processor';
import { checkDurationSeconds } from '../common/video-duration-check';
import { readStoredVideoDurationSeconds } from '../common/storage-stream';
import { readVideoDurationSeconds } from '../common/video-metadata';
import { MEDIA_DELETED_MESSAGE, MEDIA_NOT_IN_LIBRARY_MESSAGE, PreflightRejectionError, xHeldTo280Message } from '../common/error-parser';
import { mediaFileAnswerError, mediaFileException, mediaFileLabel, mediaFileRefused } from '../common/media-file-failure';
import { accountTextLimit, validateTextForPlatform } from '../common/text-validations';
import { reportServerError } from '@/lib/server-error-reporting';
import {
  postReplyChain,
  threadPartsFor,
  threadPartsProblem,
  threadPartsProblemMessage,
  type PublishResult,
  type ThreadChainRecord,
} from '../common/thread-chain';

const X_MAX_IMAGES_PER_POST = 4;

/**
 * More than one frame. A GIF sharp cannot read counts as animated: X's own
 * GIF processing then decides, and its refusal names the file.
 */
async function isAnimatedGif(buffer: Buffer): Promise<boolean> {
  try {
    const { pages } = await sharp(buffer, { animated: true }).metadata();
    return (pages ?? 1) > 1;
  } catch (error) {
    // error-reporting: log-only — an unreadable GIF goes to X as animated
    console.warn('Could not read GIF frames:', error);
    return true;
  }
}

/**
 * Read total page count via pdfjs-dist (a transitive dep of pdf-to-png-converter).
 * Returns -1 if the peek fails — callers should treat that as "unknown".
 */
async function getPdfPageCount(pdfBuffer: Buffer): Promise<number> {
  try {
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
    // pdfjs-dist 6 dropped PDFDocumentProxy.destroy(); teardown now lives only
    // on the loading task, which is what owns the worker. The finally block
    // terminates it even when the document rejects, so a malformed PDF cannot
    // leak a worker per publish.
    const loadingTask = pdfjs.getDocument({ data: new Uint8Array(pdfBuffer) });
    try {
      const doc = await loadingTask.promise;
      return doc.numPages;
    } finally {
      await loadingTask.destroy();
    }
  } catch (error) {
    // error-reporting: log-only — only suppresses a truncation warning
    console.warn('pdfjs-dist page-count peek failed, truncation warnings will be suppressed:', error);
    return -1;
  }
}

/**
 * Render the first N pages of a PDF to PNG buffers.
 * X has no native PDF/carousel support, so PDFs are posted as a multi-image tweet
 * with each page rendered to a separate image. Uses pdfjs-dist under the hood.
 * Returns both the rendered pages and the source PDF's total page count so callers
 * can surface truncation warnings when the PDF exceeds X's 4-media cap.
 */
async function renderPdfPagesToPng(
  pdfBuffer: Buffer,
  maxPages: number
): Promise<{ pages: Buffer[]; totalPages: number }> {
  const totalPages = await getPdfPageCount(pdfBuffer);
  const pageNumbers = Array.from({ length: maxPages }, (_, i) => i + 1);
  const rendered = await pdfToPng(pdfBuffer, {
    viewportScale: 2.0,
    pagesToProcess: pageNumbers,
  });
  const pages = rendered
    .map(page => page.content)
    .filter((content): content is Buffer => Boolean(content));
  return { pages, totalPages };
}

/**
 * Upload a video or an animated GIF to X using the chunked upload flow
 * (INIT → APPEND → FINALIZE → STATUS).
 *
 * A GIF goes this way too, as `tweet_gif`: X processes animated GIFs
 * asynchronously, and a GIF sent through the simple upload as `tweet_image`
 * gets a media id that X then refuses on the post with "Your media IDs are
 * invalid". The STATUS poll below waits for processing to succeed before the
 * id is attached.
 * Docs: https://docs.x.com/x-api/media/quickstart/media-upload-chunked
 */
async function uploadChunkedToX(
  accessToken: string,
  readChunk: (start: number, end: number) => Promise<Buffer>,
  contentType: string,
  totalBytes: number,
  account: SocialAccount,
  mediaCategory: 'tweet_video' | 'tweet_gif',
  fileLabel: string
): Promise<string> {
  const isGif = mediaCategory === 'tweet_gif';
  // A GIF's refusal names the file, so the advice says which file to replace
  // (`mediaFileRefusalAdvice`); a video keeps the step in its message.
  const stepFailed = (step: string, status: number, errorText: string): Error =>
    isGif
      ? mediaFileAnswerError('X', fileLabel, status, errorText)
      : new Error(`X chunked upload ${step} failed (${status}): ${errorText}`);
  // X documents 5 MB as the chunked-upload max per segment, but their gateway
  // returns 413 once the multipart envelope (boundary + form fields) pushes
  // the request over 5 MB total. Stay 1 MB under the documented cap so the
  // envelope overhead can't bump the request size past the wire limit.
  // Repro: 2026-05-20 prd failure, "APPEND segment 0 failed (413): " (empty body).
  const CHUNK_SIZE = 4 * 1024 * 1024;
  const MAX_STATUS_POLLS = 60; // Max polling attempts for processing

  // Helper to make authenticated requests with token refresh
  const makeRequest = async (
    url: string,
    options: RequestInit,
    currentToken: string
  ): Promise<{ response: Response; token: string }> => {
    const response = await fetch(url, {
      ...options,
      headers: {
        ...options.headers as Record<string, string>,
        'Authorization': `Bearer ${currentToken}`,
      },
    });

    if (response.status === 401 && account.refreshToken) {
      console.log('X token expired during chunked upload, refreshing...');
      const newToken = await refreshXToken(account);
      const retryResponse = await fetch(url, {
        ...options,
        headers: {
          ...options.headers as Record<string, string>,
          'Authorization': `Bearer ${newToken}`,
        },
      });
      return { response: retryResponse, token: newToken };
    }

    return { response, token: currentToken };
  };

  let token = accessToken;

  // Step 1: INITIALIZE — start the upload session
  // Docs: https://docs.x.com/x-api/media/initialize-media-upload
  console.log('📤 [Chunked] INITIALIZE: Starting upload...', { contentType, totalBytes, mediaCategory });

  const initResult = await makeRequest('https://api.x.com/2/media/upload/initialize', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      media_type: contentType,
      total_bytes: totalBytes,
      media_category: mediaCategory,
    }),
  }, token);
  token = initResult.token;

  if (!initResult.response.ok) {
    const errorText = await initResult.response.text();
    console.error('❌ [Chunked] INITIALIZE failed:', errorText);
    if (initResult.response.status === 401 || initResult.response.status === 403) {
      throw new Error(`X Media upload auth error (${initResult.response.status}): ${errorText}`);
    }
    throw stepFailed('INITIALIZE', initResult.response.status, errorText);
  }

  const initData = await initResult.response.json();
  const mediaId = initData.data?.id;
  if (!mediaId) {
    throw new Error('X chunked upload INITIALIZE did not return a media id');
  }
  console.log('✓ [Chunked] INITIALIZE complete, media_id:', mediaId);

  // Step 2: APPEND — upload chunks
  // Docs: https://docs.x.com/x-api/media/append-media-upload
  const totalChunks = Math.ceil(totalBytes / CHUNK_SIZE);
  console.log(`📤 [Chunked] APPEND: Uploading ${totalChunks} chunk(s)...`);

  for (let segmentIndex = 0; segmentIndex < totalChunks; segmentIndex++) {
    const start = segmentIndex * CHUNK_SIZE;
    const end = Math.min(start + CHUNK_SIZE, totalBytes);
    // One 4 MB range from storage at a time: the whole video never sits in
    // memory (#2927: a large video held twice can exhaust the instance).
    const chunk = new Uint8Array(await readChunk(start, end));

    console.log(`  Chunk ${segmentIndex + 1}/${totalChunks}: ${chunk.byteLength} bytes`);

    const appendForm = new FormData();
    appendForm.append('media', new Blob([chunk], { type: contentType }));
    appendForm.append('segment_index', String(segmentIndex));

    const appendResult = await makeRequest(
      `https://api.x.com/2/media/upload/${mediaId}/append`,
      { method: 'POST', body: appendForm },
      token
    );
    token = appendResult.token;

    if (!appendResult.response.ok) {
      const errorText = await appendResult.response.text();
      console.error(`❌ [Chunked] APPEND segment ${segmentIndex} failed:`, errorText);
      throw stepFailed('APPEND', appendResult.response.status, errorText);
    }
    console.log(`  ✓ Chunk ${segmentIndex + 1} uploaded`);
  }

  // Step 3: FINALIZE — complete the upload
  // Docs: https://docs.x.com/x-api/media/media-upload-finalize
  console.log('📤 [Chunked] FINALIZE: Completing upload...');

  const finalizeResult = await makeRequest(
    `https://api.x.com/2/media/upload/${mediaId}/finalize`,
    { method: 'POST' },
    token
  );
  token = finalizeResult.token;

  if (!finalizeResult.response.ok) {
    const errorText = await finalizeResult.response.text();
    console.error('❌ [Chunked] FINALIZE failed:', errorText);
    throw stepFailed('FINALIZE', finalizeResult.response.status, errorText);
  }

  const finalizeData = await finalizeResult.response.json();
  console.log('✓ [Chunked] FINALIZE response:', JSON.stringify(finalizeData));

  // Step 4: STATUS — poll for video processing completion
  // Docs: https://docs.x.com/x-api/media/get-media-upload-status
  const processingInfo = finalizeData.data?.processing_info;
  if (processingInfo && processingInfo.state !== 'succeeded') {
    console.log('⏳ [Chunked] STATUS: Waiting for video processing...');

    let checkAfterSecs = processingInfo.check_after_secs || 5;

    for (let poll = 0; poll < MAX_STATUS_POLLS; poll++) {
      console.log(`  Polling in ${checkAfterSecs}s (attempt ${poll + 1}/${MAX_STATUS_POLLS})...`);
      await new Promise(resolve => setTimeout(resolve, checkAfterSecs * 1000));

      const statusResult = await makeRequest(
        `https://api.x.com/2/media/upload?command=STATUS&media_id=${mediaId}`,
        { method: 'GET' },
        token
      );
      token = statusResult.token;

      if (!statusResult.response.ok) {
        const errorText = await statusResult.response.text();
        console.error('❌ [Chunked] STATUS check failed:', errorText);
        throw new Error(`X chunked upload STATUS failed (${statusResult.response.status}): ${errorText}`);
      }

      const statusData = await statusResult.response.json();
      const info = statusData.data?.processing_info;
      console.log(`  Processing state: ${info?.state || 'unknown'}, progress: ${info?.progress_percent ?? '?'}%`);

      if (!info || info.state === 'succeeded') {
        console.log('✓ [Chunked] Video processing complete');
        return mediaId;
      }

      if (info.state === 'failed') {
        const errorMsg = info.error?.message || 'Video processing failed';
        console.error('❌ [Chunked] Media processing failed:', errorMsg);
        if (isGif) {
          // Final: X will not take this GIF however often it is sent.
          throw mediaFileRefused('X', fileLabel, `X could not process this animated GIF: ${errorMsg.replace(/[()]/g, '')}`);
        }
        throw new Error(`X video processing failed: ${errorMsg}`);
      }

      // Update wait time from server response
      checkAfterSecs = info.check_after_secs || 5;
    }

    throw new Error('X video processing timed out after max polling attempts');
  }

  console.log('✓ [Chunked] Video upload complete (no processing wait needed)');
  return mediaId;
}

/**
 * Upload a single image buffer to X via the v2 simple-upload Media API.
 * Returns the media_id, or throws with a descriptive error naming `fileLabel`
 * (`media-file-failure.ts`). Refreshes the access token once on 401.
 */
async function uploadImageToX(
  account: SocialAccount,
  buffer: Buffer,
  contentType: string,
  fileLabel: string
): Promise<string> {
  const arrayBuffer = buffer.buffer.slice(
    buffer.byteOffset,
    buffer.byteOffset + buffer.byteLength
  ) as ArrayBuffer;

  const buildFormData = (): FormData => {
    const form = new FormData();
    form.append('media', new Blob([arrayBuffer], { type: contentType }));
    form.append('media_category', 'tweet_image');
    form.append('media_type', contentType);
    return form;
  };

  const doUpload = async (accessToken: string): Promise<Response> => {
    return fetch('https://api.x.com/2/media/upload', {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${accessToken}` },
      body: buildFormData()
    });
  };

  let uploadResponse = await doUpload(account.accessToken || '');
  console.log('X Media API response status:', uploadResponse.status, uploadResponse.statusText);

  if (!uploadResponse.ok && uploadResponse.status === 401 && account.refreshToken) {
    console.log('X token expired during media upload, attempting refresh...');
    const newToken = await refreshXToken(account);
    uploadResponse = await doUpload(newToken);
  }

  if (!uploadResponse.ok) {
    const errorText = await uploadResponse.text();
    console.error('❌ X Media upload error:', {
      status: uploadResponse.status,
      statusText: uploadResponse.statusText,
      error: errorText
    });
    if (uploadResponse.status === 401 || uploadResponse.status === 403) {
      console.error('⚠️  Authentication error - X OAuth token may be missing media upload scope');
      throw new Error(`X Media upload auth error (${uploadResponse.status}): ${errorText}`);
    }
    throw mediaFileAnswerError('X', fileLabel, uploadResponse.status, errorText);
  }

  const mediaData = await uploadResponse.json();
  console.log('X Media API response data:', mediaData);
  const mediaId = mediaData.data?.id || mediaData.media_id_string;
  if (!mediaId) throw new Error('No media ID returned from X API');
  return mediaId;
}

/**
 * Publish to X via API v2 using user-context OAuth 2.0 token
 */
export async function publishToX(account: SocialAccount, post: ScheduledPost): Promise<PublishResult | undefined> {
  const startedAt = Date.now();
  // Over 280 on an account held to 280, before any X call (#3492). The guards
  // check the limit at draft, schedule and retry, but a post queued while the
  // account read as a subscriber is never checked again: X refused it at its
  // slot, a day after refusing another one had already held the account.
  // `account` is read at dispatch, so this is its current limit.
  if (accountTextLimit('x', account) === undefined) {
    const length = validateTextForPlatform('x', post.content?.text);
    if (!length.valid) throw new PreflightRejectionError(xHeldTo280Message(length.characterCount));
  }
  // Proactively refresh token if expired or about to expire
  if (isXTokenExpired(account) && account.refreshToken) {
    console.log(`X access token expired or expiring soon for account ${account.accountName}, refreshing...`);
    try {
      await refreshXToken(account);
      console.log(`✓ Proactively refreshed X token for account ${account.accountName}`);
    } catch (refreshError) {
      // error-reporting: log-only — the 401 handler on the call below performs
      // the real refresh and marks the account for reconnection
      // If proactive refresh fails, we'll still try to publish and let the 401 handler deal with it
      // This prevents issues if the refresh fails but the token is still valid
      console.warn(`Proactive X token refresh failed, will attempt publish with current token:`, refreshError);
    }
  }
  console.log('Publishing to X:', {
    accountName: account.accountName,
    accountId: account.accountId,
    hasAccessToken: !!account.accessToken,
    contentLength: post.content?.text?.length || 0,
    mediaCount: post.content?.mediaUrls?.length || 0
  });

  if (!account.accessToken) {
    console.error('No access token for X account:', account.accountName);
    throw new Error(`No X access token found for account: ${account.accountName}`);
  }

  // X takes a media-only post: `text` is required only without `media`
  // (`captionOptionalWithMedia`).
  const tweetText = post.content?.text?.trim() || '';
  if (!tweetText && !(post.content?.mediaUrls?.length)) {
    throw new Error('Tweet text is required');
  }

  // Refuse a chain that cannot go out whole BEFORE the first part does: once
  // the first part is live, a bad part 7 can only leave a broken thread.
  const threadParts = threadPartsFor(post.platformMetadata, account.id);
  const chainProblem = threadPartsProblem('x', threadParts, tweetText);
  if (chainProblem) {
    throw new PreflightRejectionError(threadPartsProblemMessage('x', chainProblem));
  }

  console.log('Posting tweet:', { text: tweetText.substring(0, 50) + '...', threadParts: threadParts.length });

  // Upload media if any. Every attached file goes through before the first
  // tweet is created, or nothing is posted (#3556, `media-file-failure.ts`):
  // the first file that fails throws, so a retry cannot post a thread twice.
  // Uploaded media is not visible until a tweet uses it.
  const mediaIds: string[] = [];
  /** The animated GIFs among them, named in X's refusal of the post (below). */
  const gifLabels: string[] = [];
  const mediaUrls = post.content?.mediaUrls ?? [];

  if (mediaUrls.length > 0) {
    console.log('🖼️  Uploading media to X:', mediaUrls.length, 'files');
    console.log('Media URLs:', mediaUrls);

    for (const [index, mediaUrl] of mediaUrls.entries()) {
      const label = mediaFileLabel(mediaUrl, index, mediaUrls.length);
      // X accepts at most 4 media_ids per post and rejects the whole tweet on
      // the fifth. Refused before any upload past the fourth: the post used to
      // go out with the rest left off.
      if (mediaIds.length >= X_MAX_IMAGES_PER_POST) {
        throw mediaFileRefused('X', label, `X posts take up to ${X_MAX_IMAGES_PER_POST} images, and the files before it fill them`);
      }

      try {
        // Extract Firebase Storage URL (handles both direct URLs and proxy URLs)
        const firebaseStorageUrl = extractFirebaseStorageUrl(mediaUrl);
        // Extract the path from the Firebase Storage URL
        const pathMatch = firebaseStorageUrl?.match(/\/o\/(.+?)\?/);
        if (!pathMatch || !pathMatch[1]) {
          console.error('❌', `Invalid Firebase Storage URL format: ${mediaUrl}`);
          throw new PreflightRejectionError(MEDIA_NOT_IN_LIBRARY_MESSAGE);
        }

        const path = decodeURIComponent(pathMatch[1]);
        console.log('📥 Downloading media from Firebase Storage:', path);

        // Download media from Firebase Storage using Admin SDK
        const bucket = getAdminStorage().bucket();
        const file = bucket.file(path);

        // Check if file exists
        const [exists] = await file.exists();
        if (!exists) {
          console.error('❌', `File not found in storage: ${path}`);
          throw new PreflightRejectionError(MEDIA_DELETED_MESSAGE);
        }
        
        // Get file metadata to determine content type
        const [metadata] = await file.getMetadata();
        const isVideo = isPathMediaType(path, 'video');
        // Videos are read from storage in 4 MB ranges during the upload, never
        // whole (#2929); images and PDFs are small and get adapted or rendered.
        const size = Number(metadata.size) || 0;
        const streamVideo = isVideo && size > 0;
        let fileBuffer: Buffer = streamVideo ? Buffer.alloc(0) : (await file.download())[0];
        const isPdf = isPathMediaType(path, 'document');
        const extension = path.split('.').pop();
        let contentType = isPdf
          ? 'application/pdf'
          : resolveMediaContentType(metadata.contentType, extension, isVideo);

        console.log('✓ Downloaded media:', {
          path,
          size: streamVideo ? size : fileBuffer.length,
          contentType,
          isVideo,
          isPdf
        });

        // X caps video at 140 seconds. Checked before the chunked upload,
        // which is 4 MB per request and pointless to start on a video X will
        // refuse at the end of it.
        if (isVideo) {
          const seconds = streamVideo
            ? await readStoredVideoDurationSeconds(file, size)
            : readVideoDurationSeconds(fileBuffer);
          const durationError = seconds === null ? null : checkDurationSeconds('x', seconds, { displayName: 'X' });
          if (durationError) {
            throw new PreflightRejectionError(durationError);
          }
        }

        // X has no native PDF support — render pages as PNGs and upload as a multi-image tweet.
        if (isPdf) {
          // Never zero here: the cap check above stops a full post first.
          const remainingSlots = X_MAX_IMAGES_PER_POST - mediaIds.length;

          let pdfPages: Buffer[];
          let pdfTotalPages = -1;
          try {
            const result = await renderPdfPagesToPng(fileBuffer, remainingSlots);
            pdfPages = result.pages;
            pdfTotalPages = result.totalPages;
          } catch (error) {
            // Reported, unlike the per-item media failures below it. Those are a
            // platform rejecting a file; this is our own pdfjs rendering
            // pipeline failing. Then refused, so it is filed once.
            await reportServerError(error, 'publish.x.pdf_render')
            throw mediaFileRefused('X', label, 'Antwork could not turn this PDF into images');
          }

          if (pdfPages.length === 0) {
            throw mediaFileRefused('X', label, 'this PDF has no pages Antwork could turn into images');
          }

          console.log(`📄 Rendered ${pdfPages.length} PDF page(s) to PNG for X${pdfTotalPages > 0 ? ` (PDF has ${pdfTotalPages} total)` : ''}`);

          // A PDF goes to X as up to 4 page images: the pages past that are
          // not separate files, so they are logged, not refused.
          if (pdfTotalPages > pdfPages.length) {
            const droppedCount = pdfTotalPages - pdfPages.length;
            const firstDropped = pdfPages.length + 1;
            console.warn('⚠️ ', `X caps posts at ${X_MAX_IMAGES_PER_POST} images — posted pages 1-${pdfPages.length} of ${pdfTotalPages}, pages ${firstDropped}-${pdfTotalPages} (${droppedCount} page${droppedCount === 1 ? '' : 's'}) were not included.`);
          }

          for (let pageIndex = 0; pageIndex < pdfPages.length; pageIndex++) {
            let pageBuffer = pdfPages[pageIndex];
            let pageContentType = 'image/png';
            try {
              const adapted = await adaptImageForPlatform(pageBuffer, 'x', pageContentType);
              if (adapted.wasProcessed) {
                pageBuffer = adapted.buffer;
                pageContentType = adapted.contentType;
              }
            } catch (error) {
              // error-reporting: log-only — the unadapted page is uploaded
              // instead
              console.warn('Image adapter warning for PDF page:', error);
            }

            const pageMediaId = await uploadImageToX(account, pageBuffer, pageContentType, `${label}, page ${pageIndex + 1}`);
            mediaIds.push(pageMediaId);
            console.log(`✅ PDF page ${pageIndex + 1}/${pdfPages.length} uploaded to X:`, pageMediaId);

            if (mediaIds.length >= X_MAX_IMAGES_PER_POST) break;
          }

          continue;
        }

        // Adapt image for platform (resize/convert/compress) — skip videos
        const isImage = isPathMediaType(path, 'image') || isPathMediaType(path, 'gif');
        if (isImage && !isVideo) {
          const adapted = await adaptImageForPlatform(fileBuffer, 'x', contentType);
          if (adapted.wasProcessed) {
            fileBuffer = adapted.buffer;
            contentType = adapted.contentType;
            console.log(`✓ Image adapted for X: ${fileBuffer.length} bytes, ${contentType}`);
          }
        }

        let mediaId: string;

        if (!isVideo && contentType === 'image/gif' && await isAnimatedGif(fileBuffer)) {
          // Animated GIFs take the chunked upload as `tweet_gif` and wait for
          // X's processing; see `uploadChunkedToX`. A one-frame GIF is a still
          // image and keeps the simple upload below.
          console.log('📤 Uploading animated GIF to X via chunked upload...', { size: fileBuffer.length });
          const gifBytes = fileBuffer;
          mediaId = await uploadChunkedToX(
            account.accessToken,
            async (start, end) => gifBytes.subarray(start, end),
            contentType,
            gifBytes.length,
            account,
            'tweet_gif',
            label
          );
          gifLabels.push(label);
        } else if (isVideo) {
          // Videos require chunked upload: INIT → APPEND → FINALIZE → STATUS
          // Docs: https://docs.x.com/x-api/media/quickstart/media-upload-chunked
          console.log('📤 Uploading video to X via chunked upload...', {
            contentType,
            size: streamVideo ? size : fileBuffer.length
          });

          const videoBytes = fileBuffer;
          mediaId = await uploadChunkedToX(
            account.accessToken,
            streamVideo
              ? async (start, end) => (await file.download({ start, end: end - 1 }))[0]
              : async (start, end) => videoBytes.subarray(start, end),
            contentType,
            streamVideo ? size : fileBuffer.length,
            account,
            'tweet_video',
            label
          );
        } else {
          // Still images (and one-frame GIFs) use simple upload
          console.log('📤 Uploading image to X Media API v2...', {
            contentType,
            size: fileBuffer.length
          });

          mediaId = await uploadImageToX(account, fileBuffer, contentType, label);
        }

        mediaIds.push(mediaId);
        console.log('✅ Media uploaded to X successfully:', mediaId);
      } catch (error) {
        // error-reporting: log-only — rethrown to the publish route, which
        // classifies and reports it; no tweet has been created yet
        console.error('❌ Error uploading media to X:', error instanceof Error ? error.message : String(error), error);
        throw mediaFileException('X', label, error);
      }
    }

    console.log(`📊 Media upload summary: ${mediaIds.length} media from ${mediaUrls.length} files`);
  }

  // Create tweet with optional media. Never into an X Community: that option
  // was removed from every surface, and a `communityId` left on an old post's
  // platformMetadata is ignored here on purpose.
  const tweetPayload: { text?: string; media?: { media_ids: string[] } } = tweetText ? { text: tweetText } : {};

  if (mediaIds.length > 0) {
    tweetPayload.media = { media_ids: mediaIds };
    console.log('Including media in tweet:', mediaIds);
  }

  // POST /2/tweets with one token refresh on 401. Shared by the post and every
  // reply of a thread chain, keeping the refreshed token, so a chain whose
  // token expires halfway refreshes once, not once per part.
  let currentToken = account.accessToken;
  let refreshed = false;
  const sendTweet = async (payload: Record<string, unknown>): Promise<string | undefined> => {
    const response = await fetch('https://api.x.com/2/tweets', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${currentToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(payload)
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error('X API error:', {
        status: response.status,
        statusText: response.statusText,
        error: errorText,
        accountName: account.accountName
      });

      // Try token refresh on 401 errors, once
      if (response.status === 401 && account.refreshToken && !refreshed) {
        console.log('X token expired, attempting refresh...');
        refreshed = true;
        currentToken = await refreshXToken(account);
        return sendTweet(payload);
      }

      // Surface common auth errors more clearly
      if (response.status === 401 || response.status === 403) {
        throw new Error(`X API auth error (${response.status}): token may be expired or missing scopes. ${errorText}`);
      }
      // X refused the media of a post carrying an animated GIF: name the GIF,
      // so the advice says which file to replace instead of "your media files".
      if (payload.media && gifLabels.length > 0 && /media ids are invalid/i.test(errorText)) {
        throw new Error(`X refused ${gifLabels.join(', ')} (${response.status}): ${errorText}`);
      }
      throw new Error(`X API error (${response.status}): ${errorText}`);
    }

    const data = await response.json();
    return data?.data?.id;
  };

  const postId = await sendTweet(tweetPayload);
  const publishedUrl = postId ? constructPlatformUrl('x', postId, account) : undefined;

  console.log(`✓ Successfully published tweet ${postId || ''} to X account: ${account.accountName}`);

  // The rest of the chain, each part a reply to the one before. The first part
  // is live from here on, so nothing below throws: a failed reply is recorded
  // on the result and the post still counts as published.
  let thread: ThreadChainRecord | undefined;
  if (postId && threadParts.length > 0) {
    thread = await postReplyChain(threadParts, postId, async (text, replyToId) => {
      const id = await sendTweet({ text, reply: { in_reply_to_tweet_id: replyToId } });
      return id ?? '';
    }, { startedAt });
  }

  return postId ? { postId, publishedUrl, ...(thread && { thread }) } : undefined;
}

