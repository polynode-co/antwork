/**
 * Platform Media Specifications
 * 
 * This file contains comprehensive specifications for media uploads across all supported platforms.
 * Use these specifications to validate media before upload and ensure compliance with platform requirements.
 */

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
 * Platform Media Specifications
 * Based on official API documentation and current platform limits (2024)
 */
export const PLATFORM_SPECS: Record<string, PlatformMediaSpecs> = {
  x: {
    platform: 'x',
    displayName: 'X (Twitter)',
    mediaTypes: {
      image: {
        extensions: ['.jpg', '.jpeg', '.png'],
        mimeTypes: ['image/jpeg', 'image/png'],
        maxSizeBytes: 5 * 1024 * 1024, // 5 MB
        maxSizeHuman: '5 MB',
        maxResolution: { width: 1920, height: 1080 },
        aspectRatios: ['16:9', '1:1'],
        maxItemsPerPost: 4,
        canMixWith: [],
        required: false,
      },
      gif: {
        extensions: ['.gif'],
        mimeTypes: ['image/gif'],
        maxSizeBytes: 15 * 1024 * 1024, // 15 MB
        maxSizeHuman: '15 MB',
        maxResolution: { width: 1920, height: 1080 },
        aspectRatios: ['16:9', '1:1'],
        maxItemsPerPost: 1,
        canMixWith: [],
        required: false,
      },
      video: {
        extensions: ['.mp4', '.mov'],
        mimeTypes: ['video/mp4', 'video/quicktime'],
        maxSizeBytes: 512 * 1024 * 1024, // 512 MB
        maxSizeHuman: '512 MB',
        maxResolution: { width: 1920, height: 1080 },
        aspectRatios: ['16:9', '1:1'],
        maxDurationSeconds: 140, // 2 min 20 sec
        maxItemsPerPost: 1,
        canMixWith: [],
        required: false,
      },
      // X has no native PDF/carousel support. We accept PDFs at the app layer and render
      // up to 4 pages to PNG at publish time (see x/publisher.ts → renderPdfPagesToPng).
      document: {
        extensions: ['.pdf'],
        mimeTypes: ['application/pdf'],
        maxSizeBytes: 100 * 1024 * 1024, // 100 MB
        maxSizeHuman: '100 MB',
        maxItemsPerPost: 1,
        canMixWith: [],
        required: false,
      },
    },
    canMixImageAndVideo: false,
    canMixDocumentWithMedia: false,
    maxTotalItems: 4,
  },

  linkedin: {
    platform: 'linkedin',
    displayName: 'LinkedIn',
    mediaTypes: {
      image: {
        extensions: ['.jpg', '.jpeg', '.png', '.gif'],
        mimeTypes: ['image/jpeg', 'image/png', 'image/gif'],
        maxSizeBytes: 5 * 1024 * 1024, // 5 MB
        maxSizeHuman: '5 MB',
        maxResolution: { width: 1920, height: 1080 },
        maxItemsPerPost: 9,
        canMixWith: ['document'],
        required: false,
      },
      video: {
        extensions: ['.mp4', '.mkv', '.webm', '.mpeg', '.flv'],
        mimeTypes: ['video/mp4', 'video/x-matroska', 'video/webm', 'video/mpeg', 'video/x-flv'],
        maxSizeBytes: 5 * 1024 * 1024 * 1024, // 5 GB
        maxSizeHuman: '5 GB',
        maxResolution: { width: 4096, height: 2304 },
        minResolution: { width: 256, height: 144 },
        maxDurationSeconds: 600, // 10 minutes
        maxItemsPerPost: 1,
        canMixWith: [],
        required: false,
      },
      document: {
        extensions: ['.pdf'],
        mimeTypes: ['application/pdf'],
        maxSizeBytes: 100 * 1024 * 1024, // 100 MB
        maxSizeHuman: '100 MB',
        maxItemsPerPost: 1,
        canMixWith: ['image'],
        required: false,
      },
    },
    canMixImageAndVideo: false, // Cannot mix images and videos
    canMixDocumentWithMedia: true, // Can mix documents with images
    maxTotalItems: 9,
  },

  facebook: {
    platform: 'facebook',
    displayName: 'Facebook',
    mediaTypes: {
      image: {
        extensions: ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.bmp'],
        mimeTypes: ['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/bmp'],
        maxSizeBytes: 10 * 1024 * 1024, // 10 MB
        maxSizeHuman: '10 MB',
        maxResolution: { width: 1200, height: 630 },
        maxItemsPerPost: 10,
        canMixWith: [],
        required: false,
      },
      video: {
        extensions: ['.mp4', '.mov', '.avi', '.wmv', '.flv', '.webm', '.mkv', '.m4v', '.3gp'],
        mimeTypes: ['video/mp4', 'video/quicktime', 'video/x-msvideo', 'video/x-ms-wmv', 'video/x-flv', 'video/webm', 'video/x-matroska', 'video/mp4', 'video/3gpp'],
        maxSizeBytes: 1024 * 1024 * 1024, // 1 GB
        maxSizeHuman: '1 GB',
        maxDurationSeconds: 1200, // 20 minutes
        maxItemsPerPost: 1,
        canMixWith: [],
        required: false,
      },
    },
    canMixImageAndVideo: false, // Facebook prioritizes video over image
    canMixDocumentWithMedia: false,
    maxTotalItems: 10,
  },

  instagram: {
    platform: 'instagram',
    displayName: 'Instagram',
    mediaTypes: {
      image: {
        extensions: ['.jpg', '.jpeg', '.png'],
        mimeTypes: ['image/jpeg', 'image/png'],
        maxSizeBytes: 8 * 1024 * 1024, // 8 MB
        maxSizeHuman: '8 MB',
        maxResolution: { width: 1080, height: 1080 },
        aspectRatios: ['1:1', '4:5', '1.91:1'],
        maxItemsPerPost: 10, // Carousel
        canMixWith: ['video'],
        required: true, // Instagram requires media
      },
      video: {
        extensions: ['.mp4'],
        mimeTypes: ['video/mp4'],
        maxSizeBytes: 1024 * 1024 * 1024, // 1 GB
        maxSizeHuman: '1 GB',
        maxResolution: { width: 1080, height: 1920 },
        aspectRatios: ['9:16', '1:1', '4:5'],
        maxDurationSeconds: 900, // 15 minutes
        maxItemsPerPost: 10, // Carousel
        canMixWith: ['image'],
        required: true, // Instagram requires media
      },
    },
    canMixImageAndVideo: true, // Can mix in carousel
    canMixDocumentWithMedia: false,
    maxTotalItems: 10,
  },

  threads: {
    platform: 'threads',
    displayName: 'Threads',
    mediaTypes: {
      image: {
        extensions: ['.jpg', '.jpeg', '.png'],
        mimeTypes: ['image/jpeg', 'image/png'],
        maxSizeBytes: 8 * 1024 * 1024, // 8 MB
        maxSizeHuman: '8 MB',
        maxResolution: { width: 1080, height: 1080 },
        aspectRatios: ['1:1', '4:5', '1.91:1'],
        maxItemsPerPost: 20, // Carousel
        canMixWith: ['video'],
        required: false,
      },
      video: {
        extensions: ['.mp4', '.mov'],
        mimeTypes: ['video/mp4', 'video/quicktime'],
        maxSizeBytes: 1024 * 1024 * 1024, // 1 GB
        maxSizeHuman: '1 GB',
        maxResolution: { width: 1080, height: 1920 },
        aspectRatios: ['9:16', '1:1', '4:5'],
        maxDurationSeconds: 300, // 5 minutes
        maxItemsPerPost: 20, // Carousel
        canMixWith: ['image'],
        required: false,
      },
    },
    canMixImageAndVideo: true, // Can mix in carousel
    canMixDocumentWithMedia: false,
    maxTotalItems: 20,
  },

  youtube: {
    platform: 'youtube',
    displayName: 'YouTube Shorts',
    mediaTypes: {
      video: {
        extensions: ['.mp4', '.mov', '.avi', '.wmv', '.flv', '.webm', '.mkv', '.m4v', '.3gp'],
        mimeTypes: ['video/mp4', 'video/quicktime', 'video/x-msvideo', 'video/x-ms-wmv', 'video/x-flv', 'video/webm', 'video/x-matroska', 'video/mp4', 'video/3gpp'],
        maxSizeBytes: 32 * 1024 * 1024 * 1024, // 32 GB
        maxSizeHuman: '32 GB',
        maxResolution: { width: 1080, height: 1920 }, // Shorts optimized
        aspectRatios: ['9:16'],
        maxDurationSeconds: 180, // Shorts can be up to 3 minutes
        maxItemsPerPost: 1,
        canMixWith: [],
        required: true, // YouTube Shorts requires video
      },
    },
    canMixImageAndVideo: false,
    canMixDocumentWithMedia: false,
    maxTotalItems: 1,
  },

  tiktok: {
    platform: 'tiktok',
    displayName: 'TikTok',
    mediaTypes: {
      video: {
        extensions: ['.mp4', '.mov', '.mpeg', '.3gp', '.avi'],
        mimeTypes: ['video/mp4', 'video/quicktime', 'video/mpeg', 'video/3gpp', 'video/x-msvideo'],
        maxSizeBytes: 500 * 1024 * 1024, // 500 MB
        maxSizeHuman: '500 MB',
        maxResolution: { width: 1080, height: 1920 },
        aspectRatios: ['9:16', '16:9', '1:1'],
        maxDurationSeconds: 600, // 10 minutes
        maxItemsPerPost: 1,
        canMixWith: [],
        required: true, // TikTok requires video
      },
    },
    canMixImageAndVideo: false,
    canMixDocumentWithMedia: false,
    maxTotalItems: 1,
  },

  pinterest: {
    platform: 'pinterest',
    displayName: 'Pinterest',
    mediaTypes: {
      image: {
        extensions: ['.jpg', '.jpeg', '.png'],
        mimeTypes: ['image/jpeg', 'image/png'],
        maxSizeBytes: 32 * 1024 * 1024, // 32 MB
        maxSizeHuman: '32 MB',
        maxResolution: { width: 1000, height: 1500 },
        minResolution: { width: 236, height: 236 }, // Pinterest minimum display size (236px width), but recommends 1000x1500 for best quality
        aspectRatios: ['2:3'],
        maxItemsPerPost: 1,
        canMixWith: [],
        required: true, // Pinterest requires image or video
      },
      video: {
        extensions: ['.mp4', '.mov'],
        mimeTypes: ['video/mp4', 'video/quicktime'],
        maxSizeBytes: 2 * 1024 * 1024 * 1024, // 2 GB
        maxSizeHuman: '2 GB',
        maxResolution: { width: 1080, height: 1920 },
        aspectRatios: ['9:16'],
        maxDurationSeconds: 900, // 15 minutes
        maxItemsPerPost: 1,
        canMixWith: [],
        required: true, // Pinterest requires image or video
      },
    },
    canMixImageAndVideo: false,
    canMixDocumentWithMedia: false,
    maxTotalItems: 1,
  },


};

/**
 * Get platform specifications
 */
export function getPlatformSpecs(platform: string): PlatformMediaSpecs | undefined {
  return PLATFORM_SPECS[platform.toLowerCase()];
}

/**
 * Check if a file type is supported for a platform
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

  if (fileExtension) {
    const normalizedExt = fileExtension.toLowerCase();
    if (!typeSpec.extensions.some(ext => normalizedExt === ext.toLowerCase())) {
      return false;
    }
  }

  if (mimeType) {
    if (!typeSpec.mimeTypes.some(mt => mimeType.toLowerCase().includes(mt.toLowerCase()))) {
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
 * Get human-readable file size
 */
export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(2) + ' KB';
  if (bytes < 1024 * 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
  return (bytes / (1024 * 1024 * 1024)).toFixed(2) + ' GB';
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
  
  // Check for image extensions
  const imageExtensions = ['.jpg', '.jpeg', '.png', '.webp', '.bmp'];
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
    const pathMatch = storageUrl.match(/\/o\/(.+?)\?/);
    const path = pathMatch?.[1] ? decodeURIComponent(pathMatch[1]) : storageUrl;
    const mediaType = detectMediaTypeFromPath(path);
    if (!mediaType) continue;
    if (!platformSupportsMediaType(platform, mediaType)) {
      unsupported.push({ url, mediaType });
    }
  }
  return unsupported;
}

/**
 * Extract Firebase Storage URL from a media URL
 * Handles both direct Firebase Storage URLs and proxy URLs
 * @param mediaUrl - Media URL (can be direct Firebase Storage URL or proxy URL)
 * @returns Direct Firebase Storage URL, or null if extraction fails
 */
export function extractFirebaseStorageUrl(mediaUrl: string): string | null {
  // If it's already a direct Firebase Storage URL, return it
  if (mediaUrl.includes('firebasestorage.googleapis.com') && 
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
        if (decodedUrl.includes('firebasestorage.googleapis.com')) {
          return decodedUrl;
        }
        if (decodedUrl.includes('storage.googleapis.com')) {
          const converted = convertGcsToFirebaseStorageUrl(decodedUrl);
          if (converted) return converted;
        }
      }
    } catch (error) {
      // error-reporting: log-only — URL parsing probe; null means "not a storage
      // URL"
      console.warn('Failed to extract Firebase Storage URL from proxy URL:', error);
    }
  }

  // GCS public URL: https://storage.googleapis.com/bucket-name/path/to/file
  if (mediaUrl.includes('storage.googleapis.com')) {
    return convertGcsToFirebaseStorageUrl(mediaUrl);
  }

  return null;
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

