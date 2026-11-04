/**
 * `getMediaFactsByUrl` against real image bytes (made with sharp) behind a
 * fake Storage object: the size from metadata, pixels from the header range,
 * EXIF rotation applied, and failures read as unknown.
 */
import sharp from 'sharp'

const files = new Map<string, { buffer: Buffer; contentType: string }>()
const reads: Array<{ path: string; start: number; end: number }> = []

jest.mock('@/lib/firebase-admin', () => ({
  getAdminStorage: () => ({
    bucket: () => ({
      file: (path: string) => ({
        getMetadata: async () => {
          const f = files.get(path)
          if (!f) throw new Error('No such object')
          return [{ size: String(f.buffer.length), contentType: f.contentType }]
        },
        download: async ({ start, end }: { start: number; end: number }) => {
          reads.push({ path, start, end })
          return [files.get(path)!.buffer.subarray(start, end + 1)]
        },
      }),
    }),
  }),
}))

import { getMediaFactsByUrl } from '@/lib/media/media-facts'

const url = (path: string) =>
  `https://firebasestorage.googleapis.com/v0/b/b/o/${encodeURIComponent(path)}?alt=media&token=t`

beforeAll(async () => {
  const jpeg = (w: number, h: number) => sharp({ create: { width: w, height: h, channels: 3, background: '#f60' } }).jpeg().toBuffer()
  files.set('m/tall.jpg', { buffer: await jpeg(1080, 1920), contentType: 'image/jpeg' })
  // Stored landscape, displayed portrait: EXIF orientation 6 (rotate 90).
  files.set('m/rotated.jpg', { buffer: await sharp(await jpeg(1600, 900)).withMetadata({ orientation: 6 }).jpeg().toBuffer(), contentType: 'image/jpeg' })
  files.set('m/broken.png', { buffer: Buffer.from('not an image'), contentType: 'image/png' })
})

it('reads the size and the pixel size, with EXIF rotation applied', async () => {
  const found = await getMediaFactsByUrl([url('m/tall.jpg'), url('m/rotated.jpg')], { imageSize: true })
  expect(found.get(url('m/tall.jpg'))).toMatchObject({ width: 1080, height: 1920 })
  expect(found.get(url('m/tall.jpg'))?.sizeBytes).toBe(files.get('m/tall.jpg')!.buffer.length)
  expect(found.get(url('m/rotated.jpg'))).toMatchObject({ width: 900, height: 1600 })
})

it('reads only the size when no rule needs the pixels', async () => {
  reads.length = 0
  const found = await getMediaFactsByUrl([url('m/broken.png')])
  expect(found.get(url('m/broken.png'))).toMatchObject({ sizeBytes: 12, width: null, height: null })
  expect(reads).toHaveLength(0)
})

it('an unreadable header or a missing file is unknown, not an error', async () => {
  const found = await getMediaFactsByUrl([url('m/broken.png'), url('m/missing.jpg'), 'https://example.com/x.jpg'], { imageSize: true })
  expect(found.get(url('m/broken.png'))).toMatchObject({ width: null, height: null })
  expect(found.has(url('m/missing.jpg'))).toBe(false)
  expect(found.has('https://example.com/x.jpg')).toBe(false)
})
