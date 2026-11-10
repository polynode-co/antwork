/**
 * Facebook photos keep their resolution (support email 2026-11-10).
 *
 * Facebook's image `maxResolution` was 1200x630, the link-preview size, and
 * `adaptImageForPlatform` fits every photo inside it: a 1365x2048 portrait
 * went out as 420x630 (9% of its pixels) and looked blurred in the feed while
 * the same file on Instagram was sharp. Facebook stores photos up to 2048px on
 * the long side, so that is the cap now. Real sharp, real images.
 */
jest.mock('@/lib/firebase-admin', () => ({ getAdminStorage: () => ({}) }))

import sharp from 'sharp'
import { adaptImageForPlatform } from '@/lib/platforms/common/image-processor'

async function jpeg(width: number, height: number): Promise<Buffer> {
  return sharp({ create: { width, height, channels: 3, background: '#7a5c3e' } }).jpeg({ quality: 90 }).toBuffer()
}

describe('Facebook photo resolution', () => {
  it.each([
    [1365, 2048],
    [2048, 1363],
    [1080, 1350],
    [1080, 1080],
  ])('a %ix%i JPEG under 4 MB reaches Facebook untouched', async (width, height) => {
    const input = await jpeg(width, height)
    const result = await adaptImageForPlatform(input, 'facebook', 'image/jpeg')
    expect(result.wasProcessed).toBe(false)
    expect(result.buffer).toBe(input)
  })

  it('a photo over 2048px is fitted to 2048 on its long side, keeping its shape', async () => {
    const result = await adaptImageForPlatform(await jpeg(3000, 4000), 'facebook', 'image/jpeg')
    const meta = await sharp(result.buffer).metadata()
    expect([meta.width, meta.height]).toEqual([1536, 2048])
  })
})
