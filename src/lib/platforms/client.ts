/**
 * Client-safe platform utilities
 * 
 * This module exports only client-safe utilities that don't depend on server-only code.
 * Use this module in client components instead of the main platforms/index.ts
 */

// Media specifications (client-safe)
export {
  type MediaType,
  type MediaSpec,
  type PlatformMediaSpecs,
  type MediaValidationResult,
  PLATFORM_SPECS,
  getPlatformSpecs,
  shortsMaxDurationSeconds,
  isTextRequired,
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
  findMediaMixProblemForUrls,
  findMediaCountProblem,
} from './common/media-specs';

// Common utilities (client-safe)
export { constructPlatformUrl } from './common/url-constructor';
export { parsePlatformError } from './common/error-parser';

