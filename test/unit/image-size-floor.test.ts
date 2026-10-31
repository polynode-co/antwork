/**
 * `adaptImageForPlatform`'s `minSizeBytes`: Google Business Profile answers a
 * photo under 10 KB with a bare 500, so a small photo is re-encoded until it
 * clears the floor, and flagged `belowMinSize` when nothing can lift it.
 * Real sharp, real images.
 */
jest.mock('@/lib/firebase-admin', () => ({ getAdminStorage: () => ({}) }))

import sharp from 'sharp'
import { adaptImageForPlatform } from '@/lib/platforms/common/image-processor'

const FLOOR = 10 * 1024

/** A 300x300 PNG of random pixels: detailed enough that a JPEG at q100 is big. */
async function noisyPng(size = 300): Promise<Buffer> {
  const raw = Buffer.alloc(size * size * 3)
  // Deterministic noise, so the test cannot flake on a lucky draw.
  let seed = 7
  for (let i = 0; i < raw.length; i++) {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff
    raw[i] = seed & 0xff
  }
  return sharp(raw, { raw: { width: size, height: size, channels: 3 } }).png({ compressionLevel: 9, palette: true, colours: 2 }).toBuffer()
}

/** A flat single-colour PNG. */
async function flatPng(width: number, height: number): Promise<Buffer> {
  return sharp({ create: { width, height, channels: 3, background: '#336699' } }).png().toBuffer()
}

describe('adaptImageForPlatform with a size floor', () => {
  it('re-encodes a photo under the floor into a JPEG over it', async () => {
    const input = await noisyPng()
    expect(input.length).toBeLessThan(FLOOR)
    const result = await adaptImageForPlatform(input, 'google_business', 'image/png', { minSizeBytes: FLOOR })
    expect(result.wasProcessed).toBe(true)
    expect(result.belowMinSize).toBeUndefined()
    expect(result.contentType).toBe('image/jpeg')
    expect(result.buffer.length).toBeGreaterThanOrEqual(FLOOR)
  })

  it('upscales a small flat image until it clears the floor', async () => {
    const input = await flatPng(300, 300)
    const result = await adaptImageForPlatform(input, 'google_business', 'image/png', { minSizeBytes: FLOOR })
    expect(result.belowMinSize).toBeUndefined()
    expect(result.buffer.length).toBeGreaterThanOrEqual(FLOOR)
  })

  it('flags an image no re-encode can lift over the floor', async () => {
    // Already 1200 px wide, so it is not upscaled, and flat, so even q100 is ~4 KB.
    const input = await flatPng(1200, 250)
    const result = await adaptImageForPlatform(input, 'google_business', 'image/png', { minSizeBytes: FLOOR })
    expect(result.belowMinSize).toBe(true)
  })

  it('leaves a photo already over the floor alone', async () => {
    const input = await sharp(await noisyPng(400)).jpeg({ quality: 95 }).toBuffer()
    expect(input.length).toBeGreaterThan(FLOOR)
    const result = await adaptImageForPlatform(input, 'google_business', 'image/jpeg', { minSizeBytes: FLOOR })
    expect(result.wasProcessed).toBe(false)
  })
})
