/**
 * `fitImage`: an image outside a platform's aspect-ratio rule, cropped or
 * padded to the nearest ratio it takes (`add_media(fit=…)`). Real sharp.
 */

import sharp from 'sharp'
import { fitImage, fittedSize, nearestRatio } from '@/lib/media/fit-image'
import { imageRatioRange, outsideRatio } from '@/lib/platforms/common/media-file-rules'

const INSTAGRAM = imageRatioRange('instagram')!

const png = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 4, background: { r: 200, g: 40, b: 40, alpha: 1 } } }).png().toBuffer()

describe('imageRatioRange', () => {
  it('is Instagram feed only: a story, and every other platform, takes any ratio', () => {
    expect(INSTAGRAM).toEqual({ minRatio: 0.8, maxRatio: 1.91, label: '4:5 to 1.91:1' })
    expect(imageRatioRange('instagram', { instagramStory: true })).toBeNull()
    expect(imageRatioRange('linkedin')).toBeNull()
  })
})

describe('nearestRatio and fittedSize', () => {
  it('clamps to the closer bound', () => {
    expect(nearestRatio(1080, 1920, INSTAGRAM)).toBe(0.8)
    expect(nearestRatio(3000, 1000, INSTAGRAM)).toBe(1.91)
    expect(nearestRatio(1000, 1000, INSTAGRAM)).toBe(1)
  })

  it('crops inside the source and pads around it', () => {
    expect(fittedSize(1080, 1920, 0.8, 'crop')).toEqual({ width: 1080, height: 1350 })
    expect(fittedSize(1080, 1920, 0.8, 'pad')).toEqual({ width: 1536, height: 1920 })
    expect(fittedSize(3000, 1000, 1.91, 'crop')).toEqual({ width: 1910, height: 1000 })
    expect(fittedSize(3000, 1000, 1.91, 'pad')).toEqual({ width: 3000, height: 1571 })
  })
})

describe('fitImage', () => {
  it('leaves an image that already fits alone', async () => {
    expect(await fitImage(await png(1080, 1350), INSTAGRAM, 'crop')).toBeNull()
  })

  it('crops a 9:16 image to 4:5, as a JPEG', async () => {
    const out = (await fitImage(await png(1080, 1920), INSTAGRAM, 'crop'))!
    expect(out).toMatchObject({ mimeType: 'image/jpeg', width: 1080, height: 1350, sourceWidth: 1080, sourceHeight: 1920 })
    const meta = await sharp(out.data).metadata()
    expect([meta.format, meta.width, meta.height]).toEqual(['jpeg', 1080, 1350])
    expect(outsideRatio(out.width, out.height, INSTAGRAM)).toBe(false)
  })

  it('pads a panorama to 1.91:1 and caps its long edge', async () => {
    const out = (await fitImage(await png(4000, 1000), INSTAGRAM, 'pad'))!
    expect(out.width).toBe(2160)
    expect(outsideRatio(out.width, out.height, INSTAGRAM)).toBe(false)
    expect(Math.abs(out.width / out.height - 1.91)).toBeLessThan(0.01)
  })

  it('fits the picture as it displays, EXIF rotation applied', async () => {
    // Stored 1920 x 1080 with orientation 6: it displays 1080 x 1920, too tall.
    const rotated = await sharp(await png(1920, 1080)).withMetadata({ orientation: 6 }).jpeg().toBuffer()
    const out = (await fitImage(rotated, INSTAGRAM, 'crop'))!
    expect([out.sourceWidth, out.sourceHeight, out.width, out.height]).toEqual([1080, 1920, 1080, 1350])
  })

  it('throws on bytes that are not an image', async () => {
    await expect(fitImage(Buffer.from('not an image'), INSTAGRAM, 'crop')).rejects.toThrow()
  })
})
