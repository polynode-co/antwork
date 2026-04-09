import { getAdminDb, admin } from '@/lib/firebase-admin';
import type { ScheduledPost, SocialAccount, UserTag } from '@/types/database';
import { constructPlatformUrl } from '../common/url-constructor';
import { ensureValidToken } from '../common/token-utils';
import { refreshLinkedInToken } from './token';
import { isPathMediaType, resolveMediaContentType, extractFirebaseStorageUrl } from '../common/media-specs';
import { adaptImageForPlatform } from '../common/image-processor';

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

/**
 * Publish to LinkedIn
 */
export async function publishToLinkedIn(account: SocialAccount, post: ScheduledPost): Promise<{ postId?: string; publishedUrl?: string } | undefined> {
  // Proactively refresh token if expired or about to expire
  try {
    await ensureValidToken(account, 'linkedin', refreshLinkedInToken);
  } catch (error) {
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
  if (post.content?.mediaUrls && post.content.mediaUrls.length > 0) {
    console.log('Processing media for LinkedIn:', post.content.mediaUrls.length, 'files');
    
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
        
        // Check file type using centralized detection
        const isPdf = isPathMediaType(path, 'document');
        const isImage = isPathMediaType(path, 'image');
        const isVideo = isPathMediaType(path, 'video');
        
        if (!isImage && !isPdf && !isVideo) {
          console.log(`Skipping unsupported file type for LinkedIn: ${path}`);
          continue;
        }

        // Download file from Firebase Storage
        const bucket = admin.storage().bucket();
        const file = bucket.file(path);
        
        const [exists] = await file.exists();
        if (!exists) {
          console.warn(`File not found in storage: ${path}`);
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

        // Determine recipe and asset array based on file type
        const recipe = isPdf 
          ? 'urn:li:digitalmediaRecipe:feedshare-document'
          : isVideo
          ? 'urn:li:digitalmediaRecipe:feedshare-video'
          : 'urn:li:digitalmediaRecipe:feedshare-image';
        const targetAssets = isPdf ? documentAssets : isVideo ? videoAssets : imageAssets;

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
          const fileType = isPdf ? 'PDF' : isVideo ? 'video' : 'image';
          
          // Check for expired token error
          if (registerResponse.status === 401 || registerResponse.status === 403) {
            const errorTextLower = errorText.toLowerCase();
            if (errorTextLower.includes('token') && (errorTextLower.includes('expired') || errorTextLower.includes('invalid'))) {
              // Mark account as needing reconnection
              const accountRef = adminDb.collection('social_accounts').doc(account.id);
              await accountRef.update({
                isActive: false,
                accessToken: admin.firestore.FieldValue.delete(),
                expiresAt: admin.firestore.FieldValue.delete(),
              });
              
              throw new Error('LinkedIn access token has expired. Please reconnect your LinkedIn account in Settings > Social Connections.');
            }
          }
          
          console.error(`LinkedIn asset registration error for ${fileType}:`, errorText);
          continue;
        }

        const registerData = await registerResponse.json();
        const uploadUrl = registerData.value?.uploadMechanism?.['com.linkedin.digitalmedia.uploading.MediaUploadHttpRequest']?.uploadUrl;
        const assetId = registerData.value?.asset;

        if (!uploadUrl || !assetId) {
          console.error('LinkedIn asset registration missing upload URL or asset ID');
          continue;
        }

        // Step 2: Upload file to LinkedIn
        // Convert Buffer to ArrayBuffer for fetch
        const arrayBuffer = fileBuffer.buffer.slice(
          fileBuffer.byteOffset,
          fileBuffer.byteOffset + fileBuffer.byteLength
        ) as ArrayBuffer;
        
        const uploadResponse = await fetch(uploadUrl, {
          method: 'PUT',
          headers: {
            'Content-Type': contentType
          },
          body: arrayBuffer
        });

        if (!uploadResponse.ok) {
          const errorText = await uploadResponse.text();
          const fileType = isPdf ? 'PDF' : isVideo ? 'video' : 'image';
          console.error(`LinkedIn ${fileType} upload error:`, errorText);
          continue;
        }

        // Step 3: Store asset URN
        targetAssets.push(assetId);
        const fileType = isPdf ? 'PDF' : isVideo ? 'video' : 'image';
        console.log(`✓ LinkedIn ${fileType} uploaded successfully:`, assetId);
      } catch (error) {
        console.error(`Error processing media file ${mediaUrl} for LinkedIn:`, error);
        continue;
      }
    }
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

  // Build mention annotations from userTags
  const annotations = buildLinkedInAnnotations(post.content.text, post.content.userTags);

  const shareCommentary: LinkedInShareCommentary = annotations
    ? { text: annotations.text, attributes: annotations.attributes }
    : { text: post.content.text };

  const shareContent: LinkedInShareContent = {
    shareCommentary,
    shareMediaCategory: 'NONE'
  };

  // Add media if available
  // LinkedIn prioritizes: videos > documents > images
  if (videoAssets.length > 0) {
    shareContent.shareMediaCategory = 'VIDEO';
    shareContent.media = videoAssets.map(asset => ({
      status: 'READY',
      media: asset,
      title: {
        text: post.content.text?.substring(0, 50) || 'Post video'
      }
    }));
  } else if (documentAssets.length > 0) {
    shareContent.shareMediaCategory = 'DOCUMENT';
    shareContent.media = documentAssets.map(asset => ({
      status: 'READY',
      media: asset,
      title: {
        text: post.content.text?.substring(0, 50) || 'Post document'
      }
    }));
  } else if (imageAssets.length > 0) {
    shareContent.shareMediaCategory = 'IMAGE';
    shareContent.media = imageAssets.map(asset => ({
      status: 'READY',
      media: asset,
      title: {
        text: post.content.text?.substring(0, 50) || 'Post image'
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
            console.error('LinkedIn token refresh failed:', refreshError);
          }
        }
        // If refresh failed or no refresh token, mark as needing reconnection
        const accountRef = adminDb.collection('social_accounts').doc(account.id);
        await accountRef.update({
          isActive: false,
          accessToken: admin.firestore.FieldValue.delete(),
          expiresAt: admin.firestore.FieldValue.delete(),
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

