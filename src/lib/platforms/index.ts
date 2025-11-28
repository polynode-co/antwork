/**
 * Server-side platform utilities
 * 
 * NOTE: This module exports server-only functions that use firebase-admin.
 * For client components, use '@/lib/platforms/client' instead.
 */

// Common utilities
export { constructPlatformUrl } from './common/url-constructor';
export { parsePlatformError } from './common/error-parser';

// Text validations
export {
  type Platform,
  type TextValidationResult,
  PLATFORM_TEXT_LIMITS,
  validateTextForPlatform,
  validateTextForPlatforms,
  getPlatformTextLimit,
  assertTextValidForPlatform,
} from './common/text-validations';

// Media specifications (re-exported for server-side use)
export {
  type MediaType,
  type MediaSpec,
  type PlatformMediaSpecs,
  type MediaValidationResult,
  PLATFORM_SPECS,
  getPlatformSpecs,
  isMediaTypeSupported,
  isFileSizeValid,
  isMediaCountValid,
  canMixMediaTypes,
  isMediaRequired,
  getRequiredMediaTypes,
  validateMediaForPlatform,
  validateImageDimensions,
  formatFileSize,
  resolveMediaContentType,
  ensureMediaFileName,
  detectMediaTypeFromPath,
  isPathMediaType,
  getSupportedExtensions,
  isExtensionSupported,
  resolvePlatformContentType,
  extractFirebaseStorageUrl,
} from './common/media-specs';

// Platform publishers (server-only - use firebase-admin)
export { publishToLinkedIn } from './linkedin/publisher';
export { publishToX } from './x/publisher';
export { publishToYouTube } from './youtube/publisher';
export { publishToThreads } from './threads/publisher';
export { publishToFacebook } from './facebook/publisher';
export { publishToInstagram } from './instagram/publisher';
export { publishToReddit } from './reddit/publisher';
export { publishToTikTok } from './tiktok/publisher';
export { publishToPinterest } from './pinterest/publisher';

// Platform-specific utilities
export { getPinterestApiBaseUrl } from './pinterest/token';
