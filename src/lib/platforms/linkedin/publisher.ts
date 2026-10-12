import { getAdminDb, getAdminStorage } from '@/lib/firebase-admin';
import { FieldValue } from 'firebase-admin/firestore';
import type { ScheduledPost, SocialAccount, UserTag } from '@/types/database';
import { constructPlatformUrl } from '../common/url-constructor';
import { ensureValidToken } from '../common/token-utils';
import { refreshLinkedInToken } from './token';
import { isPathMediaType, resolveMediaContentType, extractFirebaseStorageUrl } from '../common/media-specs';
import { adaptImageForPlatform } from '../common/image-processor';
import { attachedMediaTypes } from '@/lib/media/attached-media';
import { getMediaAltTextsByUrl, altTextToSend } from '@/lib/media/media-alt-text';
import { toLittleText } from './little-text';
import { truncateChars } from '../common/truncate';

/**
 * Build LinkedIn mention annotations from userTags.
 * LinkedIn UGC API uses annotations with start/length to mark mentions in text.
 * The text must contain the mention name (e.g. "Hey @Acme Corp check this") and
 * the annotation maps the name's position to a LinkedIn URN.
 */
function buildLinkedInAnnotations(
  text: string,
  userTags?: UserTag[]
): { text: string; attributes: Array<{ start: number; length: number; value: Record<string, unknown> }> } | null {
  if (!userTags || userTags.length === 0) return null;

  const linkedInTags = userTags.filter(
    tag => (!tag.platform || tag.platform === 'linkedin') && tag.platformId && tag.type !== 'photo_tag'
  );

  if (linkedInTags.length === 0) return null;

  const attributes: Array<{ start: number; length: number; value: Record<string, unknown> }> = [];

  for (const tag of linkedInTags) {
    if (!tag.platformId) continue;

    // Find @username in text (case-insensitive)
    const mentionPattern = new RegExp(`@${tag.username.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i');
    const match = text.match(mentionPattern);

    if (match && match.index !== undefined) {
      const isOrg = tag.platformId.includes(':organization:');
      const entityType = isOrg
        ? 'com.linkedin.common.CompanyAttributedEntity'
        : 'com.linkedin.common.MemberAttributedEntity';
      const entityKey = isOrg ? 'company' : 'member';

      attributes.push({
        start: match.index,
        length: match[0].length,
        value: {
          [entityType]: {
            [entityKey]: tag.platformId,
          },
        },
      });
    }
  }

  if (attributes.length === 0) return null;

  return { text, attributes };
}

const adminDb = getAdminDb();

const REST_HEADERS = {
  'Content-Type': 'application/json',
  'X-Restli-Protocol-Version': '2.0.0',
  'LinkedIn-Version': '202601'
};

/**
 * Create a post through `/rest/posts`, refreshing the token once on an
 * expired/invalid 401/403. Returns the post URN from `x-restli-id` (the body is
 * usually empty).
 */
async function createRestPost(
  account: SocialAccount,
  body: Record<string, unknown>,
  label: string
): Promise<{ postId?: string; publishedUrl?: string } | undefined> {
  const send = (token: string | undefined) =>
    fetch('https://api.linkedin.com/rest/posts', {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${token}`, ...REST_HEADERS },
      body: JSON.stringify(body)
    });

  let response = await send(account.accessToken);

  if (!response.ok && (response.status === 401 || response.status === 403) && account.refreshToken) {
    const errorText = await response.clone().text();
    const errorTextLower = errorText.toLowerCase();
    if (errorTextLower.includes('token') && (errorTextLower.includes('expired') || errorTextLower.includes('invalid'))) {
      try {
        console.log(`LinkedIn token expired on ${label} publish, attempting refresh...`);
        await refreshLinkedInToken(account);
        response = await send(account.accessToken);
      } catch (refreshError) {
        // error-reporting: log-only — the !ok branch below throws the real
        // failure with LinkedIn's own message
        console.error(`LinkedIn token refresh failed on ${label} publish:`, refreshError);
      }
    }
  }

  if (!response.ok) {
    const errorText = await response.text();
    console.error(`LinkedIn ${label} publish failed:`, {
      status: response.status,
      statusText: response.statusText,
      error: errorText
    });
    throw new Error(`LinkedIn API error (${response.status}): ${errorText}`);
  }

  const postId = response.headers.get('x-restli-id') || undefined;
  const publishedUrl = postId ? constructPlatformUrl('linkedin', postId, account) : undefined;
  console.log(`Published LinkedIn ${label} post to account: ${account.accountName}`, {
    postId: postId || 'unknown'
  });
  return postId ? { postId, publishedUrl } : undefined;
}

/**
 * Register an image with the Images API and upload its bytes.
 * Only the Images API's `urn:li:image` works in `/rest/posts`, which is the
 * only LinkedIn post API that carries alt text.
 * Docs: https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/images-api
 */
async function uploadRestImage(
  account: SocialAccount,
  author: string,
  bytes: ArrayBuffer,
  contentType: string
): Promise<string> {
  const initResponse = await fetch('https://api.linkedin.com/rest/images?action=initializeUpload', {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${account.accessToken}`, ...REST_HEADERS },
    body: JSON.stringify({ initializeUploadRequest: { owner: author } })
  });
  if (!initResponse.ok) {
    const errorText = await initResponse.text();
    throw new Error(`LinkedIn image registration failed (${initResponse.status}): ${errorText}`);
  }
  const initData = await initResponse.json();
  const uploadUrl = initData.value?.uploadUrl;
  const imageUrn = initData.value?.image;
  if (!uploadUrl || !imageUrn) {
    throw new Error('LinkedIn image registration response was missing uploadUrl or image URN');
  }

  const uploadResponse = await fetch(uploadUrl, {
    method: 'PUT',
    headers: { 'Content-Type': contentType, 'Authorization': `Bearer ${account.accessToken}` },
    body: bytes
  });
  if (!uploadResponse.ok) {
    const errorText = await uploadResponse.text();
    throw new Error(`LinkedIn image upload failed (${uploadResponse.status}): ${errorText}`);
  }
  return imageUrn;
}

/**
 * Publish to LinkedIn
 */
export async function publishToLinkedIn(account: SocialAccount, post: ScheduledPost): Promise<{ postId?: string; publishedUrl?: string } | undefined> {
  // Proactively refresh token if expired or about to expire
  try {
    await ensureValidToken(account, 'linkedin', refreshLinkedInToken);
  } catch (error) {
    // error-reporting: log-only — the 401 handler on the call below performs the
    // real refresh and marks the account for reconnection
    console.warn('LinkedIn token refresh failed, will attempt publish with current token:', error);
  }
  // LinkedIn accountId might already be a URN (from OpenID Connect) or just an ID
  // Handle both cases: if it's already a URN, use it directly; otherwise construct it
  // Convert accountId to string to handle cases where it might be a number
  const accountIdStr = String(account.accountId);
  let author: string;
  if (accountIdStr.startsWith('urn:li:')) {
    // Already a URN, use it directly
    author = accountIdStr;
  } else {
    // Extract numeric ID or use as-is, then construct URN
    author = account.accountType === 'organization' 
      ? `urn:li:organization:${accountIdStr}`
      : `urn:li:person:${accountIdStr}`;
  }

  // Process media if available
  const imageAssets: string[] = [];
  const documentAssets: string[] = [];
  const videoAssets: string[] = [];
  const mediaErrors: string[] = [];
  const totalMediaUrls = post.content?.mediaUrls?.length ?? 0;

  // Alt text only travels on `/rest/posts`; UGC Posts has no field for it. So
  // an all-image post with any described image goes through the Images API and
  // `/rest/posts`, and every other post keeps the UGC path it has always used.
  const mediaUrlList = post.content?.mediaUrls ?? [];
  const altTexts = await getMediaAltTextsByUrl(post.workspaceId, mediaUrlList);
  mediaUrlList.forEach(url => altTextToSend('linkedin', altTexts, url));
  const attachedTypes = attachedMediaTypes(mediaUrlList);
  const useRestImages =
    altTexts.size > 0 &&
    attachedTypes.length === mediaUrlList.length &&
    attachedTypes.every(type => type === 'image');
  const restImages: Array<{ id: string; altText?: string }> = [];

  if (post.content?.mediaUrls && post.content.mediaUrls.length > 0) {
    console.log('Processing media for LinkedIn:', post.content.mediaUrls.length, 'files');

    for (const mediaUrl of post.content.mediaUrls) {
      try {
        // Extract Firebase Storage URL (handles both direct URLs and proxy URLs)
        const firebaseStorageUrl = extractFirebaseStorageUrl(mediaUrl);
        if (!firebaseStorageUrl) {
          console.warn(`Invalid Firebase Storage URL format: ${mediaUrl}`);
          mediaErrors.push(`Invalid media URL: ${mediaUrl}`);
          continue;
        }

        // Extract the path from the Firebase Storage URL
        const pathMatch = firebaseStorageUrl.match(/\/o\/(.+?)\?/);
        if (!pathMatch || !pathMatch[1]) {
          console.warn(`Invalid Firebase Storage URL format: ${firebaseStorageUrl}`);
          mediaErrors.push(`Invalid Firebase Storage URL: ${firebaseStorageUrl}`);
          continue;
        }

        const path = decodeURIComponent(pathMatch[1]);

        // Check file type using centralized detection
        const isPdf = isPathMediaType(path, 'document');
        const isImage = isPathMediaType(path, 'image');
        const isVideo = isPathMediaType(path, 'video');

        if (!isImage && !isPdf && !isVideo) {
          console.log(`Skipping unsupported file type for LinkedIn: ${path}`);
          mediaErrors.push(`Unsupported file type for LinkedIn: ${path}`);
          continue;
        }

        // Download file from Firebase Storage
        const bucket = getAdminStorage().bucket();
        const file = bucket.file(path);

        const [exists] = await file.exists();
        if (!exists) {
          console.warn(`File not found in storage: ${path}`);
          mediaErrors.push(`File not found in storage: ${path}`);
          continue;
        }

        // Download file as buffer
        let [fileBuffer] = await file.download();
        const [metadata] = await file.getMetadata();
        const extension = path.split('.').pop();
        let contentType: string;
        if (isPdf) {
          contentType = 'application/pdf';
        } else {
          contentType = resolveMediaContentType(metadata.contentType, extension, isVideo);
        }

        // Adapt image for platform (resize/convert/compress) — skip PDFs and videos
        if (!isPdf && !isVideo && isImage) {
          const adapted = await adaptImageForPlatform(fileBuffer, 'linkedin', contentType);
          if (adapted.wasProcessed) {
            fileBuffer = adapted.buffer;
            contentType = adapted.contentType;
            console.log(`✓ Image adapted for LinkedIn: ${fileBuffer.length} bytes, ${contentType}`);
          }
        }

        // Buffer bytes — shared between both upload paths
        const arrayBuffer = fileBuffer.buffer.slice(
          fileBuffer.byteOffset,
          fileBuffer.byteOffset + fileBuffer.byteLength
        ) as ArrayBuffer;

        if (isPdf) {
          // PDFs are posted as LinkedIn "carousels" via the Documents API.
          // The legacy /v2/assets feedshare-document recipe now returns 403, so register via /rest/documents.
          const initResponse = await fetch('https://api.linkedin.com/rest/documents?action=initializeUpload', {
            method: 'POST',
            headers: {
              'Authorization': `Bearer ${account.accessToken}`,
              'Content-Type': 'application/json',
              'X-Restli-Protocol-Version': '2.0.0',
              'LinkedIn-Version': '202601'
            },
            body: JSON.stringify({
              initializeUploadRequest: {
                owner: author
              }
            })
          });

          if (!initResponse.ok) {
            const errorText = await initResponse.text();
            if (initResponse.status === 401 || initResponse.status === 403) {
              const errorTextLower = errorText.toLowerCase();
              if (errorTextLower.includes('token') && (errorTextLower.includes('expired') || errorTextLower.includes('invalid'))) {
                const accountRef = adminDb.collection('social_accounts').doc(account.id);
                await accountRef.update({
                  isActive: false,
                  accessToken: FieldValue.delete(),
                  expiresAt: FieldValue.delete(),
                });
                throw new Error('LinkedIn access token has expired. Please reconnect your LinkedIn account in Settings > Social Connections.');
              }
            }
            console.error('LinkedIn document initializeUpload error:', errorText);
            mediaErrors.push(`LinkedIn PDF registration failed (${initResponse.status}): ${errorText}`);
            continue;
          }

          const initData = await initResponse.json();
          const uploadUrl = initData.value?.uploadUrl;
          const documentUrn = initData.value?.document;

          if (!uploadUrl || !documentUrn) {
            console.error('LinkedIn document initializeUpload response missing uploadUrl or document URN');
            mediaErrors.push('LinkedIn PDF registration response was missing uploadUrl or document URN');
            continue;
          }

          const uploadResponse = await fetch(uploadUrl, {
            method: 'PUT',
            headers: {
              'Content-Type': contentType,
              'Authorization': `Bearer ${account.accessToken}`
            },
            body: arrayBuffer
          });

          if (!uploadResponse.ok) {
            const errorText = await uploadResponse.text();
            console.error('LinkedIn PDF upload error:', errorText);
            mediaErrors.push(`LinkedIn PDF upload failed (${uploadResponse.status}): ${errorText}`);
            continue;
          }

          documentAssets.push(documentUrn);
          console.log('✓ LinkedIn PDF uploaded successfully:', documentUrn);
          continue;
        }

        if (useRestImages && isImage) {
          try {
            const imageUrn = await uploadRestImage(account, author, arrayBuffer, contentType);
            restImages.push({ id: imageUrn, altText: altTexts.get(mediaUrl) });
            console.log('✓ LinkedIn image uploaded via Images API:', imageUrn);
          } catch (error) {
            // error-reporting: log-only — per-item media failure, collected into
            // mediaErrors like the Assets path below
            mediaErrors.push(error instanceof Error ? error.message : String(error));
          }
          continue;
        }

        // Images and videos still go through the legacy Assets API.
        const recipe = isVideo
          ? 'urn:li:digitalmediaRecipe:feedshare-video'
          : 'urn:li:digitalmediaRecipe:feedshare-image';
        const targetAssets = isVideo ? videoAssets : imageAssets;

        // Step 1: Register upload with LinkedIn Assets API
        const registerResponse = await fetch('https://api.linkedin.com/v2/assets?action=registerUpload', {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${account.accessToken}`,
            'Content-Type': 'application/json',
            'X-Restli-Protocol-Version': '2.0.0',
            'LinkedIn-Version': '202601'
          },
          body: JSON.stringify({
            registerUploadRequest: {
              recipes: [recipe],
              owner: author,
              serviceRelationships: [{
                relationshipType: 'OWNER',
                identifier: 'urn:li:userGeneratedContent'
              }]
            }
          })
        });

        if (!registerResponse.ok) {
          const errorText = await registerResponse.text();
          const fileType = isVideo ? 'video' : 'image';

          // Check for expired token error
          if (registerResponse.status === 401 || registerResponse.status === 403) {
            const errorTextLower = errorText.toLowerCase();
            if (errorTextLower.includes('token') && (errorTextLower.includes('expired') || errorTextLower.includes('invalid'))) {
              // Mark account as needing reconnection
              const accountRef = adminDb.collection('social_accounts').doc(account.id);
              await accountRef.update({
                isActive: false,
                accessToken: FieldValue.delete(),
                expiresAt: FieldValue.delete(),
              });

              throw new Error('LinkedIn access token has expired. Please reconnect your LinkedIn account in Settings > Social Connections.');
            }
          }

          console.error(`LinkedIn asset registration error for ${fileType}:`, errorText);
          mediaErrors.push(`LinkedIn ${fileType} registration failed (${registerResponse.status}): ${errorText}`);
          continue;
        }

        const registerData = await registerResponse.json();
        const uploadUrl = registerData.value?.uploadMechanism?.['com.linkedin.digitalmedia.uploading.MediaUploadHttpRequest']?.uploadUrl;
        const assetId = registerData.value?.asset;

        if (!uploadUrl || !assetId) {
          console.error('LinkedIn asset registration missing upload URL or asset ID');
          mediaErrors.push('LinkedIn asset registration response was missing upload URL or asset ID');
          continue;
        }

        const uploadResponse = await fetch(uploadUrl, {
          method: 'PUT',
          headers: {
            'Content-Type': contentType
          },
          body: arrayBuffer
        });

        if (!uploadResponse.ok) {
          const errorText = await uploadResponse.text();
          const fileType = isVideo ? 'video' : 'image';
          console.error(`LinkedIn ${fileType} upload error:`, errorText);
          mediaErrors.push(`LinkedIn ${fileType} upload failed (${uploadResponse.status}): ${errorText}`);
          continue;
        }

        targetAssets.push(assetId);
        const fileType = isVideo ? 'video' : 'image';
        console.log(`✓ LinkedIn ${fileType} uploaded successfully:`, assetId);
      } catch (error) {
        // error-reporting: log-only — per-item media failure; it is collected
        // into mediaErrors and surfaced to the user, and the top-level publish
        // outcome is tiered in the publish route
        console.error(`Error processing media file ${mediaUrl} for LinkedIn:`, error);
        mediaErrors.push(error instanceof Error ? error.message : String(error));
        continue;
      }
    }
  }

  // Fail loudly if the user attached media but nothing made it through.
  // Otherwise LinkedIn would publish a text-only post and silently drop the attachment.
  const totalUploadedAssets = imageAssets.length + documentAssets.length + videoAssets.length + restImages.length;
  if (totalMediaUrls > 0 && totalUploadedAssets === 0) {
    const detail = mediaErrors.length > 0 ? mediaErrors.join('; ') : 'Unknown media upload error';
    throw new Error(`LinkedIn media upload failed — post not published to avoid silently dropping attachment: ${detail}`);
  }
  
  interface LinkedInShareCommentary {
    text: string;
    attributes?: Array<{ start: number; length: number; value: Record<string, unknown> }>;
  }

  interface LinkedInShareContent {
    shareCommentary: LinkedInShareCommentary;
    shareMediaCategory: 'IMAGE' | 'DOCUMENT' | 'VIDEO' | 'NONE';
    media?: Array<{
      status: 'READY';
      media: string;
      title: {
        text: string;
      };
    }>;
  }

  // Documents (PDF carousels) require the /rest/posts endpoint — UGC Posts does not accept
  // urn:li:document:* URNs. Handle that here and return early.
  if (documentAssets.length > 0) {
    const documentUrn = documentAssets[0];
    const documentTitle = truncateChars(post.content.text ?? '', 50) || 'Post document';
    const restPostsBody = {
      author,
      commentary: post.content.text || '',
      visibility: 'PUBLIC',
      distribution: {
        feedDistribution: 'MAIN_FEED',
        targetEntities: [],
        thirdPartyDistributionChannels: []
      },
      content: {
        media: {
          title: documentTitle,
          id: documentUrn
        }
      },
      lifecycleState: 'PUBLISHED',
      isReshareDisabledByAuthor: false
    };

    console.log('Publishing LinkedIn document post via /rest/posts:', {
      accountId: account.accountId,
      accountType: account.accountType,
      author,
      documentUrn,
      contentLength: post.content.text?.length || 0
    });

    return createRestPost(account, restPostsBody, 'document');
  }

  // Described images: one image is `content.media`, two to twenty are
  // `content.multiImage`. Alt text is per image either way.
  if (restImages.length > 0) {
    const withAlt = (image: { id: string; altText?: string }) =>
      image.altText ? { id: image.id, altText: image.altText } : { id: image.id };
    const restImageBody = {
      author,
      commentary: toLittleText(post.content.text || '', post.content.userTags),
      visibility: 'PUBLIC',
      distribution: {
        feedDistribution: 'MAIN_FEED',
        targetEntities: [],
        thirdPartyDistributionChannels: []
      },
      content: restImages.length === 1
        ? { media: withAlt(restImages[0]) }
        : { multiImage: { images: restImages.map(withAlt) } },
      lifecycleState: 'PUBLISHED',
      isReshareDisabledByAuthor: false
    };

    console.log('Publishing LinkedIn image post via /rest/posts:', {
      accountId: account.accountId,
      author,
      images: restImages.length,
      described: restImages.filter(image => image.altText).length
    });

    return createRestPost(account, restImageBody, 'image');
  }

  // Build mention annotations from userTags
  const annotations = buildLinkedInAnnotations(post.content.text, post.content.userTags);

  const shareCommentary: LinkedInShareCommentary = annotations
    ? { text: annotations.text, attributes: annotations.attributes }
    : { text: post.content.text };

  const shareContent: LinkedInShareContent = {
    shareCommentary,
    shareMediaCategory: 'NONE'
  };

  // Add media if available — videos preferred over images
  if (videoAssets.length > 0) {
    shareContent.shareMediaCategory = 'VIDEO';
    shareContent.media = videoAssets.map(asset => ({
      status: 'READY',
      media: asset,
      title: {
        text: truncateChars(post.content.text ?? '', 50) || 'Post video'
      }
    }));
  } else if (imageAssets.length > 0) {
    shareContent.shareMediaCategory = 'IMAGE';
    shareContent.media = imageAssets.map(asset => ({
      status: 'READY',
      media: asset,
      title: {
        text: truncateChars(post.content.text ?? '', 50) || 'Post image'
      }
    }));
  } else {
    shareContent.shareMediaCategory = 'NONE';
  }

  const shareData = {
    author,
    lifecycleState: 'PUBLISHED',
    specificContent: {
      'com.linkedin.ugc.ShareContent': shareContent
    },
    visibility: {
      'com.linkedin.ugc.MemberNetworkVisibility': 'PUBLIC'
    }
  };

  console.log('Publishing to LinkedIn:', {
    accountId: account.accountId,
    accountType: account.accountType,
    author: author,
    contentLength: post.content.text?.length || 0
  });

  // Attempt publish with retry for transient network errors
  let response: Response;
  const maxRetries = 2;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      response = await fetch('https://api.linkedin.com/v2/ugcPosts', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${account.accessToken}`,
          'Content-Type': 'application/json',
          'X-Restli-Protocol-Version': '2.0.0',
          'LinkedIn-Version': '202601'
        },
        body: JSON.stringify(shareData)
      });
      break; // Success - exit retry loop
    } catch (fetchError) {
      if (attempt < maxRetries) {
        console.warn(`LinkedIn publish fetch attempt ${attempt + 1} failed, retrying in ${(attempt + 1) * 2}s:`, fetchError);
        await new Promise(resolve => setTimeout(resolve, (attempt + 1) * 2000));
        continue;
      }
      // All retries exhausted - rethrow
      throw fetchError;
    }
  }
  // TypeScript: response is always assigned after the loop (either by break or throw)
  response = response!;

  if (!response.ok) {
    const errorText = await response.text();
    let errorMessage = `LinkedIn API error (${response.status}): ${errorText}`;
    let isDuplicate = false;
    
    // Try to parse error if it's JSON
    try {
      const errorJson = JSON.parse(errorText);
      if (errorJson.message) {
        errorMessage = `LinkedIn API error (${response.status}): ${errorJson.message}`;
        
        // Check for duplicate post error
        if (errorJson.message.includes('duplicate') || 
            errorJson.message.includes('Duplicate') ||
            errorJson.errorDetails?.inputErrors?.some((e: { code?: string }) => e.code === 'DUPLICATE_POST')) {
          isDuplicate = true;
          errorMessage = 'Content is a duplicate of an existing LinkedIn post';
        }
      }
      if (errorJson.serviceErrorCode) {
        errorMessage += ` | Code: ${errorJson.serviceErrorCode}`;
      }
    } catch {
      // error-reporting: log-only — probes a body that may not be JSON; the raw
      // text is used instead
      // Not JSON, use text as-is
      // Also check plain text for duplicate
      if (errorText.includes('duplicate') || errorText.includes('Duplicate')) {
        isDuplicate = true;
        errorMessage = 'Content is a duplicate of an existing LinkedIn post';
      }
    }
    
    // Handle duplicate posts gracefully - treat as success since content was already posted
    if (isDuplicate && response.status === 422) {
      console.log('LinkedIn duplicate post detected (content already posted):', {
        accountName: account.accountName,
        accountId: account.accountId,
        message: errorMessage
      });
      // Return success for duplicates - the content is already on LinkedIn
      console.log(`Published to LinkedIn account: ${account.accountName} (duplicate - already posted)`);
      return;
    }
    
    console.error('LinkedIn publish failed:', {
      status: response.status,
      statusText: response.statusText,
      error: errorText,
      author: author,
      accountId: account.accountId,
      accountType: account.accountType
    });
    
    // Check for expired token error - try refresh first
    if (response.status === 401 || response.status === 403) {
      const errorTextLower = errorText.toLowerCase();
      if (errorTextLower.includes('token') && (errorTextLower.includes('expired') || errorTextLower.includes('invalid'))) {
        // Try to refresh token before marking as needing reconnection
        if (account.refreshToken) {
          try {
            console.log('LinkedIn token expired, attempting refresh...');
            await refreshLinkedInToken(account);
            // Retry the request with new token
            const retryResponse = await fetch('https://api.linkedin.com/v2/ugcPosts', {
              method: 'POST',
              headers: {
                'Authorization': `Bearer ${account.accessToken}`,
                'Content-Type': 'application/json',
                'X-Restli-Protocol-Version': '2.0.0',
                'LinkedIn-Version': '202601'
              },
              body: JSON.stringify(shareData)
            });
            if (retryResponse.ok) {
              const retryData = await retryResponse.json();
              const retryPostId = retryData.id;
              const retryPublishedUrl = retryPostId ? constructPlatformUrl('linkedin', retryPostId, account) : undefined;
              console.log(`Published to LinkedIn account: ${account.accountName} (after token refresh)`, {
                postId: retryPostId || 'unknown'
              });
              return retryPostId ? { postId: retryPostId, publishedUrl: retryPublishedUrl } : undefined;
            }
          } catch (refreshError) {
            // error-reporting: log-only — the 401 handler on the call below
            // performs the real refresh and marks the account for reconnection
            console.error('LinkedIn token refresh failed:', refreshError);
          }
        }
        // If refresh failed or no refresh token, mark as needing reconnection
        const accountRef = adminDb.collection('social_accounts').doc(account.id);
        await accountRef.update({
          isActive: false,
          accessToken: FieldValue.delete(),
          expiresAt: FieldValue.delete(),
        });
        
        throw new Error('LinkedIn access token has expired. Please reconnect your LinkedIn account in Settings > Social Connections.');
      }
    }
    
    throw new Error(errorMessage);
  }

  const responseData = await response.json();
  const postId = responseData.id;
  const publishedUrl = postId ? constructPlatformUrl('linkedin', postId, account) : undefined;
  
  console.log(`Published to LinkedIn account: ${account.accountName}`, {
    postId: postId || 'unknown'
  });
  
  return postId ? { postId, publishedUrl } : undefined;
}

