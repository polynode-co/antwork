import { getAdminStorage } from '@/lib/firebase-admin';
import { pdfToPng } from 'pdf-to-png-converter';
import type { ScheduledPost, SocialAccount } from '@/types/database';
import { constructPlatformUrl } from '../common/url-constructor';
import { refreshXToken, isXTokenExpired } from './token';
import { isPathMediaType, resolveMediaContentType, extractFirebaseStorageUrl } from '../common/media-specs';
import { adaptImageForPlatform } from '../common/image-processor';
import { checkVideoDuration } from '../common/video-duration-check';
import { PreflightRejectionError } from '../common/error-parser';
import { reportServerError } from '@/lib/server-error-reporting';
import {
  postReplyChain,
  threadPartsFor,
  threadPartsProblem,
  threadPartsProblemMessage,
  type PublishResult,
  type ThreadChainRecord,
} from '../common/thread-chain';
import { getMediaAltTextsByUrl, altTextToSend } from '@/lib/media/media-alt-text';

const X_MAX_IMAGES_PER_POST = 4;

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
 * Upload video to X using chunked upload flow (INIT → APPEND → FINALIZE → STATUS)
 * Required because X API v2 simple upload only supports images.
 * Docs: https://docs.x.com/x-api/media/quickstart/media-upload-chunked
 */
async function uploadVideoChunked(
  accessToken: string,
  arrayBuffer: ArrayBuffer,
  contentType: string,
  totalBytes: number,
  account: SocialAccount
): Promise<string> {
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
  console.log('📤 [Chunked] INITIALIZE: Starting video upload...', { contentType, totalBytes });

  const initResult = await makeRequest('https://api.x.com/2/media/upload/initialize', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      media_type: contentType,
      total_bytes: totalBytes,
      media_category: 'tweet_video',
    }),
  }, token);
  token = initResult.token;

  if (!initResult.response.ok) {
    const errorText = await initResult.response.text();
    console.error('❌ [Chunked] INITIALIZE failed:', errorText);
    if (initResult.response.status === 401 || initResult.response.status === 403) {
      throw new Error(`X Media upload auth error: ${errorText}`);
    }
    throw new Error(`X chunked upload INITIALIZE failed (${initResult.response.status}): ${errorText}`);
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
    const chunk = arrayBuffer.slice(start, end);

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
      throw new Error(`X chunked upload APPEND failed (${appendResult.response.status}): ${errorText}`);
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
    throw new Error(`X chunked upload FINALIZE failed (${finalizeResult.response.status}): ${errorText}`);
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
        console.error('❌ [Chunked] Video processing failed:', errorMsg);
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
 * Returns the media_id, or throws with a descriptive error. Refreshes the access token once on 401.
 */
async function uploadImageToX(
  account: SocialAccount,
  buffer: Buffer,
  contentType: string,
  mediaErrors: string[]
): Promise<string | undefined> {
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
    mediaErrors.push(`Failed to upload media to X (${uploadResponse.status}): ${errorText}`);
    if (uploadResponse.status === 401 || uploadResponse.status === 403) {
      console.error('⚠️  Authentication error - X OAuth token may be missing media upload scope');
      throw new Error(`X Media upload auth error: ${errorText}`);
    }
    throw new Error(`X Media upload error: ${errorText}`);
  }

  const mediaData = await uploadResponse.json();
  console.log('X Media API response data:', mediaData);
  return mediaData.data?.id || mediaData.media_id_string;
}

/**
 * Attach alt text to an uploaded image or GIF.
 * Docs: https://docs.x.com/x-api/media/create-media-metadata (`media.write`).
 *
 * Best-effort: a failure here is logged and collected, never fatal. The image
 * is already uploaded, and a tweet without its description is closer to what
 * the author asked for than no tweet.
 */
async function setXAltText(
  account: SocialAccount,
  mediaId: string,
  text: string,
  mediaErrors: string[]
): Promise<void> {
  const send = (token: string) =>
    fetch('https://api.x.com/2/media/metadata', {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: mediaId, metadata: { alt_text: { text } } }),
    });

  try {
    let response = await send(account.accessToken || '');
    if (response.status === 401 && account.refreshToken) {
      response = await send(await refreshXToken(account));
    }
    if (!response.ok) {
      const errorText = await response.text();
      // error-reporting: log-only — the image still posts, without alt text
      console.warn('X alt text was not accepted:', response.status, errorText);
      mediaErrors.push(`X did not accept the alt text for an image (${response.status}).`);
    }
  } catch (error) {
    // error-reporting: log-only — the image still posts, without alt text
    console.warn('X alt text request failed:', error);
    mediaErrors.push('X alt text could not be set for an image.');
  }
}

/**
 * Publish to X via API v2 using user-context OAuth 2.0 token
 */
export async function publishToX(account: SocialAccount, post: ScheduledPost): Promise<PublishResult | undefined> {
  const startedAt = Date.now();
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

  const tweetText = post.content?.text?.trim();
  if (!tweetText) {
    throw new Error('Tweet text is required');
  }

  // Refuse a chain that cannot go out whole BEFORE the first part does: once
  // the first part is live, a bad part 7 can only leave a broken thread.
  const threadParts = threadPartsFor(post.platformMetadata, account.id);
  const chainProblem = threadPartsProblem('x', threadParts);
  if (chainProblem) {
    throw new PreflightRejectionError(threadPartsProblemMessage('x', chainProblem));
  }

  console.log('Posting tweet:', { text: tweetText.substring(0, 50) + '...', threadParts: threadParts.length });

  // Upload media if any
  const mediaIds: string[] = [];
  const mediaErrors: string[] = [];
  
  if (post.content?.mediaUrls && post.content.mediaUrls.length > 0) {
    console.log('🖼️  Uploading media to X:', post.content.mediaUrls.length, 'files');
    console.log('Media URLs:', post.content.mediaUrls);

    // One lookup for the whole post. Checked against X's cap before any upload.
    const altTexts = await getMediaAltTextsByUrl(post.workspaceId, post.content.mediaUrls);
    post.content.mediaUrls.forEach(url => altTextToSend('x', altTexts, url));

    for (const mediaUrl of post.content.mediaUrls) {
      // X accepts at most 4 media_ids per post and rejects the whole tweet on
      // the fifth. The cap was applied inside the PDF-page branch only, so a
      // post with five attached images uploaded all five and then failed at
      // /2/tweets — after burning five media uploads. Stop before that, and
      // tell the author which files were left off rather than dropping them
      // silently.
      if (mediaIds.length >= X_MAX_IMAGES_PER_POST) {
        mediaErrors.push(
          `X caps posts at ${X_MAX_IMAGES_PER_POST} media files — the rest were not attached.`
        );
        break;
      }

      try {
        // Extract Firebase Storage URL (handles both direct URLs and proxy URLs)
        const firebaseStorageUrl = extractFirebaseStorageUrl(mediaUrl);
        if (!firebaseStorageUrl) {
          const error = `Invalid Firebase Storage URL format: ${mediaUrl}`;
          console.error('❌', error);
          mediaErrors.push(error);
          continue;
        }

        // Extract the path from the Firebase Storage URL
        const pathMatch = firebaseStorageUrl.match(/\/o\/(.+?)\?/);
        if (!pathMatch || !pathMatch[1]) {
          const error = `Invalid Firebase Storage URL format: ${firebaseStorageUrl}`;
          console.error('❌', error);
          mediaErrors.push(error);
          continue;
        }
        
        const path = decodeURIComponent(pathMatch[1]);
        console.log('📥 Downloading media from Firebase Storage:', path);
        
        // Download media from Firebase Storage using Admin SDK
        const bucket = getAdminStorage().bucket();
        const file = bucket.file(path);
        
        // Check if file exists
        const [exists] = await file.exists();
        if (!exists) {
          const error = `File not found in storage: ${path}`;
          console.error('❌', error);
          mediaErrors.push(error);
          continue;
        }
        
        // Download file as buffer
        const [downloaded] = await file.download();
        let fileBuffer: Buffer = downloaded;

        // Get file metadata to determine content type
        const [metadata] = await file.getMetadata();
        const isVideo = isPathMediaType(path, 'video');
        const isPdf = isPathMediaType(path, 'document');
        const extension = path.split('.').pop();
        let contentType = isPdf
          ? 'application/pdf'
          : resolveMediaContentType(metadata.contentType, extension, isVideo);

        console.log('✓ Downloaded media:', {
          path,
          size: fileBuffer.length,
          contentType,
          isVideo,
          isPdf
        });

        // X caps video at 140 seconds. Checked before the chunked upload,
        // which is 4 MB per request and pointless to start on a video X will
        // refuse at the end of it.
        if (isVideo) {
          const durationError = checkVideoDuration('x', fileBuffer, { displayName: 'X' });
          if (durationError) {
            throw new PreflightRejectionError(durationError);
          }
        }

        // X has no native PDF support — render pages as PNGs and upload as a multi-image tweet.
        if (isPdf) {
          const remainingSlots = X_MAX_IMAGES_PER_POST - mediaIds.length;
          if (remainingSlots <= 0) {
            console.warn('X media limit reached before processing PDF — skipping PDF');
            continue;
          }

          let pdfPages: Buffer[];
          let pdfTotalPages = -1;
          try {
            const result = await renderPdfPagesToPng(fileBuffer, remainingSlots);
            pdfPages = result.pages;
            pdfTotalPages = result.totalPages;
          } catch (error) {
            // Reported, unlike the per-item media failures below it. Those are a
            // platform rejecting a file; this is our own pdfjs rendering
            // pipeline failing, and the user's PDF silently does not attach.
            const errorMsg = error instanceof Error ? error.message : String(error);
            await reportServerError(error, 'publish.x.pdf_render')
            mediaErrors.push(`PDF rendering failed: ${errorMsg}`);
            continue;
          }

          if (pdfPages.length === 0) {
            mediaErrors.push('PDF contained no pages to render');
            continue;
          }

          console.log(`📄 Rendered ${pdfPages.length} PDF page(s) to PNG for X${pdfTotalPages > 0 ? ` (PDF has ${pdfTotalPages} total)` : ''}`);

          // X caps tweets at 4 media attachments — surface a warning when pages are dropped.
          if (pdfTotalPages > pdfPages.length) {
            const droppedCount = pdfTotalPages - pdfPages.length;
            const firstDropped = pdfPages.length + 1;
            const msg = `X caps posts at ${X_MAX_IMAGES_PER_POST} images — posted pages 1-${pdfPages.length} of ${pdfTotalPages}, pages ${firstDropped}-${pdfTotalPages} (${droppedCount} page${droppedCount === 1 ? '' : 's'}) were not included.`;
            console.warn('⚠️ ', msg);
            mediaErrors.push(msg);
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

            try {
              const pageMediaId = await uploadImageToX(account, pageBuffer, pageContentType, mediaErrors);
              if (pageMediaId) {
                mediaIds.push(pageMediaId);
                console.log(`✅ PDF page ${pageIndex + 1}/${pdfPages.length} uploaded to X:`, pageMediaId);
              }
            } catch (error) {
              // error-reporting: log-only — on the branch that does NOT
              // rethrow. A per-item media failure is collected into
              // `mediaErrors` and surfaced with the post result; only an auth
              // error aborts the whole media loop.
              if (error instanceof Error && error.message.includes('auth error')) {
                // break out of media URL loop, consistent with image error handling below
                throw error;
              }
              const errorMsg = error instanceof Error ? error.message : String(error);
              mediaErrors.push(errorMsg);
            }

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

        // Convert Buffer to ArrayBuffer for upload
        const arrayBuffer = fileBuffer.buffer.slice(
          fileBuffer.byteOffset,
          fileBuffer.byteOffset + fileBuffer.byteLength
        ) as ArrayBuffer;

        let mediaId: string | undefined;

        if (isVideo) {
          // Videos require chunked upload: INIT → APPEND → FINALIZE → STATUS
          // Docs: https://docs.x.com/x-api/media/quickstart/media-upload-chunked
          console.log('📤 Uploading video to X via chunked upload...', {
            contentType,
            size: fileBuffer.length
          });

          try {
            mediaId = await uploadVideoChunked(
              account.accessToken,
              arrayBuffer,
              contentType,
              fileBuffer.length,
              account
            );
          } catch (error) {
            // error-reporting: log-only — per-item media failure; it is collected
            // into mediaErrors and surfaced to the user, and the top-level
            // publish outcome is tiered in the publish route
            if (error instanceof Error && error.message.includes('auth error')) {
              break;
            }
            const errorMsg = error instanceof Error ? error.message : String(error);
            mediaErrors.push(errorMsg);
            continue;
          }
        } else {
          // Images/GIFs use simple upload
          console.log('📤 Uploading image to X Media API v2...', {
            contentType,
            size: fileBuffer.length
          });

          try {
            mediaId = await uploadImageToX(account, fileBuffer, contentType, mediaErrors);
            const altText = altTexts.get(mediaUrl);
            if (mediaId && altText) {
              await setXAltText(account, mediaId, altText, mediaErrors);
            }
          } catch (error) {
            // error-reporting: log-only — auth errors break the loop above;
            // anything else skips this item
            if (error instanceof Error && error.message.includes('auth error')) {
              break;
            }
            continue;
          }
        }

        if (mediaId) {
          mediaIds.push(mediaId);
          console.log('✅ Media uploaded to X successfully:', mediaId);
        } else {
          console.error('❌ No media ID in response');
          mediaErrors.push('No media ID returned from X API');
        }
      } catch (error) {
        // error-reporting: log-only — per-item media failure; it is collected
        // into mediaErrors and surfaced to the user, and the top-level publish
        // outcome is tiered in the publish route
        const errorMsg = error instanceof Error ? error.message : String(error);
        console.error('❌ Error uploading media to X:', errorMsg, error);
        mediaErrors.push(errorMsg);
        // Continue with other media files or post without this media
      }
    }
    
    // Log summary
    if (mediaErrors.length > 0) {
      console.warn(`⚠️  Media upload issues: ${mediaErrors.length} error(s)`, mediaErrors);
    }
    console.log(`📊 Media upload summary: ${mediaIds.length} of ${post.content.mediaUrls.length} files uploaded successfully`);

    // The user attached media but every upload failed — refuse to post rather
    // than silently shipping a text-only tweet that's missing the video/image
    // the user expected. Partial failures (some media succeeded) still go out:
    // a 3-image tweet with 1 failure is closer to the user's intent than no
    // tweet at all. The 2026-05-20 chunked-upload 413 incident was a 1-of-1
    // failure that this branch would have caught.
    if (mediaIds.length === 0) {
      const errorSummary = mediaErrors.length > 0
        ? mediaErrors.join('; ')
        : 'no media IDs returned';
      throw new Error(
        `X publish aborted — all ${post.content.mediaUrls.length} attached media file(s) failed to upload: ${errorSummary}`,
      );
    }
  }

  // Check for community posting via platformMetadata
  let communityId: string | undefined;
  let shareWithFollowers = false;
  if (post.platformMetadata && typeof post.platformMetadata === 'object') {
    const metadata = post.platformMetadata as Record<string, { communityId?: string; shareWithFollowers?: boolean }>;
    const accountMetadata = metadata[account.id];
    if (accountMetadata?.communityId) {
      communityId = accountMetadata.communityId;
      shareWithFollowers = accountMetadata.shareWithFollowers ?? false;
      console.log(`📢 Posting to X Community ${communityId} (shareWithFollowers: ${shareWithFollowers})`);
    }
  }

  // Create tweet with optional media and community
  const tweetPayload: { text: string; media?: { media_ids: string[] }; community_id?: string; share_with_followers?: boolean } = {
    text: tweetText
  };

  if (mediaIds.length > 0) {
    tweetPayload.media = { media_ids: mediaIds };
    console.log('Including media in tweet:', mediaIds);
  }

  if (communityId) {
    tweetPayload.community_id = communityId;
    tweetPayload.share_with_followers = shareWithFollowers;
  }

  // POST /2/tweets with one token refresh on 401. Shared by the first part and
  // every reply in a thread chain, and it keeps the refreshed token, so a chain
  // whose token expires halfway does not refresh once per part.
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
      throw new Error(`X API error (${response.status}): ${errorText}`);
    }

    const data = await response.json();
    return data?.data?.id;
  };

  const postId = await sendTweet(tweetPayload);
  const publishedUrl = postId ? constructPlatformUrl('x', postId, account) : undefined;

  console.log(`✓ Successfully published tweet ${postId || ''} to X account: ${account.accountName}`);

  // The rest of the chain, each part a reply to the one before. The first part
  // is live from here on, so nothing below may throw: a failed reply is
  // recorded on the result and the post still counts as published.
  let thread: ThreadChainRecord | undefined;
  if (postId && threadParts.length > 0) {
    thread = await postReplyChain(threadParts, postId, async (text, replyToId) => {
      const id = await sendTweet({ text, reply: { in_reply_to_tweet_id: replyToId } });
      return id ?? '';
    }, { startedAt });
  }

  return postId ? { postId, publishedUrl, ...(thread && { thread }) } : undefined;
}

