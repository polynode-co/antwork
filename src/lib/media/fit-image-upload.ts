import { MAX_IMAGE_UPLOAD_BYTES } from '@/lib/media/upload-limits'

/**
 * Shrink a photo that is over the image upload cap, in the browser, before it
 * is uploaded.
 *
 * Phone cameras now save JPEGs of 12 MB and more (48 and 50 MP sensors), and
 * the store refuses an image over `MAX_IMAGE_UPLOAD_BYTES` (10 MB) when the
 * signed URL is asked for. Compose had no check of its own, so such a photo
 * failed with "A file couldn't be uploaded" and no reason. No platform shows
 * an image anywhere near that size (images are re-encoded at publish time,
 * `image-processor.ts`), so a smaller copy of the same photo loses nothing
 * anyone would see, and it uploads instead of failing.
 *
 * JPEG, PNG and WebP are redrawn with the camera's orientation applied, the
 * long edge at most `MAX_LONG_EDGE`, and stepped down until the copy is under
 * the cap. GIF (animation would be lost) and anything the browser cannot
 * decode go up as they are, and the server's refusal names the limit.
 */

/** Types redrawn here. A GIF would lose its animation; HEIC does not decode in Chrome. */
const FITTABLE_TYPES = new Set(['image/jpeg', 'image/jpg', 'image/pjpeg', 'image/png', 'image/webp'])

/** Larger than any platform displays (Instagram 1080, X 4096, LinkedIn 7680 accepted but shown far smaller). */
export const MAX_LONG_EDGE = 4096

/** Each further try draws the image this much smaller. */
const STEP = 0.8

const MAX_TRIES = 6

const QUALITY = 0.9

/** A decoded image: its size, and a way to draw it at another size into a file. */
export type DecodedImage = {
  width: number
  height: number
  /** Encode at `width` x `height`. Null when the browser could not. */
  encode: (width: number, height: number, type: string, quality: number) => Promise<Blob | null>
  close: () => void
}

export type FitImageDeps = {
  /** Null when the file does not decode (corrupt, or a type this browser cannot read). */
  decode: (file: File) => Promise<DecodedImage | null>
}

/** Whether `fitImageForUpload` would redraw this file. */
export function needsImageFit(file: { type: string; size: number }, capBytes = MAX_IMAGE_UPLOAD_BYTES): boolean {
  return FITTABLE_TYPES.has(file.type.toLowerCase()) && file.size > capBytes
}

/**
 * The pixel size of try number `attempt` (0-based): the long edge at most
 * `MAX_LONG_EDGE`, then `STEP` smaller each time, never larger than the source.
 */
export function fitSize(width: number, height: number, attempt: number): { width: number; height: number } {
  const longEdge = Math.max(width, height)
  const scale = Math.min(1, MAX_LONG_EDGE / longEdge) * Math.pow(STEP, attempt)
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  }
}

/** JPEG stays JPEG, WebP stays WebP; a PNG becomes WebP (keeps transparency) or JPEG. */
function outputTypes(type: string): string[] {
  const t = type.toLowerCase()
  if (t === 'image/webp') return ['image/webp', 'image/jpeg']
  if (t === 'image/png') return ['image/webp', 'image/jpeg']
  return ['image/jpeg']
}

const EXTENSIONS: Record<string, string> = { 'image/jpeg': 'jpg', 'image/webp': 'webp' }

function renamed(name: string, type: string): string {
  const ext = EXTENSIONS[type]
  if (!ext) return name
  const base = name.replace(/\.[^.]+$/, '')
  return `${base || 'image'}.${ext}`
}

/**
 * The file to upload: `file` itself when it is within the cap or cannot be
 * redrawn, else a smaller copy under the cap. Never throws; a copy that cannot
 * be made leaves the original, which the server then refuses with a reason.
 */
export async function fitImageForUpload(
  file: File,
  { capBytes = MAX_IMAGE_UPLOAD_BYTES, deps = browserFitDeps }: { capBytes?: number; deps?: FitImageDeps } = {}
): Promise<File> {
  if (!needsImageFit(file, capBytes)) return file
  let image: DecodedImage | null = null
  try {
    image = await deps.decode(file)
    if (!image || image.width <= 0 || image.height <= 0) return file
    for (const type of outputTypes(file.type)) {
      for (let attempt = 0; attempt < MAX_TRIES; attempt++) {
        const size = fitSize(image.width, image.height, attempt)
        const blob = await image.encode(size.width, size.height, type, QUALITY)
        // A browser that cannot write this type hands back a PNG instead:
        // try the next type rather than upload something mislabelled.
        if (!blob || blob.type !== type) break
        if (blob.size <= capBytes) {
          return new File([blob], renamed(file.name, type), { type, lastModified: file.lastModified })
        }
      }
    }
    return file
  } catch {
    // error-reporting: log-only — the original goes up unchanged and the
    // server's 413 (`file_too_large`) is what the user sees and what is counted.
    return file
  } finally {
    image?.close()
  }
}

/** Decode with `createImageBitmap` (EXIF orientation applied), draw on a canvas. */
export const browserFitDeps: FitImageDeps = {
  async decode(file) {
    if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') return null
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
    return {
      width: bitmap.width,
      height: bitmap.height,
      encode(width, height, type, quality) {
        const canvas = document.createElement('canvas')
        canvas.width = width
        canvas.height = height
        const ctx = canvas.getContext('2d')
        if (!ctx) return Promise.resolve(null)
        // JPEG has no transparency: a transparent PNG would turn black.
        if (type === 'image/jpeg') {
          ctx.fillStyle = '#ffffff'
          ctx.fillRect(0, 0, width, height)
        }
        ctx.imageSmoothingQuality = 'high'
        ctx.drawImage(bitmap, 0, 0, width, height)
        return new Promise((resolve) => canvas.toBlob(resolve, type, quality))
      },
      close: () => bitmap.close(),
    }
  },
}
