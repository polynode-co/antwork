import { isThreadsContainerNotReady, MEDIA_DELETED_MESSAGE, MEDIA_NOT_IN_LIBRARY_MESSAGE, PreflightRejectionError } from '@/lib/platforms/common/error-parser';
import { getAdminDb, getAdminStorage } from '@/lib/firebase-admin';
import { FieldValue } from 'firebase-admin/firestore';
import type { ScheduledPost, SocialAccount } from '@/types/database';
import { constructPlatformUrl } from '../common/url-constructor';
import { isThreadsTokenExpired } from './token';
import { isPathMediaType, extractFirebaseStorageUrl } from '../common/media-specs';
import { adaptAndUploadForPlatform } from '../common/image-processor';
import { mediaFileAnswerError, mediaFileException, mediaFileLabel, mediaFileRefused } from '../common/media-file-failure';
import { assertTextValidForPlatform } from '../common/text-validations';
import { replyControlFor } from './reply-control';
import { topicTagFor } from './topic-tag';
import { threadsTopicFromHashtags } from '@/lib/posts/fold-hashtags';

const adminDb = getAdminDb();

/**
 * Publish to Threads
 * Threads API uses a two-step process: create container, then publish.
 * `containerRecreated` is set on the one call that makes a fresh container
 * after Threads lost the first (code 24 / 4279009), so it happens once.
 */
export async function publishToThreads(
  account: SocialAccount,
  post: ScheduledPost,
  containerRecreated = false,
): Promise<{ postId?: string; publishedUrl?: string } | undefined> {
  console.log('Publishing to Threads:', {
    accountName: account.accountName,
    accountId: account.accountId,
    hasAccessToken: !!account.accessToken,
    expiresAt: account.expiresAt,
    contentLength: post.content?.text?.length || 0
  });

  if (!account.accessToken) {
    console.error('No access token for Threads account:', account.accountName);
    throw new Error(`No Threads access token found for account: ${account.accountName}`);
  }

  // Check token expiration before publishing (only warn, don't block - let API decide)
  // Threads tokens can be revoked by Meta even if they haven't technically expired
  // So we check expiration date but let the API call determine if token is actually valid
  if (isThreadsTokenExpired(account)) {
    const expiresAt = account.expiresAt instanceof Date 
      ? account.expiresAt 
      : (account.expiresAt as unknown as { toDate?: () => Date })?.toDate?.() || null;
    const expiryMessage = expiresAt && expiresAt < new Date()
      ? 'has expired'
      : expiresAt
      ? `expires on ${expiresAt.toLocaleDateString()}`
      : 'is expiring soon';
    
    console.warn(`Threads access token ${expiryMessage} for account ${account.accountName}. Attempting to publish - API will validate token.`);
    // Don't throw here - let the API call determine if token is actually invalid
    // This handles cases where Meta revokes tokens before expiration date
  }

  const postText = post.content?.text?.trim() || '';
  // Who can reply (`reply-control.ts`): set on the post's container, never on a carousel item.
  const replyControl = replyControlFor(post.platformMetadata, account.id);
  // The post's topic (`topic-tag.ts`), also on the post's container only. A
  // draft stored before Threads took hashtags as a topic may still carry one
  // in `content.hashtags`: that one is the topic.
  const topicTag = topicTagFor(post.platformMetadata, account.id)
    ?? threadsTopicFromHashtags(post.content?.hashtags).topicTag;
  
  // Validate text length before publishing (Threads has a 500 character limit)
  if (postText) {
    assertTextValidForPlatform('threads', postText);
  }
  
  // Process media if available - Threads supports carousels with mixed images and videos
  // Per Threads API: "You may publish up to 20 images, videos, or a mix of the two in a carousel post"
  interface MediaItem {
    url: string;
    type: 'image' | 'video';
  }
  const mediaItems: MediaItem[] = [];
  // Every attached file is prepared before any container is created, or
  // nothing is posted (#3556, `media-file-failure.ts`): the first file that
  // fails throws, and a carousel item Threads refuses throws below too.
  const mediaUrls = post.content?.mediaUrls ?? [];

  if (mediaUrls.length > 0) {
    console.log(`Processing ${mediaUrls.length} media URLs for Threads...`);
    for (let i = 0; i < mediaUrls.length; i++) {
      const mediaUrl = mediaUrls[i];
      const label = mediaFileLabel(mediaUrl, i, mediaUrls.length);
      console.log(`Processing media ${i + 1}/${mediaUrls.length}: ${mediaUrl.substring(0, 100)}...`);
      try {
        // Extract Firebase Storage URL (handles both direct URLs and proxy URLs)
        const firebaseStorageUrl = extractFirebaseStorageUrl(mediaUrl);
        // Extract the path from the Firebase Storage URL
        const pathMatch = firebaseStorageUrl?.match(/\/o\/(.+?)\?/);
        if (!pathMatch || !pathMatch[1]) {
          console.warn(`Media ${i + 1}: Invalid Firebase Storage URL format`);
          throw new PreflightRejectionError(MEDIA_NOT_IN_LIBRARY_MESSAGE);
        }

        const path = decodeURIComponent(pathMatch[1]);
        console.log(`Extracted path: ${path}`);
        const isImage = isPathMediaType(path, 'image');
        const isVideo = isPathMediaType(path, 'video');

        console.log(`Media ${i + 1} type check: isImage=${isImage}, isVideo=${isVideo}`);

        if (!isImage && !isVideo) {
          throw mediaFileRefused('Threads', label, 'Threads takes photos and videos, not this file type');
        }

        const bucket = getAdminStorage().bucket();
        const file = bucket.file(path);

        const [exists] = await file.exists();
        if (!exists) {
          console.warn(`Media ${i + 1}: File not found in storage: ${path}`);
          throw new PreflightRejectionError(MEDIA_DELETED_MESSAGE);
        }

        // Adapt image for platform (resize/convert/compress) — skip videos
        if (isImage && !isVideo) {
          try {
            const [fileMetadata] = await file.getMetadata();
            const fileContentType = fileMetadata.contentType || 'image/jpeg';
            const [downloadBuffer] = await file.download();
            const adapted = await adaptAndUploadForPlatform(path, 'threads', fileContentType, downloadBuffer);
            if (adapted.wasProcessed) {
              mediaItems.push({ url: adapted.url, type: 'image' });
              console.log(`✓ Image adapted for Threads, added to media items (${mediaItems.length})`);
              continue; // Skip normal URL generation
            }
          } catch (adaptError) {
            // error-reporting: log-only — falls back to the original image, which
            // the platform usually still accepts
            console.warn(`⚠️ Image adaptation failed for Threads, falling back to original:`, adaptError instanceof Error ? adaptError.message : adaptError);
          }
        }

        // Try to get public URL (Threads API requires publicly accessible URLs)
        // For videos especially, we need public URLs that don't expire
        let mediaUrlToUse: string | null = null;
        try {
          // First try to make file public (best for Threads API)
          await file.makePublic();
          mediaUrlToUse = `https://storage.googleapis.com/${bucket.name}/${encodeURIComponent(path)}`;
          console.log(`Made ${isVideo ? 'video' : 'image'} file public: ${mediaUrlToUse}`);
        } catch (publicError: unknown) {
          // error-reporting: log-only — falls through to the signed-URL path; one
          // of the two works in every bucket config
          // Check if it's a uniform bucket-level access error
          const errorMessage = publicError instanceof Error ? publicError.message : String(publicError);
          if (errorMessage.includes('uniform bucket-level access')) {
            console.warn(`Cannot make ${isVideo ? 'video' : 'image'} file public (uniform bucket-level access enabled).`);
          }
          // Try signed URL if credentials are available
          // Use v4 signing which works better with Application Default Credentials in Cloud Run
          try {
            const [signedUrl] = await file.getSignedUrl({
              action: 'read',
              expires: Date.now() + 7200000, // 2 hours (Threads needs time to download)
              version: 'v4',
            });
            mediaUrlToUse = signedUrl;
            console.log(`✓ Using v4 signed URL for ${isVideo ? 'video' : 'image'} (public URL failed)`);
          } catch (signError: unknown) {
            // error-reporting: log-only — falls through to the public-URL path
            // below
            // Only log if it's not a credential error
            const errorMessage = signError instanceof Error ? signError.message : String(signError);
            const isCredentialError = errorMessage.includes('client_email') || 
                                     errorMessage.includes('Cannot sign data') ||
                                     errorMessage.includes('Could not load the default credentials');
            
            if (!isCredentialError) {
              console.warn(`⚠️ Signed URL generation failed for Threads: ${errorMessage}`);
            }
            // Fall through to use original URL
          }
          
          // Last resort: use original URL
          if (!mediaUrlToUse) {
            mediaUrlToUse = mediaUrl;
            console.warn(`Using original URL for ${isVideo ? 'video' : 'image'} (all other methods failed)`);
          }
        }

        // Collect all media items (both images and videos)
        mediaItems.push({
          url: mediaUrlToUse,
          type: isVideo ? 'video' : 'image'
        });
        console.log(`✓ Successfully added media ${i + 1} to carousel: ${isVideo ? 'video' : 'image'}`);
      } catch (error) {
        // error-reporting: log-only — rethrown to the publish route, which
        // classifies and reports it; nothing has been posted yet
        console.error(`Error processing media file ${i + 1} (${mediaUrl.substring(0, 100)}...):`, error);
        throw mediaFileException('Threads', label, error);
      }
    }
    console.log(`Finished processing: ${mediaItems.length} media items collected from ${mediaUrls.length} URLs`);
  }

  // Log media processing results
  const videoCount = mediaItems.filter(m => m.type === 'video').length;
  const imageCount = mediaItems.filter(m => m.type === 'image').length;
  console.log('Threads media processing:', {
    totalMedia: mediaItems.length,
    videoCount,
    imageCount,
    willUseCarousel: mediaItems.length > 1
  });

  // Step 1: Create media container(s)
  // If we have multiple media items, create a carousel (Threads supports up to 20 items)
  // If we have a single item, create a single post
  let creationId: string;

  if (mediaItems.length === 0) {
    // Text-only post
    const containerPayload = {
      access_token: account.accessToken,
      media_type: 'TEXT',
      text: postText,
      ...(replyControl ? { reply_control: replyControl } : {}),
      ...(topicTag ? { topic_tag: topicTag } : {}),
    };

    const containerResponse = await fetch(`https://graph.threads.net/v1.0/${account.accountId}/threads`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(containerPayload)
    });

    if (!containerResponse.ok) {
      const errorText = await containerResponse.text();
      
      // Check for expired/invalid token error - Threads API can return various error formats
      const errorTextLower = errorText.toLowerCase();
      const isTokenError = containerResponse.status === 400 && (
        errorTextLower.includes('session has expired') || 
        errorTextLower.includes('access token') && (errorTextLower.includes('expired') || errorTextLower.includes('invalid')) ||
        errorTextLower.includes('invalid access token') ||
        errorTextLower.includes('token') && (errorTextLower.includes('expired') || errorTextLower.includes('invalid'))
      );
      
      if (isTokenError) {
        // Mark account as needing reconnection
        const accountRef = adminDb.collection('social_accounts').doc(account.id);
        await accountRef.update({
          isActive: false,
          accessToken: FieldValue.delete(),
          expiresAt: FieldValue.delete(),
        });
        
        throw new Error(`Threads access token has expired or been revoked. Please reconnect your Threads account in Settings > Social Connections.`);
      }
      
      console.error('Threads container creation error:', {
        status: containerResponse.status,
        statusText: containerResponse.statusText,
        error: errorText,
        accountName: account.accountName
      });
      throw new Error(`Threads API error (${containerResponse.status}): ${errorText}`);
    }

    const containerData = await containerResponse.json();
    creationId = containerData.id;
  } else if (mediaItems.length === 1) {
    // Single media post
    const mediaItem = mediaItems[0];
    const containerPayload: Record<string, string> = {
      access_token: account.accessToken,
      media_type: mediaItem.type === 'video' ? 'VIDEO' : 'IMAGE',
    };

    if (mediaItem.type === 'video') {
      containerPayload.video_url = mediaItem.url;
    } else {
      containerPayload.image_url = mediaItem.url;
    }

    if (postText) {
      containerPayload.text = postText;
    }
    if (replyControl) containerPayload.reply_control = replyControl;
    if (topicTag) containerPayload.topic_tag = topicTag;

    const containerResponse = await fetch(`https://graph.threads.net/v1.0/${account.accountId}/threads`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(containerPayload)
    });

    if (!containerResponse.ok) {
      const errorText = await containerResponse.text();
      
      // Check for expired/invalid token error - Threads API can return various error formats
      const errorTextLower = errorText.toLowerCase();
      const isTokenError = containerResponse.status === 400 && (
        errorTextLower.includes('session has expired') || 
        errorTextLower.includes('access token') && (errorTextLower.includes('expired') || errorTextLower.includes('invalid')) ||
        errorTextLower.includes('invalid access token') ||
        errorTextLower.includes('token') && (errorTextLower.includes('expired') || errorTextLower.includes('invalid'))
      );
      
      if (isTokenError) {
        // Mark account as needing reconnection
        const accountRef = adminDb.collection('social_accounts').doc(account.id);
        await accountRef.update({
          isActive: false,
          accessToken: FieldValue.delete(),
          expiresAt: FieldValue.delete(),
        });
        
        throw new Error(`Threads access token has expired or been revoked. Please reconnect your Threads account in Settings > Social Connections.`);
      }
      
      console.error('Threads container creation error:', {
        status: containerResponse.status,
        statusText: containerResponse.statusText,
        error: errorText,
        accountName: account.accountName
      });
      throw new Error(`Threads API error (${containerResponse.status}): ${errorText}`);
    }

    const containerData = await containerResponse.json();
    creationId = containerData.id;
  } else {
    // Multiple media items - create carousel
    // Step 1a: Create individual media containers with is_carousel_item=true
    console.log(`Creating carousel with ${mediaItems.length} media items...`);
    const carouselItemIds: string[] = [];

    for (let i = 0; i < mediaItems.length; i++) {
      const mediaItem = mediaItems[i];
      const itemPayload: Record<string, string> = {
        access_token: account.accessToken,
        is_carousel_item: 'true',
        media_type: mediaItem.type === 'video' ? 'VIDEO' : 'IMAGE',
      };

      if (mediaItem.type === 'video') {
        itemPayload.video_url = mediaItem.url;
      } else {
        itemPayload.image_url = mediaItem.url;
      }

      let itemResponse: Response;
      try {
        itemResponse = await fetch(`https://graph.threads.net/v1.0/${account.accountId}/threads`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(itemPayload)
        });
      } catch (error) {
        // error-reporting: log-only — rethrown to the publish route, which
        // classifies and reports it; nothing has been posted yet
        throw mediaFileException('Threads', mediaFileLabel(mediaUrls[i], i, mediaUrls.length), error);
      }

      if (!itemResponse.ok) {
        const errorText = await itemResponse.text();
        
        // Check for expired/invalid token error - Threads API can return various error formats
        const errorTextLower = errorText.toLowerCase();
        const isTokenError = itemResponse.status === 400 && (
          errorTextLower.includes('session has expired') || 
          errorTextLower.includes('access token') && (errorTextLower.includes('expired') || errorTextLower.includes('invalid')) ||
          errorTextLower.includes('invalid access token') ||
          errorTextLower.includes('token') && (errorTextLower.includes('expired') || errorTextLower.includes('invalid'))
        );
        
        if (isTokenError) {
          // Mark account as needing reconnection
          const accountRef = adminDb.collection('social_accounts').doc(account.id);
          await accountRef.update({
            isActive: false,
            accessToken: FieldValue.delete(),
            expiresAt: FieldValue.delete(),
          });
          
          throw new Error(`Threads access token has expired or been revoked. Please reconnect your Threads account in Settings > Social Connections.`);
        }
        
        console.error(`Error creating carousel item container:`, errorText);
        // Nothing is posted until the carousel container is published below.
        throw mediaFileAnswerError('Threads', mediaFileLabel(mediaUrls[i], i, mediaUrls.length), itemResponse.status, errorText);
      }

      const itemData = await itemResponse.json();
      carouselItemIds.push(itemData.id);
      console.log(`Created carousel item ${carouselItemIds.length}/${mediaItems.length}: ${itemData.id}`);
    }

    // Wait until Threads says every item is ready, all at once (#3490). This
    // used to be a fixed 10 s per image (15 s per video) one after another,
    // then another 15 s (20 s), so an 8-image carousel spent 95 s asleep.
    // The ceilings are no shorter than that old pause, so a slow item is
    // still waited for. An item that ends ERROR or EXPIRED is named here;
    // the carousel create below then reports Threads' own refusal.
    const token = account.accessToken;
    const itemStatuses = await Promise.all(
      carouselItemIds.map((id, i) => waitForThreadsContainer(id, token, CAROUSEL_ITEM_WAIT_MS[mediaItems[i].type])),
    );
    itemStatuses.forEach((status, i) => {
      if (status === 'ERROR' || status === 'EXPIRED') {
        console.warn(`[threads] carousel item ${i + 1}/${carouselItemIds.length} (${mediaItems[i].type}) is ${status}`, {
          containerId: carouselItemIds[i],
        });
      }
    });

    // Step 1b: Create carousel container
    const carouselPayload: Record<string, string> = {
      access_token: account.accessToken,
      media_type: 'CAROUSEL',
      children: carouselItemIds.join(','),
    };

    if (postText) {
      carouselPayload.text = postText;
    }
    if (replyControl) carouselPayload.reply_control = replyControl;
    if (topicTag) carouselPayload.topic_tag = topicTag;

    console.log('Creating carousel container with children:', carouselItemIds);

    const carouselResponse = await fetch(`https://graph.threads.net/v1.0/${account.accountId}/threads`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(carouselPayload)
    });

    if (!carouselResponse.ok) {
      const errorText = await carouselResponse.text();
      
      // Check for expired/invalid token error - Threads API can return various error formats
      const errorTextLower = errorText.toLowerCase();
      const isTokenError = carouselResponse.status === 400 && (
        errorTextLower.includes('session has expired') || 
        errorTextLower.includes('access token') && (errorTextLower.includes('expired') || errorTextLower.includes('invalid')) ||
        errorTextLower.includes('invalid access token') ||
        errorTextLower.includes('token') && (errorTextLower.includes('expired') || errorTextLower.includes('invalid'))
      );
      
      if (isTokenError) {
        // Mark account as needing reconnection
        const accountRef = adminDb.collection('social_accounts').doc(account.id);
        await accountRef.update({
          isActive: false,
          accessToken: FieldValue.delete(),
          expiresAt: FieldValue.delete(),
        });
        
        throw new Error(`Threads access token has expired or been revoked. Please reconnect your Threads account in Settings > Social Connections.`);
      }
      
      console.error('Threads carousel container creation error:', {
        status: carouselResponse.status,
        statusText: carouselResponse.statusText,
        error: errorText,
        accountName: account.accountName
      });
      throw new Error(`Threads API error (${carouselResponse.status}): ${errorText}`);
    }

    const carouselData = await carouselResponse.json();
    creationId = carouselData.id;
    console.log('Carousel container created:', creationId);
  }

  if (!creationId) {
    console.error('Threads container response:', creationId);
    throw new Error('Failed to get container ID from Threads API');
  }

  console.log('Threads container created:', {
    creationId,
    mediaItemCount: mediaItems.length,
    isCarousel: mediaItems.length > 1
  });

  // Wait for Threads to say the container is ready, rather than for a fixed
  // time. Text posts used to publish with no wait at all, and on 2026-10-10
  // and 10-11 a daily text post failed both days with code 24 / subcode
  // 4279009 ("The requested resource does not exist"): the container was not
  // there yet. Threads exposes the container's `status` for exactly this.
  const hasVideo = mediaItems.some(m => m.type === 'video');
  const maxWaitMs = hasVideo ? 60000 : mediaItems.length > 1 ? 30000 : mediaItems.length === 1 ? 20000 : 10000;
  await waitForThreadsContainer(creationId, account.accessToken, maxWaitMs);

  // Step 2: Publish the container. One retry for a container Threads still
  // reports missing; anything else fails as before.
  const publishOnce = () =>
    fetch(`https://graph.threads.net/v1.0/${account.accountId}/threads_publish`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        creation_id: creationId,
        access_token: account.accessToken
      })
    });
  let publishResponse = await publishOnce();
  if (!publishResponse.ok) {
    const firstError = await publishResponse.clone().text();
    if (isThreadsContainerNotReady(firstError)) {
      console.warn('[threads] container not ready at publish; retrying once in 5s', { creationId });
      await new Promise(resolve => setTimeout(resolve, 5000));
      publishResponse = await publishOnce();
    }
  }

  // Still missing after the wait and the second publish: the container itself
  // is gone on Threads' side. A fresh one is made once, here, and if Threads
  // refuses that too the error goes up, where the route fails the post on
  // this attempt (`isThreadsContainerNotReady`): a task retry would only
  // repeat the same refusal with another container.
  if (!publishResponse.ok && !containerRecreated) {
    const lastError = await publishResponse.clone().text();
    if (isThreadsContainerNotReady(lastError)) {
      console.warn('[threads] container still missing at publish; creating it again once', { creationId });
      return publishToThreads(account, post, true);
    }
  }

  if (!publishResponse.ok) {
    const errorText = await publishResponse.text();
    
    // Check for expired/invalid token error - Threads API can return various error formats
    const errorTextLower = errorText.toLowerCase();
    const isTokenError = publishResponse.status === 400 && (
      errorTextLower.includes('session has expired') || 
      errorTextLower.includes('access token') && (errorTextLower.includes('expired') || errorTextLower.includes('invalid')) ||
      errorTextLower.includes('invalid access token') ||
      errorTextLower.includes('token') && (errorTextLower.includes('expired') || errorTextLower.includes('invalid'))
    );
    
    if (isTokenError) {
      // Mark account as needing reconnection
      const accountRef = adminDb.collection('social_accounts').doc(account.id);
      await accountRef.update({
        isActive: false,
        accessToken: FieldValue.delete(),
        expiresAt: FieldValue.delete(),
      });
      
      throw new Error(`Threads access token has expired or been revoked. Please reconnect your Threads account in Settings > Social Connections.`);
    }
    
    console.error('Threads publish error:', {
      status: publishResponse.status,
      statusText: publishResponse.statusText,
      error: errorText,
      accountName: account.accountName
    });
    throw new Error(`Threads publish error (${publishResponse.status}): ${errorText}`);
  }

  const publishData = await publishResponse.json();
  const postId = publishData.id;
  
  // Fetch the shortcode from the Threads API to construct the correct URL
  // Threads URLs use shortcode format (e.g., DSFFVXKjKzG) instead of numeric ID
  // Wait a moment for the post to be fully processed before fetching shortcode
  let shortcode: string | undefined;
  if (postId) {
    try {
      // Wait 2 seconds for the post to be fully processed before fetching shortcode
      await new Promise(resolve => setTimeout(resolve, 2000));
      
      const postDetailsResponse = await fetch(`https://graph.threads.net/v1.0/${postId}?fields=shortcode&access_token=${account.accessToken}`, {
        method: 'GET',
        headers: {
          'Content-Type': 'application/json',
        },
      });
      
      if (postDetailsResponse.ok) {
        const postDetails = await postDetailsResponse.json();
        shortcode = postDetails.shortcode;
        console.log(`✓ Retrieved Threads shortcode: ${shortcode} for post ID: ${postId}`);
      } else {
        const errorText = await postDetailsResponse.text();
        console.warn(`Failed to fetch Threads shortcode for post ID ${postId}: ${errorText}, will use numeric ID in URL`);
      }
    } catch (error) {
      // error-reporting: log-only — falls back to a constructed URL, which
      // resolves to the same post
      console.warn(`Error fetching Threads shortcode for post ID ${postId}:`, error);
      // Continue with numeric ID as fallback
    }
  }
  
  // Use shortcode if available, otherwise fall back to numeric postId
  const urlIdentifier = shortcode || postId;
  const publishedUrl = urlIdentifier ? constructPlatformUrl('threads', urlIdentifier, account) : undefined;
  
  console.log(`✓ Successfully published to Threads account: ${account.accountName}, post ID: ${postId || ''}, shortcode: ${shortcode || 'N/A'}`);
  
  // Return the numeric postId for storage, but use shortcode in URL
  return postId ? { postId, publishedUrl } : undefined;
}

/**
 * Longest wait for one carousel item to be ready, by kind. Never shorter than
 * the fixed pause it replaced (#3490): an image item had at least 10 s + 15 s
 * before the carousel was created, a video 15 s + 20 s; a lone video post
 * already gets 60 s.
 */
const CAROUSEL_ITEM_WAIT_MS = { image: 25000, video: 60000 } as const;

/**
 * Poll a Threads container until it can be published.
 *
 * `FINISHED` is ready. `ERROR` and `EXPIRED` will never be, so they return
 * immediately and the publish call reports the real error. Anything else
 * (`IN_PROGRESS`, a failed status read) waits and tries again until
 * `maxWaitMs`, then the publish is attempted anyway: a status endpoint
 * hiccup must not be what fails a post. Returns the last status read, if any.
 */
export async function waitForThreadsContainer(
  creationId: string,
  accessToken: string,
  maxWaitMs: number,
): Promise<string | undefined> {
  const deadline = Date.now() + maxWaitMs;
  let delay = 1000;
  let last: string | undefined;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(
        `https://graph.threads.net/v1.0/${creationId}?fields=status&access_token=${encodeURIComponent(accessToken)}`,
      );
      if (res.ok) {
        const { status } = (await res.json()) as { status?: string };
        last = status;
        if (status === 'FINISHED' || status === 'ERROR' || status === 'EXPIRED' || status === 'PUBLISHED') return status;
      }
    } catch {
      // error-reporting: log-only — a failed status read just means we wait
      // and try again; the publish call reports any real problem.
    }
    await new Promise(resolve => setTimeout(resolve, Math.min(delay, Math.max(0, deadline - Date.now()))));
    delay = Math.min(delay * 2, 5000);
  }
  return last;
}

