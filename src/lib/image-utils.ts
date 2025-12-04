/**
 * Utility functions for handling image URLs, especially Firebase Storage URLs
 * that require authentication.
 */

/**
 * Get proper image URL - use proxy for Firebase Storage URLs
 * This ensures Firebase Storage images can be displayed without authentication errors
 * 
 * @param url - The image URL (can be Firebase Storage URL or external URL)
 * @returns The URL to use for the image (proxied if Firebase Storage, original otherwise)
 */
export function getImageUrl(url: string | undefined | null): string | undefined {
  if (!url) return undefined
  
  // Check if it's a Firebase Storage URL
  if (url.includes('firebasestorage.googleapis.com')) {
    // Use proxy endpoint to handle authentication
    return `/api/public/image/proxy?url=${encodeURIComponent(url)}`
  }
  
  return url
}











