import { isStorageDownloadUrl, isGcsPublicUrl } from '@/lib/media/storage-origin'

/**
 * Utility functions for handling image URLs, especially Firebase Storage URLs
 * that require authentication.
 */

/**
 * Get proper image URL - use proxy for private Firebase Storage URLs
 * Public GCS URLs and external URLs are returned as-is
 *
 * @param url - The image URL (can be Firebase Storage URL, GCS URL, or external URL)
 * @returns The URL to use for the image (proxied if private Firebase Storage, original otherwise)
 */
export function getImageUrl(url: string | undefined | null): string | undefined {
  if (!url) return undefined

  // Check if it's a Firebase Storage URL (private, needs proxy)
  // These URLs have format: https://firebasestorage.googleapis.com/v0/b/...
  if (isStorageDownloadUrl(url)) {
    // Use proxy endpoint to handle authentication
    return `/api/image/proxy?url=${encodeURIComponent(url)}`
  }

  // Public Google Cloud Storage URLs (e.g., https://storage.googleapis.com/bucket/path)
  // These are public and don't need proxying - used for social profile images
  // Return as-is since they're publicly accessible
  if (isGcsPublicUrl(url)) {
    return url
  }

  // For external URLs (Instagram, TikTok, etc.), return original URL
  // The browser will handle CORS/authentication, and components can use error handling
  // to show fallback if needed
  return url
}











