import sharp from 'sharp';
import { getAdminStorage } from '@/lib/firebase-admin';
import { getPlatformSpecs } from './media-specs';

interface AdaptResult {
  buffer: Buffer;
  contentType: string;
  wasProcessed: boolean;
  /** Set when `minSizeBytes` was asked for and no re-encode reached it. */
  belowMinSize?: boolean;
}

interface AdaptOptions {
  /**
   * A file-size floor (Google Business Profile refuses photos under 10 KB).
   * The rules file has no field for it, so the publisher that knows passes
   * it. Below it the image is re-encoded as a high-quality JPEG, upscaled if
   * small, and flagged `belowMinSize` when even that stays under.
   */
  minSizeBytes?: number;
}

/** Longest side a too-small photo is upscaled to while chasing a size floor. */
const FLOOR_UPSCALE_PX = 1200;

/**
 * Adapt an image buffer to meet a platform's requirements.
 * - Converts unsupported formats to JPEG
 * - Resizes down if exceeding max resolution
 * - Resizes up if below min resolution (e.g. Pinterest 236x236)
 * - Compresses if output exceeds max file size
 * - Skips GIFs (animated format, separate media type)
 * - On failure, returns original buffer unchanged (graceful degradation)
 */
export async function adaptImageForPlatform(
  buffer: Buffer,
  platform: string,
  contentType: string,
  options: AdaptOptions = {}
): Promise<AdaptResult> {
  // Skip GIFs entirely — they are a separate media type
  if (contentType === 'image/gif') {
    return { buffer, contentType, wasProcessed: false };
  }

  const specs = getPlatformSpecs(platform);
  if (!specs) {
    return { buffer, contentType, wasProcessed: false };
  }

  const imageSpec = specs.mediaTypes.image;
  if (!imageSpec) {
    return { buffer, contentType, wasProcessed: false };
  }

  try {
    let img = sharp(buffer);
    const metadata = await img.metadata();
    let needsProcessing = false;
    let outputFormat: 'jpeg' | 'png' = contentType === 'image/png' ? 'png' : 'jpeg';

    // 1. Format conversion — if original format not in platform's supported mimeTypes
    if (!imageSpec.mimeTypes.includes(contentType)) {
      outputFormat = 'jpeg';
      needsProcessing = true;
    }

    // 1b. Under a size floor: only a re-encode (below) can lift it.
    const minBytes = options.minSizeBytes;
    if (minBytes !== undefined && buffer.length < minBytes) {
      outputFormat = 'jpeg';
      needsProcessing = true;
    }

    // 2. Resize down if exceeding max resolution
    const width = metadata.width || 0;
    const height = metadata.height || 0;

    if (imageSpec.maxResolution) {
      const { width: maxW, height: maxH } = imageSpec.maxResolution;
      if (width > maxW || height > maxH) {
        img = img.resize({
          width: maxW,
          height: maxH,
          fit: 'inside',
          withoutEnlargement: true,
        });
        needsProcessing = true;
      }
    }

    // 3. Resize up if below min resolution
    if (imageSpec.minResolution) {
      const { width: minW, height: minH } = imageSpec.minResolution;
      if (width < minW || height < minH) {
        img = img.resize({
          width: Math.max(width, minW),
          height: Math.max(height, minH),
          fit: 'outside',
          withoutEnlargement: false,
        });
        needsProcessing = true;
      }
    }

    if (!needsProcessing) {
      // Check if file size already exceeds the limit
      if (buffer.length <= imageSpec.maxSizeBytes) {
        return { buffer, contentType, wasProcessed: false };
      }
      // File is too large, needs compression
      needsProcessing = true;
    }

    // 4. Encode with the target format
    let outputBuffer: Buffer;
    let outputContentType: string;

    if (outputFormat === 'png') {
      outputBuffer = await img.png().toBuffer();
      outputContentType = 'image/png';
    } else {
      outputBuffer = await img.jpeg({ quality: 85 }).toBuffer();
      outputContentType = 'image/jpeg';
    }

    // 5. Compress further if still exceeds max size (JPEG only — PNG is lossless)
    if (outputBuffer.length > imageSpec.maxSizeBytes) {
      if (outputFormat === 'png') {
        // Convert to JPEG for better compression
        outputFormat = 'jpeg';
        outputContentType = 'image/jpeg';
        outputBuffer = await sharp(outputBuffer).jpeg({ quality: 85 }).toBuffer();
      }

      const qualities = [75, 60, 45];
      for (const quality of qualities) {
        if (outputBuffer.length <= imageSpec.maxSizeBytes) break;
        outputBuffer = await sharp(outputBuffer).jpeg({ quality }).toBuffer();
      }
    }

    // 6. Still under a size floor: re-encode at full quality, then upscale.
    if (minBytes !== undefined && outputBuffer.length < minBytes) {
      outputBuffer = await reencodeToFloor(outputBuffer, minBytes);
      outputContentType = 'image/jpeg';
      if (outputBuffer.length < minBytes) {
        return { buffer: outputBuffer, contentType: outputContentType, wasProcessed: true, belowMinSize: true };
      }
    }

    return { buffer: outputBuffer, contentType: outputContentType, wasProcessed: true };
  } catch (error) {
    // error-reporting: log-only — the original buffer is returned and uploaded
    // unprocessed. That used to be harmless, and mostly still is, but it is no
    // longer true that "every platform accepts it": Instagram takes JPEG only,
    // so a PNG that fails to convert here will be rejected on arrival. Failing
    // open is still the better trade — one rejected image beats refusing every
    // image when sharp hiccups — but it is a fallback now, not a free pass.
    console.warn(`[image-processor] Failed to process image for ${platform}, using original:`, error);
    return { buffer, contentType, wasProcessed: false };
  }
}

/**
 * Lift an image over a byte floor: JPEG at quality 100 without chroma
 * subsampling, then, if that is not enough, upscaled to FLOOR_UPSCALE_PX on its
 * longest side. Returns the largest attempt, which may still be under.
 */
async function reencodeToFloor(input: Buffer, minBytes: number): Promise<Buffer> {
  const full = { quality: 100, chromaSubsampling: '4:4:4' } as const;
  let output = await sharp(input).jpeg(full).toBuffer();
  if (output.length >= minBytes) return output;
  const { width = 0, height = 0 } = await sharp(input).metadata();
  if (Math.max(width, height) < FLOOR_UPSCALE_PX) {
    const upscaled = await sharp(input)
      .resize({ width: FLOOR_UPSCALE_PX, height: FLOOR_UPSCALE_PX, fit: 'inside', withoutEnlargement: false })
      .jpeg(full)
      .toBuffer();
    if (upscaled.length > output.length) output = upscaled;
  }
  return output;
}

interface AdaptAndUploadResult {
  url: string;
  wasProcessed: boolean;
  /** No re-encode reached `options.minSizeBytes`; nothing was uploaded. */
  belowMinSize?: boolean;
}

/**
 * Adapt an image and upload the processed version to a temp path in Firebase Storage.
 * Returns a signed URL for URL-based platforms (Instagram, Threads, Pinterest).
 * If no processing is needed, returns wasProcessed: false so the caller uses the original URL.
 */
export async function adaptAndUploadForPlatform(
  originalPath: string,
  platform: string,
  contentType: string,
  buffer: Buffer,
  options: AdaptOptions = {}
): Promise<AdaptAndUploadResult> {
  const result = await adaptImageForPlatform(buffer, platform, contentType, options);

  if (result.belowMinSize) {
    return { url: '', wasProcessed: false, belowMinSize: true };
  }
  if (!result.wasProcessed) {
    return { url: '', wasProcessed: false };
  }

  // Upload processed image to temp path
  const ext = result.contentType === 'image/png' ? 'png' : 'jpg';
  const tempPath = `temp/processed/${platform}/${Date.now()}.${ext}`;

  const bucket = getAdminStorage().bucket();
  const file = bucket.file(tempPath);

  await file.save(result.buffer, {
    contentType: result.contentType,
    metadata: {
      metadata: {
        originalPath,
        processedFor: platform,
      },
    },
  });

  // Generate a URL for the processed image
  let url: string;
  try {
    const [signedUrl] = await file.getSignedUrl({
      action: 'read',
      expires: Date.now() + 7200000,
      version: 'v4',
    });
    url = signedUrl;
    console.log(`[image-processor] Processed image for ${platform}: ${originalPath} → ${tempPath} (signed URL)`);
  } catch {
    // error-reporting: log-only — falls through to the signed-URL path; one of
    // the two works in every bucket config
    // Fallback: make file public (works without service account credentials)
    await file.makePublic();
    url = `https://storage.googleapis.com/${bucket.name}/${encodeURIComponent(tempPath)}`;
    console.log(`[image-processor] Processed image for ${platform}: ${originalPath} → ${tempPath} (public URL)`);
  }

  return { url, wasProcessed: true };
}
