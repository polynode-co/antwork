/**
 * Duration parsing, and — more importantly — what happens when it fails.
 *
 * The MP4 buffers here are built byte by byte rather than mocked, because the
 * whole point is whether we read real container bytes correctly. A mock would
 * only prove the code calls itself.
 */
import { readVideoDurationSeconds, formatDuration } from '@/lib/platforms/common/video-metadata'
import { checkVideoDuration } from '@/lib/platforms/common/video-duration-check'

/** A box: [4-byte size][4-char type][payload]. */
function box(type: string, payload: Buffer): Buffer {
  const header = Buffer.alloc(8)
  header.writeUInt32BE(payload.length + 8, 0)
  header.write(type, 4, 'latin1')
  return Buffer.concat([header, payload])
}

/** A version-0 `mvhd` payload with the given timescale and duration. */
function mvhdV0(timescale: number, duration: number): Buffer {
  const payload = Buffer.alloc(100)
  payload.writeUInt8(0, 0) // version
  payload.writeUInt32BE(timescale, 12)
  payload.writeUInt32BE(duration, 16)
  return payload
}

/** A version-1 `mvhd`, which uses 64-bit times. */
function mvhdV1(timescale: number, duration: bigint): Buffer {
  const payload = Buffer.alloc(112)
  payload.writeUInt8(1, 0) // version
  payload.writeUInt32BE(timescale, 20)
  payload.writeBigUInt64BE(duration, 24)
  return payload
}

/** An MP4 with `ftyp`, some media data, then `moov` — the common layout. */
function mp4(mvhd: Buffer, { moovFirst = false } = {}): Buffer {
  const ftyp = box('ftyp', Buffer.from('isomiso2mp41', 'latin1'))
  const mdat = box('mdat', Buffer.alloc(512))
  const moov = box('moov', mvhd)
  return moovFirst
    ? Buffer.concat([ftyp, moov, mdat])
    : Buffer.concat([ftyp, mdat, moov])
}

describe('readVideoDurationSeconds', () => {
  it('reads a version-0 mvhd', () => {
    // 600 units at 60/s = 10 seconds.
    const buf = mp4(box('mvhd', mvhdV0(60, 600)))
    expect(readVideoDurationSeconds(buf)).toBeCloseTo(10)
  })

  it('reads a version-1 mvhd', () => {
    // BigInt(...) rather than a `141_000n` literal: tsconfig targets below
    // ES2020, where the literal syntax is a compile error even though jest
    // transpiles it happily.
    const buf = mp4(box('mvhd', mvhdV1(1000, BigInt(141_000))))
    expect(readVideoDurationSeconds(buf)).toBeCloseTo(141)
  })

  it('finds moov whether it leads or trails the media data', () => {
    const mvhd = box('mvhd', mvhdV0(1000, 5000))
    expect(readVideoDurationSeconds(mp4(mvhd, { moovFirst: true }))).toBeCloseTo(5)
    expect(readVideoDurationSeconds(mp4(mvhd, { moovFirst: false }))).toBeCloseTo(5)
  })

  it('handles a fractional duration', () => {
    const buf = mp4(box('mvhd', mvhdV0(30000, 4_204_200)))
    expect(readVideoDurationSeconds(buf)).toBeCloseTo(140.14)
  })

  it('still reads a file whose media data is truncated', () => {
    // Duration lives in mvhd, not in the media, so a partial download with an
    // intact header is answerable. Worth pinning: the alternative would be
    // treating a readable file as unknown.
    const buf = mp4(box('mvhd', mvhdV0(1000, 5000)), { moovFirst: true })
    expect(readVideoDurationSeconds(buf.subarray(0, buf.length - 200))).toBeCloseTo(5)
  })
})

describe('readVideoDurationSeconds returns null rather than guessing', () => {
  // Every one of these would be a false refusal if it returned a number.
  it('on a buffer that is not MP4 at all', () => {
    expect(readVideoDurationSeconds(Buffer.from('this is not a video'))).toBeNull()
  })

  it('on an empty buffer', () => {
    expect(readVideoDurationSeconds(Buffer.alloc(0))).toBeNull()
  })

  it('on an MP4 with no moov', () => {
    expect(readVideoDurationSeconds(box('ftyp', Buffer.alloc(16)))).toBeNull()
  })

  it('on a zero duration, which fragmented MP4s use for "unknown"', () => {
    expect(readVideoDurationSeconds(mp4(box('mvhd', mvhdV0(1000, 0))))).toBeNull()
  })

  it('on the 32-bit unknown-duration sentinel', () => {
    expect(readVideoDurationSeconds(mp4(box('mvhd', mvhdV0(1000, 0xffffffff))))).toBeNull()
  })

  it('on a zero timescale, which would divide by zero', () => {
    expect(readVideoDurationSeconds(mp4(box('mvhd', mvhdV0(0, 5000))))).toBeNull()
  })

  it('on an mvhd cut off before its duration fields', () => {
    const buf = mp4(box('mvhd', mvhdV0(1000, 5000)), { moovFirst: true })
    const mvhdStart = buf.indexOf(Buffer.from('mvhd', 'latin1'))
    // Keep the box header and the first few payload bytes, drop timescale and
    // duration.
    expect(readVideoDurationSeconds(buf.subarray(0, mvhdStart + 10))).toBeNull()
  })

  it('on a box claiming an impossible size, without hanging', () => {
    const bad = Buffer.alloc(32)
    bad.writeUInt32BE(4, 0) // smaller than its own header
    bad.write('moov', 4, 'latin1')
    expect(readVideoDurationSeconds(bad)).toBeNull()
  })
})

describe('checkVideoDuration', () => {
  const under = mp4(box('mvhd', mvhdV0(1000, 100_000))) // 100s
  const over = mp4(box('mvhd', mvhdV0(1000, 200_000))) // 200s

  it('accepts a video within the platform cap', () => {
    // X caps video at 140s.
    expect(checkVideoDuration('x', under)).toBeNull()
  })

  it('refuses one over it, saying both numbers', () => {
    const error = checkVideoDuration('x', over)
    expect(error).toContain('3:20')
    expect(error).toContain('2:20')
  })

  it('allows a second of slack for container rounding', () => {
    const justOver = mp4(box('mvhd', mvhdV0(1000, 140_500))) // 140.5s vs a 140s cap
    expect(checkVideoDuration('x', justOver)).toBeNull()
  })

  it('uses the override for TikTok, whose cap is per creator', () => {
    // The spec says 600s, but this creator is capped at 60.
    expect(checkVideoDuration('tiktok', under)).toBeNull()
    expect(checkVideoDuration('tiktok', under, { overrideMaxSeconds: 60 })).toContain('1:00')
  })

  it('does not block when the duration cannot be read', () => {
    expect(checkVideoDuration('x', Buffer.from('not a video'))).toBeNull()
  })

  it('does not block for a platform with no duration cap', () => {
    expect(checkVideoDuration('myspace', over)).toBeNull()
  })
})

describe('formatDuration', () => {
  it.each([
    [45, '45s'],
    [60, '1:00'],
    [140, '2:20'],
    [180, '3:00'],
    [3600, '60:00'],
  ])('formats %ss as %s', (seconds, expected) => {
    expect(formatDuration(seconds)).toBe(expected)
  })
})
