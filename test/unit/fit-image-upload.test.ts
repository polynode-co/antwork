import { fitImageForUpload, fitSize, needsImageFit, MAX_LONG_EDGE, type DecodedImage } from '@/lib/media/fit-image-upload'
import { uploadAndRegisterComposeMedia, uploadFailureDetail, tooLargeLimitBytes, isTypeRefusal } from '@/lib/media/compose-upload'
import { ApiResponseError } from '@/lib/client-failure'
import { MAX_IMAGE_UPLOAD_BYTES } from '@/lib/media/upload-limits'

/**
 * A phone camera JPEG over the 10 MB image cap used to fail in Compose with
 * "A file couldn't be uploaded" and no reason: `/api/media/upload-url` refused
 * it (413, `file_too_large`) and nothing before that looked at the size. It now
 * goes up as a smaller copy, and a file that still cannot go up says why.
 */

const CAP = MAX_IMAGE_UPLOAD_BYTES

/** A File that reports `size` without allocating it. */
function fileOfSize(name: string, type: string, size: number): File {
  const f = new File([new Uint8Array(8)], name, { type, lastModified: 1 })
  Object.defineProperty(f, 'size', { value: size })
  return f
}

/**
 * A decoded image whose encoded size is proportional to its pixel count, as a
 * photo's roughly is: `bytesPerPixel` at full size.
 */
function fakeImage(
  width: number,
  height: number,
  bytesPerPixel: number,
  { writes = ['image/jpeg', 'image/webp'] }: { writes?: string[] } = {}
) {
  const calls: Array<{ width: number; height: number; type: string }> = []
  let closed = false
  const image: DecodedImage = {
    width,
    height,
    async encode(w, h, type) {
      calls.push({ width: w, height: h, type })
      const outType = writes.includes(type) ? type : 'image/png'
      const blob = new Blob([new Uint8Array(8)], { type: outType })
      Object.defineProperty(blob, 'size', { value: Math.round(w * h * bytesPerPixel) })
      return blob
    },
    close: () => {
      closed = true
    },
  }
  return { image, calls, isClosed: () => closed }
}

describe('needsImageFit', () => {
  it('is true only for a JPEG, PNG or WebP over the cap', () => {
    expect(needsImageFit({ type: 'image/jpeg', size: CAP + 1 })).toBe(true)
    expect(needsImageFit({ type: 'image/webp', size: CAP + 1 })).toBe(true)
    expect(needsImageFit({ type: 'image/png', size: CAP + 1 })).toBe(true)
    expect(needsImageFit({ type: 'image/jpeg', size: CAP })).toBe(false)
    expect(needsImageFit({ type: 'image/jpeg', size: 340_000 })).toBe(false)
    // Animation would be lost; video and PDF have their own cap.
    expect(needsImageFit({ type: 'image/gif', size: CAP + 1 })).toBe(false)
    expect(needsImageFit({ type: 'video/mp4', size: CAP + 1 })).toBe(false)
    expect(needsImageFit({ type: '', size: CAP + 1 })).toBe(false)
  })
})

describe('fitSize', () => {
  it('caps the long edge, then steps down, and never enlarges', () => {
    expect(fitSize(8160, 6120, 0)).toEqual({ width: MAX_LONG_EDGE, height: 3072 })
    expect(fitSize(6120, 8160, 0)).toEqual({ width: 3072, height: MAX_LONG_EDGE })
    expect(fitSize(2048, 1365, 0)).toEqual({ width: 2048, height: 1365 })
    expect(fitSize(2048, 1365, 1)).toEqual({ width: 1638, height: 1092 })
  })
})

describe('fitImageForUpload', () => {
  it('returns a small camera JPEG untouched, without decoding it', async () => {
    const file = fileOfSize('IMG_1.jpg', 'image/jpeg', 340_000)
    const decode = jest.fn()
    expect(await fitImageForUpload(file, { deps: { decode } })).toBe(file)
    expect(decode).not.toHaveBeenCalled()
  })

  it('makes a 12.7 MB camera JPEG a JPEG under the cap', async () => {
    const file = fileOfSize('IMG_2.jpg', 'image/jpeg', 12_682_474)
    const fake = fakeImage(8160, 6120, 0.5)
    const fitted = await fitImageForUpload(file, { deps: { decode: async () => fake.image } })
    expect(fitted).not.toBe(file)
    expect(fitted.type).toBe('image/jpeg')
    expect(fitted.name).toBe('IMG_2.jpg')
    expect(fitted.size).toBeLessThanOrEqual(CAP)
    expect(fake.calls[0]).toEqual({ width: 4096, height: 3072, type: 'image/jpeg' })
    expect(fake.isClosed()).toBe(true)
  })

  it('steps down until the copy fits', async () => {
    const file = fileOfSize('dense.jpeg', 'image/jpeg', 30_000_000)
    // 4096x3072 at 1.2 B/px is about 15 MB; 0.8 is 9.7 MB.
    const fake = fakeImage(4096, 3072, 1.2)
    const fitted = await fitImageForUpload(file, { deps: { decode: async () => fake.image } })
    expect(fitted.size).toBeLessThanOrEqual(CAP)
    expect(fake.calls.length).toBe(2)
    expect(fitted.name).toBe('dense.jpg')
  })

  it('keeps a WebP a WebP', async () => {
    const file = fileOfSize('photo.webp', 'image/webp', 11_000_000)
    const fake = fakeImage(6000, 4000, 0.3)
    const fitted = await fitImageForUpload(file, { deps: { decode: async () => fake.image } })
    expect(fitted.type).toBe('image/webp')
    expect(fitted.name).toBe('photo.webp')
  })

  it('writes a JPEG when the browser cannot write WebP', async () => {
    const file = fileOfSize('shot.png', 'image/png', 15_000_000)
    const fake = fakeImage(5000, 3000, 0.3, { writes: ['image/jpeg'] })
    const fitted = await fitImageForUpload(file, { deps: { decode: async () => fake.image } })
    expect(fitted.type).toBe('image/jpeg')
    expect(fitted.name).toBe('shot.jpg')
  })

  it('leaves the original when the image does not decode or never fits', async () => {
    const file = fileOfSize('odd.jpg', 'image/jpeg', 12_000_000)
    expect(await fitImageForUpload(file, { deps: { decode: async () => null } })).toBe(file)
    expect(
      await fitImageForUpload(file, {
        deps: {
          decode: async () => {
            throw new Error('decode failed')
          },
        },
      })
    ).toBe(file)
    const huge = fakeImage(4096, 4096, 100)
    expect(await fitImageForUpload(file, { deps: { decode: async () => huge.image } })).toBe(file)
    expect(huge.isClosed()).toBe(true)
  })
})

describe('uploadAndRegisterComposeMedia with a large photo', () => {
  it('uploads and registers the fitted copy, not the original', async () => {
    const original = fileOfSize('IMG_3.jpg', 'image/jpeg', 12_602_191)
    const copy = fileOfSize('IMG_3.jpg', 'image/jpeg', 3_000_000)
    let uploaded: File | null = null
    let registered: Record<string, unknown> | null = null
    await uploadAndRegisterComposeMedia({
      workspaceId: 'w1',
      file: original,
      userId: 'u1',
      authToken: 't',
      fitImage: async () => copy,
      upload: async (_id, file) => {
        uploaded = file
        return 'https://storage.example/a.jpg'
      },
      fetchImpl: (async (_url: string, init: RequestInit) => {
        registered = JSON.parse(String(init.body))
        return new Response('{}', { status: 200 })
      }) as unknown as typeof fetch,
    })
    expect(uploaded).toBe(copy)
    expect(registered).toMatchObject({ size: 3_000_000, type: 'image' })
  })
})

describe('the reason a refused upload gives', () => {
  const tooLarge = new ApiResponseError('File exceeds the 10 MB limit for image/gif', 413, undefined, 'file_too_large', {
    limitBytes: CAP,
  })

  it('reads the limit from a file_too_large refusal', () => {
    expect(tooLargeLimitBytes(tooLarge)).toBe(CAP)
    expect(tooLargeLimitBytes(new Error('x'))).toBeNull()
    expect(isTypeRefusal(new ApiResponseError('no', 400, undefined, 'content_type_not_allowed'))).toBe(true)
    expect(isTypeRefusal(tooLarge)).toBe(false)
  })

  it('puts the HTTP status in the failure detail, from our route or the bucket', () => {
    expect(uploadFailureDetail('upload', tooLarge)).toMatchObject({ stage: 'upload', httpStatus: 413 })
    const put = Object.assign(new Error('Upload failed (403)'), { httpStatus: 403 })
    expect(uploadFailureDetail('upload', put)).toMatchObject({ httpStatus: 403 })
  })
})
