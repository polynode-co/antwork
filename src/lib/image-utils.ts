/**
 * Utility functions for handling image URLs, especially Firebase Storage URLs
 * that require authentication.
 */

/**
 * Get proper image URL - use proxy for Firebase Storage URLs
 * For external URLs (Instagram/TikTok), return original URL - let browser handle it with proper error handling
 * 
 * @param url - The image URL (can be Firebase Storage URL or external URL)
 * @returns The URL to use for the image (proxied if Firebase Storage, original otherwise)
 */
export function getImageUrl(url: string | undefined | null): string | undefined {
  if (!url) return undefined

  // Check if it's a Firebase Storage or Google Cloud Storage URL
  if (url.includes('firebasestorage.googleapis.com') || url.includes('storage.googleapis.com')) {
    // Use proxy endpoint to handle authentication
    return `/api/image/proxy?url=${encodeURIComponent(url)}`
  }

  // For external URLs (Instagram, TikTok, etc.), return original URL
  // The browser will handle CORS/authentication, and components can use error handling
  // to show fallback if needed
  return url
}











