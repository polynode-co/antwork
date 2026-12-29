/**
 * Server-side platform utilities
 * 
 * NOTE: This module exports server-only functions that use firebase-admin.
 * For client components, use '@/lib/platforms/client' instead.
 */

// Common utilities
export { constructPlatformUrl } from './common/url-constructor';
export { parsePlatformError, wasRecognised, UNRECOGNISED_ADVICE, PreflightRejectionError, isPreflightRejection, isUploadOutcomeUnknown, googleQuotaKind, isTikTokUnauditedClient, isTikTokApiRateLimit, isThreadsContainerNotReady, isInstagramContainerNotReady, isInstagramActionBlocked, isInstagramCheckpoint, isInstagramAspectRatio, isInstagramUntaggableUser, isXSpendCap, isXContentRefusal, isXLongPostRefused, isXAccountRestricted, isPinterestLinkBlocked, isPinterestSiteNotAllowed, isLinkedInShareLimit, isPinterestAppAccessRefused, isFacebookMissingPagePermission, isFacebookPageUnreachable, isFacebookIdentityCheck, isFacebookActionLimit, metaExpiredSessionPlatform } from './common/error-parser';
export type { GoogleQuotaKind } from './common/error-parser';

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
  shortsMaxDurationSeconds,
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
export { publishToTikTok } from './tiktok/publisher';
export { publishToPinterest } from './pinterest/publisher';
export { publishToBluesky } from './bluesky/publisher';
export { publishToDiscord } from './discord/publisher';
export { publishToMastodon } from './mastodon/publisher';
export { publishToTelegram } from './telegram/publisher';
export { publishToGoogleBusiness } from './google-business/publisher';
export { publishToSlack } from './slack/publisher';

// Platform deleters (server-only - use firebase-admin)
export { deleteFromLinkedIn } from './linkedin/deleter';
export { deleteFromX } from './x/deleter';
export { deleteFromYouTube } from './youtube/deleter';
export { deleteFromThreads } from './threads/deleter';
export { deleteFromFacebook } from './facebook/deleter';
export { deleteFromInstagram } from './instagram/deleter';
export { deleteFromTikTok } from './tiktok/deleter';
export { deleteFromPinterest } from './pinterest/deleter';
export { deleteFromBluesky } from './bluesky/deleter';
export { deleteFromDiscord } from './discord/deleter';
export { deleteFromMastodon } from './mastodon/deleter';
export { deleteFromTelegram } from './telegram/deleter';
export { deleteFromGoogleBusiness } from './google-business/deleter';
export { deleteFromSlack } from './slack/deleter';

// Platform-specific utilities
export { getPinterestApiBaseUrl } from './pinterest/token';
