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

  it('crops to the subject rather than the exact centre', async () => {
    // A tall grey frame with a busy, saturated subject in its top third: a
    // centred 4:5 crop would cut most of it off.
    const width = 800
    const height = 1600
    const subject = await sharp({ create: { width: 400, height: 400, channels: 3, background: { r: 230, g: 150, b: 110 } } })
      .composite([{ input: await sharp({ create: { width: 200, height: 200, channels: 3, background: { r: 20, g: 20, b: 160 } } }).png().toBuffer(), left: 100, top: 100 }])
      .png()
      .toBuffer()
    const source = await sharp({ create: { width, height, channels: 3, background: { r: 128, g: 128, b: 128 } } })
      .composite([{ input: subject, left: 200, top: 60 }])
      .png()
      .toBuffer()
    const out = (await fitImage(source, INSTAGRAM, 'crop'))!
    expect([out.width, out.height]).toEqual([800, 1000])
    // The subject's centre (y = 260 in the source) survives; a centred crop
    // would start at y = 300 and lose it.
    const { data, info } = await sharp(out.data).raw().toBuffer({ resolveWithObject: true })
    const at = (x: number, y: number) => {
      const i = (y * info.width + x) * info.channels
      return [data[i], data[i + 1], data[i + 2]]
    }
    const [r, g, b] = at(400, 200)
    expect(b).toBeGreaterThan(r + 60)
    expect(b).toBeGreaterThan(g + 60)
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
