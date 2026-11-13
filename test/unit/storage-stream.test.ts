import {
  readStoredVideoDurationSeconds,
  readStoredVideoFacts,
  storageRangeBody,
  streamedMultipart,
  type StoredFile,
} from '@/lib/platforms/common/storage-stream'
import { Readable } from 'stream'
import fs from 'fs'
import path from 'path'

/**
 * Videos are read from storage in ranges and streams, never whole: holding a
 * few at once can exhaust an instance's memory. These
 * check the bytes still come out right, and that measuring a video's length
 * never reads its media data.
 */

function box(type: string, payload: Buffer): Buffer {
  const header = Buffer.alloc(8)
  header.writeUInt32BE(8 + payload.length, 0)
  header.write(type, 4, 'latin1')
  return Buffer.concat([header, payload])
}

function mvhd(timescale: number, duration: number): Buffer {
  const p = Buffer.alloc(100)
  p.writeUInt8(0, 0)
  p.writeUInt32BE(timescale, 12)
  p.writeUInt32BE(duration, 16)
  return box('mvhd', p)
}

/** A stored file over a buffer that records every byte range it serves. */
function fakeFile(bytes: Buffer) {
  const reads: Array<[number, number]> = []
  const file: StoredFile = {
    createReadStream(options = {}) {
      const start = options.start ?? 0
      const end = options.end ?? bytes.length - 1
      reads.push([start, end])
      // Three pieces, as storage streams in chunks.
      const slice = bytes.subarray(start, end + 1)
      const third = Math.ceil(slice.length / 3)
      return Readable.from([slice.subarray(0, third), slice.subarray(third, 2 * third), slice.subarray(2 * third)])
    },
    async download(options = {}) {
      const start = options.start ?? 0
      const end = options.end ?? bytes.length - 1
      reads.push([start, end])
      return [Buffer.from(bytes.subarray(start, end + 1))]
    },
  }
  return { file, reads }
}

const MDAT = 5 * 1024 * 1024

function mp4(seconds: number, moovFirst: boolean): { bytes: Buffer; mdatStart: number } {
  const ftyp = box('ftyp', Buffer.alloc(16))
  const moov = box('moov', mvhd(1000, seconds * 1000))
  const mdat = box('mdat', Buffer.alloc(MDAT, 7))
  const parts = moovFirst ? [ftyp, moov, mdat] : [ftyp, mdat, moov]
  const bytes = Buffer.concat(parts)
  const mdatStart = moovFirst ? ftyp.length + moov.length : ftyp.length
  return { bytes, mdatStart }
}

async function readAll(stream: ReadableStream<Uint8Array>): Promise<Buffer> {
  return Buffer.from(await new Response(stream).arrayBuffer())
}

describe('readStoredVideoDurationSeconds', () => {
  it.each([true, false])('reads the length from moov without touching the media data (moov first: %s)', async (moovFirst) => {
    const { bytes, mdatStart } = mp4(42, moovFirst)
    const { file, reads } = fakeFile(bytes)
    await expect(readStoredVideoDurationSeconds(file, bytes.length)).resolves.toBe(42)
    // Box headers are 16-byte reads; nothing reads into mdat beyond its header.
    const intoMdat = reads.filter(([s, e]) => e > mdatStart + 16 && s < mdatStart + 8 + MDAT)
    expect(intoMdat).toEqual([])
    expect(reads.reduce((n, [s, e]) => n + (e - s + 1), 0)).toBeLessThan(1024)
  })

  it('is unknown, not an error, for a file it cannot parse', async () => {
    const junk = Buffer.alloc(64, 0xff)
    await expect(readStoredVideoDurationSeconds(fakeFile(junk).file, junk.length)).resolves.toBeNull()
    const failing: StoredFile = {
      createReadStream: () => Readable.from([]),
      download: async () => {
        throw new Error('storage unavailable')
      },
    }
    await expect(readStoredVideoDurationSeconds(failing, 1000)).resolves.toBeNull()
  })
})

describe('readStoredVideoFacts: a cut-off upload', () => {
  it('is whole when every box fits, moov first or last, without reading the media', async () => {
    for (const moovFirst of [true, false]) {
      const { bytes, mdatStart } = mp4(12, moovFirst)
      const { file, reads } = fakeFile(bytes)
      const facts = await readStoredVideoFacts(file, bytes.length)
      expect(facts.truncated).toBe(false)
      // Box headers are 16-byte reads; nothing reads into mdat beyond its header.
      expect(reads.filter(([s, e]) => e > mdatStart + 16 && s < mdatStart + 8 + MDAT)).toEqual([])
    }
  })

  it('is truncated when mdat ends past the file (moov first, as prd 2026-11-01)', async () => {
    const { bytes } = mp4(30, true)
    const cut = bytes.subarray(0, 3 * 1024 * 1024)
    const { file } = fakeFile(cut)
    const facts = await readStoredVideoFacts(file, cut.length)
    expect(facts.truncated).toBe(true)
  })

  it('is truncated when moov was last and never arrived', async () => {
    const { bytes } = mp4(30, false)
    const cut = bytes.subarray(0, 2 * 1024 * 1024)
    const { file } = fakeFile(cut)
    expect(await readStoredVideoFacts(file, cut.length)).toEqual({ track: null, truncated: true })
  })
})

describe('storageRangeBody', () => {
  it('streams exactly the inclusive byte range', async () => {
    const bytes = Buffer.from(Array.from({ length: 1000 }, (_, i) => i % 251))
    const out = await readAll(storageRangeBody(fakeFile(bytes).file, 100, 599))
    expect(out.equals(bytes.subarray(100, 600))).toBe(true)
  })
})

describe('streamedMultipart', () => {
  it('parses back to the same fields and file, with an exact Content-Length', async () => {
    const video = Buffer.from(Array.from({ length: 300_000 }, (_, i) => (i * 7) % 256))
    const { body, headers } = streamedMultipart(
      { access_token: 'tok', published: 'true', description: 'Café opens Sunday ☕' },
      { name: 'source', filename: 'clip "1".mp4', contentType: 'video/mp4', size: video.length, file: fakeFile(video).file }
    )
    const raw = await readAll(body)
    expect(raw.length).toBe(Number(headers['Content-Length']))

    const form = await new Response(new Uint8Array(raw), { headers: { 'Content-Type': headers['Content-Type'] } }).formData()
    expect(form.get('access_token')).toBe('tok')
    expect(form.get('published')).toBe('true')
    expect(form.get('description')).toBe('Café opens Sunday ☕')
    const source = form.get('source') as File
    expect(source.type).toBe('video/mp4')
    expect(Buffer.from(await source.arrayBuffer()).equals(video)).toBe(true)
  })
})

describe('the video publishers stream rather than buffer', () => {
  const src = (p: string) => fs.readFileSync(path.join(process.cwd(), p), 'utf8')

  it('TikTok never downloads the video and uploads each chunk from storage', () => {
    const tiktok = src('src/lib/platforms/tiktok/publisher.ts')
    expect(tiktok).not.toMatch(/file\.download\(/)
    expect(tiktok).toContain('storageRangeBody(file, chunk.start, chunk.end)')
  })

  it('Facebook streams a feed video; only photos are downloaded (to be resized)', () => {
    const facebook = src('src/lib/platforms/facebook/publisher.ts')
    const video = facebook.slice(facebook.indexOf('if (isVideo) {'), facebook.indexOf('// Photos: downloaded'))
    expect(video).toContain('uploadFacebookVideo(')
    expect(video).not.toMatch(/download\(|new Blob\(/)
    // Each chunk is a storage range streamed into the request (`video-upload.ts`).
    const upload = src('src/lib/platforms/facebook/video-upload.ts')
    expect(upload).toContain('streamedMultipart(')
    expect(upload).toContain('createReadStream({ start: from, end: to })')
    expect(upload).not.toMatch(/new Blob\(/)
  })
})
