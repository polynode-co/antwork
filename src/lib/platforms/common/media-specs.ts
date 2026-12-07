/**
 * Platform Media Specifications
 *
 * The accessors here are the app's interface to the per-platform rules. The
 * DATA lives in `platform-rules.json`, which is the single source of truth for
 * both this app and the Python agent-service — `agent-service/app/mcp/
 * platform_rules.json` is a generated copy of it (see
 * `scripts/generate-platform-rules.mjs`). Edit the JSON, run
 * `npm run platform-rules`, and commit both files: the two Cloud Build triggers
 * key off `src/**` and `agent-service/**` respectively, so a single-sided edit
 * redeploys one service and leaves the other serving the old rules.
 *
 * Notes that no longer fit in the data, since JSON holds no comments:
 *  - X has no native PDF/carousel support. We accept PDFs at the app layer and
 *    render up to 4 pages to PNG at publish time (x/publisher.ts →
 *    renderPdfPagesToPng), which is why it carries a `document` spec.
 *  - LinkedIn is the only platform that mixes documents with images
 *    (`canMixDocumentWithMedia`).
 *  - Instagram and Threads allow images and video in one carousel; X and
 *    LinkedIn do not.
 *  - `photosOrOneVideo` lists the platforms where that mix rule (and the
 *    one-video cap) is a pre-publish blocker everywhere: see
 *    `findMediaMixProblem`. Facebook only so far.
 *  - `maxTotalItemsEnforced` lists the platforms whose `maxTotalItems` is a
 *    pre-publish blocker: see `findMediaCountProblem`. Only platforms whose
 *    publisher refuses past that count are listed; elsewhere the number is
 *    informational (Instagram's 10 is Meta's documented carousel cap, yet
 *    20-file carousels have published through the API, #3539).
 *  - Pinterest is the only platform with a `minResolution` — small images are
 *    upscaled to it by `adaptImageForPlatform`, not rejected.
 *  - YouTube's `maxDurationSeconds` of 180 is the Shorts cutoff, not YouTube's:
 *    classification is inferred server-side from aspect ratio and duration, and
 *    there is no Shorts flag in the API.
 */

import rules from './platform-rules.json';
import { isStorageDownloadUrl } from '@/lib/media/storage-origin';

/**
 * Whether `key` is in a platform list of the rules file, read defensively.
 *
 * A tab that outlived a deploy can run a new chunk against the OLD rules
 * module still in memory, which lacks a list added since (2026-11-28, #3579:
 * `maxTotalItemsEnforced` was undefined and the composer crashed on
 * `.includes`). A missing list reads as empty, so each caller falls back to
 * what held before that list existed. TypeScript cannot see this, since it
 * types the JSON as shipped, hence the `unknown`.
 */
function isListed(list: unknown, key: string): boolean {
  return Array.isArray(list) && list.includes(key);
}

export type MediaType = 'image' | 'video' | 'document' | 'gif';

export interface MediaSpec {
  /** Supported file extensions */
  extensions: string[];
  /** Supported MIME types */
  mimeTypes: string[];
  /** Maximum file size in bytes */
  maxSizeBytes: number;
  /** Maximum file size in human-readable format */
  maxSizeHuman: string;
  /** Maximum resolution (width x height) */
  maxResolution?: { width: number; height: number };
  /** Minimum resolution (width x height) */
  minResolution?: { width: number; height: number };
  /** Recommended aspect ratios */
  aspectRatios?: string[];
  /** Maximum duration in seconds (for videos) */
  maxDurationSeconds?: number;
  /** Minimum duration in seconds (for videos): Instagram refuses one under 3s */
  minDurationSeconds?: number;
  /** Maximum number of media items per post */
  maxItemsPerPost: number;
  /** Can mix with other media types */
  canMixWith: MediaType[];
  /** Is media required for this platform */
  required: boolean;
}

export interface PlatformMediaSpecs {
  /** Platform identifier */
  platform: string;
  /** Display name */
  displayName: string;
  /** Media type specifications */
  mediaTypes: {
    image?: MediaSpec;
    video?: MediaSpec;
    document?: MediaSpec;
    gif?: MediaSpec;
  };
  /** Can mix images and videos in the same post */
  canMixImageAndVideo: boolean;
  /** Can mix documents with images/videos */
  canMixDocumentWithMedia: boolean;
  /** Maximum total media items per post */
  maxTotalItems: number;
}

/**
 * Platform Media Specifications.
 *
 * Read from `platform-rules.json` — see the file header. The cast is the one
 * cost of sourcing this from JSON: `canMixWith` infers as `string[]`, which is
 * not assignable to `MediaType[]`. `platform-rules-schema.test.ts` checks at PR
 * time what the compiler no longer can.
 */
export const PLATFORM_SPECS = rules.platforms as unknown as Record<string, PlatformMediaSpecs>;

/**
 * Get platform specifications
 */
export function getPlatformSpecs(platform: string): PlatformMediaSpecs | undefined {
  return PLATFORM_SPECS[platform.toLowerCase()];
}

/**
 * The length at or under which YouTube classifies an upload as a Short.
 *
 * Deliberately NOT `maxDurationSeconds`. That field is the platform's upload
 * limit — the length at which we refuse a video — and for YouTube that is now
 * twelve hours. This is a *classification* boundary: past it the video still
 * uploads perfectly well, it is simply filed as a regular video rather than a
 * Short. There is no Shorts flag in the API; YouTube infers it from duration
 * and aspect ratio.
 *
 * The two were the same number while YouTube meant "Shorts", and conflating
 * them is how a three-minute ceiling ended up being enforced as though it were
 * YouTube's own.
 */
export function shortsMaxDurationSeconds(platform: string): number | undefined {
  // Optional chaining for the same stale-tab reason as `isListed`.
  return (rules.shortsMaxDurationSeconds as Record<string, number | undefined> | undefined)?.[
    platform.toLowerCase()
  ];
}

/**
 * Whether a post for this platform must carry text.
 *
 * True everywhere except the platforms listed in `captionOptional`. TikTok is
 * there because its Content Posting API marks `post_info.title` as optional —
 * "If not specified, the ticket post will not have any captions"
 * (developers.tiktok.com/doc/content-posting-api-reference-direct-post). We
 * required text anyway, and on 2026-09-17 a user with a video attached and an
 * audience chosen could not publish because the one thing left was a caption
 * TikTok never asked for.
 *
 * A story is the other exception. Instagram and Facebook stories are one photo
 * or one video and show no text: Instagram's `STORIES` container has no caption
 * field and Facebook's story endpoints take none. Requiring copy there refused
 * a story nobody could ever have seen the text of (`text_required`, 2026-11-06).
 *
 * With media attached, `captionOptionalWithMedia` (X, Facebook, Instagram,
 * Threads) publish without text too: X's `POST /2/tweets` needs `text` only
 * without `media`, a Facebook photo or video takes no message, Instagram and
 * Threads media containers have an optional caption. Refused before
 * (prd 2026-11: a Facebook photo, an X image, an Instagram image). LinkedIn,
 * Pinterest and YouTube stay required: their posts carry commentary or a
 * title derived from the text.
 *
 * Unknown platforms stay required: refusing an empty post is the safe default.
 */
export function isTextRequired(platform: string, options?: { publishType?: unknown; hasMedia?: boolean }): boolean {
  const id = platform.toLowerCase();
  if (isStoryPublish(id, options?.publishType)) return false;
  if (options?.hasMedia && isListed(rules.captionOptionalWithMedia, id)) return false;
  return !isListed(rules.captionOptional, id);
}

/** Platforms whose `publishType: 'story'` publishes a story, which carries no text. */
const STORY_PLATFORMS = new Set(['instagram', 'facebook']);

/** Whether this post goes out as an Instagram or Facebook story. */
export function isStoryPublish(platform: string, publishType: unknown): boolean {
  return publishType === 'story' && STORY_PLATFORMS.has(platform.toLowerCase());
}

/**
 * The `publishType` a post's per-account settings ask for, if any. Settings are
 * keyed by account id in `platformMetadata`; a lookup by any of `keys` (the
 * account id, or a create request's account reference) finds them.
 */
export function publishTypeFor(platformMetadata: unknown, ...keys: Array<string | null | undefined>): unknown {
  if (!platformMetadata || typeof platformMetadata !== 'object') return undefined;
  for (const key of keys) {
    if (!key) continue;
    const own = (platformMetadata as Record<string, unknown>)[key];
    if (own && typeof own === 'object') return (own as { publishType?: unknown }).publishType;
  }
  return undefined;
}

/**
 * Still images `adaptImageForPlatform` can actually transcode — that is, the
 * formats sharp can DECODE, intersected with what we let people upload.
 *
 * AVIF is here because no platform accepts it natively but sharp decodes it
 * (via heif) and converts cleanly — verified, not assumed.
 *
 * Three deliberate exclusions, all animated-or-undecodable:
 *  - GIF: sharp could read it, but the processor returns GIFs untouched
 *    (image-processor.ts), so a GIF on a platform with no `gif` spec really is
 *    unsupported.
 *  - APNG: sharp reads it as a plain PNG and converting flattens it to a
 *    single frame. Accepting it would mean silently discarding the animation,
 *    which is the same class of quiet data loss as the caption truncation this
 *    branch removes.
 *  - BMP: sharp cannot decode it at all (`sharp.format` lists jpeg, png, webp,
 *    tiff, gif, svg, heif, raw). Listing it here would accept a file the
 *    processor then fails on — and it fails OPEN, returning the original
 *    buffer, so the platform would reject the upload instead. Facebook keeps
 *    `.bmp` in its own spec because Facebook genuinely accepts BMP; nobody
 *    else does.
 */
const TRANSCODABLE_IMAGE_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp', '.avif'];
const TRANSCODABLE_IMAGE_MIMES = ['image/jpeg', 'image/png', 'image/webp', 'image/avif'];

/**
 * Check if a file type is supported for a platform.
 *
 * The spec's `extensions` / `mimeTypes` describe what the PLATFORM accepts at
 * publish time — Instagram, for instance, takes JPEG and nothing else. That is
 * not the same question as "can the user attach this file", because we convert
 * still images on the way out: a PNG destined for Instagram is transcoded to
 * JPEG by `adaptImageForPlatform` and publishes fine.
 *
 * So for still images, being transcodable counts as supported. Videos and GIFs
 * are matched strictly, because nothing in the pipeline re-encodes them.
 */
export function isMediaTypeSupported(
  platform: string,
  mediaType: MediaType,
  fileExtension?: string,
  mimeType?: string
): boolean {
  const specs = getPlatformSpecs(platform);
  if (!specs) return false;

  const typeSpec = specs.mediaTypes[mediaType];
  if (!typeSpec) return false;

  const acceptedExtensions =
    mediaType === 'image'
      ? [...new Set([...typeSpec.extensions, ...TRANSCODABLE_IMAGE_EXTENSIONS])]
      : typeSpec.extensions;
  const acceptedMimes =
    mediaType === 'image'
      ? [...new Set([...typeSpec.mimeTypes, ...TRANSCODABLE_IMAGE_MIMES])]
      : typeSpec.mimeTypes;

  if (fileExtension) {
    const normalizedExt = fileExtension.toLowerCase();
    if (!acceptedExtensions.some(ext => normalizedExt === ext.toLowerCase())) {
      return false;
    }
  }

  if (mimeType) {
    if (!acceptedMimes.some(mt => mimeType.toLowerCase().includes(mt.toLowerCase()))) {
      return false;
    }
  }

  return true;
}

/**
 * Check if file size is within limits
 */
export function isFileSizeValid(platform: string, mediaType: MediaType, fileSizeBytes: number): boolean {
  const specs = getPlatformSpecs(platform);
  if (!specs) return false;

  const typeSpec = specs.mediaTypes[mediaType];
  if (!typeSpec) return false;

  return fileSizeBytes <= typeSpec.maxSizeBytes;
}

/**
 * Check if media count is within limits
 */
export function isMediaCountValid(platform: string, mediaType: MediaType, count: number): boolean {
  const specs = getPlatformSpecs(platform);
  if (!specs) return false;

  const typeSpec = specs.mediaTypes[mediaType];
  if (!typeSpec) return false;

  return count <= typeSpec.maxItemsPerPost;
}

/**
 * Check if mixing media types is allowed
 */
export function canMixMediaTypes(
  platform: string,
  mediaType1: MediaType,
  mediaType2: MediaType
): boolean {
  const specs = getPlatformSpecs(platform);
  if (!specs) return false;

  // Same type can always be mixed (up to max count)
  if (mediaType1 === mediaType2) return true;

  // Check platform-specific mixing rules
  if (mediaType1 === 'image' && mediaType2 === 'video') {
    return specs.canMixImageAndVideo;
  }
  if (mediaType1 === 'video' && mediaType2 === 'image') {
    return specs.canMixImageAndVideo;
  }

  // Check if types can mix according to their specs
  const typeSpec1 = specs.mediaTypes[mediaType1];
  const typeSpec2 = specs.mediaTypes[mediaType2];

  if (typeSpec1 && typeSpec1.canMixWith.includes(mediaType2)) return true;
  if (typeSpec2 && typeSpec2.canMixWith.includes(mediaType1)) return true;

  return false;
}

/**
 * Check if media is required for a platform
 */
export function isMediaRequired(platform: string, mediaType?: MediaType): boolean {
  const specs = getPlatformSpecs(platform);
  if (!specs) return false;

  if (mediaType) {
    const typeSpec = specs.mediaTypes[mediaType];
    return typeSpec?.required || false;
  }

  // Check if any media type is required
  return Object.values(specs.mediaTypes).some(spec => spec?.required);
}

/**
 * Get all required media types for a platform
 */
export function getRequiredMediaTypes(platform: string): MediaType[] {
  const specs = getPlatformSpecs(platform);
  if (!specs) return [];

  return Object.entries(specs.mediaTypes)
    .filter(([, spec]) => spec?.required)
    .map(([type]) => type as MediaType);
}

/**
 * Validate media file for a platform
 */
export interface MediaValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
}

export function validateMediaForPlatform(
  platform: string,
  file: File,
  existingMedia: Array<{ type: MediaType }> = []
): MediaValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  // Determine media type from file
  let mediaType: MediaType = 'image';
  if (file.type.startsWith('video/')) {
    mediaType = 'video';
  } else if (file.type === 'application/pdf') {
    mediaType = 'document';
  } else if (file.type === 'image/gif') {
    mediaType = 'gif';
  }

  const specs = getPlatformSpecs(platform);
  if (!specs) {
    return {
      valid: false,
      errors: [`Platform "${platform}" is not supported`],
      warnings: [],
    };
  }

  // Check if media type is supported
  const fileExtension = '.' + file.name.split('.').pop()?.toLowerCase();
  if (!isMediaTypeSupported(platform, mediaType, fileExtension, file.type)) {
    errors.push(`${specs.displayName} does not support ${mediaType} files`);
  }

  // Check file size
  if (!isFileSizeValid(platform, mediaType, file.size)) {
    const typeSpec = specs.mediaTypes[mediaType];
    errors.push(
      `File size (${(file.size / 1024 / 1024).toFixed(2)} MB) exceeds ${specs.displayName} limit of ${typeSpec?.maxSizeHuman || 'unknown'}`
    );
  }

  // Check if mixing is allowed
  if (existingMedia.length > 0) {
    const existingTypes = existingMedia.map(m => m.type);
    const hasConflict = existingTypes.some(existingType => {
      if (existingType === mediaType) return false;
      return !canMixMediaTypes(platform, existingType, mediaType);
    });

    if (hasConflict) {
      errors.push(
        `${specs.displayName} does not allow mixing ${existingTypes.join(' and ')} with ${mediaType}`
      );
    }
  }

  // Check media count
  const currentCount = existingMedia.filter(m => m.type === mediaType).length;
  if (!isMediaCountValid(platform, mediaType, currentCount + 1)) {
    const typeSpec = specs.mediaTypes[mediaType];
    errors.push(
      `Maximum ${typeSpec?.maxItemsPerPost || 0} ${mediaType} file(s) allowed per ${specs.displayName} post`
    );
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
}

/**
 * Validate image dimensions for a platform
 * Returns a promise that resolves with validation result
 */
export async function validateImageDimensions(
  platform: string,
  file: File
): Promise<{ valid: boolean; error?: string }> {
  // Only validate images
  if (!file.type.startsWith('image/')) {
    return { valid: true };
  }

  const specs = getPlatformSpecs(platform);
  if (!specs) {
    return { valid: true }; // Skip validation if platform not found
  }

  const imageSpec = specs.mediaTypes.image;
  if (!imageSpec) {
    return { valid: true }; // Skip if no image spec
  }

  const minResolution = imageSpec.minResolution;
  const maxResolution = imageSpec.maxResolution;

  // If no resolution requirements, skip validation
  if (!minResolution && !maxResolution) {
    return { valid: true };
  }

  // Load image to check dimensions
  return new Promise((resolve) => {
    const img = new Image();
    const objectUrl = URL.createObjectURL(file);

    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      
      const width = img.naturalWidth;
      const height = img.naturalHeight;
      const errors: string[] = [];

      // Check minimum resolution
      if (minResolution) {
        if (width < minResolution.width || height < minResolution.height) {
          errors.push(
            `Image dimensions (${width}x${height}px) are too small. ${specs.displayName} requires at least ${minResolution.width}x${minResolution.height}px. Recommended: ${maxResolution?.width || minResolution.width}x${maxResolution?.height || minResolution.height}px.`
          );
        }
      }

      // Check maximum resolution
      if (maxResolution && errors.length === 0) {
        if (width > maxResolution.width || height > maxResolution.height) {
          errors.push(
            `Image dimensions (${width}x${height}px) exceed ${specs.displayName} maximum of ${maxResolution.width}x${maxResolution.height}px`
          );
        }
      }

      resolve({
        valid: errors.length === 0,
        error: errors.length > 0 ? errors[0] : undefined,
      });
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      // If we can't load the image, skip dimension validation
      // (file type validation will catch invalid images)
      resolve({ valid: true });
    };

    img.src = objectUrl;
  });
}

/**
 * Get human-readable file size.
 *
 * Trailing zeros are trimmed, so a round ceiling reads "10 MB" rather than
 * "10.00 MB". `/docs/limits` is the only caller and it sits one click from
 * `/docs/platforms`, which renders the same kind of value from the rules
 * file's `maxSizeHuman` ("5 MB") — two docs pages spelling the same quantity
 * two ways is the sort of seam this section is being tidied to remove.
 */
export function formatFileSize(bytes: number): string {
  const trim = (n: number) => n.toFixed(2).replace(/\.?0+$/, '');
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return trim(bytes / 1024) + ' KB';
  if (bytes < 1024 * 1024 * 1024) return trim(bytes / (1024 * 1024)) + ' MB';
  return trim(bytes / (1024 * 1024 * 1024)) + ' GB';
}

/**
 * Content type mappings for media files
 */
const VIDEO_CONTENT_TYPE_MAP: Record<string, string> = {
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  avi: 'video/x-msvideo',
  wmv: 'video/x-ms-wmv',
  flv: 'video/x-flv',
  webm: 'video/webm',
  mkv: 'video/x-matroska',
  m4v: 'video/x-m4v',
  '3gp': 'video/3gpp'
};

const IMAGE_CONTENT_TYPE_MAP: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  bmp: 'image/bmp'
};

/**
 * Resolve media content type from existing type, file extension, or default
 * @param existing - Existing content type (if available)
 * @param extension - File extension without dot (e.g., 'mp4', 'jpg')
 * @param isVideo - Whether the file is a video
 * @returns Resolved MIME type
 */
export function resolveMediaContentType(existing: string | undefined, extension: string | undefined, isVideo: boolean): string {
  const sanitizedExisting = existing && existing !== 'application/octet-stream' ? existing : undefined;
  if (sanitizedExisting) return sanitizedExisting;

  if (extension) {
    const map = isVideo ? VIDEO_CONTENT_TYPE_MAP : IMAGE_CONTENT_TYPE_MAP;
    const mapped = map[extension];
    if (mapped) return mapped;
  }

  return isVideo ? 'video/mp4' : 'image/jpeg';
}

/**
 * Ensure media file has a proper name with extension
 * @param original - Original file name
 * @param extension - File extension without dot (e.g., 'mp4', 'jpg')
 * @param isVideo - Whether the file is a video
 * @returns File name with proper extension
 */
export function ensureMediaFileName(original: string, extension: string | undefined, isVideo: boolean): string {
  const baseName = original || (isVideo ? 'video-upload' : 'image-upload');
  if (extension) return baseName;

  const defaultExtension = isVideo ? 'mp4' : 'jpg';
  return `${baseName}.${defaultExtension}`;
}

/**
 * Detect media type from file path/extension
 * @param path - File path or name
 * @returns Detected media type or null if unknown
 */
export function detectMediaTypeFromPath(path: string): MediaType | null {
  const lowerPath = path.toLowerCase();
  
  // Check for video extensions
  const videoExtensions = ['.mp4', '.mov', '.avi', '.wmv', '.flv', '.webm', '.mkv', '.m4v', '.3gp'];
  if (videoExtensions.some(ext => lowerPath.endsWith(ext))) {
    return 'video';
  }
  
  // Check for document extensions
  if (lowerPath.endsWith('.pdf')) {
    return 'document';
  }
  
  // Check for GIF
  if (lowerPath.endsWith('.gif')) {
    return 'gif';
  }
  
  // Check for image extensions. `.avif` belongs here even though no platform
  // accepts AVIF natively: leaving it unclassified makes every media guard read
  // "no image attached" for a post that has one, which refuses a valid publish.
  const imageExtensions = ['.jpg', '.jpeg', '.png', '.webp', '.avif', '.bmp'];
  if (imageExtensions.some(ext => lowerPath.endsWith(ext))) {
    return 'image';
  }
  
  return null;
}

/**
 * Check if a file path matches a specific media type
 * @param path - File path or name
 * @param mediaType - Media type to check
 * @returns True if path matches the media type
 */
export function isPathMediaType(path: string, mediaType: MediaType): boolean {
  const detected = detectMediaTypeFromPath(path);
  return detected === mediaType;
}

/**
 * Get supported file extensions for a platform and media type
 * @param platform - Platform identifier
 * @param mediaType - Media type
 * @returns Array of supported extensions (with dots, e.g., ['.mp4', '.mov'])
 */
export function getSupportedExtensions(platform: string, mediaType: MediaType): string[] {
  const specs = getPlatformSpecs(platform);
  if (!specs) return [];
  
  const typeSpec = specs.mediaTypes[mediaType];
  return typeSpec?.extensions || [];
}

/**
 * Check if a file extension is supported for a platform and media type
 * @param platform - Platform identifier
 * @param mediaType - Media type
 * @param extension - File extension (with or without dot)
 * @returns True if extension is supported
 */
export function isExtensionSupported(platform: string, mediaType: MediaType, extension: string): boolean {
  const normalizedExt = extension.startsWith('.') ? extension : `.${extension}`;
  const supported = getSupportedExtensions(platform, mediaType);
  return supported.some(ext => ext.toLowerCase() === normalizedExt.toLowerCase());
}

/**
 * Resolve content type for a platform-specific file
 * Uses platform specs to determine the correct content type
 * @param platform - Platform identifier
 * @param path - File path
 * @param existingContentType - Existing content type from metadata (if available)
 * @returns Resolved MIME type
 */
export function resolvePlatformContentType(
  platform: string,
  path: string,
  existingContentType?: string
): string {
  const mediaType = detectMediaTypeFromPath(path);
  if (!mediaType) {
    // Fallback to generic detection
    const isVideo = path.toLowerCase().match(/\.(mp4|mov|avi|wmv|flv|webm|mkv|m4v|3gp)$/i);
    return resolveMediaContentType(existingContentType, path.split('.').pop(), !!isVideo);
  }
  
  // Get extension without dot
  const extension = path.split('.').pop()?.toLowerCase();
  
  // Try to get MIME type from platform specs
  const specs = getPlatformSpecs(platform);
  if (specs) {
    const typeSpec = specs.mediaTypes[mediaType];
    if (typeSpec && extension) {
      // Find matching MIME type for this extension
      const extIndex = typeSpec.extensions.findIndex(ext => 
        ext.toLowerCase() === `.${extension}`.toLowerCase()
      );
      if (extIndex >= 0 && typeSpec.mimeTypes[extIndex]) {
        return typeSpec.mimeTypes[extIndex];
      }
    }
  }
  
  // Fallback to generic resolution
  const isVideo = mediaType === 'video';
  return resolveMediaContentType(existingContentType, extension, isVideo);
}

/**
 * Check whether a platform supports a given media type at all (regardless of extension).
 */
export function platformSupportsMediaType(platform: string, mediaType: MediaType): boolean {
  const specs = getPlatformSpecs(platform);
  if (!specs) return false;
  return Boolean(specs.mediaTypes[mediaType]);
}

/**
 * The still-encoded object path of a download URL: what sits between the first
 * `/o/` and the `?` after it, or null. Index scans, not a `/o/([^?]+)\?`
 * regex, which retries from every `/o/` and is quadratic on a crafted URL.
 */
function encodedObjectPath(url: string): string | null {
  const start = url.indexOf('/o/');
  if (start === -1) return null;
  const end = url.indexOf('?', start + 3);
  return end > start + 3 ? url.slice(start + 3, end) : null;
}

/**
 * Find media URLs whose detected type is not supported by the target platform.
 * Media URLs with an undetectable type are ignored (we can't validate what we can't classify).
 */
export function findUnsupportedMediaForPlatform(
  platform: string,
  mediaUrls: string[]
): Array<{ url: string; mediaType: MediaType }> {
  const unsupported: Array<{ url: string; mediaType: MediaType }> = [];
  for (const url of mediaUrls) {
    const storageUrl = extractFirebaseStorageUrl(url) || url;
    const encodedPath = encodedObjectPath(storageUrl);
    const path = encodedPath ? decodeURIComponent(encodedPath) : storageUrl;
    const mediaType = detectMediaTypeFromPath(path);
    if (!mediaType) continue;
    if (!platformSupportsMediaType(platform, mediaType)) {
      unsupported.push({ url, mediaType });
    }
  }
  return unsupported;
}

/** Why a post's attachments cannot go out together on a `photosOrOneVideo` platform. */
export type MediaMixProblem =
  | { kind: 'photos_and_video'; videoCount: number; photoCount: number }
  | { kind: 'multiple_videos'; videoCount: number; photoCount: number }
  | { kind: 'document_and_media'; videoCount: number; photoCount: number };

/**
 * The attachment combination a `photosOrOneVideo` platform cannot publish, or null.
 *
 * Facebook only, today. A Page feed post is either a multi-photo post (photos
 * uploaded unpublished, then `attached_media` of their ids on `/{page-id}/feed`,
 * which takes photo ids) or a video post on `/{page-id}/videos`, one video per
 * call. Nothing publishes both in one post, so the publisher used to send the
 * video and drop the photos without a word. The rule is the platform's own
 * `canMixImageAndVideo: false` and `video.maxItemsPerPost: 1`; the list in
 * `photosOrOneVideo` is what makes those two fields enforced rather than
 * informational for a platform. Unclassifiable URLs are ignored, as in
 * `findUnsupportedMediaForPlatform`. A GIF counts as a photo.
 */
export function findMediaMixProblem(
  platform: string,
  mediaTypes: Array<MediaType | null | undefined>,
): MediaMixProblem | null {
  const key = platform.toLowerCase();
  const specs = getPlatformSpecs(key);
  if (!specs) return null;
  const videoCount = mediaTypes.filter(t => t === 'video').length;
  const photoCount = mediaTypes.filter(t => t === 'image' || t === 'gif').length;
  // A LinkedIn PDF carousel is its own post type: the publisher sends the
  // document alone, so photos or a video beside it used to vanish silently.
  const documentCount = mediaTypes.filter(t => t === 'document').length;
  if (specs.mediaTypes.document && !specs.canMixDocumentWithMedia && documentCount > 0 && photoCount + videoCount > 0) {
    return { kind: 'document_and_media', videoCount, photoCount };
  }
  if (!isListed(rules.photosOrOneVideo, key)) return null;
  if (!specs.canMixImageAndVideo && videoCount > 0 && photoCount > 0) {
    return { kind: 'photos_and_video', videoCount, photoCount };
  }
  if (videoCount > (specs.mediaTypes.video?.maxItemsPerPost ?? 1)) {
    return { kind: 'multiple_videos', videoCount, photoCount };
  }
  return null;
}

/** `findMediaMixProblem` for the post's media URLs, classified by extension. */
export function findMediaMixProblemForUrls(platform: string, mediaUrls: string[]): MediaMixProblem | null {
  return findMediaMixProblem(
    platform,
    mediaUrls.map(url => {
      const storageUrl = extractFirebaseStorageUrl(url) || url;
      const encodedPath = encodedObjectPath(storageUrl);
      let path = storageUrl.split('?')[0];
      if (encodedPath) {
        try {
          path = decodeURIComponent(encodedPath);
        } catch {
          // error-reporting: log-only — an undecodable path keeps its raw
          // form; the extension test still runs on it.
          path = encodedPath;
        }
      }
      return detectMediaTypeFromPath(path);
    }),
  );
}

/**
 * The English refusal for a mix problem. Server surfaces (posts/create, the
 * publisher) speak English; the composer has its own translated copy under
 * `compose.validation.photosAndVideo` / `multipleVideos` / `documentAndMedia`.
 */
export function mediaMixMessage(platform: string, problem: MediaMixProblem): string {
  const name = getPlatformSpecs(platform)?.displayName ?? platform;
  if (problem.kind === 'document_and_media') {
    return `${name} posts take a PDF on its own, not with photos or a video. Remove the PDF or the other media.`;
  }
  if (problem.kind === 'photos_and_video') {
    return `${name} posts take photos or one video, not both. Remove the video or the photos.`;
  }
  return `${name} posts take photos or one video, and this one has ${problem.videoCount} videos. Keep one video.`;
}

/** A post carrying more files than its platform publishes in one post. */
export interface MediaCountProblem {
  count: number;
  max: number;
}

/**
 * More files than a `maxTotalItemsEnforced` platform takes, or null.
 *
 * Each listed platform's publisher refuses the same count (Telegram albums,
 * Discord and Slack attachments, Bluesky and Mastodon images, Google Business
 * Profile's one photo), but only at publish: the composer, posts/create and
 * dispatch let a 20-file Telegram post through until then (#3539).
 */
export function findMediaCountProblem(platform: string, count: number): MediaCountProblem | null {
  const key = platform.toLowerCase();
  if (!isListed(rules.maxTotalItemsEnforced, key)) return null;
  const max = getPlatformSpecs(key)?.maxTotalItems;
  if (!max || count <= max) return null;
  return { count, max };
}

/**
 * The English refusal for a count problem. The composer has its translated
 * copy under `compose.validation.tooManyFiles` / `tooManyFilesOne`.
 */
export function mediaCountMessage(platform: string, problem: MediaCountProblem): string {
  const name = getPlatformSpecs(platform)?.displayName ?? platform;
  if (problem.max === 1) return `${name} posts take one file, and this one has ${problem.count}. Keep one.`;
  return `${name} posts take up to ${problem.max} files, and this one has ${problem.count}. Remove ${problem.count - problem.max}.`;
}

/**
 * Extract Firebase Storage URL from a media URL
 * Handles both direct Firebase Storage URLs and proxy URLs
 * @param mediaUrl - Media URL (can be direct Firebase Storage URL or proxy URL)
 * @returns Direct Firebase Storage URL, or null if extraction fails
 */
export function extractFirebaseStorageUrl(mediaUrl: string): string | null {
  // If it's already a direct Firebase Storage URL, return it
  if (isStorageDownloadUrl(mediaUrl) &&
      !mediaUrl.includes('/api/image/proxy-external') &&
      !mediaUrl.includes('/api/image/proxy')) {
    return mediaUrl;
  }
  
  // If it's a proxy URL, extract the Firebase Storage URL from the query parameter
  if (mediaUrl.includes('/api/image/proxy-external') || mediaUrl.includes('/api/image/proxy')) {
    try {
      const url = new URL(mediaUrl);
      const proxyUrl = url.searchParams.get('url');
      if (proxyUrl) {
        // Decode the URL parameter
        const decodedUrl = decodeURIComponent(proxyUrl);
        // Verify it's a Firebase Storage URL (or convert GCS URL below)
        if (isStorageDownloadUrl(decodedUrl)) {
          return decodedUrl;
        }
        // Parses the host itself: null for anything but storage.googleapis.com.
        const converted = convertGcsToFirebaseStorageUrl(decodedUrl);
        if (converted) return converted;
      }
    } catch (error) {
      // error-reporting: log-only — URL parsing probe; null means "not a storage
      // URL"
      console.warn('Failed to extract Firebase Storage URL from proxy URL:', error);
    }
  }

  // GCS public URL: https://storage.googleapis.com/bucket-name/path/to/file.
  // The converter checks the parsed host and answers null for anything else.
  return convertGcsToFirebaseStorageUrl(mediaUrl);
}

/**
 * Convert a GCS public URL to Firebase Storage URL format so publishers can extract path via /o/...?alt=media
 * @param gcsUrl - https://storage.googleapis.com/bucket-name/path/to/file
 * @returns https://firebasestorage.googleapis.com/v0/b/bucket-name/o/encodedPath?alt=media or null
 */
function convertGcsToFirebaseStorageUrl(gcsUrl: string): string | null {
  try {
    const url = new URL(gcsUrl);
    if (url.hostname !== 'storage.googleapis.com' || !url.pathname.startsWith('/')) return null;
    const pathSegments = url.pathname.replace(/^\/+/, '').split('/');
    if (pathSegments.length < 2) return null;
    const bucket = pathSegments[0];
    const rawPath = pathSegments.slice(1).join('/');
    if (!rawPath) return null;
    const decodedPath = decodeURIComponent(rawPath);
    const encodedPath = encodeURIComponent(decodedPath);
    return `https://firebasestorage.googleapis.com/v0/b/${bucket}/o/${encodedPath}?alt=media`;
  } catch {
    // error-reporting: log-only — a URL that will not parse is simply not a
    // storage URL, and null is how the caller asks that question.
    return null;
  }
}

