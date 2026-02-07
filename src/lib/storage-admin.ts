/**
 * Server-side storage utilities using Firebase Admin SDK
 * For use in API routes and server-side code
 */

import { initializeAdmin, admin } from '@/lib/firebase-admin';

/**
 * Download an image from an external URL and upload it to Firebase Storage
 * Used for persisting social media profile pictures that may expire
 *
 * @param imageUrl - The external URL to download from
 * @param storagePath - The path in Firebase Storage (e.g., 'social-profiles/workspace-id/facebook-12345.jpg')
 * @returns The Firebase Storage URL (public URL with token) or null if failed
 */
export async function downloadAndStoreImage(
  imageUrl: string,
  storagePath: string
): Promise<string | null> {
  try {
    // Initialize Firebase Admin
    initializeAdmin();

    // Fetch the image from external URL
    const response = await fetch(imageUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; AntworkBot/1.0; +https://antwork.io)',
        'Accept': 'image/*',
      },
      signal: AbortSignal.timeout(15000), // 15 second timeout
    });

    if (!response.ok) {
      console.error(`Failed to fetch image from ${imageUrl}: ${response.status}`);
      return null;
    }

    // Get the image buffer
    const imageBuffer = Buffer.from(await response.arrayBuffer());

    // Detect content type
    let contentType = response.headers.get('content-type') || 'image/jpeg';
    // Normalize content type
    if (contentType.includes(';')) {
      contentType = contentType.split(';')[0].trim();
    }

    // Upload to Firebase Storage
    const bucket = admin.storage().bucket();
    const file = bucket.file(storagePath);

    // Generate a download token so we can construct a Firebase download URL
    // This avoids getSignedUrl() which requires a service account client_email
    const downloadToken = crypto.randomUUID();

    await file.save(imageBuffer, {
      metadata: {
        contentType,
        cacheControl: 'public, max-age=31536000', // Cache for 1 year
        metadata: {
          firebaseStorageDownloadTokens: downloadToken,
        },
      },
      // Don't set predefinedAcl - bucket uses uniform bucket-level access
    });

    // Construct Firebase Storage download URL (works without signing)
    const bucketName = bucket.name;
    const downloadUrl = `https://firebasestorage.googleapis.com/v0/b/${bucketName}/o/${encodeURIComponent(storagePath)}?alt=media&token=${downloadToken}`;

    return downloadUrl;
  } catch (error) {
    console.error('Error downloading and storing image:', error);
    return null;
  }
}

/**
 * Generate a storage path for a social account profile image
 *
 * @param workspaceId - The workspace ID
 * @param platform - The social platform (facebook, instagram, etc.)
 * @param accountId - The social account ID
 * @returns The storage path
 */
export function getSocialProfileImagePath(
  workspaceId: string,
  platform: string,
  accountId: string
): string {
  // Use a consistent extension since we'll detect the actual type from the response
  return `social-profiles/${workspaceId}/${platform}-${accountId}.jpg`;
}

/**
 * Download and store a social media profile picture
 * Convenience function that combines path generation and storage
 *
 * @param imageUrl - The external profile image URL
 * @param workspaceId - The workspace ID
 * @param platform - The social platform
 * @param accountId - The social account ID
 * @returns The Firebase Storage URL or the original URL if storage fails
 */
export async function storeSocialProfileImage(
  imageUrl: string | null | undefined,
  workspaceId: string,
  platform: string,
  accountId: string
): Promise<string | null> {
  if (!imageUrl) {
    return null;
  }

  const storagePath = getSocialProfileImagePath(workspaceId, platform, accountId);
  const storedUrl = await downloadAndStoreImage(imageUrl, storagePath);

  // If storage fails, return original URL as fallback
  // This ensures the app still works, even if images may expire
  if (!storedUrl) {
    console.warn(`Failed to store profile image for ${platform}/${accountId}, using original URL`);
    return imageUrl;
  }

  return storedUrl;
}

/**
 * Delete a social profile image from storage
 *
 * @param workspaceId - The workspace ID
 * @param platform - The social platform
 * @param accountId - The social account ID
 */
export async function deleteSocialProfileImage(
  workspaceId: string,
  platform: string,
  accountId: string
): Promise<void> {
  try {
    initializeAdmin();
    const storagePath = getSocialProfileImagePath(workspaceId, platform, accountId);
    const bucket = admin.storage().bucket();
    const file = bucket.file(storagePath);

    const [exists] = await file.exists();
    if (exists) {
      await file.delete();
    }
  } catch (error) {
    console.error('Error deleting social profile image:', error);
    // Don't throw - deletion failure shouldn't break the flow
  }
}
